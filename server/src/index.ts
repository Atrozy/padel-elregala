import type { Match, Player, Settings, Tournament } from '../../src/engine/types';
import { iso, load, saveStatements, withOutcome, type Snapshot } from './data';

/**
 * Padel Elregala server: the web app's files, and the API the web app and the Android app talk to.
 * The database is the single place where the ladder lives; ratings and points are worked out here.
 */
type Env = { DB: D1Database; ASSETS: { fetch: (request: Request) => Promise<Response> }; FIREBASE_KEY?: string };
type User = { id: string; email: string };

class Problem extends Error {
  constructor(public status: number, message: string) { super(message); }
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

type UserRow = { id: string; email: string; password_hash: string | null; from_firebase: number; failed_logins: number; locked_until: string | null };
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
const isAdmin = (s: Snapshot, user: User): boolean => user.id === s.ownerUid || s.admins.includes(user.email);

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
        if (p.id !== user.id || p.uid !== user.id) deny('Only an admin can add other players.');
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
  version: s.version, name: s.name, ownerUid: s.ownerUid, minBuild: s.minBuild, latestBuild: s.latestBuild, appUrl: s.appUrl, admin: isAdmin(s, user), photoStamp: s.photoStamp,
  settings: s.settings, players: s.players, matches: s.matches, tournaments: s.tournaments,
});
async function current(env: Env): Promise<Snapshot> {
  const s = await load(env.DB);
  if (!s) throw new Problem(503, 'The ladder is not set up yet.');
  return s;
}
/** Save `next`, with ratings and points worked out again from the results. Returns null when someone else saved first. */
async function save(env: Env, before: Snapshot, next: Snapshot): Promise<Snapshot | null> {
  const after = withOutcome(next);
  const statements = saveStatements(env.DB, before, after, Date.now());
  if (!statements.length) return before;
  try {
    await env.DB.batch(statements);
  } catch (error) {
    if (/NOT NULL constraint failed: ladder.version/i.test(String(error))) return null;
    throw error;
  }
  return { ...after, version: before.version + 1 };
}

/**
 * Profiles are tied to people by email in the players table. An account without a profile gets the free
 * profile that carries its email; a profile someone took in the app gets their email written next to it.
 */
async function linkByEmail(env: Env, user: User): Promise<void> {
  try {
    const mine = await env.DB.prepare('SELECT id, email FROM players WHERE user_id = ?').bind(user.id).first<{ id: string; email: string | null }>();
    if (mine) {
      if (!mine.email) await env.DB.prepare('UPDATE players SET email = ? WHERE id = ?').bind(user.email, mine.id).run();
      return;
    }
    const r = await env.DB.prepare(
      'UPDATE players SET user_id = ?1 WHERE id = (SELECT id FROM players WHERE user_id IS NULL AND email IS NOT NULL AND lower(trim(email)) = ?2 LIMIT 1)',
    ).bind(user.id, user.email).run();
    if (r.meta.changes) await env.DB.prepare('UPDATE ladder SET version = version + 1, updated_at = ? WHERE id = 1').bind(iso(Date.now())).run();
  } catch (error) {
    console.error('link by email', error);
  }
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
    const now = iso(Date.now());
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET email = ?, from_firebase = 0 WHERE id = ?').bind(email, user.id),
      env.DB.prepare('UPDATE players SET email = ? WHERE user_id = ?').bind(email, user.id),
      // An admin stays an admin under the new email.
      env.DB.prepare('UPDATE admins SET email = ? WHERE email = ?').bind(email, row.email),
      // Other phones logged in with the old email have to log in again.
      env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(user.id, user.tokenHash),
      env.DB.prepare('UPDATE ladder SET version = version + 1, updated_at = ? WHERE id = 1').bind(now),
    ]);
    return json({ account: { uid: user.id, email } });
  }

  if (method === 'GET' && path === '/api/state') {
    await linkByEmail(env, user);
    const have = Number(new URL(request.url).searchParams.get('v') ?? 0);
    if (have) {
      const row = await env.DB.prepare('SELECT version FROM ladder WHERE id = 1').first<{ version: number }>();
      if (row && row.version === have) return json({ same: true, version: have });
    }
    return json(publicState(await current(env), user));
  }

  if (method === 'POST' && path === '/api/changes') {
    const changes = (await body()) as Changes;
    for (let attempt = 0; attempt < 3; attempt++) {
      const before = await current(env);
      const saved = await save(env, before, apply(before, changes, user));
      if (saved) return json(publicState(saved, user));
    }
    throw new Problem(409, 'Someone else was saving at the same moment. Try again.');
  }

  if (method === 'GET' && path === '/api/photos') {
    const rows = await env.DB.prepare('SELECT player_id, data FROM photos').all<{ player_id: string; data: string }>();
    return json({ photos: Object.fromEntries(rows.results.map((r) => [r.player_id, r.data])) });
  }
  if (method === 'PUT' && path.startsWith('/api/photo/')) {
    const id = decodeURIComponent(path.slice('/api/photo/'.length));
    const s = await current(env);
    if (!isAdmin(s, user)) throw new Problem(403, 'Only an admin can change face photos.');
    if (!s.players.some((p) => p.id === id)) throw new Problem(404, 'This player is no longer on the ladder.');
    const data = (await body()).data;
    const now = iso(Date.now());
    const bump = env.DB.prepare('UPDATE ladder SET version = version + 1, updated_at = ? WHERE id = 1').bind(now);
    if (data === null) await env.DB.batch([env.DB.prepare('DELETE FROM photos WHERE player_id = ?').bind(id), bump]);
    else {
      if (typeof data !== 'string' || !data.startsWith('data:image/') || data.length > 200000) throw new Problem(400, 'The photo is too big or not a picture.');
      await env.DB.batch([
        env.DB.prepare('INSERT INTO photos (player_id, data, updated_by, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(player_id) DO UPDATE SET data = excluded.data, updated_by = excluded.updated_by, updated_at = excluded.updated_at')
          .bind(id, data, user.id, now),
        bump,
      ]);
    }
    return json({ ok: true });
  }

  // Admin: an account for someone else, or a new password for an account that exists.
  if (method === 'POST' && path === '/api/account') {
    const s = await current(env);
    if (!isAdmin(s, user)) throw new Problem(403, 'Only an admin can make accounts for other people.');
    const b = await body();
    const email = cleanEmail(b.email);
    checkEmail(email);
    const hash = await hashPassword(checkPassword(b.password));
    const row = await userByEmail(env, email);
    if (row) {
      if (row.id === s.ownerUid && user.id !== s.ownerUid) throw new Problem(403, 'Only the main admin changes that password.');
      await env.DB.batch([
        env.DB.prepare('UPDATE users SET password_hash = ?, from_firebase = 0, failed_logins = 0, locked_until = NULL WHERE id = ?').bind(hash, row.id),
        env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.id),
      ]);
      return json({ uid: row.id, existed: true });
    }
    const id = random(14);
    await env.DB.prepare('INSERT INTO users (id, email, password_hash, from_firebase, created_at) VALUES (?, ?, ?, 0, ?)').bind(id, email, hash, iso(Date.now())).run();
    return json({ uid: id, existed: false });
  }

  throw new Problem(404, 'Not found.');
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      return await api(request, env, pathname);
    } catch (error) {
      if (error instanceof Problem) return json({ error: error.message }, error.status);
      console.error(error);
      return json({ error: 'Something went wrong on the server. Try again.' }, 500);
    }
  },
};
