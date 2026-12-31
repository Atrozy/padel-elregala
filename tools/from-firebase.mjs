// One-time move of the ladder from the old Firebase database to the new server.
//   node from-firebase.mjs export <admin-email> <admin-password> <out.json>         read everything from Firebase (changes nothing)
//   node from-firebase.mjs sql <export.json> <firebase-users.json> <out.sql>          the ladder row, admins and login accounts as SQL
//   node from-firebase.mjs import <server> <admin-email> <admin-password> <export.json> <engine-lib>   put players, matches, tournaments and photos on the server, then check them
// Needs the "firebase" package next to it for "export".
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const [job, ...args] = process.argv.slice(2);
const CODE = 'PADEL001';
const sorted = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((key) => [key, v[key]])) : v));

if (job === 'export') {
  const [email, pass, out] = args;
  const { initializeApp } = await import('firebase/app');
  const { getAuth, signInWithEmailAndPassword } = await import('firebase/auth');
  const { collection, doc, getDoc, getDocs, getFirestore } = await import('firebase/firestore');
  const app = initializeApp({ apiKey: 'AIzaSyCxf4OiRXbGF14io7ekyYrgZiY-LvrMw70', authDomain: 'padel-6ce30.firebaseapp.com', projectId: 'padel-6ce30', appId: '1:26721978873:web:c6c478ee2872b1387cd528' });
  const db = getFirestore(app);
  await signInWithEmailAndPassword(getAuth(app), email, pass);
  const group = (await getDoc(doc(db, 'groups', CODE))).data();
  const read = async (kind) => (await getDocs(collection(db, 'groups', CODE, kind))).docs.map((d) => ({ id: d.id, ...d.data() }));
  const item = (d) => {
    if (typeof d.json !== 'string') throw new Error(`document ${d.id} is not in the layout this tool reads`);
    const x = JSON.parse(d.json);
    x.by = d.by;
    if (d.uid) x.uid = d.uid;
    delete x.photo; delete x.stats; delete x.points;
    return x;
  };
  const data = {
    group: { name: group.name, ownerUid: group.ownerUid, settings: group.settings, admins: (group.admins ?? []).map((e) => String(e).trim().toLowerCase()) },
    players: (await read('players')).map(item), matches: (await read('matches')).map(item), tournaments: (await read('tournaments')).map(item),
    photos: Object.fromEntries((await read('photos')).map((p) => [p.id, p.data])),
  };
  writeFileSync(out, JSON.stringify(data));
  console.log(`read from Firebase: ${data.players.length} players, ${Object.keys(data.photos).length} photos, ${data.matches.length} matches (${data.matches.filter((m) => m.score).length} with a result), ${data.tournaments.length} tournaments, ${data.group.admins.length} extra admin(s)`);
  process.exit(0);
}

if (job === 'sql') {
  const [file, usersFile, out] = args;
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const users = JSON.parse(readFileSync(usersFile, 'utf8')).users ?? [];
  const q = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
  const now = new Date().toISOString();
  const lines = [
    `INSERT INTO ladder (id, name, owner_user_id, version, min_build, updated_at) VALUES (1, ${q(data.group.name)}, ${q(data.group.ownerUid)}, 1, 16, ${q(now)});`,
    ...data.group.admins.map((e) => `INSERT OR IGNORE INTO admins (email, added_at) VALUES (${q(e)}, ${q(now)});`),
    ...users.filter((u) => u.email && !u.email.endsWith('@example.com')).map((u) => `INSERT OR IGNORE INTO users (id, email, password_hash, from_firebase, created_at) VALUES (${q(u.localId)}, ${q(u.email.toLowerCase())}, NULL, 1, ${q(new Date(Number(u.createdAt) || Date.now()).toISOString())});`),
  ];
  writeFileSync(out, lines.join('\n') + '\n');
  console.log(`SQL written: the ladder, ${data.group.admins.length} extra admin(s), ${users.filter((u) => u.email && !u.email.endsWith('@example.com')).length} login accounts`);
  process.exit(0);
}

if (job === 'import') {
  const [server, email, pass, file, lib] = args;
  const engine = createRequire(import.meta.url)(`${lib}/engine/index.js`);
  const data = JSON.parse(readFileSync(file, 'utf8'));
  let token = null;
  const call = async (method, path, body) => {
    const r = await fetch(server + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const answer = await r.json();
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${answer.error}`);
    return answer;
  };
  token = (await call('POST', '/api/login', { email, password: pass })).token;
  let state = await call('GET', '/api/state');
  if (!state.admin) throw new Error('this account is not an admin on the new server');
  if (state.players.length || state.matches.length || state.tournaments.length) throw new Error('the new ladder is not empty: nothing was imported');
  state = await call('POST', '/api/changes', { settings: { ...engine.emptyData().settings, ...data.group.settings } });
  state = await call('POST', '/api/changes', { players: { set: data.players } });
  state = await call('POST', '/api/changes', { tournaments: { set: data.tournaments }, matches: { set: data.matches } });
  for (const [id, photo] of Object.entries(data.photos)) {
    if (data.players.some((p) => p.id === id)) await call('PUT', `/api/photo/${encodeURIComponent(id)}`, { data: photo });
    else console.log('photo without a player left out:', id);
  }
  // Check: what the server now holds is what Firebase held, and its ratings are those of a full replay.
  state = await call('GET', '/api/state');
  const photos = (await call('GET', '/api/photos')).photos;
  const clean = (list) => sorted(list.map((x) => { const { stats, points, ...rest } = x; for (const k of ['withdrawn', 'joined']) if (Array.isArray(rest[k]) && !rest[k].length) delete rest[k]; return rest; }).sort((x, y) => (x.id < y.id ? -1 : 1)));
  const problems = [];
  for (const kind of ['players', 'matches', 'tournaments']) if (clean(state[kind]) !== clean(data[kind])) problems.push(`${kind} differ`);
  if (sorted(photos) !== sorted(Object.fromEntries(Object.entries(data.photos).filter(([id]) => data.players.some((p) => p.id === id))))) problems.push('photos differ');
  const replay = engine.withStats({ players: data.players, matches: data.matches, settings: state.settings });
  for (const p of state.players) if (sorted(p.stats) !== sorted(replay.players.find((x) => x.id === p.id).stats)) problems.push(`rating of ${p.name} differs`);
  for (const m of state.matches) if (sorted(m.points ?? null) !== sorted(replay.matches.find((x) => x.id === m.id).points ?? null)) problems.push(`points of match ${m.id} differ`);
  console.log(`on the new server: ${state.players.length} players, ${Object.keys(photos).length} photos, ${state.matches.length} matches (${state.matches.filter((m) => m.score).length} with a result), ${state.tournaments.length} tournaments`);
  console.log('ladder:', [...state.players].sort((x, y) => y.stats.rating - x.stats.rating).map((p) => `${p.name} ${p.stats.rating}`).join(', '));
  console.log(problems.length ? `PROBLEMS: ${problems.join('; ')}` : 'checked: everything on the new server equals what Firebase held, and the ratings equal a full replay.');
  process.exit(problems.length ? 1 : 0);
}
console.log('usage: see the top of this file');
