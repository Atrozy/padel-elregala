import { TIERS } from './constants';
import { computeLadder } from './rating';
import type { AppData, Match, Player, SavedStats } from './types';

const sameStats = (x: SavedStats | undefined, y: SavedStats): boolean =>
  !!x && x.rating === y.rating && x.rank === y.rank && x.played === y.played && x.wins === y.wins && x.draws === y.draws && x.losses === y.losses;
const samePoints = (x: Record<string, number> | undefined, y: Record<string, number> | undefined): boolean => {
  if (!x || !y) return x === y;
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => x[k] === y[k]);
};

/**
 * The outcome of the replay, put on the players (`stats`) and on the finished matches (`points`), so it can be
 * saved in the database. Whatever is already right keeps its object, and when everything is right the same
 * data comes back.
 */
export function withStats<T extends Pick<AppData, 'players' | 'matches' | 'settings'>>(data: T): T {
  const ladder = computeLadder(data);
  let touched = false;
  const players = data.players.map((p): Player => {
    const s = ladder.ratings[p.id];
    const stats: SavedStats = {
      rating: s.rating, rank: TIERS[s.tier].name, played: s.wins + s.draws + s.losses, wins: s.wins, draws: s.draws, losses: s.losses,
    };
    if (sameStats(p.stats, stats)) return p;
    touched = true;
    return { ...p, stats };
  });
  const matches = data.matches.map((m): Match => {
    const rated = ladder.rated[m.id];
    const points = rated ? Object.fromEntries(Object.entries(rated.perPlayer).map(([id, c]) => [id, c.delta])) : undefined;
    if (samePoints(m.points, points)) return m;
    touched = true;
    const { points: _old, ...rest } = m;
    return points ? { ...rest, points } : rest;
  });
  return touched ? { ...data, players, matches } : data;
}
