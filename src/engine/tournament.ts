import { CHANGEOVER_MINUTES, FORMATS, isPointsFormat } from './constants';
import { americano, bracket, groupRound, makeTeams, mexicanoRound, partnerOnce, partnerRest, roundRobin, type DrawRound } from './draws';
import { isDone } from './rating';
import { makeRng } from './rng';
import { winnerOf } from './scoring';
import type {
  AmericanoMode, AppData, Fairness, Format, Match, Pairing, RoundEntry, Tournament, TournamentFormat, TournamentRound,
} from './types';

type RatingOnly = Record<string, { rating: number }>;

export type TournamentConfig = {
  name: string;
  format: TournamentFormat;
  perSide: 1 | 2;
  matchFormat: Format;
  courts: number;
  playerIds: string[]; // in the order they were picked
  ranked: boolean;
  rounds: number; // Mexicano and two groups
  /** Two groups: how many star matches, and how many players are in group 1 (worked out from the courts when missing). */
  stars?: number;
  top?: number;
  mode: AmericanoMode;
  /** Americano: how opponents are picked. */
  fair?: Fairness;
  pairing: Pairing;
  seed: number;
};

export const TOURNAMENT_FORMATS: Record<TournamentFormat, { name: string; about: string }> = {
  americano: { name: 'Americano', about: 'You play once with every other player as your partner, against the fairest pair. Each player collects their own score.' },
  mexicano: { name: 'Mexicano', about: 'Each round is drawn from the standings: 1st and 4th v 2nd and 3rd.' },
  stars: { name: 'Two groups', about: 'The strongest players are group 1 and play on their own courts, the others are group 2. In a star match the best player of group 2 so far comes up to play with the strongest player on court 1.' },
  robin: { name: 'Round robin', about: 'Fixed sides play each other once.' },
  knockout: { name: 'Knockout', about: 'Seeded by rank. Lose and you are out.' },
};

const isMixing = (f: TournamentFormat) => f === 'americano' || f === 'mexicano' || f === 'stars';
/** An Americano where you partner only players near your level. */
export const isNear = (t: { format: TournamentFormat; mode?: AmericanoMode }): boolean => t.format === 'americano' && (t.mode === 'half' || t.mode === 'little');
/**
 * Americano with less mixing: how many matches each player gets, how far apart partners can be on the
 * list by rating, and how many rounds that takes. Half = about half of the others, little = about a third.
 */
export function nearPlan(players: number, courts: number, mode: AmericanoMode): { target: number; reach: number; rounds: number } {
  const target = Math.max(3, Math.ceil((players - 1) / (mode === 'little' ? 3 : 2)));
  const c = Math.max(1, Math.min(courts, players >> 2));
  return { target, reach: Math.max(2, target - 1), rounds: Math.ceil((target * players) / (c * 4)) };
}
const nearDraw = (ids: string[], courts: number, mode: AmericanoMode, ratings: RatingOnly, seed: number, rounds?: number): DrawRound[] => {
  const p = nearPlan(ids.length, courts, mode);
  return americano(ids, courts, rounds ?? p.rounds, mode, ratings, makeRng(seed), p.reach);
};
/** Drawn one round at a time, from the results so far. */
const byRound = (f: TournamentFormat) => f === 'mexicano' || f === 'stars';

/** Two groups: how the courts are shared, and how many players group 1 has when nobody chose. */
export function groupSizes(players: number, courts: number, top?: number): { top: number; topCourts: number; lowCourts: number } {
  const topCourts = Math.max(1, courts >> 1);
  const auto = Math.floor((players * topCourts) / Math.max(1, courts));
  const size = Math.max(4, Math.min(players - 4, top ?? auto));
  return { top: size, topCourts, lowCourts: courts - topCourts };
}
/** Two groups: the rounds (first round = 1) that have a star match. Never the first round: there are no results yet. */
export function starRounds(total: number, stars: number): number[] {
  const n = Math.max(0, Math.min(stars, total >> 1));
  return Array.from({ length: n }, (_, k) => Math.floor(((k + 1) * total) / n));
}
/** Two groups: the players still in, by group. */
export function groupsOf(t: Tournament): [string[], string[]] {
  const active = new Set(activePlayers(t));
  const top = t.top ?? 0;
  return [t.playerIds.slice(0, top).filter((i) => active.has(i)), t.playerIds.slice(top).filter((i) => active.has(i))];
}
/** Two groups: a match where a player of group 2 plays with group 1. */
export function isStarMatch(t: Tournament, m: Match): boolean {
  if (t.format !== 'stars') return false;
  const top = new Set(t.playerIds.slice(0, t.top ?? 0));
  const ids = [...m.a, ...m.b].filter((i): i is string => !!i);
  return ids.some((i) => top.has(i)) && ids.some((i) => !top.has(i));
}

/** Two groups: the next round. Each group plays on its own courts; in a star round the best of group 2 comes up. */
function starsRound(t: Tournament, matches: Match[], ratings: RatingOnly): DrawRound {
  const index = t.rounds.length;
  const mine = matches.filter((m) => m.tournamentId === t.id);
  const [top, low] = groupsOf(t);
  const played: Record<string, number> = {};
  const had: [string, string][] = [];
  const guests = new Set<string>();
  const inTop = new Set(t.playerIds.slice(0, t.top ?? 0));
  for (const m of mine) {
    const ids = [...m.a, ...m.b].filter((i): i is string => !!i);
    for (const i of ids) played[i] = (played[i] || 0) + 1;
    for (const s of [m.a, m.b]) if (s[0] && s[1]) had.push([s[0], s[1]]);
    if (isStarMatch(t, m)) for (const i of ids) if (!inTop.has(i)) guests.add(i);
  }
  const rested = Object.fromEntries((t.rounds[index - 1]?.resting ?? []).map((i) => [i, true]));
  const { topCourts, lowCourts } = groupSizes(t.playerIds.length, t.courts, t.top);
  let guest: string | undefined;
  if (index > 0 && top.length >= 3 && starRounds(t.totalRounds ?? 0, t.stars ?? 0).includes(index + 1)) {
    // Best of group 2 so far who has not had a star match yet; when everyone has had one, the best again.
    const order = standings(t, mine).map((r) => r.ids[0]).filter((i) => low.includes(i));
    guest = order.find((i) => !guests.has(i)) ?? order[0];
  }
  const seed = (t.seed ?? 1) + index * 7919;
  const a = groupRound(top, topCourts, ratings, played, rested, had, makeRng(seed), 1, guest);
  const b = groupRound(low.filter((i) => i !== guest), lowCourts, ratings, played, rested, had, makeRng(seed + 1), topCourts + 1);
  return { matches: [...a.matches, ...b.matches], resting: [...a.resting, ...b.resting] };
}

/** Why this tournament can't be made, or null when it can. */
export function configError(c: TournamentConfig): string | null {
  const n = c.playerIds.length;
  if (isMixing(c.format)) {
    if (c.perSide !== 2) return `${TOURNAMENT_FORMATS[c.format].name} is doubles only.`;
    if (FORMATS[c.matchFormat].sets) return `${TOURNAMENT_FORMATS[c.format].name} is not played in full sets.`;
    if (n < 4) return `Pick at least 4 players. You picked ${n}.`;
    if (byRound(c.format) && c.rounds < 1) return 'Choose at least 1 round.';
    if (c.format === 'stars') {
      if (n < 8) return `Two groups need at least 8 players. You picked ${n}.`;
      if (c.courts < 2) return 'Two groups need at least 2 courts: one for each group.';
      if ((c.stars ?? 0) > c.rounds >> 1) return `With ${c.rounds} rounds there can be at most ${c.rounds >> 1} star match${c.rounds >> 1 === 1 ? '' : 'es'}.`;
    }
    return null;
  }
  if (c.format === 'knockout' && isPointsFormat(c.matchFormat)) return 'Knockout is played in sets, so there is always a winner.';
  if (c.perSide === 2 && n % 2) return `Fixed pairs need an even number of players. You picked ${n}: add or remove one.`;
  const sides = n / c.perSide;
  if (c.format === 'robin' && sides < 3) return `Round robin needs at least 3 sides. You have ${sides}.`;
  if (c.format === 'knockout' && sides < 2) return `Knockout needs at least 2 sides. You have ${sides}.`;
  return null;
}

/** Default number of rounds for Americano and Mexicano: everyone partners everyone, up to 7 rounds. */
export const defaultRounds = (players: number): number => Math.max(3, Math.min(7, players - 1));

export type Plan =
  | { ok: false; error: string }
  | {
      ok: true;
      matches: number;
      rounds: number;
      courtsUsed: number;
      restingPerRound: number;
      perPlayerMin: number;
      perPlayerMax: number;
      minutes: number;
      sides: number;
      byes: number;
      /** Americano: extra matches needed so that no pair is missed (two players then play together twice). */
      extraMatches?: number;
    };

type Stage = { entries: ({ a: string[] | null; b: string[] | null } | { bye: string[] })[] };
type Slotted = { stage: number; entry: number; slot: number; court: number };

/** The knockout bracket: every stage, with first-round byes already moved on. */
function knockoutStages(teams: string[][], ratings: RatingOnly): Stage[] {
  const first = bracket(teams, ratings);
  const stages: Stage[] = [
    { entries: first.map(([a, b]) => (a && b ? { a, b } : { bye: (a || b) as string[] })) },
  ];
  let count = first.length;
  while (count > 1) {
    count >>= 1;
    stages.push({ entries: Array.from({ length: count }, () => ({ a: null, b: null })) });
  }
  if (stages.length > 1) {
    stages[0].entries.forEach((e, i) => {
      if (!('bye' in e)) return;
      const next = stages[1].entries[i >> 1] as { a: string[] | null; b: string[] | null };
      if (i % 2) next.b = e.bye; else next.a = e.bye;
    });
  }
  return stages;
}

/** Time slots for the knockout: a court never has two matches in one slot. */
function knockoutSlots(stages: Stage[], courts: number): { slots: Slotted[]; total: number } {
  const slots: Slotted[] = [];
  let slot = 0;
  stages.forEach((stage, s) => {
    let k = 0;
    stage.entries.forEach((e, i) => {
      if ('bye' in e) return;
      if (k % courts === 0) slot++;
      slots.push({ stage: s, entry: i, slot, court: (k % courts) + 1 });
      k++;
    });
  });
  return { slots, total: slot };
}

function drawFor(c: TournamentConfig, ratings: RatingOnly): DrawRound[] {
  if (isNear(c)) return nearDraw(c.playerIds, c.courts, c.mode, ratings, c.seed);
  if (c.format === 'americano') return partnerOnce(c.playerIds, c.courts, ratings, makeRng(c.seed), c.fair).rounds;
  if (c.format === 'mexicano')
    return [mexicanoRound(c.playerIds, c.courts, (id) => ratings[id].rating, {}, {}, makeRng(c.seed))];
  return roundRobin(makeTeams(c.playerIds, c.perSide, c.pairing, ratings), c.courts);
}

/** The live plan shown before a tournament is created. */
export function planTournament(c: TournamentConfig, ratings: RatingOnly): Plan {
  const error = configError(c);
  if (error) return { ok: false, error };
  const n = c.playerIds.length;
  const perRound = FORMATS[c.matchFormat].minutes + CHANGEOVER_MINUTES;
  if (c.format === 'americano') {
    const made = isNear(c) ? { rounds: nearDraw(c.playerIds, c.courts, c.mode, ratings, c.seed), repeats: 0 } : partnerOnce(c.playerIds, c.courts, ratings, makeRng(c.seed), c.fair);
    const counts: Record<string, number> = Object.fromEntries(c.playerIds.map((i) => [i, 0]));
    for (const r of made.rounds) for (const m of r.matches) for (const i of [...m.a, ...m.b]) counts[i]++;
    const played = Object.values(counts);
    return {
      ok: true, matches: made.rounds.reduce((t, r) => t + r.matches.length, 0), rounds: made.rounds.length,
      courtsUsed: Math.max(...made.rounds.map((r) => r.matches.length)),
      restingPerRound: Math.max(...made.rounds.map((r) => r.resting.length)),
      perPlayerMin: Math.min(...played), perPlayerMax: Math.max(...played), minutes: made.rounds.length * perRound,
      sides: n, byes: 0, extraMatches: made.repeats,
    };
  }
  if (c.format === 'stars') {
    const g = groupSizes(n, c.courts, c.top);
    const stars = starRounds(c.rounds, c.stars ?? 0).length;
    const topUsed = Math.min(g.topCourts, g.top >> 2);
    const lowUsed = Math.min(g.lowCourts, (n - g.top) >> 2);
    // A star match gives one seat on court 1 to a player of group 2.
    const each = [(topUsed * 4 * c.rounds - stars) / g.top, (lowUsed * 4 * c.rounds + stars) / (n - g.top)];
    return {
      ok: true, matches: (topUsed + lowUsed) * c.rounds, rounds: c.rounds, courtsUsed: topUsed + lowUsed,
      restingPerRound: n - (topUsed + lowUsed) * 4, perPlayerMin: Math.floor(Math.min(...each)), perPlayerMax: Math.ceil(Math.max(...each)),
      minutes: c.rounds * perRound, sides: n, byes: 0,
    };
  }
  if (isMixing(c.format)) {
    const courtsUsed = Math.min(c.courts, n >> 2);
    const seats = courtsUsed * 4 * c.rounds;
    return {
      ok: true, matches: courtsUsed * c.rounds, rounds: c.rounds, courtsUsed, restingPerRound: n - courtsUsed * 4,
      perPlayerMin: Math.floor(seats / n), perPlayerMax: Math.ceil(seats / n), minutes: c.rounds * perRound,
      sides: n, byes: 0,
    };
  }
  const teams = makeTeams(c.playerIds, c.perSide, c.pairing, ratings);
  if (c.format === 'robin') {
    const draw = roundRobin(teams, c.courts);
    const counts = teams.map(() => 0);
    const index = new Map(teams.map((t, i) => [t[0], i]));
    for (const r of draw) for (const m of r.matches) { counts[index.get(m.a[0])!]++; counts[index.get(m.b[0])!]++; }
    return {
      ok: true, matches: draw.reduce((t, r) => t + r.matches.length, 0), rounds: draw.length,
      courtsUsed: Math.max(...draw.map((r) => r.matches.length)),
      restingPerRound: Math.max(...draw.map((r) => r.resting.length)),
      perPlayerMin: Math.min(...counts), perPlayerMax: Math.max(...counts), minutes: draw.length * perRound,
      sides: teams.length, byes: 0,
    };
  }
  const stages = knockoutStages(teams, ratings);
  const { slots, total } = knockoutSlots(stages, c.courts);
  const byes = stages[0].entries.filter((e) => 'bye' in e).length;
  return {
    ok: true, matches: slots.length, rounds: total, courtsUsed: Math.min(c.courts, Math.max(1, stages[0].entries.length - byes, stages.length > 1 ? stages[1].entries.length : 0)),
    restingPerRound: 0, perPlayerMin: 1, perPlayerMax: stages.length - (byes === teams.length ? 1 : 0),
    minutes: total * perRound, sides: teams.length, byes,
  };
}

const blankMatch = (
  id: string, t: { id: string; matchFormat: Format; ranked: boolean }, a: (string | null)[], b: (string | null)[],
  round: number, court: number, at: number,
): Match => ({
  id, a, b, format: t.matchFormat, ranked: t.ranked, at, history: '', score: null, doneSeq: null, doneAt: null,
  tournamentId: t.id, round, court,
});

/** Make the tournament and all the matches that can be known now. */
export function buildTournament(
  c: TournamentConfig, ratings: RatingOnly, newId: () => string, now: number,
): { tournament: Tournament; matches: Match[] } {
  const error = configError(c);
  if (error) throw new Error(error);
  const perRoundMs = (FORMATS[c.matchFormat].minutes + CHANGEOVER_MINUTES) * 60000;
  const t: Tournament = {
    id: newId(), name: c.name, perSide: c.perSide, format: c.format, matchFormat: c.matchFormat, courts: c.courts,
    playerIds: c.playerIds.slice(), ranked: c.ranked, at: now, rounds: [], seed: c.seed,
  };
  const matches: Match[] = [];
  if (c.format === 'knockout') {
    t.teams = makeTeams(c.playerIds, c.perSide, c.pairing, ratings);
    const stages = knockoutStages(t.teams, ratings);
    const { slots } = knockoutSlots(stages, c.courts);
    const open = (): (string | null)[] => Array.from({ length: c.perSide }, () => null);
    t.rounds = stages.map((stage, s) => ({
      resting: [],
      matches: stage.entries.map((e, i): RoundEntry => {
        if ('bye' in e) return { bye: e.bye };
        const where = slots.find((x) => x.stage === s && x.entry === i)!;
        const m = blankMatch(newId(), t, e.a ?? open(), e.b ?? open(), where.slot, where.court, now + (where.slot - 1) * perRoundMs);
        matches.push(m);
        return { matchId: m.id };
      }),
    }));
    t.totalRounds = stages.length;
    return { tournament: t, matches };
  }
  if (c.format === 'stars') {
    // Group 1 first: the strongest by rating. Ties keep the order the players were picked in.
    const order = c.playerIds.map((id, i) => [id, i] as [string, number]).sort((x, y) => ratings[y[0]].rating - ratings[x[0]].rating || x[1] - y[1]).map((x) => x[0]);
    t.playerIds = order;
    t.top = groupSizes(order.length, c.courts, c.top).top;
    t.totalRounds = c.rounds;
    t.stars = starRounds(c.rounds, c.stars ?? 0).length;
    t.rounds = [toRound(starsRound(t, [], ratings), 0, t, matches, newId, now)];
    return { tournament: t, matches };
  }
  if (isMixing(c.format)) { t.mode = c.mode; if (c.format === 'mexicano') t.totalRounds = c.rounds; if (c.format === 'americano' && c.fair === 'worst') t.fair = 'worst'; }
  else t.teams = makeTeams(c.playerIds, c.perSide, c.pairing, ratings);
  const draw = drawFor(c, ratings);
  if (c.format !== 'mexicano') t.totalRounds = draw.length;
  t.rounds = draw.map((r, n) => toRound(r, n, t, matches, newId, now + n * perRoundMs));
  return { tournament: t, matches };
}

function toRound(r: DrawRound, index: number, t: Tournament, out: Match[], newId: () => string, at: number): TournamentRound {
  return {
    resting: r.resting,
    matches: r.matches.map((m) => {
      const match = blankMatch(newId(), t, m.a, m.b, index + 1, m.court, at);
      out.push(match);
      return { matchId: match.id };
    }),
  };
}

const started = (m: Match | undefined): boolean => !!m && (m.history.length > 0 || m.score !== null);
const winnersOf = (m: Match | undefined): string[] | null => {
  if (!m || !isDone(m)) return null;
  const w = winnerOf(m.score, m.format);
  return w === 0 ? m.a : w === 1 ? m.b : null;
};

/**
 * Bring tournaments in line with the results: knockout winners move on (or back out after an undo),
 * and Mexicano gets its next round when the current one is complete.
 */
export function syncTournaments(data: AppData, ratings: RatingOnly, newId: () => string, now: number): AppData {
  if (!data.tournaments.length) return data;
  let matches = data.matches;
  const byId = () => new Map(matches.map((m) => [m.id, m]));
  let changed = false;
  const tournaments = data.tournaments.map((t) => {
    if (t.format === 'knockout') {
      for (let s = 0; s + 1 < t.rounds.length; s++) {
        const map = byId();
        t.rounds[s].matches.forEach((e, i) => {
          const nextEntry = t.rounds[s + 1].matches[i >> 1];
          if (!('matchId' in nextEntry)) return;
          const next = map.get(nextEntry.matchId);
          if (!next || next.score !== null) return;
          const winners: (string | null)[] =
            ('bye' in e ? e.bye : winnersOf(map.get(e.matchId))) ?? Array.from({ length: t.perSide }, () => null);
          const side = i % 2 ? 'b' : 'a';
          if (next[side].join() === winners.join()) return;
          matches = matches.map((m) => (m.id === next.id ? { ...m, [side]: winners.slice() } : m));
          changed = true;
        });
      }
      return t;
    }
    if (!byRound(t.format) || !t.rounds.length) return t;
    const map = byId();
    const roundMatches = (r: TournamentRound) =>
      r.matches.map((e) => ('matchId' in e ? map.get(e.matchId) : undefined)).filter((m): m is Match => !!m);
    const complete = (r: TournamentRound) => roundMatches(r).every(isDone);
    const last = t.rounds[t.rounds.length - 1];
    // After an undo: the round drawn from a now-incomplete round goes away, as long as nobody started it.
    if (t.rounds.length > 1 && !complete(t.rounds[t.rounds.length - 2]) && !roundMatches(last).some(started)) {
      const gone = new Set(roundMatches(last).map((m) => m.id));
      matches = matches.filter((m) => !gone.has(m.id));
      changed = true;
      return { ...t, rounds: t.rounds.slice(0, -1) };
    }
    if (t.rounds.length >= (t.totalRounds ?? 0) || !complete(last)) return t;
    const active = activePlayers(t);
    if (active.length < 4) return t;
    const rows = standings(t, matches);
    const averages = new Map(rows.map((r) => [r.ids[0], r.played ? r.average : null]));
    const known = rows.filter((r) => r.played).map((r) => r.average);
    const middle = known.length ? known.reduce((x, y) => x + y, 0) / known.length : 0;
    const played: Record<string, number> = {};
    for (const r of rows) played[r.ids[0]] = r.played;
    const rested = Object.fromEntries(last.resting.map((i) => [i, true]));
    const rank = (id: string) => (averages.get(id) ?? middle) * 1e5 + (ratings[id]?.rating ?? 0);
    const draw = t.format === 'stars'
      ? starsRound(t, matches, ratings)
      : mexicanoRound(active, t.courts, rank, played, rested, makeRng((t.seed ?? 1) + t.rounds.length));
    const perRoundMs = (FORMATS[t.matchFormat].minutes + CHANGEOVER_MINUTES) * 60000;
    const added: Match[] = [];
    const round = toRound(draw, t.rounds.length, t, added, newId, Math.max(now, t.at + t.rounds.length * perRoundMs));
    matches = [...matches, ...added];
    changed = true;
    return { ...t, rounds: [...t.rounds, round] };
  });
  return changed ? { ...data, tournaments, matches } : data;
}

/** The players still in the tournament. */
export const activePlayers = (t: Tournament): string[] => t.playerIds.filter((i) => !t.withdrawn?.includes(i));

/**
 * A player can't continue (injury). Finished matches stay as they are, for everyone. A match that was
 * stopped, and every match not yet played, counts for nobody. Americano: the remaining matches are drawn
 * again for the players still in, so each still partners everyone they have not partnered yet.
 * Mexicano: the next rounds are drawn without them. Returns a message when it can't be done.
 */
export function withdrawPlayer(
  data: AppData, tournamentId: string, playerId: string, ratings: RatingOnly, newId: () => string, now: number,
): AppData | string {
  const t = data.tournaments.find((x) => x.id === tournamentId);
  if (!t || !t.playerIds.includes(playerId) || t.withdrawn?.includes(playerId)) return data;
  if (!isMixing(t.format)) return 'A player can only be taken out of an Americano, a Mexicano or Two groups. Here the sides are fixed.';
  return redraw(data, t, { ...t, withdrawn: [...(t.withdrawn ?? []), playerId] }, playerId, ratings, newId, now);
}

/**
 * Stop a tournament early. Finished matches stay and keep their points; every match not finished is
 * removed and counts for nobody; no further round is drawn. The table as it stands decides the winner.
 * Returns a message when it can't be done.
 */
export function endTournament(data: AppData, tournamentId: string): AppData | string {
  const t = data.tournaments.find((x) => x.id === tournamentId);
  if (!t) return data;
  if (t.format === 'knockout') return 'A knockout has no winner without its final, so it can\'t be ended early. Delete it, or play it out.';
  const mine = data.matches.filter((m) => m.tournamentId === t.id);
  if (!mine.some(isDone)) return 'No match has been played yet. Delete the tournament instead.';
  const gone = new Set(mine.filter((m) => !isDone(m)).map((m) => m.id));
  const rounds = t.rounds
    .map((r) => ({ ...r, matches: r.matches.filter((e) => !('matchId' in e) || !gone.has(e.matchId)) }))
    .filter((r) => r.matches.length > 0);
  const ended: Tournament = { ...t, rounds, ...(t.totalRounds !== undefined || byRound(t.format) ? { totalRounds: rounds.length } : {}) };
  return { ...data, tournaments: data.tournaments.map((x) => (x.id === t.id ? ended : x)), matches: data.matches.filter((m) => !gone.has(m.id)) };
}

/**
 * A player arrives after the start, or comes back after leaving. Finished matches stay as they are.
 * Americano: the matches not played yet are drawn again with them in, so they partner everyone once and
 * everyone else still partners whoever they have not partnered yet; with few matches left, some players
 * partner each other a second time to give the newcomer opponents. Mexicano: they are in from the next round.
 * The table is by average per match, so playing fewer or more matches than the others costs nothing.
 */
export function addPlayer(
  data: AppData, tournamentId: string, playerId: string, ratings: RatingOnly, newId: () => string, now: number,
): AppData | string {
  const t = data.tournaments.find((x) => x.id === tournamentId);
  if (!t || activePlayers(t).includes(playerId)) return data;
  if (!isMixing(t.format)) return 'A player can only be added to an Americano, a Mexicano or Two groups. Here the sides are fixed.';
  if (!ratings[playerId]) return 'This player is not on the ladder.';
  const back = t.playerIds.includes(playerId);
  const next: Tournament = back
    ? { ...t, withdrawn: t.withdrawn!.filter((i) => i !== playerId) }
    : { ...t, playerIds: [...t.playerIds, playerId], joined: [...(t.joined ?? []), playerId] };
  if (!next.withdrawn?.length) delete next.withdrawn;
  const out = redraw(data, t, next, playerId, ratings, newId, now);
  if (!byRound(t.format)) return out;
  // Mexicano and two groups: they count as having rested in the current round, so they are first in line for the next one.
  const made = out.tournaments.find((x) => x.id === t.id)!;
  const last = made.rounds.length - 1;
  const rounds = made.rounds.map((r, i) => (i === last && !r.resting.includes(playerId) ? { ...r, resting: [...r.resting, playerId] } : r));
  return { ...out, tournaments: out.tournaments.map((x) => (x.id === t.id ? { ...made, rounds } : x)) };
}

/** Rebuild what is still to play after `playerId` left or arrived: `t` is the tournament before, `next` after. */
function redraw(
  data: AppData, t: Tournament, next: Tournament, playerId: string, ratings: RatingOnly, newId: () => string, now: number,
): AppData {
  const active = activePlayers(next);
  const mine = data.matches.filter((m) => m.tournamentId === t.id);
  const has = (m: Match) => m.a.includes(playerId) || m.b.includes(playerId);
  // Americano draws everything again, so only finished matches and matches being played by others stay.
  const stays = (m: Match) => isDone(m) || (byRound(t.format) ? !has(m) : started(m) && !has(m));
  const gone = new Set(mine.filter((m) => !stays(m)).map((m) => m.id));
  const byId = new Map(mine.map((m) => [m.id, m]));
  const renumber = new Map<string, number>();
  const rounds: TournamentRound[] = [];
  for (const r of t.rounds) {
    const freed: string[] = [];
    const entries = r.matches.filter((e) => {
      if (!('matchId' in e) || !gone.has(e.matchId)) return true;
      const m = byId.get(e.matchId);
      if (m) for (const i of [...m.a, ...m.b]) if (i && i !== playerId) freed.push(i);
      return false;
    });
    if (!entries.length && t.format === 'americano') continue;
    for (const e of entries) if ('matchId' in e) renumber.set(e.matchId, rounds.length + 1);
    rounds.push({ matches: entries, resting: byRound(t.format) ? [...r.resting, ...freed] : r.resting });
  }
  const added: Match[] = [];
  if (t.format === 'americano') {
    const had: [string, string][] = [];
    for (const m of mine) if (!gone.has(m.id)) for (const s of [m.a, m.b]) if (s[0] && s[1]) had.push([s[0], s[1]]);
    const left = Math.max(1, (t.totalRounds ?? t.rounds.length) - rounds.length);
    const seedNow = (t.seed ?? 1) + (next.withdrawn?.length ?? 0) * 7919 + (next.joined?.length ?? 0) * 104729;
    const draw = isNear(t) && active.length >= 4 ? { rounds: nearDraw(active, t.courts, t.mode!, ratings, seedNow, left) } : partnerRest(active, t.courts, ratings, makeRng((t.seed ?? 1) + (next.withdrawn?.length ?? 0) * 7919 + (next.joined?.length ?? 0) * 104729), had, t.fair);
    const perRoundMs = (FORMATS[t.matchFormat].minutes + CHANGEOVER_MINUTES) * 60000;
    draw.rounds.forEach((r, n) => rounds.push(toRound(r, rounds.length, next, added, newId, now + n * perRoundMs)));
    next.totalRounds = rounds.length;
  } else if (active.length < 4) next.totalRounds = rounds.length;
  next.rounds = rounds;
  const matches = data.matches
    .filter((m) => !gone.has(m.id))
    .map((m) => (renumber.has(m.id) && m.round !== renumber.get(m.id) ? { ...m, round: renumber.get(m.id) } : m));
  return { ...data, tournaments: data.tournaments.map((x) => (x.id === t.id ? next : x)), matches: [...matches, ...added] };
}

/** Why a result can't be undone or edited, or null when it can. */
export function undoBlocked(data: AppData, match: Match): string | null {
  const t = data.tournaments.find((x) => x.id === match.tournamentId);
  if (!t) return null;
  const map = new Map(data.matches.map((m) => [m.id, m]));
  const reason = 'The next match has already started, so this result is locked.';
  if (t.format === 'knockout') {
    for (let s = 0; s + 1 < t.rounds.length; s++) {
      const i = t.rounds[s].matches.findIndex((e) => 'matchId' in e && e.matchId === match.id);
      if (i < 0) continue;
      const next = t.rounds[s + 1].matches[i >> 1];
      return 'matchId' in next && started(map.get(next.matchId)) ? reason : null;
    }
    return null;
  }
  if (byRound(t.format)) {
    const s = t.rounds.findIndex((r) => r.matches.some((e) => 'matchId' in e && e.matchId === match.id));
    const later = t.rounds.slice(s + 1).flatMap((r) => r.matches);
    return later.some((e) => 'matchId' in e && started(map.get(e.matchId)))
      ? 'The next round has already started, so this result is locked.'
      : null;
  }
  return null;
}

export type StandingRow = {
  ids: string[];
  played: number;
  wins: number;
  draws: number;
  losses: number;
  pointsFor: number;
  pointsAgainst: number;
  diff: number;
  average: number; // points per match
  /** Americano with less mixing: the level this player played at (see `standings`). */
  level?: number;
};

/** Standings. Americano and Mexicano: by average points per match, so resting costs nothing. Round robin: wins, then difference. */
/** How far results can move a player's level above or below their rating. */
const LEVEL_SWING = 200;

export function standings(t: Tournament, matches: Match[], ratings?: RatingOnly): StandingRow[] {
  const mixing = isMixing(t.format);
  const sides: string[][] = mixing ? t.playerIds.map((i) => [i]) : (t.teams ?? []);
  const rows = new Map<string, StandingRow>(
    sides.map((ids) => [ids[0], { ids, played: 0, wins: 0, draws: 0, losses: 0, pointsFor: 0, pointsAgainst: 0, diff: 0, average: 0 }]),
  );
  const teamKey = new Map<string, string>();
  for (const ids of sides) for (const i of ids) teamKey.set(i, ids[0]);
  for (const m of matches) {
    if (m.tournamentId !== t.id || !isDone(m)) continue;
    const w = winnerOf(m.score, m.format);
    const totals = [m.score.reduce((s, x) => s + x[0], 0), m.score.reduce((s, x) => s + x[1], 0)];
    ([[m.a, 0], [m.b, 1]] as [string[], 0 | 1][]).forEach(([ids, side]) => {
      const keys = mixing ? ids : [teamKey.get(ids[0]) ?? ids[0]];
      for (const k of keys) {
        const row = rows.get(k);
        if (!row) continue;
        row.played++;
        if (w === -1) row.draws++; else if (w === side) row.wins++; else row.losses++;
        row.pointsFor += totals[side];
        row.pointsAgainst += totals[1 - side];
      }
    });
  }
  const list = [...rows.values()];
  for (const r of list) { r.diff = r.pointsFor - r.pointsAgainst; r.average = r.played ? r.pointsFor / r.played : 0; }
  // Less mixing: players meet different opponents, so points alone would favour whoever plays the weakest
  // matches. The table goes by level instead: the player's rating, moved by how much better or worse than
  // expected they did. Expected is the share of games the ratings predict for the match; doing exactly as
  // expected changes nothing. The most a level can move is LEVEL_SWING for doing far better in every match,
  // so a silver who wins everything climbs towards gold, but does not pass a platinum who played to their level.
  const near = isNear(t) && !!ratings;
  if (near) {
    const sum = new Map<string, number>();
    const q = (i: string | null) => (i && ratings![i] ? ratings![i].rating : 0);
    for (const m of matches) {
      if (m.tournamentId !== t.id || !isDone(m)) continue;
      const totals = [m.score.reduce((s, x) => s + x[0], 0), m.score.reduce((s, x) => s + x[1], 0)];
      const all = totals[0] + totals[1];
      const gap = q(m.a[0]) + q(m.a[1]) - q(m.b[0]) - q(m.b[1]);
      const expected = Math.max(-1, Math.min(1, gap / 300));
      const share = all ? (totals[0] - totals[1]) / all : 0;
      for (const i of m.a) if (i) sum.set(i, (sum.get(i) ?? 0) + share - expected);
      for (const i of m.b) if (i) sum.set(i, (sum.get(i) ?? 0) - share + expected);
    }
    for (const r of list) if (r.played) r.level = Math.round(q(r.ids[0]) + (LEVEL_SWING * (sum.get(r.ids[0]) ?? 0)) / 2 / r.played); // share - expected runs from -2 to 2
  }
  const order = new Map(sides.map((ids, i) => [ids[0], i]));
  const tie = (x: StandingRow, y: StandingRow) => order.get(x.ids[0])! - order.get(y.ids[0])!;
  // Players who left are listed after those still playing.
  const left = (r: StandingRow) => (t.withdrawn?.includes(r.ids[0]) ? 1 : 0);
  return mixing
    ? list.sort((x, y) => left(x) - left(y) || (near ? (y.played ? 1 : 0) - (x.played ? 1 : 0) || (y.level ?? 0) - (x.level ?? 0) : 0) || y.average - x.average || y.wins - x.wins || y.diff - x.diff || tie(x, y))
    : list.sort((x, y) => y.wins - x.wins || y.diff - x.diff || y.pointsFor - x.pointsFor || tie(x, y));
}

export function tournamentProgress(t: Tournament, matches: Match[]): { done: number; total: number } {
  const mine = matches.filter((m) => m.tournamentId === t.id);
  const done = mine.filter(isDone).length;
  if (byRound(t.format)) {
    const drawn = t.rounds.reduce((n, r) => n + r.matches.length, 0);
    let perRound = t.withdrawn?.length || t.joined?.length ? Math.min(t.courts, activePlayers(t).length >> 2) : t.rounds[0]?.matches.length ?? 0;
    if (t.format === 'stars') {
      const g = groupSizes(t.playerIds.length, t.courts, t.top);
      const [top, low] = groupsOf(t);
      perRound = Math.min(g.topCourts, top.length >> 2) + Math.min(g.lowCourts, low.length >> 2);
    }
    return { done, total: drawn + perRound * Math.max(0, (t.totalRounds ?? t.rounds.length) - t.rounds.length) };
  }
  return { done, total: mine.length };
}

/** The winning player or side once everything is played, otherwise null. */
export function tournamentWinner(t: Tournament, matches: Match[], ratings?: RatingOnly): string[] | null {
  const { done, total } = tournamentProgress(t, matches);
  if (!total || done < total) return null;
  if (t.format === 'knockout') {
    const final = t.rounds[t.rounds.length - 1]?.matches[0];
    if (!final) return null;
    if ('bye' in final) return final.bye;
    return winnersOf(matches.find((m) => m.id === final.matchId));
  }
  const rows = standings(t, matches, ratings);
  // Two groups: the winner is the best of group 1.
  if (t.format === 'stars') return rows.find((r) => t.playerIds.indexOf(r.ids[0]) < (t.top ?? 0))?.ids ?? null;
  return rows[0]?.ids ?? null;
}

export function stageName(t: Tournament, index: number): string {
  if (t.format !== 'knockout') return `Round ${index + 1}`;
  const left = t.rounds.length - index;
  return left === 1 ? 'Final' : left === 2 ? 'Semi-finals' : left === 3 ? 'Quarter-finals' : `Round of ${2 ** left}`;
}
