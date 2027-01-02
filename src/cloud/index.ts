import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';

import type { AppData, Match, Player, Settings, Tournament } from '@/engine';
import { API_URL, BUILD } from './config';

export { BUILD };

/**
 * The shared ladders. They live in a database on the Padel Elregala server; this file is how the app talks to it.
 * The server decides who may change what, and works out ratings and points from the results.
 */
export const cloudAvailable = (): boolean => true;

export type Account = { uid: string; email: string };
type Session = { token: string; account: Account };
const SESSION = 'padel-ladder/session';
const PHOTOS = 'padel-ladder/photo-cache';

let session: Session | null | undefined; // undefined: not read from the phone yet
async function readSession(): Promise<Session | null> {
  if (session !== undefined) return session;
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(SESSION)) ?? 'null') as Session | null;
    session = saved && saved.token && saved.account?.uid ? saved : null;
  } catch {
    session = null;
  }
  return session;
}
async function keepSession(next: Session | null): Promise<void> {
  session = next;
  if (next) await AsyncStorage.setItem(SESSION, JSON.stringify(next));
  else await AsyncStorage.removeItem(SESSION);
}

class ServerError extends Error {
  constructor(public status: number, message: string, public notMember = false) { super(message); }
}
async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const s = await readSession();
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 20000);
  let response: Response;
  try {
    response = await fetch(API_URL + path, {
      method, signal: stop.signal,
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(s ? { authorization: `Bearer ${s.token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ServerError(0, 'No internet. Check the connection and try again.');
  } finally {
    clearTimeout(timer);
  }
  let data: unknown = null;
  try { data = await response.json(); } catch { /* not JSON */ }
  if (!response.ok) {
    const d = data as { error?: string; notMember?: boolean } | null;
    throw new ServerError(response.status, d?.error ?? 'The server did not answer properly. Try again.', d?.notMember === true);
  }
  return data as T;
}

/** Who is logged in on this phone, if anyone. The login is kept between restarts. */
export async function currentAccount(): Promise<Account | null> {
  return (await readSession())?.account ?? null;
}
export async function register(email: string, password: string): Promise<Account> {
  const s = await call<Session>('POST', '/api/register', { email: email.trim(), password });
  await keepSession(s);
  return s.account;
}
export async function logIn(email: string, password: string): Promise<Account> {
  const s = await call<Session>('POST', '/api/login', { email: email.trim(), password });
  await keepSession(s);
  return s.account;
}
/** Sends an email with a link to choose a new password (accounts from before the move only). */
export async function sendReset(email: string): Promise<void> {
  await call('POST', '/api/reset', { email: email.trim() });
}
/** An admin makes an account for someone else in their ladder, or gives one of its accounts a new password. */
export async function makeAccount(ladderId: string, email: string, password: string): Promise<{ uid: string; existed: boolean }> {
  return call('POST', `${at(ladderId)}/account`, { email: email.trim(), password });
}

const at = (ladderId: string): string => `/api/l/${encodeURIComponent(ladderId)}`;
/** A ladder I am in. `status` is 'pending' while an admin has not let me in yet. */
export type LadderRef = { id: string; code: string; name: string; role: 'admin' | 'member'; status: 'active' | 'pending'; owner: boolean; players: number };
export type ProfileHint = { name: string; start: 1 | 2 | 3; side: 'Left' | 'Right' | 'Both' };
export type MyLadders = { ladders: LadderRef[]; profile: ProfileHint | null; minBuild: number; latestBuild: number; appUrl: string | null };
export const myLadders = (): Promise<MyLadders> => call('GET', '/api/ladders');
export async function createLadder(name: string, code: string, approval: boolean): Promise<LadderRef> {
  return (await call<{ ladder: LadderRef }>('POST', '/api/ladders', { name, code, approval })).ladder;
}
export async function joinLadder(code: string): Promise<LadderRef> {
  return (await call<{ ladder: LadderRef }>('POST', '/api/join', { code })).ladder;
}
export const leaveLadder = (ladderId: string): Promise<unknown> => call('POST', `${at(ladderId)}/leave`);
/** Only for whoever created it. `confirm` is the ladder's name, typed by the person. */
export const deleteLadder = (ladderId: string, confirm: string): Promise<unknown> => call('POST', `${at(ladderId)}/delete`, { confirm });
export const changeLadder = (ladderId: string, patch: { name?: string; code?: string; approval?: boolean }): Promise<unknown> => call('POST', `${at(ladderId)}/ladder`, patch);
export type Person = { uid: string; email: string; role: 'admin' | 'member'; status: 'active' | 'pending'; player: string | null; owner: boolean };
export async function people(ladderId: string): Promise<Person[]> {
  return (await call<{ people: Person[] }>('GET', `${at(ladderId)}/people`)).people;
}
export const changePerson = (ladderId: string, uid: string, action: 'approve' | 'remove' | 'admin' | 'member'): Promise<unknown> => call('POST', `${at(ladderId)}/people`, { uid, action });
/** Change the email I log in with. The current password is needed. */
export async function changeEmail(email: string, password: string): Promise<Account> {
  const { account } = await call<{ account: Account }>('POST', '/api/email', { email: email.trim(), password });
  const s = await readSession();
  if (s) await keepSession({ ...s, account });
  return account;
}
export async function logOut(): Promise<void> {
  const had = await readSession();
  if (had) await call('POST', '/api/logout').catch(() => undefined);
  await keepSession(null);
}

export type GroupInfo = { admins: string[]; id: string; code: string; name: string; ownerUid: string; owner: boolean; approval: boolean; pending: number; settings: Settings; admin: boolean; minBuild: number; latestBuild: number; appUrl: string | null };
type ServerState = {
  code?: string; approval?: boolean; pending?: number; owner?: boolean; admins?: string[];
  version: number; name: string; ownerUid: string; minBuild: number; latestBuild?: number; appUrl?: string | null; admin: boolean; photoStamp: string;
  settings: Settings; players: Player[]; matches: Match[]; tournaments: Tournament[];
};

export type Watch = {
  players: (list: Player[]) => void;
  matches: (list: Match[]) => void;
  tournaments: (list: Tournament[]) => void;
  photos: (map: Record<string, string>) => void;
  group: (info: GroupInfo | null) => void;
  /** true when what is shown came from the server, false when it is only this phone's copy. */
  live: (fromServer: boolean) => void;
  /** The login is no longer valid: the person has to log in again. */
  signedOut: () => void;
  /** I am not in this ladder (any more). */
  notMember: (message: string) => void;
  error: (message: string) => void;
};

const EVERY = 4000; // how often the app asks the server "anything new?" while it is open
let watcher: { on: Watch; id: string; version: number; photoStamp: string | null; stopped: boolean; timer: ReturnType<typeof setTimeout> | null } | null = null;
let pushing = 0;

function deliver(state: ServerState): void {
  const w = watcher;
  if (!w || w.stopped) return;
  w.version = state.version;
  w.on.group({ admins: state.admins ?? [], id: w.id, code: state.code ?? '', owner: state.owner === true, approval: state.approval === true, pending: state.pending ?? 0, name: state.name, ownerUid: state.ownerUid, settings: state.settings, admin: state.admin, minBuild: state.minBuild, latestBuild: state.latestBuild ?? 0, appUrl: state.appUrl ?? null });
  w.on.players(state.players);
  w.on.matches(state.matches);
  w.on.tournaments(state.tournaments);
  w.on.live(true);
  if (state.photoStamp !== w.photoStamp) {
    const stamp = state.photoStamp;
    call<{ photos: Record<string, string> }>('GET', `${at(w.id)}/photos`).then(({ photos }) => {
      if (watcher !== w || w.stopped) return;
      w.photoStamp = stamp;
      w.on.photos(photos);
      AsyncStorage.setItem(PHOTOS, JSON.stringify({ stamp, photos })).catch(() => undefined);
    }).catch(() => undefined);
  }
}

async function ask(): Promise<void> {
  const w = watcher;
  if (!w || w.stopped || pushing) return;
  try {
    const state = await call<ServerState | { same: true }>('GET', `${at(w.id)}/state?v=${w.version}`);
    if (watcher !== w || w.stopped || pushing) return;
    if ('same' in state) w.on.live(true);
    else deliver(state);
  } catch (error) {
    if (watcher !== w || w.stopped) return;
    const e = error as ServerError;
    if (e.status === 401) {
      await keepSession(null);
      w.on.signedOut();
    } else if (e.notMember) {
      w.stopped = true;
      w.on.notMember(e.message);
    } else if (e.status === 0) w.on.live(false);
    else w.on.error(e.message);
  }
}
function schedule(): void {
  const w = watcher;
  if (!w || w.stopped) return;
  if (w.timer) clearTimeout(w.timer);
  w.timer = setTimeout(async () => {
    if (AppState.currentState === 'active') await ask();
    schedule();
  }, EVERY);
}
AppState.addEventListener('change', (state) => { if (state === 'active') ask(); });

/** Follow the ladder: every change anyone makes arrives here within a few seconds. Returns a function that stops it. */
export function watchGroup(id: string, on: Watch): () => void {
  if (watcher) { watcher.stopped = true; if (watcher.timer) clearTimeout(watcher.timer); }
  const w = { on, id, version: 0, photoStamp: null as string | null, stopped: false, timer: null as ReturnType<typeof setTimeout> | null };
  watcher = w;
  // Photos seen last time are shown straight away.
  AsyncStorage.getItem(PHOTOS).then((text) => {
    const saved = JSON.parse(text ?? 'null') as { stamp: string; photos: Record<string, string> } | null;
    if (saved && watcher === w && !w.stopped && w.photoStamp === null) { w.photoStamp = saved.stamp; on.photos(saved.photos); }
  }).catch(() => undefined).then(() => ask()).then(schedule);
  return () => { w.stopped = true; if (w.timer) clearTimeout(w.timer); };
}

/** A player or match without the outcome the server works out: what a person wrote. */
const bare = <T extends { stats?: unknown; points?: unknown }>(x: T): string => {
  const { stats: _s, points: _p, ...rest } = x;
  return JSON.stringify(rest);
};
type Part<T> = { set: T[]; del: string[] };
function diff<T extends { id: string; stats?: unknown; points?: unknown }>(before: T[], after: T[]): Part<T> {
  const out: Part<T> = { set: [], del: [] };
  if (before === after) return out;
  const old = new Map(before.map((x) => [x.id, x]));
  for (const x of after) {
    const was = old.get(x.id);
    old.delete(x.id);
    if (was !== x && (!was || bare(was) !== bare(x))) out.set.push(x);
  }
  out.del = [...old.keys()];
  return out;
}

let base: AppData | null = null; // what the server has, as far as this phone knows
let latest: AppData | null = null;
let sending: Promise<void> | null = null;
let sendingTo: string | null = null;
/** Wait until whatever is on its way to the server has arrived. Used before changing to another ladder. */
export async function settle(): Promise<void> {
  if (sending) await sending.catch(() => undefined);
}

/**
 * Send what changed between two versions of the data. Changes made while one is on its way travel together
 * in the next one. When the server refuses, the phone goes back to what the server has.
 */
export function pushChanges(ladderId: string, _uid: string, prev: AppData, next: AppData): Promise<void> {
  // Changes of two ladders never travel together.
  if (sending && sendingTo !== ladderId) return sending.catch(() => undefined).then(() => pushChanges(ladderId, _uid, prev, next));
  if (!sending) { base = prev; sendingTo = ladderId; }
  latest = next;
  if (!sending) {
    pushing++;
    sending = (async () => {
      try {
        while (base !== latest) {
          const from: AppData = base!;
          const to: AppData = latest!;
          const players = diff(from.players, to.players);
          const matches = diff(from.matches, to.matches);
          const tournaments = diff(from.tournaments, to.tournaments);
          const settings = JSON.stringify(from.settings) !== JSON.stringify(to.settings) ? to.settings : undefined;
          base = to;
          if (!settings && ![players, matches, tournaments].some((p) => p.set.length || p.del.length)) continue;
          const state = await call<ServerState>('POST', `${at(ladderId)}/changes`, { players, matches, tournaments, settings });
          if (base === latest && watcher?.id === ladderId) deliver(state);
        }
      } catch (error) {
        // Whatever was waiting is dropped, and the phone shows what the server really has.
        base = latest = null;
        if (watcher?.id === ladderId) watcher.version = 0;
        throw error;
      } finally {
        sending = null;
        pushing--;
        if (watcher && watcher.version === 0) ask();
      }
    })();
  }
  return sending;
}

export async function savePhoto(ladderId: string, playerId: string, dataUri: string | null, _uid: string): Promise<void> {
  await call('PUT', `${at(ladderId)}/photo/${encodeURIComponent(playerId)}`, { data: dataUri });
}
