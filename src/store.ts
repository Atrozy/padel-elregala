import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { create } from 'zustand';

import * as cloud from '@/cloud';
import {
  buildTournament, checkScore, endTournament, computeLadder, emptyData, finalScore, isDone, replayPoints, syncTournaments, undoBlocked, withdrawPlayer, addPlayer, withStats, TIERS,
  type AppData, type Ladder, type Match, type Player, type SetScore, type Settings, type Side, type StartTier,
  type Team, type Tournament, type TournamentConfig,
} from '@/engine';
import { loadLocalPhotos, saveLocalPhoto, setAllPhotos, setOnePhoto } from '@/photos';

const KEY = 'padel-ladder/data'; // the ladder that lives on this phone only
const DEVICE = 'padel-ladder/device'; // which ladder this phone has open, and who "me" is there
const CACHE = 'padel-ladder/group-cache';

export const newId = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/** The ladder is replayed from results, and only when players, matches or settings change. */
let memo: { players: Player[]; matches: Match[]; settings: Settings; ladder: Ladder } | null = null;
export function ladderOf(data: AppData): Ladder {
  if (!memo || memo.players !== data.players || memo.matches !== data.matches || memo.settings !== data.settings)
    memo = { players: data.players, matches: data.matches, settings: data.settings, ladder: fromSaved(data, computeLadder(data)) };
  return memo.ladder;
}

/** On a shared ladder the rating and rank shown are the ones saved in the database. */
function fromSaved(data: AppData, ladder: Ladder): Ladder {
  for (const p of data.players) {
    const state = ladder.ratings[p.id];
    if (!p.stats || !state) continue;
    const tier = TIERS.findIndex((t) => t.name === p.stats!.rank);
    state.rating = p.stats.rating;
    if (tier >= 0) state.tier = tier as typeof state.tier;
  }
  return ladder;
}

/** Check a loaded document. Returns a reason when it can't be used. */
function problemWith(d: unknown): string | null {
  if (!d || typeof d !== 'object') return 'not a document';
  const x = d as Partial<AppData>;
  if (x.version !== 1) return `unknown version ${String(x.version)}`;
  if (!Array.isArray(x.players) || !Array.isArray(x.matches) || !Array.isArray(x.tournaments)) return 'lists are missing';
  if (!x.settings || typeof x.settings !== 'object') return 'settings are missing';
  if (typeof x.seq !== 'number') return 'the result counter is missing';
  for (const p of x.players) if (!p || typeof p.id !== 'string' || typeof p.name !== 'string' || ![1, 2, 3].includes(p.start)) return 'a player is damaged';
  for (const m of x.matches)
    if (!m || typeof m.id !== 'string' || !Array.isArray(m.a) || !Array.isArray(m.b) || typeof m.history !== 'string') return 'a match is damaged';
  for (const t of x.tournaments) if (!t || typeof t.id !== 'string' || !Array.isArray(t.rounds)) return 'a tournament is damaged';
  return null;
}

type Device = { ladderId: string | null; ladderName?: string; me: Record<string, string | null> };
export type SyncState = 'local' | 'connecting' | 'live' | 'offline';
/** The ladder that is open. `code` is what people type to join it; `pending` is how many wait to be let in (admins only). */
export type GroupState = { id: string; code: string; name: string; ownerUid: string; owner: boolean; approval: boolean; pending: number; admins: string[] };

type State = {
  data: AppData;
  ready: boolean;
  /** Set when the saved data could not be read. Nothing is saved until the user decides. */
  loadError: string | null;
  /** The ladder that is open on this phone, or null while one is being chosen. */
  group: GroupState | null;
  /** The ladders this account is in. null: not fetched yet. */
  ladders: cloud.LadderRef[] | null;
  /** What I called myself in another ladder, to start a profile here with. */
  profileHint: cloud.ProfileHint | null;
  /** Why the list of ladders could not be fetched, or why a ladder was closed. */
  ladderError: string | null;
  uid: string | null;
  isOrganiser: boolean;
  /** The email account logged in on this phone. Needed only for shared groups. */
  account: cloud.Account | null;
  sync: SyncState;
  syncError: string | null;
  /** The ladder needs a newer version of the app than this one. */
  updateNeeded: boolean;
  /** Android app only: a newer version can be downloaded from here. */
  updateUrl: string | null;
  load: () => Promise<void>;
  startFresh: () => void;

  reconnect: () => Promise<void>;
  refreshLadders: () => Promise<cloud.LadderRef[] | null>;
  openLadder: (id: string) => Promise<void>;
  /** Back to the list of ladders, to open another one. */
  closeLadder: () => Promise<void>;
  /** Create a ladder and open it. Returns a message when it can't be done. */
  createLadder: (name: string, code: string, approval: boolean) => Promise<string | null>;
  /** Join a ladder with its code. `waiting` is true when an admin has to let me in first. */
  joinLadder: (code: string) => Promise<{ error: string | null; waiting?: boolean; name?: string }>;
  leaveLadder: () => Promise<string | null>;
  /** Only for whoever created the ladder: delete it with everything in it. `confirm` is its name as typed. */
  deleteLadder: (confirm: string) => Promise<string | null>;
  /** Make a player with an account an admin of this ladder, or take that away. */
  setAdmin: (uid: string, on: boolean) => Promise<string | null>;
  changeLadder: (patch: { name?: string; code?: string; approval?: boolean }) => Promise<string | null>;
  register: (email: string, password: string) => Promise<string | null>;
  logIn: (email: string, password: string) => Promise<string | null>;
  sendReset: (email: string) => Promise<string | null>;
  /** Change the email I log in with. Returns a message when it can't be done. */
  changeEmail: (email: string, password: string) => Promise<string | null>;
  logOut: () => Promise<void>;
  /** Everyone makes one profile: their own. */
  createMyProfile: (name: string, start: StartTier, side: Side) => string | null;
  /** "That's me": take a profile the admin already put on the ladder and nobody has taken yet. */
  claimProfile: (id: string) => string | null;
  /** Admin only: a profile for someone else, with the email and password they will log in with. */
  createPlayerAccount: (name: string, start: StartTier, side: Side, email: string, password: string) => Promise<string | null>;

  addPlayers: (list: { name: string; start: StartTier; side?: Side }[]) => { added: number; skipped: string[]; ids: string[] };
  updatePlayer: (id: string, patch: Partial<Pick<Player, 'name' | 'side' | 'start' | 'away'>>) => string | null;
  setPhoto: (id: string, dataUri: string | null) => Promise<void>;
  deletePlayer: (id: string) => string | null;
  setMe: (id: string | null) => void;

  createMatch: (perSide: 1 | 2, seats?: { a: (string | null)[]; b: (string | null)[] }) => string;
  updateMatch: (id: string, patch: Partial<Pick<Match, 'format' | 'ranked' | 'a' | 'b'>>) => void;
  deleteMatch: (id: string) => void;
  addPoint: (id: string, side: Team) => void;
  undoPoint: (id: string) => void;
  saveLiveResult: (id: string) => void;
  enterResult: (id: string, score: SetScore[]) => string | null;
  undoResult: (id: string) => string | null;

  createTournament: (config: TournamentConfig) => string;
  deleteTournament: (id: string) => void;
  /** A player can't continue. Returns a message when it can't be done. */
  withdrawFromTournament: (tournamentId: string, playerId: string) => string | null;
  addToTournament: (tournamentId: string, playerId: string) => string | null;
  /** Stop a tournament with the matches played so far. Returns a message when it can't be done. */
  endTournament: (tournamentId: string) => string | null;

  setSettings: (patch: Partial<Settings>) => void;
  clearAll: () => void;
};

let writing: Promise<void> = Promise.resolve();
const queue = (job: () => Promise<unknown>) => { writing = writing.then(job).then(() => undefined, () => undefined); };
const writeLocal = (data: AppData) => { const text = JSON.stringify(data); queue(() => AsyncStorage.setItem(KEY, text)); };
let cacheTimer: ReturnType<typeof setTimeout> | null = null;
const writeCache = (code: string, get: () => AppData) => {
  if (cacheTimer) clearTimeout(cacheTimer);
  cacheTimer = setTimeout(() => { const text = JSON.stringify({ code, data: get() }); queue(() => AsyncStorage.setItem(CACHE, text)); }, 1500);
};

let device: Device = { ladderId: null, me: {} };
const saveDevice = () => { const text = JSON.stringify(device); queue(() => AsyncStorage.setItem(DEVICE, text)); };
let stopWatching: (() => void) | null = null;
/** When the server last refused a change: its message stays on screen for a moment. */
let refusedAt = 0;

const sync = (data: AppData): AppData => syncTournaments(data, ladderOf(data).ratings, newId, Date.now());
const hasMatches = (data: AppData, playerId: string) => data.matches.some((m) => m.a.includes(playerId) || m.b.includes(playerId));
/** The server's messages are already written for people. */
const readable = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const useStore = create<State>((set, get) => {
  /** In a shared group, everything new carries the id of the phone that made it. */
  const stamp = (d: AppData, uid: string): AppData => {
    const mark = <T extends { by?: string }>(list: T[]): T[] => (list.some((x) => !x.by) ? list.map((x) => (x.by ? x : { ...x, by: uid })) : list);
    const players = mark(d.players);
    const tournaments = mark(d.tournaments);
    // A tournament's matches belong to whoever created the tournament, also when the organiser's phone draws the next round.
    const matches = d.matches.some((m) => !m.by)
      ? d.matches.map((m) => (m.by ? m : { ...m, by: (m.tournamentId && tournaments.find((x) => x.id === m.tournamentId)?.by) || uid }))
      : d.matches;
    return players === d.players && matches === d.matches && tournaments === d.tournaments ? d : { ...d, players, matches, tournaments };
  };

  /** Change the data and save it straight away: on this phone, or to the shared group. */
  const commit = (change: (d: AppData) => AppData) => {
    const s = get();
    if (s.loadError || s.updateNeeded) return;
    const prev = s.data;
    let next = change(prev);
    if (next === prev) return;
    if (!s.group) {
      set({ data: next });
      return writeLocal(next);
    }
    if (!s.uid) return; // not signed in yet: nothing can be attributed
    // The new ratings and points go to the database in the same step as the change that caused them.
    next = withStats(stamp(next, s.uid));
    set({ data: next });
    if (next.meId !== prev.meId) { device.me[s.group.id] = next.meId; saveDevice(); }
    writeCache(s.group.id, () => get().data);
    const { id } = s.group;
    const uid = s.uid;
    cloud.pushChanges(id, uid, prev, next).catch((error) => { refusedAt = Date.now(); set({ syncError: readable(error) }); });
  };

  const patchMatch = (d: AppData, id: string, patch: Partial<Match>): AppData => ({
    ...d,
    matches: d.matches.map((m) => (m.id === id ? { ...m, ...patch } : m)),
  });
  /** The replay order. A clock time, so phones that don't know about each other still agree. */
  const nextSeq = (d: AppData) => Math.max(d.seq + 1, Date.now(), ...d.matches.map((m) => (m.doneSeq ?? 0) + 1));
  const finish = (d: AppData, id: string, score: SetScore[], keepHistory: boolean): AppData => {
    const seq = nextSeq(d);
    return sync({
      ...patchMatch(d, id, { score, doneSeq: seq, doneAt: Date.now(), ...(keepHistory ? {} : { history: '' }) }),
      seq,
    });
  };

  const watch = (code: string) => {
    stopWatching?.();
    stopWatching = cloud.watchGroup(code, {
      players: (players) => { set((s) => ({ data: { ...s.data, players, meId: players.find((p) => p.uid === s.uid)?.id ?? null } })); writeCache(code, () => get().data); },
      matches: (matches) => { set((s) => ({ data: { ...s.data, matches } })); writeCache(code, () => get().data); },
      tournaments: (tournaments) => { set((s) => ({ data: { ...s.data, tournaments } })); writeCache(code, () => get().data); },
      photos: setAllPhotos,
      group: (info) => {
        if (!info) return;
        if (device.ladderName !== info.name) { device.ladderName = info.name; saveDevice(); }
        set((s) => ({
          updateNeeded: Platform.OS !== 'web' && (info.minBuild ?? 0) > cloud.BUILD,
          updateUrl: Platform.OS !== 'web' && info.appUrl && Math.max(info.latestBuild, info.minBuild) > cloud.BUILD ? info.appUrl : null,
          group: { id: code, code: info.code, name: info.name, ownerUid: info.ownerUid, owner: info.owner, approval: info.approval, pending: info.pending, admins: info.admins },
          data: JSON.stringify(s.data.settings) === JSON.stringify(info.settings) ? s.data : { ...s.data, settings: info.settings },
          isOrganiser: info.admin,
        }));
      },
      live: (fromServer) => set({ sync: fromServer ? 'live' : 'offline', ...(fromServer && Date.now() - refusedAt > 8000 ? { syncError: null } : {}) }),
      signedOut: () => set((s) => ({ account: null, uid: null, isOrganiser: false, sync: 'offline', syncError: 'Log in again.', data: { ...s.data, meId: null } })),
      notMember: (message) => { leave(message); },
      error: (message) => set({ sync: 'offline', syncError: readable(message) }),
    });
  };

  /** Close the open ladder and show the list again. */
  const leave = async (message: string | null) => {
    try { stopWatching?.(); } catch { /* already stopped */ }
    stopWatching = null;
    device.ladderId = null; device.ladderName = undefined; saveDevice();
    setAllPhotos({});
    set({ group: null, data: emptyData(), isOrganiser: false, sync: 'offline', syncError: null, ladderError: message });
    await fetchLadders();
  };
  const fetchLadders = async (): Promise<cloud.LadderRef[] | null> => {
    try {
      const mine = await cloud.myLadders();
      set((s) => ({
        ladders: mine.ladders, profileHint: mine.profile, ladderError: s.group ? null : s.ladderError,
        ...(s.group ? {} : {
          updateNeeded: Platform.OS !== 'web' && mine.minBuild > cloud.BUILD,
          updateUrl: Platform.OS !== 'web' && mine.appUrl && Math.max(mine.latestBuild, mine.minBuild) > cloud.BUILD ? mine.appUrl : null,
        }),
      }));
      return mine.ladders;
    } catch (error) {
      if ((error as { status?: number }).status === 401) {
        await cloud.logOut().catch(() => undefined);
        set({ account: null, uid: null, ladders: null });
      } else set({ ladderError: readable(error) });
      return null;
    }
  };
  /** After logging in: someone who is in exactly one ladder goes straight to it. */
  const enter = async () => {
    set({ ladderError: null });
    const list = await fetchLadders();
    if (list && !get().group && list.length === 1 && list[0].status === 'active') await openGroup(list[0].id, list[0].name);
  };

  /** Sign in and start following the group. Works again later if the phone is offline now. */
  const connect = async (code: string) => {
    set({ sync: 'connecting' });
    try {
      const account = await cloud.currentAccount();
      set({ account, uid: account?.uid ?? null });
      if (!account) return set({ sync: 'offline', syncError: 'Log in to see the ladder.' });
      set((s) => ({ data: { ...s.data, meId: s.data.players.find((p) => p.uid === account.uid)?.id ?? null } }));
      watch(code);
    } catch (error) {
      set({ sync: 'offline', syncError: readable(error) });
    }
  };

  const openLocal = async () => {
    let raw: string | null = null;
    try {
      raw = await AsyncStorage.getItem(KEY);
      if (raw === null) {
        setAllPhotos({});
        return set({ data: emptyData(), ready: true, loadError: null, group: null, sync: 'local', isOrganiser: false });
      }
      const parsed: unknown = JSON.parse(raw);
      const problem = problemWith(parsed);
      if (problem) throw new Error(problem);
      const loaded = parsed as AppData;
      const data = { ...emptyData(), ...loaded, settings: { ...emptyData().settings, ...loaded.settings } };
      set({ data, ready: true, loadError: null, group: null, sync: 'local', isOrganiser: false });
      await loadLocalPhotos(data.players.map((p) => p.id));
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown problem';
      const copy = `${KEY}/unreadable-${Date.now()}`;
      if (raw !== null) await AsyncStorage.setItem(copy, raw).catch(() => undefined);
      set({ ready: true, loadError: raw !== null ? `${reason}. A copy was kept on this phone as "${copy}".` : reason });
    }
  };

  const openGroup = async (code: string, name: string) => {
    if (device.ladderId !== code || device.ladderName !== name) { device.ladderId = code; device.ladderName = name; saveDevice(); }
    // Show the last seen copy straight away, then let the live data replace it.
    let data: AppData = emptyData();
    try {
      const cached = JSON.parse((await AsyncStorage.getItem(CACHE)) ?? 'null') as { code: string; data: AppData } | null;
      if (cached && cached.code === code && !problemWith(cached.data)) data = cached.data;
    } catch {
      // No cache is fine.
    }
    data = { ...data, meId: null };
    setAllPhotos({});
    set({ data, ready: true, loadError: null, group: { id: code, code: '', name, ownerUid: '', owner: false, approval: false, pending: 0, admins: [] }, isOrganiser: false, syncError: null, ladderError: null });
    await connect(code);
  };

  return {
    data: emptyData(),
    ready: false,
    loadError: null,
    group: null,
    ladders: null,
    profileHint: null,
    ladderError: null,
    uid: null,
    isOrganiser: false,
    account: null,
    sync: 'local',
    syncError: null,
    updateNeeded: false,
    updateUrl: null,

    load: async () => {
      try {
        const saved = JSON.parse((await AsyncStorage.getItem(DEVICE)) ?? 'null') as Device | null;
        if (saved) device = { ladderId: saved.ladderId ?? null, ladderName: saved.ladderName, me: saved.me ?? {} };
      } catch {
        device = { ladderId: null, me: {} };
      }
      if (!cloud.cloudAvailable()) return openLocal();
      // Everyone logs in, then opens one of their ladders. The one that was open last time comes back by itself.
      const account = await cloud.currentAccount().catch(() => null);
      set({ account, uid: account?.uid ?? null });
      if (account && device.ladderId) {
        fetchLadders();
        return openGroup(device.ladderId, device.ladderName ?? '');
      }
      set({ ready: true, loadError: null, group: null, sync: 'offline', isOrganiser: false });
      if (account) await enter();
    },
    startFresh: () => {
      const data = emptyData();
      set({ data, loadError: null });
      writeLocal(data);
    },

    reconnect: async () => {
      const id = get().group?.id;
      if (id) await connect(id);
      else await enter();
    },
    refreshLadders: () => fetchLadders(),
    openLadder: async (id) => {
      const found = get().ladders?.find((l) => l.id === id);
      await cloud.settle();
      await openGroup(id, found?.name ?? '');
    },
    closeLadder: async () => {
      await cloud.settle();
      await leave(null);
    },
    createLadder: async (name, code, approval) => {
      try {
        const made = await cloud.createLadder(name, code, approval);
        set((s) => ({ ladders: [...(s.ladders ?? []), made] }));
        await openGroup(made.id, made.name);
        return null;
      } catch (error) {
        return readable(error);
      }
    },
    joinLadder: async (code) => {
      try {
        const joined = await cloud.joinLadder(code);
        await fetchLadders();
        if (joined.status !== 'active') return { error: null, waiting: true, name: joined.name };
        await openGroup(joined.id, joined.name);
        return { error: null, name: joined.name };
      } catch (error) {
        return { error: readable(error) };
      }
    },
    leaveLadder: async () => {
      const id = get().group?.id;
      if (!id) return null;
      try {
        await cloud.settle();
        await cloud.leaveLadder(id);
        await leave(null);
        return null;
      } catch (error) {
        return readable(error);
      }
    },
    deleteLadder: async (confirm) => {
      const id = get().group?.id;
      if (!id) return null;
      try {
        await cloud.settle();
        await cloud.deleteLadder(id, confirm);
        await leave(null);
        return null;
      } catch (error) {
        return readable(error);
      }
    },
    setAdmin: async (uid, on) => {
      const id = get().group?.id;
      if (!id) return null;
      try {
        await cloud.changePerson(id, uid, on ? 'admin' : 'member');
        await get().reconnect();
        return null;
      } catch (error) {
        return readable(error);
      }
    },
    changeLadder: async (patch) => {
      const id = get().group?.id;
      if (!id) return null;
      try {
        await cloud.changeLadder(id, patch);
        await get().reconnect();
        return null;
      } catch (error) {
        return readable(error);
      }
    },
    register: async (email, password) => {
      try {
        const account = await cloud.register(email, password);
        set({ account, uid: account.uid, syncError: null });
        const id = get().group?.id;
        if (id) await connect(id);
        else await enter();
        return null;
      } catch (error) {
        return readable(error);
      }
    },
    logIn: async (email, password) => {
      try {
        const account = await cloud.logIn(email, password);
        set({ account, uid: account.uid, syncError: null });
        const id = get().group?.id;
        if (id) await connect(id);
        else await enter();
        return null;
      } catch (error) {
        return readable(error);
      }
    },
    sendReset: async (email) => {
      try {
        await cloud.sendReset(email);
        return null;
      } catch (error) {
        return readable(error);
      }
    },
    changeEmail: async (email, password) => {
      try {
        const account = await cloud.changeEmail(email, password);
        set({ account });
        return null;
      } catch (error) {
        return readable(error);
      }
    },
    logOut: async () => {
      try { stopWatching?.(); } catch { /* already stopped */ }
      stopWatching = null;
      await cloud.settle();
      device.ladderId = null; device.ladderName = undefined; saveDevice();
      setAllPhotos({});
      set({ account: null, uid: null, isOrganiser: false, sync: 'offline', syncError: null, group: null, ladders: null, profileHint: null, ladderError: null, data: emptyData() });
      await cloud.logOut().catch((error) => console.warn('log out', error));
    },

    createMyProfile: (name, start, side) => {
      const s = get();
      if (!s.uid) return 'Log in first.';
      const clean = name.trim().replace(/\s+/g, ' ');
      if (!clean) return 'Type your name.';
      if (s.data.players.some((p) => p.name.toLowerCase() === clean.toLowerCase())) return `There is already a player called ${clean}. Add a letter of your family name.`;
      const uid = s.uid;
      const id = newId();
      commit((d) => ({ ...d, meId: id, players: [...d.players, { id, uid, name: clean, start, side, away: false }] }));
      return null;
    },
    claimProfile: (id) => {
      const s = get();
      if (!s.uid) return 'Log in first.';
      const uid = s.uid;
      if (s.data.players.some((p) => p.uid === uid)) return 'You already have a profile.';
      const target = s.data.players.find((p) => p.id === id);
      if (!target || target.uid) return 'Someone has already taken this profile. Ask the admin if that is wrong.';
      commit((d) => ({ ...d, meId: id, players: d.players.map((p) => (p.id === id ? { ...p, uid } : p)) }));
      return null;
    },
    createPlayerAccount: async (name, start, side, email, password) => {
      const s = get();
      if (!s.isOrganiser) return 'Only an admin can add other players.';
      const clean = name.trim().replace(/\s+/g, ' ');
      if (!clean) return 'Type the player\'s name.';
      if (s.data.players.some((p) => p.name.toLowerCase() === clean.toLowerCase())) return `There is already a player called ${clean}.`;
      if (password.length < 6) return 'The password needs at least 6 characters.';
      try {
        if (!s.group) return 'Open a ladder first.';
        const { uid, existed } = await cloud.makeAccount(s.group.id, email, password);
        if (get().data.players.some((p) => p.uid === uid))
          return existed ? 'This email already has a profile on the ladder. Its password is now the one you typed.' : 'This email already has a profile on the ladder.';
        commit((d) => ({ ...d, players: [...d.players, { id: newId(), uid, name: clean, start, side, away: false }] }));
        return null;
      } catch (error) {
        return readable(error);
      }
    },

    addPlayers: (list) => {
      const taken = new Set(get().data.players.map((p) => p.name.trim().toLowerCase()));
      const added: Player[] = [];
      const skipped: string[] = [];
      for (const { name, start, side } of list) {
        const clean = name.trim().replace(/\s+/g, ' ');
        if (!clean) continue;
        if (taken.has(clean.toLowerCase())) { skipped.push(clean); continue; }
        taken.add(clean.toLowerCase());
        added.push({ id: newId(), name: clean, start, side: side ?? 'Both', away: false });
      }
      if (added.length) commit((d) => ({ ...d, players: [...d.players, ...added] }));
      return { added: added.length, skipped, ids: added.map((p) => p.id) };
    },
    updatePlayer: (id, patch) => {
      const d = get().data;
      if (patch.name !== undefined) {
        const clean = patch.name.trim().replace(/\s+/g, ' ');
        if (!clean) return 'Type a name.';
        if (d.players.some((p) => p.id !== id && p.name.toLowerCase() === clean.toLowerCase())) return `There is already a player called ${clean}.`;
        patch = { ...patch, name: clean };
      }
      commit((x) => ({ ...x, players: x.players.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
      return null;
    },
    setPhoto: async (id, dataUri) => {
      const s = get();
      if (!s.group) return saveLocalPhoto(id, dataUri);
      if (!s.uid || !s.isOrganiser) return;
      setOnePhoto(id, dataUri);
      await cloud.savePhoto(s.group.id, id, dataUri, s.uid).catch((error) => set({ syncError: readable(error) }));
    },
    deletePlayer: (id) => {
      const d = get().data;
      if (hasMatches(d, id) || d.tournaments.some((t) => t.playerIds.includes(id)))
        return 'This player has matches, so they can\'t be deleted. Set them to Away instead: that keeps their history and leaves them out of matchmaking.';
      if (!get().group) saveLocalPhoto(id, null).catch(() => undefined);
      commit((x) => ({ ...x, players: x.players.filter((p) => p.id !== id), meId: x.meId === id ? null : x.meId }));
      return null;
    },
    setMe: (id) => {
      const s = get();
      if (s.group) return; // online, your profile is the one made with your account
      commit((d) => {
        // In a shared group, "this is me" also takes the profile, so I can edit it and add my photo.
        const players = s.group && s.uid && id
          ? d.players.map((p) => (p.id === id && !p.uid ? { ...p, uid: s.uid as string } : p.uid === s.uid && p.id !== id ? { ...p, uid: undefined } : p))
          : d.players;
        return { ...d, meId: id, players: players.some((p, i) => p !== d.players[i]) ? players : d.players };
      });
    },

    createMatch: (perSide, seats) => {
      const id = newId();
      const open = () => Array.from({ length: perSide }, () => null);
      const match: Match = {
        id, a: seats?.a ?? open(), b: seats?.b ?? open(), format: 'g5', ranked: true,
        at: Date.now(), history: '', score: null, doneSeq: null, doneAt: null,
      };
      commit((d) => ({ ...d, matches: [...d.matches, match] }));
      return id;
    },
    updateMatch: (id, patch) => commit((d) => patchMatch(d, id, patch)),
    deleteMatch: (id) => commit((d) => sync({ ...d, matches: d.matches.filter((m) => m.id !== id) })),
    addPoint: (id, side) =>
      commit((d) => {
        const m = d.matches.find((x) => x.id === id);
        if (!m || m.score || replayPoints(m.history, m.format, d.settings.goldenPoint).done) return d;
        return patchMatch(d, id, { history: m.history + (side ? '1' : '0') });
      }),
    undoPoint: (id) =>
      commit((d) => {
        const m = d.matches.find((x) => x.id === id);
        if (!m || m.score || !m.history) return d;
        return patchMatch(d, id, { history: m.history.slice(0, -1) });
      }),
    saveLiveResult: (id) =>
      commit((d) => {
        const m = d.matches.find((x) => x.id === id);
        if (!m || m.score) return d;
        const state = replayPoints(m.history, m.format, d.settings.goldenPoint);
        if (!state.done) return d;
        return finish(d, id, finalScore(state, m.format), true);
      }),
    enterResult: (id, score) => {
      const d = get().data;
      const m = d.matches.find((x) => x.id === id);
      if (!m) return 'This match no longer exists.';
      if (m.a.some((i) => !i) || m.b.some((i) => !i)) return 'Fill every seat before entering a result.';
      const problem = checkScore(score, m.format);
      if (problem) return problem;
      if (isDone(m)) {
        const blocked = undoBlocked(d, m);
        if (blocked) return blocked;
        // An edit keeps the match's place in the replay order.
        commit((x) => sync(patchMatch(x, id, { score, history: '' })));
        return null;
      }
      commit((x) => finish(x, id, score, false));
      return null;
    },
    undoResult: (id) => {
      const d = get().data;
      const m = d.matches.find((x) => x.id === id);
      if (!m) return 'This match no longer exists.';
      const blocked = undoBlocked(d, m);
      if (blocked) return blocked;
      commit((x) => sync(patchMatch(x, id, { score: null, doneSeq: null, doneAt: null })));
      return null;
    },

    createTournament: (config) => {
      const d = get().data;
      const built = buildTournament(config, ladderOf(d).ratings, newId, Date.now());
      commit((x) => sync({ ...x, tournaments: [...x.tournaments, built.tournament], matches: [...x.matches, ...built.matches] }));
      return built.tournament.id;
    },
    withdrawFromTournament: (tournamentId, playerId) => {
      const d = get().data;
      const out = withdrawPlayer(d, tournamentId, playerId, ladderOf(d).ratings, newId, Date.now());
      if (typeof out === 'string') return out;
      commit((x) => {
        const made = withdrawPlayer(x, tournamentId, playerId, ladderOf(x).ratings, newId, Date.now());
        return typeof made === 'string' ? x : sync(made);
      });
      return null;
    },
    addToTournament: (tournamentId, playerId) => {
      const d = get().data;
      const out = addPlayer(d, tournamentId, playerId, ladderOf(d).ratings, newId, Date.now());
      if (typeof out === 'string') return out;
      commit((x) => {
        const made = addPlayer(x, tournamentId, playerId, ladderOf(x).ratings, newId, Date.now());
        return typeof made === 'string' ? x : sync(made);
      });
      return null;
    },
    endTournament: (tournamentId) => {
      const out = endTournament(get().data, tournamentId);
      if (typeof out === 'string') return out;
      commit((x) => {
        const made = endTournament(x, tournamentId);
        return typeof made === 'string' ? x : sync(made);
      });
      return null;
    },
    deleteTournament: (id) =>
      commit((d) => ({
        ...d,
        tournaments: d.tournaments.filter((t) => t.id !== id),
        matches: d.matches.filter((m) => m.tournamentId !== id),
      })),

    setSettings: (patch) => commit((d) => ({ ...d, settings: { ...d.settings, ...patch } })),
    clearAll: () => {
      if (get().group) return; // a shared group is never wiped from one phone
      for (const p of get().data.players) saveLocalPhoto(p.id, null).catch(() => undefined);
      commit(() => emptyData());
    },
  };
});

export const useData = (): AppData => useStore((s) => s.data);
export const useLadder = (): Ladder => useStore((s) => ladderOf(s.data));
export const usePlayerMap = (): Record<string, Player> => {
  const players = useStore((s) => s.data.players);
  return playerMapOf(players);
};
let mapMemo: { players: Player[]; map: Record<string, Player> } | null = null;
export function playerMapOf(players: Player[]): Record<string, Player> {
  if (!mapMemo || mapMemo.players !== players) mapMemo = { players, map: Object.fromEntries(players.map((p) => [p.id, p])) };
  return mapMemo.map;
}

/** Who may change what. On a ladder that lives on this phone, everything is allowed. */
export function usePermissions() {
  const group = useStore((s) => s.group);
  const uid = useStore((s) => s.uid);
  const isOrganiser = useStore((s) => s.isOrganiser);
  const tournaments = useStore((s) => s.data.tournaments);
  const players = useStore((s) => s.data.players);
  const all = !group || isOrganiser;
  const mine = (by: string | undefined) => all || (!!uid && by === uid);
  /** The name of the player who created something, for "only X can enter the result". */
  const nameOf = (by: string | undefined): string => players.find((p) => p.uid === by)?.name ?? 'the person who created it';
  return {
    shared: !!group,
    isOrganiser: all,
    /** I created this ladder. */
    isOwner: !!group?.owner,
    canScore: (m: Match) => mine(m.tournamentId ? tournaments.find((t) => t.id === m.tournamentId)?.by ?? m.by : m.by),
    scorerName: (m: Match) => nameOf(m.tournamentId ? tournaments.find((t) => t.id === m.tournamentId)?.by ?? m.by : m.by),
    canEditTournament: (t: Tournament) => mine(t.by),
    canEditPlayer: (p: Player) => all || (!!uid && (p.by === uid || p.uid === uid)),
    /** Online, only the admin changes face photos. */
    canEditPhoto: all,
    canDeletePlayer: (p: Player) => mine(p.by),
    canChangeSettings: all,
    /** Online, only the admin adds other people. */
    canAddPlayers: all,
    nameOf,
  };
}

export const SAMPLE_PLAYERS: { name: string; start: StartTier; side: Side }[] = [
  { name: 'Omar', start: 3, side: 'Left' }, { name: 'Karim', start: 3, side: 'Right' }, { name: 'Youssef', start: 3, side: 'Both' },
  { name: 'Hassan', start: 2, side: 'Left' }, { name: 'Tarek', start: 2, side: 'Right' }, { name: 'Mostafa', start: 2, side: 'Both' },
  { name: 'Ali', start: 2, side: 'Left' }, { name: 'Ziad', start: 2, side: 'Right' }, { name: 'Sherif', start: 1, side: 'Both' },
  { name: 'Nour', start: 1, side: 'Left' }, { name: 'Amr', start: 1, side: 'Right' }, { name: 'Hady', start: 1, side: 'Both' },
];

// Test builds only (made with EXPO_PUBLIC_LADDER set): lets a browser test drive the store directly.
if (process.env.EXPO_PUBLIC_LADDER && typeof window !== 'undefined') (window as unknown as { __store: typeof useStore }).__store = useStore;
