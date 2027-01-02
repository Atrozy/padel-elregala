// End-to-end check of the server: node api.mjs <server address> <folder with the compiled engine>
// Run it against a local test server with an empty database (schema.sql + test/reset.sql + test/seed.sql), never the live one.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const [BASE, LIB] = process.argv.slice(2);
const engine = createRequire(import.meta.url)(`${LIB}/engine/index.js`);
const run = Date.now().toString(36);
let passed = 0;
const ok = (name) => { passed++; console.log('  ok', name); };

async function call(token, method, path, body) {
  const r = await fetch(BASE + path, {
    method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json() };
}
const must = async (token, method, path, body) => {
  const r = await call(token, method, path, body);
  assert.equal(r.status, 200, `${method} ${path}: ${JSON.stringify(r.body)}`);
  return r.body;
};
const refused = async (status, token, method, path, body) => {
  const r = await call(token, method, path, body);
  assert.equal(r.status, status, `${method} ${path} should be refused with ${status}: ${JSON.stringify(r.body).slice(0, 200)}`);
  return r.body.error;
};
const strip = (x) => JSON.parse(JSON.stringify(x, (k, v) => (k === 'stats' || k === 'points' || (Array.isArray(v) && !v.length && (k === 'withdrawn' || k === 'joined')) ? undefined : v)));
const id = (n) => `${run}-${n}`;

// --- accounts
assert.equal((await call(null, 'GET', '/api/ladders')).status, 401); ok('no login, no ladder');
const admin = await must(null, 'POST', '/api/register', { email: 'Admin@Test.local', password: 'secret-admin' });
assert.equal(admin.account.email, 'admin@test.local');
const u1 = await must(null, 'POST', '/api/register', { email: `one-${run}@test.local`, password: 'secret-one' });
const u2 = await must(null, 'POST', '/api/register', { email: `two-${run}@test.local`, password: 'secret-two' });
await refused(409, null, 'POST', '/api/register', { email: `one-${run}@test.local`, password: 'something-else' });
await refused(400, null, 'POST', '/api/register', { email: `x-${run}@test.local`, password: '123' });
await refused(401, null, 'POST', '/api/login', { email: `one-${run}@test.local`, password: 'wrong' });
const again = await must(null, 'POST', '/api/login', { email: ` ONE-${run}@test.local `, password: 'secret-one' });
assert.equal(again.account.uid, u1.account.uid); ok('register, log in, wrong password, same email twice');
await must(again.token, 'POST', '/api/logout');
assert.equal((await call(again.token, 'GET', '/api/me')).status, 401); ok('log out ends that login only');
assert.equal((await must(u1.token, 'GET', '/api/me')).account.uid, u1.account.uid);

// --- a ladder: whoever creates it writes its code and is its admin; the others join with the code
assert.deepEqual((await must(admin.token, 'GET', '/api/ladders')).ladders, []);
await refused(400, admin.token, 'POST', '/api/ladders', { name: 'Test ladder', code: 'a b' });
await refused(400, admin.token, 'POST', '/api/ladders', { name: 'T', code: `main-${run}` });
const ladderA = (await must(admin.token, 'POST', '/api/ladders', { name: ' Test  ladder ', code: ` Main-${run} ` })).ladder;
assert.deepEqual([ladderA.name, ladderA.code, ladderA.role, ladderA.status], ['Test ladder', `main-${run}`, 'admin', 'active']);
await refused(409, u1.token, 'POST', '/api/ladders', { name: 'Copy', code: `MAIN-${run}` });
const S = (path) => `/api/l/${ladderA.id}${path}`;
assert.equal((await refused(403, u1.token, 'GET', S('/state'))), 'You are not in this ladder.');
await refused(404, u1.token, 'POST', '/api/join', { code: `nothing-${run}` });
assert.equal((await must(u1.token, 'POST', '/api/join', { code: `MAIN-${run}` })).ladder.status, 'active');
await must(u2.token, 'POST', '/api/join', { code: `main-${run}` });
await must(u2.token, 'POST', '/api/join', { code: `main-${run}` });
assert.deepEqual((await must(u1.token, 'GET', '/api/ladders')).ladders.map((l) => [l.id, l.role, l.status]), [[ladderA.id, 'member', 'active']]); ok('create a ladder with my own code, join it with the code');

let state = await must(admin.token, 'GET', S('/state'));
assert.equal(state.admin, true);
assert.deepEqual([state.code, state.approval, state.owner], [`main-${run}`, false, true]);
assert.equal((await must(u1.token, 'GET', S('/state'))).admin, false); ok('whoever created the ladder is its admin');
const before = state.players.length;

// --- players
const P = (n, start, extra = {}) => ({ id: id(n), name: `${n} ${run}`, start, side: 'Both', away: false, ...extra });
await refused(403, u1.token, 'POST', S('/changes'), { players: { set: [P('Other', 2)] } });
state = await must(u1.token, 'POST', S('/changes'), { players: { set: [{ ...P('One', 3), id: u1.account.uid, uid: u1.account.uid }] } });
const me1 = state.players.find((p) => p.id === u1.account.uid);
assert.deepEqual(me1.stats, { rating: 1500, rank: 'Platinum', played: 0, wins: 0, draws: 0, losses: 0 });
assert.equal(me1.by, u1.account.uid); ok('own profile, with its starting rating; nobody else\'s');
state = await must(admin.token, 'POST', S('/changes'), { players: { set: [P('Ali', 3), P('Bob', 2), P('Cam', 2), P('Dan', 1), P('Eve', 1), P('Fay', 2), P('Gus', 1)] } });
assert.equal(state.players.length, before + 8);
await refused(400, admin.token, 'POST', S('/changes'), { players: { set: [{ ...P('Ali', 1), id: id('dup') }] } }); ok('admin adds players; no two with one name');
// that's me
const ali = state.players.find((p) => p.id === id('Ali'));
await refused(403, u2.token, 'POST', S('/changes'), { players: { set: [{ ...ali, uid: u2.account.uid, name: 'Hacked' }] } });
state = await must(u2.token, 'POST', S('/changes'), { players: { set: [{ ...ali, uid: u2.account.uid }] } });
assert.equal(state.players.find((p) => p.id === id('Ali')).uid, u2.account.uid);
await refused(403, u1.token, 'POST', S('/changes'), { players: { set: [{ ...ali, uid: u1.account.uid }] } });
state = await must(u2.token, 'POST', S('/changes'), { players: { set: [{ ...state.players.find((p) => p.id === id('Ali')), side: 'Left' }] } });
assert.equal(state.players.find((p) => p.id === id('Ali')).side, 'Left');
await refused(403, u2.token, 'POST', S('/changes'), { players: { set: [{ ...state.players.find((p) => p.id === id('Ali')), start: 1 }] } });
state = await must(admin.token, 'POST', S('/changes'), { players: { set: [{ ...state.players.find((p) => p.id === id('Ali')), start: 2 }] } });
assert.equal(state.players.find((p) => p.id === id('Ali')).stats.rating, 1300);
state = await must(admin.token, 'POST', S('/changes'), { players: { set: [{ ...state.players.find((p) => p.id === id('Ali')), start: 3 }] } });
await refused(403, u2.token, 'POST', S('/changes'), { players: { set: [{ ...state.players.find((p) => p.id === id('Bob')), side: 'Left' }] } }); ok('"that\'s me": take a free profile, edit only your own');

// --- a match
const M = (n, a, b, extra = {}) => ({ id: id(n), a, b, format: 'g5', ranked: true, at: Date.now(), history: '', score: null, doneSeq: null, doneAt: null, ...extra });
const m1 = M('m1', [u1.account.uid, id('Dan')], [id('Bob'), id('Cam')]);
state = await must(u1.token, 'POST', S('/changes'), { matches: { set: [m1] } });
let saved = state.matches.find((m) => m.id === m1.id);
assert.deepEqual(strip(saved), { ...m1, by: u1.account.uid }); ok('a planned match comes back exactly');
const done = { ...m1, score: [[3, 1]], doneSeq: Date.now(), doneAt: Date.now() };
await refused(403, u2.token, 'POST', S('/changes'), { matches: { set: [done] } });
state = await must(u1.token, 'POST', S('/changes'), { matches: { set: [done] } });
saved = state.matches.find((m) => m.id === m1.id);
const local = engine.withStats({ players: state.players, matches: state.matches, settings: state.settings });
assert.deepEqual(saved.points, local.matches.find((m) => m.id === m1.id).points);
assert.equal(Object.values(saved.points).reduce((x, y) => x + y, 0), 0);
for (const p of state.players) assert.deepEqual(p.stats, local.players.find((x) => x.id === p.id).stats);
assert.ok(state.players.find((p) => p.id === u1.account.uid).stats.rating > 1500);
assert.equal(state.players.find((p) => p.id === id('Bob')).stats.losses, 1); ok('a result: only its creator saves it; the server\'s ratings and points equal the app\'s own calculation');
const fresh = await must(u2.token, 'GET', S('/state'));
assert.deepEqual(fresh.matches, state.matches); assert.deepEqual(fresh.players, state.players); ok('what was saved is what is read back from the tables');
assert.deepEqual(await must(u2.token, 'GET', S(`/state?v=${fresh.version}`)), { same: true, version: fresh.version }); ok('nothing new: a one-line answer');

// --- settings change the ladder
await refused(403, u1.token, 'POST', S('/changes'), { settings: { ...state.settings, scoreCounts: true } });
const ratingBefore = state.players.find((p) => p.id === u1.account.uid).stats.rating;
state = await must(admin.token, 'POST', S('/changes'), { settings: { ...state.settings, scoreCounts: true, maxPoints: { g3: 30, g5: 80, g7: 55, g9: 70 } } });
assert.equal(state.settings.scoreCounts, true); assert.equal(state.settings.maxPoints.g5, 80);
assert.notEqual(state.players.find((p) => p.id === u1.account.uid).stats.rating, ratingBefore);
const local2 = engine.withStats({ players: state.players, matches: state.matches, settings: state.settings });
for (const p of state.players) assert.deepEqual(p.stats, local2.players.find((x) => x.id === p.id).stats); ok('admin changes the rules; every rating is worked out again');

// --- undo
state = await must(u1.token, 'POST', S('/changes'), { matches: { set: [m1] } });
assert.equal(state.players.find((p) => p.id === u1.account.uid).stats.rating, 1500);
assert.equal('points' in state.matches.find((m) => m.id === m1.id), false); ok('undo a result: ratings go back');

// --- tournaments, with the app's own draw
const ratingsOf = (s) => engine.computeLadder(s).ratings;
let n = 0;
const newId = () => id(`x${++n}`);
for (const [format, perSide, ids] of [['americano', 2, ['Ali', 'Bob', 'Cam', 'Dan', 'Eve', 'Fay', 'Gus']], ['mexicano', 2, ['Ali', 'Bob', 'Cam', 'Dan', 'Eve']], ['robin', 1, ['Ali', 'Bob', 'Cam', 'Dan']], ['knockout', 1, ['Ali', 'Bob', 'Cam', 'Dan', 'Eve']], ['stars', 2, ['Ali', 'Bob', 'Cam', 'Dan', 'Eve', 'Fay', 'Gus', '@me']]]) {
  const config = { name: `${format} ${run}`, perSide, format, matchFormat: 'g3', courts: 2, playerIds: ids.map((x) => (x === '@me' ? u1.account.uid : id(x))), ranked: true, rounds: 3, stars: 1, mode: 'mix', pairing: 'balanced', ...(format === 'americano' ? { fair: 'worst' } : {}) };
  const built = engine.buildTournament(config, ratingsOf(state), newId, Date.now());
  let data = engine.syncTournaments({ ...state, tournaments: [...state.tournaments, built.tournament], matches: [...state.matches, ...built.matches], seq: 0, meId: null, version: 1 }, ratingsOf(state), newId, Date.now());
  const t = data.tournaments.find((x) => x.id === built.tournament.id);
  const mine = data.matches.filter((m) => m.tournamentId === t.id);
  state = await must(u1.token, 'POST', S('/changes'), { tournaments: { set: [t] }, matches: { set: mine } });
  const back = state.tournaments.find((x) => x.id === t.id);
  assert.deepEqual(strip(back), strip({ ...t, by: u1.account.uid }), `${format} tournament`);
  if (format === 'stars') assert.deepEqual([back.format, back.top, back.stars], ['stars', 4, 1], 'two groups: the group size and the star matches are saved');
  assert.equal(back.fair, format === 'americano' ? 'worst' : undefined, 'the chosen fair-match rule is saved');
  for (const m of mine) assert.deepEqual(strip(state.matches.find((x) => x.id === m.id)), strip({ ...m, by: u1.account.uid }), `${format} match`);
  // play the first match, then let the app draw what follows
  const first = mine.find((m) => m.a.every(Boolean) && m.b.every(Boolean));
  const played = { ...first, score: [[2, 0]], doneSeq: Date.now(), doneAt: Date.now() };
  await refused(403, u2.token, 'POST', S('/changes'), { matches: { set: [played] } });
  data = engine.syncTournaments({ ...state, matches: state.matches.map((m) => (m.id === played.id ? played : m)), seq: 0, meId: null, version: 1 }, ratingsOf(state), newId, Date.now());
  const changed = data.matches.filter((m) => m.tournamentId === t.id);
  state = await must(u1.token, 'POST', S('/changes'), { tournaments: { set: [data.tournaments.find((x) => x.id === t.id)] }, matches: { set: changed } });
  assert.deepEqual(strip(state.tournaments.find((x) => x.id === t.id)), strip({ ...data.tournaments.find((x) => x.id === t.id), by: u1.account.uid }));
  assert.equal(state.matches.find((m) => m.id === played.id).points !== undefined, true);
  if (format === 'americano') {
    const out = engine.withdrawPlayer({ ...state, seq: 0, meId: null, version: 1 }, t.id, id('Gus'), ratingsOf(state), newId, Date.now());
    assert.equal(typeof out, 'object', String(out));
    const sent = engine.syncTournaments(out, ratingsOf(state), newId, Date.now());
    const keep = new Set(sent.matches.map((m) => m.id));
    state = await must(u1.token, 'POST', S('/changes'), {
      tournaments: { set: [sent.tournaments.find((x) => x.id === t.id)] },
      matches: { set: sent.matches.filter((m) => m.tournamentId === t.id), del: state.matches.filter((m) => !keep.has(m.id)).map((m) => m.id) },
    });
    assert.deepEqual(state.tournaments.find((x) => x.id === t.id).withdrawn, [id('Gus')]);
    assert.deepEqual(strip(state.tournaments.find((x) => x.id === t.id)), strip({ ...sent.tournaments.find((x) => x.id === t.id), by: u1.account.uid }));
    assert.equal(state.matches.filter((m) => m.tournamentId === t.id).length, sent.matches.filter((m) => m.tournamentId === t.id).length);
  }
  ok(`${format}: draw, result, next draw all come back exactly`);
}
const check = engine.withStats({ players: state.players, matches: state.matches, settings: state.settings });
for (const p of state.players) assert.deepEqual(p.stats, check.players.find((x) => x.id === p.id).stats);
for (const m of state.matches) assert.deepEqual(m.points, check.matches.find((x) => x.id === m.id).points); ok('after five tournaments the saved ladder equals a full replay');

// --- deleting
await refused(400, admin.token, 'POST', S('/changes'), { players: { del: [id('Bob')] } });
const anyT = state.tournaments.find((t) => t.name === `robin ${run}`);
await refused(403, u2.token, 'POST', S('/changes'), { tournaments: { del: [anyT.id] } });
state = await must(admin.token, 'POST', S('/changes'), { tournaments: { del: [anyT.id] } });
assert.equal(state.matches.some((m) => m.tournamentId === anyT.id), false);
const check2 = engine.withStats({ players: state.players, matches: state.matches, settings: state.settings });
for (const p of state.players) assert.deepEqual(p.stats, check2.players.find((x) => x.id === p.id).stats); ok('a player with matches stays; a deleted tournament takes its matches and their points with it');
state = await must(admin.token, 'POST', S('/changes'), { players: { set: [P('Tmp', 1)] } });
state = await must(admin.token, 'POST', S('/changes'), { players: { del: [id('Tmp')] } });
assert.equal(state.players.some((p) => p.id === id('Tmp')), false); ok('a player without matches can be deleted');

// --- photos
const pic = 'data:image/jpeg;base64,' + 'A'.repeat(2000);
await refused(403, u1.token, 'PUT', S(`/photo/${id('Bob')}`), { data: pic });
const stamp = state.photoStamp;
await must(admin.token, 'PUT', S(`/photo/${id('Bob')}`), { data: pic });
state = await must(u1.token, 'GET', S('/state'));
assert.notEqual(state.photoStamp, stamp);
assert.equal((await must(u1.token, 'GET', S('/photos'))).photos[id('Bob')], pic);
await must(admin.token, 'PUT', S(`/photo/${id('Bob')}`), { data: null });
assert.equal(id('Bob') in (await must(u1.token, 'GET', S('/photos'))).photos, false); ok('photos: admin only, everyone sees them');

// --- admin makes an account, and resets a password
await refused(403, u1.token, 'POST', S('/account'), { email: `made-${run}@test.local`, password: 'made-pass' });
const made = await must(admin.token, 'POST', S('/account'), { email: `made-${run}@test.local`, password: 'made-pass' });
assert.equal(made.existed, false);
assert.equal((await must(null, 'POST', '/api/login', { email: `made-${run}@test.local`, password: 'made-pass' })).account.uid, made.uid);
assert.equal((await must(admin.token, 'POST', S('/account'), { email: `two-${run}@test.local`, password: 'new-pass-2' })).existed, true);
assert.equal((await call(u2.token, 'GET', '/api/me')).status, 401);
await refused(401, null, 'POST', '/api/login', { email: `two-${run}@test.local`, password: 'secret-two' });
await must(null, 'POST', '/api/login', { email: `two-${run}@test.local`, password: 'new-pass-2' }); ok('admin makes an account and sets a new password');

// --- changing my own email
await refused(401, u1.token, 'POST', '/api/email', { email: `new-${run}@test.local`, password: 'wrong' });
await refused(409, u1.token, 'POST', '/api/email', { email: 'admin@test.local', password: 'secret-one' });
const other1 = await must(null, 'POST', '/api/login', { email: `one-${run}@test.local`, password: 'secret-one' });
assert.equal((await must(u1.token, 'POST', '/api/email', { email: ` New-${run}@Test.local`, password: 'secret-one' })).account.email, `new-${run}@test.local`);
assert.equal((await must(u1.token, 'GET', '/api/me')).account.email, `new-${run}@test.local`);
assert.equal((await call(other1.token, 'GET', '/api/me')).status, 401);
await refused(401, null, 'POST', '/api/login', { email: `one-${run}@test.local`, password: 'secret-one' });
assert.equal((await must(null, 'POST', '/api/login', { email: `new-${run}@test.local`, password: 'secret-one' })).account.uid, u1.account.uid);
const adminNew = await must(admin.token, 'POST', '/api/email', { email: `boss-${run}@test.local`, password: 'secret-admin' });
assert.equal((await must(admin.token, 'GET', S('/state'))).admin, true);
await must(admin.token, 'POST', '/api/email', { email: 'admin@test.local', password: 'secret-admin' }); ok('change my own email: password needed, no duplicates, same profile, an admin stays admin');

// --- two people save at the same moment
const v = (await must(admin.token, 'GET', S('/state'))).version;
const both = await Promise.all([
  call(admin.token, 'POST', S('/changes'), { players: { set: [P('Same1', 1)] } }),
  call(admin.token, 'POST', S('/changes'), { players: { set: [P('Same2', 1)] } }),
  call(u1.token, 'POST', S('/changes'), { matches: { set: [M('same3', [u1.account.uid], [id('Dan')])] } }),
]);
assert.deepEqual(both.map((r) => r.status), [200, 200, 200]);
state = await must(admin.token, 'GET', S('/state'));
assert.equal(state.version, v + 3);
assert.equal(state.players.filter((p) => p.name.startsWith('Same')).length, 2);
assert.equal(state.matches.some((m) => m.id === id('same3')), true); ok('three saves at once: none is lost');

// --- a second ladder: nothing of it is seen or touched from the first one
const one = await must(null, 'POST', '/api/login', { email: `new-${run}@test.local`, password: 'secret-one' });
const two = await must(null, 'POST', '/api/login', { email: `two-${run}@test.local`, password: 'new-pass-2' });
const three = await must(null, 'POST', '/api/register', { email: `three-${run}@test.local`, password: 'secret-three' });
await must(admin.token, 'PUT', S(`/photo/${u1.account.uid}`), { data: pic });
const ladderB = (await must(one.token, 'POST', '/api/ladders', { name: 'Second', code: `second-${run}`, approval: true })).ladder;
const B = (path) => `/api/l/${ladderB.id}${path}`;
let stateB = await must(one.token, 'GET', B('/state'));
assert.deepEqual([stateB.admin, stateB.owner, stateB.approval, stateB.players.length, stateB.matches.length, stateB.settings.scoreCounts], [true, true, true, 0, 0, false]);
const hint = (await must(one.token, 'GET', '/api/ladders')).profile;
assert.equal(hint.name, `One ${run}`);
stateB = await must(one.token, 'POST', B('/changes'), { players: { set: [{ id: id('oneB'), uid: one.account.uid, name: 'One', start: 2, side: 'Both', away: false }, P('Zed', 1)] } });
assert.equal(stateB.players.length, 2);
assert.equal((await must(one.token, 'GET', B('/photos'))).photos[id('oneB')], pic); ok('a new ladder starts empty with its own rules; my name and face photo come along');
await refused(403, admin.token, 'GET', B('/state'));
await refused(403, admin.token, 'POST', B('/changes'), { players: { set: [P('Intruder', 1)] } });
await refused(403, admin.token, 'GET', B('/photos'));
await refused(403, admin.token, 'GET', B('/people'));
const countA = (await must(admin.token, 'GET', S('/state'))).players.length;
await refused(400, admin.token, 'POST', S('/changes'), { players: { set: [{ ...P('Zed', 3), name: 'Stolen' }] } });
await refused(400, admin.token, 'POST', S('/changes'), { matches: { set: [M('steal', [id('Zed')], [id('Bob')])] } });
assert.equal((await must(one.token, 'GET', B('/state'))).players.find((p) => p.id === id('Zed')).name, `Zed ${run}`);
assert.equal((await must(admin.token, 'GET', S('/state'))).players.length, countA);
await refused(403, admin.token, 'PUT', B(`/photo/${id('Zed')}`), { data: pic });
await refused(404, one.token, 'PUT', B(`/photo/${id('Bob')}`), { data: pic }); ok('an admin of one ladder can\'t read or change another ladder, even with its ids');

// --- joining a ladder where an admin lets each person in
assert.equal((await must(two.token, 'POST', '/api/join', { code: `second-${run}` })).ladder.status, 'pending');
await refused(403, two.token, 'GET', B('/state'));
assert.equal((await must(one.token, 'GET', B('/state'))).pending, 1);
let people = (await must(one.token, 'GET', B('/people'))).people;
assert.deepEqual(people.map((p) => [p.email, p.role, p.status, p.owner]).sort(), [[`new-${run}@test.local`, 'admin', 'active', true], [`two-${run}@test.local`, 'member', 'pending', false]]);
await must(one.token, 'POST', B('/people'), { uid: two.account.uid, action: 'approve' });
stateB = await must(two.token, 'GET', B('/state'));
assert.deepEqual([stateB.admin, stateB.pending], [false, 0]);
assert.deepEqual((await must(two.token, 'GET', '/api/ladders')).ladders.map((l) => l.id).sort(), [ladderA.id, ladderB.id].sort()); ok('with approval on, a new person waits until an admin lets them in');

// --- admins of a ladder
await refused(403, two.token, 'GET', B('/people'));
await refused(403, two.token, 'POST', B('/ladder'), { name: 'Mine now' });
await must(one.token, 'POST', B('/people'), { uid: two.account.uid, action: 'admin' });
assert.equal((await must(two.token, 'GET', B('/state'))).admin, true);
await refused(403, two.token, 'POST', B('/people'), { uid: one.account.uid, action: 'remove' });
await refused(403, two.token, 'POST', B('/people'), { uid: one.account.uid, action: 'member' });
await refused(400, one.token, 'POST', B('/leave'));
await must(three.token, 'POST', '/api/join', { code: `second-${run}` });
await must(two.token, 'POST', B('/people'), { uid: three.account.uid, action: 'approve' });
await must(one.token, 'POST', B('/people'), { uid: three.account.uid, action: 'admin' });
await refused(403, two.token, 'POST', B('/people'), { uid: three.account.uid, action: 'remove' });
await must(one.token, 'POST', B('/people'), { uid: three.account.uid, action: 'member' });
await must(two.token, 'POST', B('/people'), { uid: three.account.uid, action: 'remove' });
await refused(403, three.token, 'GET', B('/state'));
await must(one.token, 'POST', B('/people'), { uid: two.account.uid, action: 'member' });
assert.equal((await must(two.token, 'GET', B('/state'))).admin, false); ok('the creator makes and removes admins; admins let people in and remove them; nobody removes the creator');

// --- the ladder's name, code and joining rule
await refused(409, one.token, 'POST', B('/ladder'), { code: `main-${run}` });
await must(one.token, 'POST', B('/ladder'), { name: 'Second ladder', code: `Two-${run}`, approval: false });
stateB = await must(two.token, 'GET', B('/state'));
assert.deepEqual([stateB.name, stateB.code, stateB.approval], ['Second ladder', `two-${run}`, false]);
await refused(404, three.token, 'POST', '/api/join', { code: `second-${run}` });
assert.equal((await must(three.token, 'POST', '/api/join', { code: `two-${run}` })).ladder.status, 'active');
await must(three.token, 'POST', B('/leave'));
await refused(403, three.token, 'GET', B('/state')); ok('change the name, the code and who gets in; leave a ladder');

// --- passwords: an admin of one ladder must not get into accounts of people who are elsewhere too
await refused(409, one.token, 'POST', B('/account'), { email: 'admin@test.local', password: 'taken-over' });
await refused(403, one.token, 'POST', B('/account'), { email: `two-${run}@test.local`, password: 'taken-over' });
await must(null, 'POST', '/api/login', { email: `two-${run}@test.local`, password: 'new-pass-2' });
const madeB = await must(one.token, 'POST', B('/account'), { email: `kid-${run}@test.local`, password: 'kid-pass-1' });
const kid = await must(null, 'POST', '/api/login', { email: `kid-${run}@test.local`, password: 'kid-pass-1' });
assert.equal((await must(kid.token, 'GET', B('/state'))).name, 'Second ladder');
assert.equal((await must(one.token, 'POST', B('/account'), { email: `kid-${run}@test.local`, password: 'kid-pass-2' })).uid, madeB.uid);
await must(null, 'POST', '/api/login', { email: `kid-${run}@test.local`, password: 'kid-pass-2' }); ok('an admin sets passwords only for people who are in their ladder and nowhere else');

// --- deleting a ladder: only its creator, with its name typed; nothing else is touched
assert.deepEqual((await must(two.token, 'GET', B('/state'))).admins, [one.account.uid]);
await refused(403, two.token, 'POST', B('/delete'), { confirm: 'Second ladder' });
await refused(400, one.token, 'POST', B('/delete'), { confirm: 'second' });
const aBefore = await must(admin.token, 'GET', S('/state'));
await must(one.token, 'POST', B('/delete'), { confirm: ' second  LADDER ' });
await refused(403, one.token, 'GET', B('/state'));
assert.equal((await must(one.token, 'GET', '/api/ladders')).ladders.some((l) => l.id === ladderB.id), false);
const aAfter = await must(admin.token, 'GET', S('/state'));
assert.deepEqual([aAfter.players, aAfter.matches, aAfter.tournaments], [aBefore.players, aBefore.matches, aBefore.tournaments]);
assert.equal((await must(admin.token, 'GET', S('/photos'))).photos[u1.account.uid], pic);
assert.equal((await must(one.token, 'POST', '/api/ladders', { name: 'Again', code: `two-${run}` })).ladder.code, `two-${run}`); ok('the creator deletes a ladder by typing its name; the other ladder is untouched and the code is free again');

// --- apps from before there were many ladders
const old = await must(three.token, 'GET', '/api/state');
assert.deepEqual([old.players.length, old.admin], [0, false]);
await refused(426, three.token, 'POST', '/api/changes', { players: { set: [P('Old', 1)] } }); ok('an old app gets an empty answer and is told to update');

console.log(`\nAll ${passed} checks passed.`);
