import type { Match, Player, Settings, Tournament } from '../../src/engine/types';
import { iso, load, saveStatements, withOutcome, type Snapshot } from './data';

/**
 * Padel Elregala server: the web app's files, and the API the web app and the Android app talk to.
 * The database is the single place where the ladders live; ratings and points are worked out here.
 * Anyone can create a ladder with a code they write; whoever has the code can join it. Each ladder has its own admins.
 */
type Env = { DB: D1Database; ASSETS: { fetch: (request: Request) => Promise<Response> }; FIREBASE_KEY?: string };
type User = { id: string; email: string };

class Problem extends Error {
  constructor(public status: number, message: string, public extra: Record<string, unknown> = {}) { super(message); }
}
const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

// ---------- passwords and sessions ----------
const ITERATIONS = 100000;
const hex = (bytes: ArrayBuffer | Uint8Array): string => [...new Uint8Array(bytes as ArrayBuffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (text: string): Uint8Array => new Uint8Array((text.match(/../g) ?? []).map((h) => parseInt(h, 16)));
const random = (bytes: number): string => hex(crypto.getRandomValues(new Uint8Array(bytes)));
async function derive(password: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, key, 256));
}
async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2-sha256$${ITERATIONS}$${hex(salt)}$${await derive(password, salt, ITERATIONS)}`;
}
async function passwordMatches(password: string, stored: string): Promise<boolean> {
  const [, rounds, salt, hash] = stored.split('$');
  const got = await derive(password, unhex(salt), Number(rounds));
  let diff = got.length ^ hash.length;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ hash.charCodeAt(i % hash.length);
  return diff === 0;
}
const sha = async (text: string): Promise<string> => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
const cleanEmail = (v: unknown): string => String(v ?? '').trim().toLowerCase();
const checkEmail = (email: string) => { if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Problem(400, 'That does not look like an email address.'); };
const checkPassword = (password: unknown): string => {
  if (typeof password !== 'string' || password.length < 6) throw new Problem(400, 'The password needs at least 6 characters.');
  if (password.length > 200) throw new Problem(400, 'That password is too long.');
  return password;
};

async function openSession(env: Env, user: User): Promise<Response> {
  const token = random(32);
  const now = iso(Date.now());
  await env.DB.batch([
    env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, last_used_at) VALUES (?, ?, ?, ?)').bind(await sha(token), user.id, now, now),
    env.DB.prepare('UPDATE users SET last_login_at = ?, failed_logins = 0, locked_until = NULL WHERE id = ?').bind(now, user.id),
  ]);
  return json({ token, account: { uid: user.id, email: user.email } });
}
async function whoIs(env: Env, request: Request): Promise<User & { tokenHash: string }> {
  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) throw new Problem(401, 'Log in first.');
  const tokenHash = await sha(token);
  const row = await env.DB.prepare('SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?').bind(tokenHash).first<User>();
  if (!row) throw new Problem(401, 'Log in again.');
  return { ...row, tokenHash };
}

/** Accounts made before the move to this database are checked once against the old system, then kept here. */
async function oldSystemLogin(env: Env, email: string, password: string): Promise<string | null> {
  if (!env.FIREBASE_KEY) return null;
  try {
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${env.FIREBASE_KEY}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: false }),
    });
    if (!r.ok) return null;
    const body = (await r.json()) as { localId?: string };
    return body.localId ?? null;
  } catch {
    return null;
  }
}

type UserRow = { id: string; email: string; password_hash: string | null; from_firebase: number; failed_logins: number; locked_until: string | null; created_by: string | null };
const userByEmail = (env: Env, email: string) => env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first<UserRow>();

async function register(env: Env, body: Record<string, unknown>): Promise<Response> {
  const email = cleanEmail(body.email);
  checkEmail(email);
  const password = checkPassword(body.password);
  const existing = await userByEmail(env, email);
  if (existing) {
    // Creating an account again with the right password simply logs in.
    try { return await logIn(env, body); } catch { throw new Problem(409, 'There is already an account with this email. Log in instead, or reset the password.'); }
  }
  // An account from the old system that is not listed here yet.
  const oldId = await oldSystemLogin(env, email, password);
  const user = { id: oldId ?? random(14), email };
  await env.DB.prepare('INSERT INTO users (id, email, password_hash, from_firebase, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(user.id, email, await hashPassword(password), oldId ? 1 : 0, iso(Date.now())).run();
  return openSession(env, user);
}

async function logIn(env: Env, body: Record<string, unknown>): Promise<Response> {
  const email = cleanEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  const wrong = new Problem(401, 'The email or the password is not right.');
  if (!email || !password) throw wrong;
  const row = await userByEmail(env, email);
  if (row?.locked_until && Date.parse(row.locked_until) > Date.now()) throw new Problem(429, 'Too many tries. Wait a few minutes and try again.');
  if (row?.password_hash && (await passwordMatches(password, row.password_hash))) return openSession(env, row);
  // No password here yet, or it was changed with a reset email of the old system.
  if (!row || row.from_firebase) {
    const oldId = await oldSystemLogin(env, email, password);
    if (oldId) {
      const hash = await hashPassword(password);
      if (row) await env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(hash, row.id).run();
      else await env.DB.prepare('INSERT INTO users (id, email, password_hash, from_firebase, created_at) VALUES (?, ?, ?, 1, ?)').bind(oldId, email, hash, iso(Date.now())).run();
      return openSession(env, { id: row?.id ?? oldId, email });
    }
  }
  if (row) {
    const fails = row.failed_logins + 1;
    await env.DB.prepare('UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?')
      .bind(fails >= 10 ? 0 : fails, fails >= 10 ? iso(Date.now() + 10 * 60000) : null, row.id).run();
  }
  throw wrong;
}

async function reset(env: Env, body: Record<string, unknown>): Promise<Response> {
  const email = cleanEmail(body.email);
  checkEmail(email);
  const row = await userByEmail(env, email);
  if (row?.from_firebase && env.FIREBASE_KEY) {
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${env.FIREBASE_KEY}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requestType: 'PASSWORD_RESET', email }),
    });
    if (r.ok) return json({ sent: true });
  }
  throw new Problem(400, 'A reset email can\'t be sent for this account. Ask an admin: they can set a new password for you.');
}

// ---------- who may change what ----------
const isAdmin = (s: Snapshot, user: User): boolean => user.id === s.ownerUid || s.admins.includes(user.id);

type Changes = {
  players?: { set?: Player[]; del?: string[] };
  matches?: { set?: Match[]; del?: string[] };
  tournaments?: { set?: Tournament[]; del?: string[] };
  settings?: Settings;
};
const NOT_YOURS = 'You are not allowed to change that. Only the person who created it, or an admin, can.';
const text = (v: unknown, max = 80): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const bare = <T extends { stats?: unknown; points?: unknown; by?: unknown }>(x: T): string => {
  const { stats: _s, points: _p, by: _b, ...rest } = x;
  return JSON.stringify(rest);
};

function apply(s: Snapshot, c: Changes, user: User): Snapshot {
  const admin = isAdmin(s, user);
  const deny = (message = NOT_YOURS): never => { throw new Problem(403, message); };
  const bad = (message: string): never => { throw new Problem(400, message); };
  const players = new Map(s.players.map((p) => [p.id, p]));
  const matches = new Map(s.matches.map((m) => [m.id, m]));
  const tournaments = new Map(s.tournaments.map((t) => [t.id, t]));

  for (const p of c.players?.set ?? []) {
    if (!text(p?.id) || !text(p.name) || ![1, 2, 3].includes(p.start) || !['Left', 'Right', 'Both'].includes(p.side)) bad('A player is not filled in properly.');
    const was = players.get(p.id);
    const next: Player = { id: p.id, name: p.name.trim().replace(/\s+/g, ' '), start: p.start, side: p.side, away: p.away === true };
    if (text(p.uid)) next.uid = p.uid;
    if (!was) {
      if (admin) next.by = text(p.by) ? p.by : user.id;
      else {
        // Everyone creates exactly one profile: their own.
        if (p.uid !== user.id) deny('Only an admin can add other players.');
        next.by = user.id;
      }
    } else {
      next.by = was.by;
      if (!admin) {
        const claim = !was.uid && p.uid === user.id && bare({ ...was, uid: user.id }) === bare(next);
        const own = (was.by === user.id || was.uid === user.id) && (was.uid ?? null) === (next.uid ?? null);
        if (!claim && !own) deny();
        if (next.start !== was.start) deny('Only an admin can change a player\'s level (Silver, Gold, Platinum).');
      }
    }
    for (const other of players.values()) {
      if (other.id === next.id) continue;
      if (other.name.toLowerCase() === next.name.toLowerCase()) bad(`There is already a player called ${next.name}.`);
      if (next.uid && other.uid === next.uid) bad('This account already has a profile on the ladder.');
    }
    players.set(next.id, next);
  }

  // Tournaments before matches: a match belongs to whoever created its tournament.
  for (const t of c.tournaments?.set ?? []) {
    if (!text(t?.id) || typeof t.name !== 'string' || !Array.isArray(t.rounds) || !Array.isArray(t.playerIds)) bad('A tournament is not filled in properly.');
    const was = tournaments.get(t.id);
    if (was && !admin && was.by !== user.id) deny();
    tournaments.set(t.id, { ...t, by: was ? was.by : admin && text(t.by) ? t.by : user.id });
  }
  for (const id of c.tournaments?.del ?? []) {
    const was = tournaments.get(id);
    if (!was) continue;
    if (!admin && was.by !== user.id) deny();
    tournaments.delete(id);
    for (const m of [...matches.values()]) if (m.tournamentId === id) matches.delete(m.id);
  }

  const ownerOf = (m: Match): string | undefined => (m.tournamentId ? tournaments.get(m.tournamentId)?.by ?? s.tournaments.find((t) => t.id === m.tournamentId)?.by ?? m.by : m.by);
  for (const m of c.matches?.set ?? []) {
    if (!text(m?.id) || !Array.isArray(m.a) || !Array.isArray(m.b) || typeof m.history !== 'string' || !text(m.format, 8)) bad('A match is not filled in properly.');
    if (m.a.length < 1 || m.a.length > 2 || m.b.length !== m.a.length) bad('A match has one or two players on each side.');
    const was = matches.get(m.id);
    const { points: _p, ...rest } = m;
    const next: Match = { ...rest, by: was ? was.by : m.tournamentId ? tournaments.get(m.tournamentId)?.by ?? user.id : admin && text(m.by) ? m.by : user.id };
    if (m.tournamentId && !tournaments.has(m.tournamentId)) continue; // its tournament was deleted meanwhile
    if (!admin && ownerOf(was ?? next) !== user.id) deny();
    matches.set(next.id, next);
  }
  for (const id of c.matches?.del ?? []) {
    const was = matches.get(id);
    if (!was) continue;
    if (!admin && ownerOf(was) !== user.id) deny();
    matches.delete(id);
  }

  for (const id of c.players?.del ?? []) {
    const was = players.get(id);
    if (!was) continue;
    if (!admin && was.by !== user.id) deny();
    const used = [...matches.values()].some((m) => m.a.includes(id) || m.b.includes(id)) || [...tournaments.values()].some((t) => t.playerIds.includes(id));
    if (used) bad('This player has matches, so they can\'t be deleted. Set them to Away instead.');
    players.delete(id);
  }

  // Every seat must be a player who exists.
  for (const m of matches.values())
    for (const id of [...m.a, ...m.b]) if (id && !players.has(id)) bad('A match has a player who is no longer on the ladder.');
  for (const t of tournaments.values())
    for (const id of t.playerIds) if (!players.has(id)) bad('A tournament has a player who is no longer on the ladder.');

  let settings = s.settings;
  if (c.settings) {
    if (!admin) deny('Only an admin can change the ranking rules.');
    const x = c.settings;
    const n = (v: unknown, fallback: number) => (typeof v === 'number' && v >= 5 && v <= 200 ? Math.round(v) : fallback);
    const old = { g3: 30, g5: 40, g7: 50, g9: 60, ...(s.settings.maxPoints ?? {}) };
    settings = {
      cushion: [0, 20, 40].includes(x.cushion) ? x.cushion : s.settings.cushion,
      singlesCount: x.singlesCount !== false, goldenPoint: x.goldenPoint !== false,
      maxPoints: { g3: n(x.maxPoints?.g3, old.g3), g5: n(x.maxPoints?.g5, old.g5), g7: n(x.maxPoints?.g7, old.g7), g9: n(x.maxPoints?.g9, old.g9) },
      scoreCounts: x.scoreCounts === true, partnerSplit: x.partnerSplit !== false,
    };
  }
  return {
    ...s, settings,
    players: [...players.values()].sort((x, y) => x.name.localeCompare(y.name)),
    matches: [...matches.values()].sort((x, y) => x.at - y.at),
    tournaments: [...tournaments.values()].sort((x, y) => x.at - y.at),
  };
}

/** What the apps get. */
const publicState = (s: Snapshot, user: User) => ({
  id: s.id, code: s.code, approval: s.approval, pending: isAdmin(s, user) ? s.pending : 0, owner: user.id === s.ownerUid,
  admins: [...new Set([s.ownerUid, ...s.admins])],
  version: s.version, name: s.name, ownerUid: s.ownerUid, minBuild: s.minBuild, latestBuild: s.latestBuild, appUrl: s.appUrl, admin: isAdmin(s, user), photoStamp: s.photoStamp,
  settings: s.settings, players: s.players, matches: s.matches, tournaments: s.tournaments,
});
const NOT_IN = 'You are not in this ladder.';
async function current(env: Env, ladderId: string): Promise<Snapshot> {
  const s = await load(env.DB, ladderId);
  if (!s) throw new Problem(403, NOT_IN, { notMember: true });
  return s;
}
/** Is this account in this ladder? Also gives the ladder's version, so "anything new?" costs one read. */
async function membership(env: Env, user: User, ladderId: string): Promise<{ role: string; version: number; owner: boolean }> {
  const row = await env.DB.prepare(
    'SELECT m.role, m.status, l.version, l.owner_user_id FROM members m JOIN ladders l ON l.id = m.ladder_id WHERE m.ladder_id = ? AND m.user_id = ?',
  ).bind(ladderId, user.id).first<{ role: string; status: string; version: number; owner_user_id: string }>();
  if (!row || row.status !== 'active') throw new Problem(403, row ? 'An admin of this ladder has not let you in yet.' : NOT_IN, { notMember: true });
  const owner = row.owner_user_id === user.id;
  return { role: owner ? 'admin' : row.role, version: row.version, owner };
}
const bump = (env: Env, ladderId: string) => env.DB.prepare('UPDATE ladders SET version = version + 1, updated_at = ? WHERE id = ?').bind(iso(Date.now()), ladderId);

/** Ids a phone sends as new must not belong to another ladder. */
async function checkNewIds(env: Env, before: Snapshot, after: Snapshot): Promise<void> {
  const checks: D1PreparedStatement[] = [];
  for (const table of ['players', 'matches', 'tournaments'] as const) {
    const had = new Set(before[table].map((x) => x.id));
    const fresh = after[table].map((x) => x.id).filter((id) => !had.has(id));
    if (fresh.length) checks.push(env.DB.prepare(`SELECT count(*) AS n FROM ${table} WHERE id IN (SELECT value FROM json_each(?1)) AND ladder_id != ?2`).bind(JSON.stringify(fresh), after.id));
  }
  if (!checks.length) return;
  const found = await env.DB.batch<{ n: number }>(checks);
  if (found.some((r) => (r.results[0]?.n ?? 0) > 0)) throw new Problem(400, 'Something could not be saved. Close the app, open it again and try once more.');
}

/** Save `next`, with ratings and points worked out again from the results. Returns null when someone else saved first. */
async function save(env: Env, before: Snapshot, next: Snapshot): Promise<Snapshot | null> {
  const after = withOutcome(next);
  const statements = saveStatements(env.DB, before, after, Date.now());
  if (!statements.length) return before;
  await checkNewIds(env, before, after);
  try {
    await env.DB.batch(statements);
  } catch (error) {
    if (/NOT NULL constraint failed: ladders.version/i.test(String(error))) return null;
    throw error;
  }
  return { ...after, version: before.version + 1 };
}

/**
 * Profiles are tied to people by email in the players table. A free profile that carries an account's email
 * becomes that account's profile, and the account joins that ladder.
 */
async function linkByEmail(env: Env, user: User): Promise<void> {
  try {
    await env.DB.prepare('UPDATE players SET email = ?1 WHERE user_id = ?2 AND email IS NULL').bind(user.email, user.id).run();
    const free = await env.DB.prepare(
      `SELECT id, ladder_id FROM players p WHERE user_id IS NULL AND email IS NOT NULL AND lower(trim(email)) = ?1
       AND NOT EXISTS (SELECT 1 FROM players o WHERE o.ladder_id = p.ladder_id AND o.user_id = ?2)`,
    ).bind(user.email, user.id).all<{ id: string; ladder_id: string }>();
    const done = new Set<string>();
    for (const row of free.results) {
      if (done.has(row.ladder_id)) continue;
      done.add(row.ladder_id);
      await env.DB.batch([
        env.DB.prepare('UPDATE players SET user_id = ?1 WHERE id = ?2 AND user_id IS NULL').bind(user.id, row.id),
        env.DB.prepare("INSERT INTO members (ladder_id, user_id, role, status, joined_at) VALUES (?1, ?2, 'member', 'active', ?3) ON CONFLICT(ladder_id, user_id) DO UPDATE SET status = 'active'").bind(row.ladder_id, user.id, iso(Date.now())),
        bump(env, row.ladder_id),
      ]);
    }
  } catch (error) {
    console.error('link by email', error);
  }
}

const cleanName = (v: unknown): string => String(v ?? '').trim().replace(/\s+/g, ' ');
const cleanCode = (v: unknown): string => String(v ?? '').trim().toLowerCase();
function checkLadderName(name: string): void {
  if (name.length < 2 || name.length > 40) throw new Problem(400, 'Give the ladder a name of 2 to 40 characters.');
}
function checkCode(code: string): void {
  if (!/^[a-z0-9][a-z0-9_-]{2,19}$/.test(code)) throw new Problem(400, 'The code needs 3 to 20 characters: letters, numbers, - or _, without spaces.');
}
const TAKEN = 'This code is already used by another ladder. Choose a different one.';
type Mine = { id: string; code: string; name: string; role: string; status: string; owner: boolean; players: number };
async function myLadders(env: Env, user: User): Promise<Mine[]> {
  const rows = await env.DB.prepare(
    `SELECT l.id, l.code, l.name, l.owner_user_id, m.role, m.status, (SELECT count(*) FROM players p WHERE p.ladder_id = l.id) AS players
     FROM members m JOIN ladders l ON l.id = m.ladder_id WHERE m.user_id = ? ORDER BY m.joined_at, l.name`,
  ).bind(user.id).all<{ id: string; code: string; name: string; owner_user_id: string; role: string; status: string; players: number }>();
  return rows.results.map((r) => ({
    id: r.id, code: r.status === 'active' ? r.code : '', name: r.name, role: r.owner_user_id === user.id ? 'admin' : r.role, status: r.status, owner: r.owner_user_id === user.id, players: r.players,
  }));
}

/** Everything about one ladder. The account must be in it. */
async function ladderApi(request: Request, env: Env, user: User & { tokenHash: string }, ladderId: string, rest: string, body: () => Promise<Record<string, unknown>>): Promise<Response> {
  const method = request.method;
  const me = await membership(env, user, ladderId);
  const adminOnly = (message: string) => { if (me.role !== 'admin') throw new Problem(403, message); };

  if (method === 'GET' && rest === 'state') {
    const have = Number(new URL(request.url).searchParams.get('v') ?? 0);
    if (have && me.version === have) return json({ same: true, version: have });
    return json(publicState(await current(env, ladderId), user));
  }

  if (method === 'POST' && rest === 'changes') {
    const changes = (await body()) as Changes;
    for (let attempt = 0; attempt < 3; attempt++) {
      const before = await current(env, ladderId);
      const saved = await save(env, before, apply(before, changes, user));
      if (!saved) continue;
      // A profile that just became mine gets the face photo I have in another ladder.
      const mine = saved.players.find((p) => p.uid === user.id);
      if (mine && !before.players.some((p) => p.uid === user.id)) {
        const copied = await env.DB.prepare(
          `INSERT OR IGNORE INTO photos (player_id, data, updated_by, updated_at)
           SELECT ?1, x.data, ?2, ?3 FROM photos x JOIN players p ON p.id = x.player_id WHERE p.user_id = ?2 AND p.id != ?1 ORDER BY x.updated_at DESC LIMIT 1`,
        ).bind(mine.id, user.id, iso(Date.now())).run();
        if (copied.meta.changes) await bump(env, ladderId).run();
      }
      return json(publicState(saved, user));
    }
    throw new Problem(409, 'Someone else was saving at the same moment. Try again.');
  }

  if (method === 'GET' && rest === 'photos') {
    const rows = await env.DB.prepare('SELECT x.player_id, x.data FROM photos x JOIN players p ON p.id = x.player_id WHERE p.ladder_id = ?').bind(ladderId).all<{ player_id: string; data: string }>();
    return json({ photos: Object.fromEntries(rows.results.map((r) => [r.player_id, r.data])) });
  }
  if (method === 'PUT' && rest.startsWith('photo/')) {
    const id = decodeURIComponent(rest.slice('photo/'.length));
    adminOnly('Only an admin can change face photos.');
    const found = await env.DB.prepare('SELECT id FROM players WHERE id = ? AND ladder_id = ?').bind(id, ladderId).first();
    if (!found) throw new Problem(404, 'This player is no longer on the ladder.');
    const data = (await body()).data;
    const now = iso(Date.now());
    if (data === null) await env.DB.batch([env.DB.prepare('DELETE FROM photos WHERE player_id = ?').bind(id), bump(env, ladderId)]);
    else {
      if (typeof data !== 'string' || !data.startsWith('data:image/') || data.length > 200000) throw new Problem(400, 'The photo is too big or not a picture.');
      await env.DB.batch([
        env.DB.prepare('INSERT INTO photos (player_id, data, updated_by, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(player_id) DO UPDATE SET data = excluded.data, updated_by = excluded.updated_by, updated_at = excluded.updated_at')
          .bind(id, data, user.id, now),
        bump(env, ladderId),
      ]);
    }
    return json({ ok: true });
  }

  // Admin: an account for someone else, who is then in this ladder. Or a new password for someone who forgot theirs.
  if (method === 'POST' && rest === 'account') {
    adminOnly('Only an admin can make accounts for other people.');
    const b = await body();
    const email = cleanEmail(b.email);
    checkEmail(email);
    const hash = await hashPassword(checkPassword(b.password));
    const now = iso(Date.now());
    const join = (uid: string) => env.DB.prepare("INSERT INTO members (ladder_id, user_id, role, status, joined_at) VALUES (?, ?, 'member', 'active', ?) ON CONFLICT(ladder_id, user_id) DO UPDATE SET status = 'active'").bind(ladderId, uid, now);
    const row = await userByEmail(env, email);
    if (row) {
      const [app, ladder, theirs] = await env.DB.batch<Record<string, string>>([
        env.DB.prepare('SELECT owner_user_id FROM app WHERE id = 1'),
        env.DB.prepare('SELECT owner_user_id FROM ladders WHERE id = ?').bind(ladderId),
        env.DB.prepare("SELECT ladder_id FROM members WHERE user_id = ?1 AND status = 'active' UNION SELECT id FROM ladders WHERE owner_user_id = ?1").bind(row.id),
      ]);
      const runsTheApp = app.results[0]?.owner_user_id === user.id;
      if (row.id === ladder.results[0]?.owner_user_id && row.id !== user.id) throw new Problem(403, 'Only the person who created the ladder changes that password.');
      // Someone who is also in another ladder keeps their password: an admin here must not be able to get into their account.
      const ladders = theirs.results.map((r) => r.ladder_id);
      if (!runsTheApp && row.id !== user.id) {
        if (!ladders.includes(ladderId)) throw new Problem(409, 'This email already has an account. Give them the ladder code: they join with it themselves.');
        if (ladders.some((id) => id !== ladderId)) throw new Problem(403, 'This person is also in another ladder, so you can\'t set their password.');
      }
      await env.DB.batch([
        env.DB.prepare('UPDATE users SET password_hash = ?, from_firebase = 0, failed_logins = 0, locked_until = NULL WHERE id = ?').bind(hash, row.id),
        env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(row.id, user.tokenHash),
        join(row.id),
      ]);
      return json({ uid: row.id, existed: true });
    }
    const id = random(14);
    await env.DB.batch([
      env.DB.prepare('INSERT INTO users (id, email, password_hash, from_firebase, created_at, created_by) VALUES (?, ?, ?, 0, ?, ?)').bind(id, email, hash, now, user.id),
      join(id),
    ]);
    return json({ uid: id, existed: false });
  }

  // Admin: who is in the ladder, and who is waiting to be let in.
  if (method === 'GET' && rest === 'people') {
    adminOnly('Only an admin sees this list.');
    const rows = await env.DB.prepare(
      `SELECT m.user_id AS uid, u.email, m.role, m.status, p.name AS player, l.owner_user_id AS owner
       FROM members m JOIN users u ON u.id = m.user_id JOIN ladders l ON l.id = m.ladder_id
       LEFT JOIN players p ON p.ladder_id = m.ladder_id AND p.user_id = m.user_id
       WHERE m.ladder_id = ? ORDER BY m.status DESC, lower(coalesce(p.name, u.email))`,
    ).bind(ladderId).all<{ uid: string; email: string; role: string; status: string; player: string | null; owner: string }>();
    return json({ people: rows.results.map((r) => ({ uid: r.uid, email: r.email, role: r.uid === r.owner ? 'admin' : r.role, status: r.status, player: r.player, owner: r.uid === r.owner })) });
  }
  if (method === 'POST' && rest === 'people') {
    adminOnly('Only an admin can do this.');
    const b = await body();
    const uid = String(b.uid ?? '');
    const target = await env.DB.prepare('SELECT m.role, m.status, l.owner_user_id AS owner FROM members m JOIN ladders l ON l.id = m.ladder_id WHERE m.ladder_id = ? AND m.user_id = ?')
      .bind(ladderId, uid).first<{ role: string; status: string; owner: string }>();
    if (!target) throw new Problem(404, 'This person is no longer in the list.');
    const where = 'WHERE ladder_id = ?1 AND user_id = ?2';
    let change: D1PreparedStatement;
    if (b.action === 'approve') change = env.DB.prepare(`UPDATE members SET status = 'active' ${where}`);
    else {
      if (uid === target.owner) throw new Problem(403, 'The person who created the ladder always stays its admin.');
      if (uid === user.id) throw new Problem(400, 'You can\'t do this to yourself.');
      // Among admins, only the one who created the ladder removes or changes another admin.
      if (target.role === 'admin' && !me.owner) throw new Problem(403, 'Only the person who created the ladder can change or remove another admin.');
      if (b.action === 'remove') change = env.DB.prepare(`DELETE FROM members ${where}`);
      else if (b.action === 'admin' || b.action === 'member') {
        if (target.status !== 'active') throw new Problem(400, 'Let this person in first.');
        change = env.DB.prepare(`UPDATE members SET role = '${b.action}' ${where}`);
      } else throw new Problem(400, 'The request could not be read.');
    }
    await env.DB.batch([change.bind(ladderId, uid), bump(env, ladderId)]);
    return json({ ok: true });
  }

  // Admin: the ladder's name, its code, and whether new people wait to be let in.
  if (method === 'POST' && rest === 'ladder') {
    adminOnly('Only an admin can change the ladder.');
    const b = await body();
    const sets: string[] = [];
    const values: unknown[] = [];
    if (b.name !== undefined) { const name = cleanName(b.name); checkLadderName(name); sets.push('name = ?'); values.push(name); }
    if (b.code !== undefined) {
      const code = cleanCode(b.code);
      checkCode(code);
      if (await env.DB.prepare('SELECT id FROM ladders WHERE code = ? AND id != ?').bind(code, ladderId).first()) throw new Problem(409, TAKEN);
      sets.push('code = ?'); values.push(code);
    }
    if (b.approval !== undefined) { sets.push('approval = ?'); values.push(b.approval === true ? 1 : 0); }
    if (!sets.length) throw new Problem(400, 'Nothing to change.');
    try {
      await env.DB.prepare(`UPDATE ladders SET ${sets.join(', ')}, version = version + 1, updated_at = ? WHERE id = ?`).bind(...values, iso(Date.now()), ladderId).run();
    } catch (error) {
      if (/UNIQUE/i.test(String(error))) throw new Problem(409, TAKEN);
      throw error;
    }
    return json({ ok: true });
  }

  // Whoever created the ladder deletes it, with everything in it. They type its name to confirm.
  if (method === 'POST' && rest === 'delete') {
    if (!me.owner) throw new Problem(403, 'Only the person who created the ladder can delete it.');
    if (ladderId === 'main') throw new Problem(403, 'This ladder can\'t be deleted from the app.');
    const ladder = await env.DB.prepare('SELECT name FROM ladders WHERE id = ?').bind(ladderId).first<{ name: string }>();
    if (!ladder || cleanName((await body()).confirm).toLowerCase() !== ladder.name.toLowerCase()) throw new Problem(400, 'Type the name of the ladder exactly to delete it.');
    const inMatches = 'match_id IN (SELECT id FROM matches WHERE ladder_id = ?1)';
    const inTournaments = 'tournament_id IN (SELECT id FROM tournaments WHERE ladder_id = ?1)';
    await env.DB.batch([
      `DELETE FROM match_points WHERE ${inMatches}`, `DELETE FROM match_sets WHERE ${inMatches}`, 'DELETE FROM matches WHERE ladder_id = ?1',
      `DELETE FROM tournament_slots WHERE ${inTournaments}`, `DELETE FROM tournament_teams WHERE ${inTournaments}`, `DELETE FROM tournament_players WHERE ${inTournaments}`,
      'DELETE FROM tournaments WHERE ladder_id = ?1',
      'DELETE FROM photos WHERE player_id IN (SELECT id FROM players WHERE ladder_id = ?1)', 'DELETE FROM players WHERE ladder_id = ?1',
      'DELETE FROM members WHERE ladder_id = ?1', 'DELETE FROM ladders WHERE id = ?1',
    ].map((sql) => env.DB.prepare(sql).bind(ladderId)));
    return json({ ok: true });
  }

  if (method === 'POST' && rest === 'leave') {
    if (me.owner) throw new Problem(400, 'You created this ladder, so you can\'t leave it.');
    await env.DB.batch([env.DB.prepare('DELETE FROM members WHERE ladder_id = ? AND user_id = ?').bind(ladderId, user.id), bump(env, ladderId)]);
    return json({ ok: true });
  }

  throw new Problem(404, 'Not found.');
}

async function api(request: Request, env: Env, path: string): Promise<Response> {
  const method = request.method;
  const body = async (): Promise<Record<string, unknown>> => {
    try { return (await request.json()) as Record<string, unknown>; } catch { throw new Problem(400, 'The request could not be read.'); }
  };
  if (path === '/api/health') return json({ ok: true });
  if (method === 'POST' && path === '/api/register') return register(env, await body());
  if (method === 'POST' && path === '/api/login') return logIn(env, await body());
  if (method === 'POST' && path === '/api/reset') return reset(env, await body());

  const user = await whoIs(env, request);
  if (method === 'POST' && path === '/api/logout') {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(user.tokenHash).run();
    return json({ ok: true });
  }
  if (method === 'GET' && path === '/api/me') return json({ account: { uid: user.id, email: user.email } });

  // Change my own login email. The current password is asked for, so a phone left unlocked is not enough.
  if (method === 'POST' && path === '/api/email') {
    const b = await body();
    const email = cleanEmail(b.email);
    checkEmail(email);
    const row = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first<UserRow>();
    if (!row?.password_hash || typeof b.password !== 'string' || !(await passwordMatches(b.password, row.password_hash))) throw new Problem(401, 'The password is not right.');
    if (email === row.email) throw new Problem(400, 'That is already your email.');
    if (await userByEmail(env, email)) throw new Problem(409, 'Another account already uses this email.');
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET email = ?, from_firebase = 0 WHERE id = ?').bind(email, user.id),
      env.DB.prepare('UPDATE players SET email = ? WHERE user_id = ?').bind(email, user.id),
      // Other phones logged in with the old email have to log in again.
      env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(user.id, user.tokenHash),
    ]);
    return json({ account: { uid: user.id, email } });
  }

  // The ladders I am in, and what I called myself last time, to start a profile in a new ladder with.
  if (method === 'GET' && path === '/api/ladders') {
    await linkByEmail(env, user);
    const [ladders, profile, app] = await Promise.all([
      myLadders(env, user),
      env.DB.prepare('SELECT name, start_level, side FROM players WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1').bind(user.id).first<{ name: string; start_level: string; side: string }>(),
      env.DB.prepare('SELECT min_build, latest_build, app_download_url FROM app WHERE id = 1').first<{ min_build: number; latest_build: number; app_download_url: string | null }>(),
    ]);
    return json({
      ladders, profile: profile ? { name: profile.name, start: profile.start_level === 'Platinum' ? 3 : profile.start_level === 'Gold' ? 2 : 1, side: profile.side } : null,
      minBuild: app?.min_build ?? 0, latestBuild: app?.latest_build ?? 0, appUrl: app?.app_download_url ?? null,
    });
  }
  // A new ladder. Whoever creates it writes its code and is its admin.
  if (method === 'POST' && path === '/api/ladders') {
    const b = await body();
    const name = cleanName(b.name);
    const code = cleanCode(b.code);
    checkLadderName(name);
    checkCode(code);
    if (await env.DB.prepare('SELECT id FROM ladders WHERE code = ?').bind(code).first()) throw new Problem(409, TAKEN);
    const id = random(8);
    const now = iso(Date.now());
    try {
      await env.DB.batch([
        env.DB.prepare('INSERT INTO ladders (id, code, name, owner_user_id, approval, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, code, name, user.id, b.approval === true ? 1 : 0, now, now),
        env.DB.prepare("INSERT INTO members (ladder_id, user_id, role, status, joined_at) VALUES (?, ?, 'admin', 'active', ?)").bind(id, user.id, now),
      ]);
    } catch (error) {
      if (/UNIQUE/i.test(String(error))) throw new Problem(409, TAKEN);
      throw error;
    }
    return json({ ladder: { id, code, name, role: 'admin', status: 'active', owner: true, players: 0 } });
  }
  // Join a ladder with its code.
  if (method === 'POST' && path === '/api/join') {
    const code = cleanCode((await body()).code);
    const ladder = code ? await env.DB.prepare('SELECT id, approval FROM ladders WHERE code = ?').bind(code).first<{ id: string; approval: number }>() : null;
    if (!ladder) throw new Problem(404, 'There is no ladder with this code. Check the spelling.');
    const status = ladder.approval ? 'pending' : 'active';
    const added = await env.DB.prepare("INSERT OR IGNORE INTO members (ladder_id, user_id, role, status, joined_at) VALUES (?, ?, 'member', ?, ?)").bind(ladder.id, user.id, status, iso(Date.now())).run();
    if (added.meta.changes) await bump(env, ladder.id).run();
    const mine = (await myLadders(env, user)).find((l) => l.id === ladder.id);
    return json({ ladder: mine });
  }

  const inLadder = /^\/api\/l\/([A-Za-z0-9_-]{1,40})\/(.+)$/.exec(path);
  if (inLadder) return ladderApi(request, env, user, inLadder[1], inLadder[2], body);

  // Apps from before there were many ladders (build 23 and older): they see the first ladder and are told to update.
  if (method === 'GET' && (path === '/api/state' || path === '/api/photos')) {
    const member = await env.DB.prepare("SELECT 1 FROM members WHERE ladder_id = 'main' AND user_id = ? AND status = 'active'").bind(user.id).first();
    if (member) return ladderApi(request, env, user, 'main', path.slice('/api/'.length), body);
    if (path === '/api/photos') return json({ photos: {} });
    const app = await env.DB.prepare('SELECT min_build, latest_build, app_download_url FROM app WHERE id = 1').first<{ min_build: number; latest_build: number; app_download_url: string | null }>();
    return json({
      version: 1, name: 'Padel Elregala', ownerUid: '', minBuild: app?.min_build ?? 0, latestBuild: app?.latest_build ?? 0, appUrl: app?.app_download_url ?? null, admin: false, photoStamp: '',
      settings: { cushion: 0, singlesCount: true, goldenPoint: true }, players: [], matches: [], tournaments: [],
    });
  }
  if (path === '/api/changes' || path === '/api/account' || path.startsWith('/api/photo/')) throw new Problem(426, 'This version is too old. Update the app, or close the page and open it again.');

  throw new Problem(404, 'Not found.');
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      return await api(request, env, pathname);
    } catch (error) {
      if (error instanceof Problem) return json({ ...error.extra, error: error.message }, error.status);
      console.error(error);
      return json({ error: 'Something went wrong on the server. Try again.' }, 500);
    }
  },
};
