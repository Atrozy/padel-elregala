import { tierOfRating } from './constants';
import { average } from './rng';
import { isDone } from './rating';
import type { Match, Side, Tier } from './types';

type RatingOnly = Record<string, { rating: number }>;
type SideOnly = Record<string, { side: Side }>;
export type Split = { a: string[]; b: string[]; gap: number };

const pairKey = (i: string, j: string): string => (i < j ? i + '|' + j : j + '|' + i);

/** The best of the three ways to make two teams of two (or the only way for 1v1). */
export function splitTeams(ids: string[], ratings: RatingOnly, players: SideOnly): Split {
  if (ids.length === 2)
    return { a: [ids[0]], b: [ids[1]], gap: Math.abs(ratings[ids[0]].rating - ratings[ids[1]].rating) };
  const [a, b, c, d] = ids;
  const options: [string[], string[]][] = [[[a, b], [c, d]], [[a, c], [b, d]], [[a, d], [b, c]]];
  let best: (Split & { cost: number }) | null = null;
  for (const [x, y] of options) {
    const gap = Math.abs(average(x.map((i) => ratings[i].rating)) - average(y.map((i) => ratings[i].rating)));
    // Avoid two left-side or two right-side players in one team when pairings are close.
    const sameSide =
      [x, y].filter((t) => players[t[0]].side !== 'Both' && players[t[0]].side === players[t[1]].side).length * 25;
    if (!best || gap + sameSide < best.cost) best = { a: x, b: y, gap, cost: gap + sameSide };
  }
  return { a: best!.a, b: best!.b, gap: best!.gap };
}

/** How often each pair of players met in the latest finished matches. */
export function recentMeetings(matches: Match[], latest = 12): Record<string, number> {
  const met: Record<string, number> = {};
  const done = matches.filter(isDone).sort((x, y) => y.doneSeq - x.doneSeq).slice(0, latest);
  for (const m of done) {
    const ids = [...m.a, ...m.b];
    for (const i of ids) for (const j of ids) if (i < j) met[pairKey(i, j)] = (met[pairKey(i, j)] || 0) + 1;
  }
  return met;
}

/**
 * Fill a match: choose the closest-level players from the pool, then the fairest teams.
 * `have` are players already in the match, `need` is 2 or 4. Returns null when the pool is too small.
 */
export function fillMatch(
  have: string[],
  need: number,
  pool: string[],
  ratings: RatingOnly,
  players: SideOnly,
  met: Record<string, number>,
  jitter: () => number = () => 0,
): (Split & { cost: number }) | null {
  const k = need - have.length;
  if (k < 0 || pool.length < k) return null;
  const mid = have.length ? average(have.map((i) => ratings[i].rating)) : average(pool.map((i) => ratings[i].rating));
  const candidates = pool
    .map((i) => [i, Math.abs(ratings[i].rating - mid) + jitter() * 160] as [string, number])
    .sort((x, y) => x[1] - y[1])
    .slice(0, 11)
    .map((x) => x[0]);
  let best: (Split & { cost: number }) | null = null;
  const go = (chosen: string[], from: number) => {
    if (chosen.length === k) {
      const ids = [...have, ...chosen];
      const t = splitTeams(ids, ratings, players);
      const rs = ids.map((i) => ratings[i].rating);
      let cost = t.gap + (Math.max(...rs) - Math.min(...rs)) * 0.35 + jitter() * 60;
      for (const i of ids) for (const j of ids) if (i < j) cost += 8 * (met[pairKey(i, j)] || 0);
      if (!best || cost < best.cost) best = { ...t, cost };
      return;
    }
    for (let i = from; i < candidates.length; i++) go([...chosen, candidates[i]], i + 1);
  };
  go([], 0);
  return best;
}

/** The level of a match: the tier of the average rating of its players. */
export const matchLevel = (ids: string[], ratings: RatingOnly): Tier =>
  tierOfRating(average(ids.map((i) => ratings[i].rating)));

/** "Big gap": the player is more than one tier away from the match level. Still allowed. */
export const isBigGap = (playerTier: Tier, level: Tier): boolean => Math.abs(playerTier - level) > 1;
