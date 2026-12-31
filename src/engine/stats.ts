import { isDone, type Ladder, type PlayerState } from './rating';
import type { Match } from './types';

/** Rating change over the last `n` ranked matches. */
export const recentChange = (p: PlayerState, n = 5): number =>
  p.line[p.line.length - 1] - p.line[Math.max(0, p.line.length - 1 - n)];

export const winRate = (p: PlayerState): number | null => {
  const total = p.wins + p.losses + p.draws;
  return total ? Math.round((100 * p.wins) / total) : null;
};

export type Versus = { id: string; matches: number; wins: number; losses: number };
export type PlayerStats = { history: Match[]; bestPartner: Versus | null; toughestOpponent: Versus | null };

/** Match history (newest first), best partner and toughest opponent for one player. */
export function playerStats(playerId: string, matches: Match[], ladder: Ladder): PlayerStats {
  const history = matches
    .filter((m) => isDone(m) && (m.a.includes(playerId) || m.b.includes(playerId)))
    .sort((x, y) => (y.doneSeq ?? 0) - (x.doneSeq ?? 0));
  const partners = new Map<string, Versus>();
  const opponents = new Map<string, Versus>();
  const bump = (map: Map<string, Versus>, id: string, won: boolean, lost: boolean) => {
    const v = map.get(id) ?? { id, matches: 0, wins: 0, losses: 0 };
    v.matches++;
    if (won) v.wins++;
    if (lost) v.losses++;
    map.set(id, v);
  };
  for (const m of history) {
    const rated = ladder.rated[m.id];
    if (!rated) continue;
    const mySide = m.a.includes(playerId) ? 0 : 1;
    const mine = (mySide ? m.b : m.a) as string[];
    const theirs = (mySide ? m.a : m.b) as string[];
    const won = rated.winner === mySide;
    const lost = rated.winner !== -1 && !won;
    for (const i of mine) if (i !== playerId) bump(partners, i, won, lost);
    for (const i of theirs) bump(opponents, i, won, lost);
  }
  const bestPartner =
    [...partners.values()].filter((v) => v.wins > 0)
      .sort((x, y) => y.wins - x.wins || y.wins / y.matches - x.wins / x.matches)[0] ?? null;
  const toughestOpponent =
    [...opponents.values()].filter((v) => v.losses > 0)
      .sort((x, y) => y.losses - x.losses || y.losses / y.matches - x.losses / x.matches)[0] ?? null;
  return { history, bestPartner, toughestOpponent };
}

/** A record between two players: how often, who won, and what it did to the first player's rating. */
export type Record2 = { matches: Match[]; wins: number; losses: number; draws: number; gamesFor: number; gamesAgainst: number; points: number };
const emptyRecord = (): Record2 => ({ matches: [], wins: 0, losses: 0, draws: 0, gamesFor: 0, gamesAgainst: 0, points: 0 });
const sideOf = (m: Match, id: string): 0 | 1 => (m.a.includes(id) ? 0 : 1);
function addTo(r: Record2, m: Match, playerId: string, ladder: Ladder): void {
  const rated = ladder.rated[m.id];
  if (!rated) return;
  const side = sideOf(m, playerId);
  r.matches.push(m);
  if (rated.winner === -1) r.draws++; else if (rated.winner === side) r.wins++; else r.losses++;
  r.gamesFor += side ? rated.totalB : rated.totalA;
  r.gamesAgainst += side ? rated.totalA : rated.totalB;
  r.points += rated.perPlayer[playerId]?.delta ?? 0;
}

/** Me and one other player: the matches we played against each other, and the ones we played as partners. Newest first. */
export function headToHead(meId: string, otherId: string, matches: Match[], ladder: Ladder): { against: Record2; together: Record2 } {
  const against = emptyRecord();
  const together = emptyRecord();
  const both = matches
    .filter((m) => isDone(m) && [...m.a, ...m.b].includes(meId) && [...m.a, ...m.b].includes(otherId))
    .sort((x, y) => (y.doneSeq ?? 0) - (x.doneSeq ?? 0));
  for (const m of both) addTo(sideOf(m, meId) === sideOf(m, otherId) ? together : against, m, meId, ladder);
  return { against, together };
}

export type Met = { id: string; against: Record2; together: Record2 };
/** Everyone this player has shared a court with, most matches first. */
export function everyoneMet(playerId: string, matches: Match[], ladder: Ladder): Met[] {
  const ids = new Set<string>();
  for (const m of matches) {
    if (!isDone(m) || !(m.a.includes(playerId) || m.b.includes(playerId))) continue;
    for (const i of [...m.a, ...m.b]) if (i !== playerId) ids.add(i);
  }
  return [...ids]
    .map((id) => ({ id, ...headToHead(playerId, id, matches, ladder) }))
    .sort((x, y) => y.against.matches.length + y.together.matches.length - (x.against.matches.length + x.together.matches.length));
}

export type Insights = {
  place: number; of: number;
  best: number; lowest: number;
  streak: { kind: 'w' | 'l' | 'd' | null; length: number }; longestWinStreak: number;
  gamesFor: number; gamesAgainst: number;
  last5: number;
  biggestWin: { match: Match; points: number } | null; worstLoss: { match: Match; points: number } | null;
  /** Wins against a side that was the favourite, and losses as the favourite. */
  upsets: number; slips: number;
  /** Matches decided by the last game. */
  closeWins: number; closeLosses: number;
  bestPartner: Met | null; hardestPartner: Met | null; favouriteOpponent: Met | null; toughestOpponent: Met | null;
};

/** Numbers worth showing on a profile. */
export function insights(playerId: string, matches: Match[], ladder: Ladder): Insights | null {
  const state = ladder.ratings[playerId];
  if (!state) return null;
  const order = Object.entries(ladder.ratings).sort((x, y) => y[1].rating - x[1].rating).map(([id]) => id);
  const mine = matches.filter((m) => isDone(m) && (m.a.includes(playerId) || m.b.includes(playerId)) && ladder.rated[m.id]).sort((x, y) => (x.doneSeq ?? 0) - (y.doneSeq ?? 0));
  let longest = 0;
  let run = 0;
  let upsets = 0, slips = 0, closeWins = 0, closeLosses = 0;
  let biggestWin: Insights['biggestWin'] = null;
  let worstLoss: Insights['worstLoss'] = null;
  for (const m of mine) {
    const rated = ladder.rated[m.id];
    const side = sideOf(m, playerId);
    const won = rated.winner === side;
    const lost = rated.winner !== -1 && !won;
    run = won ? run + 1 : 0;
    longest = Math.max(longest, run);
    const chance = side ? 1 - rated.winChanceA : rated.winChanceA;
    if (won && chance < 0.45) upsets++;
    if (lost && chance > 0.55) slips++;
    const close = Math.abs(rated.totalA - rated.totalB) === 1;
    if (close && won) closeWins++;
    if (close && lost) closeLosses++;
    const points = rated.perPlayer[playerId]?.delta ?? 0;
    if (points > 0 && (!biggestWin || points > biggestWin.points)) biggestWin = { match: m, points };
    if (points < 0 && (!worstLoss || points < worstLoss.points)) worstLoss = { match: m, points };
  }
  const form = state.form;
  const last = form.length ? form[form.length - 1] : null;
  let length = 0;
  for (let i = form.length - 1; i >= 0 && form[i] === last; i--) length++;
  const met = everyoneMet(playerId, matches, ladder);
  const rate = (r: Record2) => (r.matches.length ? r.wins / r.matches.length : 0);
  const pick = (key: 'against' | 'together', best: boolean): Met | null => {
    const list = met.filter((x) => x[key].matches.length >= 2);
    if (!list.length) return null;
    const sortedList = list.sort((x, y) => (best ? rate(y[key]) - rate(x[key]) : rate(x[key]) - rate(y[key])) || y[key].matches.length - x[key].matches.length);
    return sortedList[0];
  };
  const bestPartner = pick('together', true);
  const hardestPartner = pick('together', false);
  const favouriteOpponent = pick('against', true);
  const toughestOpponent = pick('against', false);
  return {
    place: order.indexOf(playerId) + 1, of: order.length,
    best: Math.max(...state.line), lowest: Math.min(...state.line),
    streak: { kind: last, length }, longestWinStreak: longest,
    gamesFor: state.gamesFor, gamesAgainst: state.gamesAgainst, last5: recentChange(state),
    biggestWin, worstLoss, upsets, slips, closeWins, closeLosses,
    // The "least" ones only when the record really is a losing one.
    bestPartner, hardestPartner: hardestPartner && hardestPartner.id !== bestPartner?.id && rate(hardestPartner.together) < 0.5 ? hardestPartner : null,
    favouriteOpponent, toughestOpponent: toughestOpponent && toughestOpponent.id !== favouriteOpponent?.id && rate(toughestOpponent.against) < 0.5 ? toughestOpponent : null,
  };
}
