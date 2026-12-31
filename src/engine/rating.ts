import { CLOSE_WIN, FORMATS, START_RATING, TIERS, maxFor, pointRules, tierOfRating } from './constants';
import { average } from './rng';
import { winnerOf } from './scoring';
import type { AppData, Format, Match, SetScore, Settings, Team, Tier } from './types';

export type Result = 'w' | 'l' | 'd';

/** One player's place on the ladder after replaying every result. */
export type PlayerState = {
  rating: number;
  tier: Tier;
  ranked: number; // ranked matches played
  wins: number;
  losses: number;
  draws: number;
  gamesFor: number;
  gamesAgainst: number;
  line: number[]; // rating after each ranked match, starting with the first rating
  form: Result[];
};
export type Ratings = Record<string, PlayerState>;

export type PlayerChange = { delta: number; from?: number; to?: number; tierFrom?: Tier; tierTo?: Tier };

/** How one match was rated: the "Why this many" breakdown. */
export type MatchRating = {
  winChanceA: number;
  level: Tier;
  /** The most one player can move in this match. */
  max: number;
  /** 1 unless the score counts: then 0.6 for the closest win up to 1 for a whitewash. */
  scoreFactor: number;
  /** Points per player before rounding and before sharing between partners. */
  each: number;
  counts: boolean; // false for 1v1 when 1v1 is switched off
  winner: Team | -1;
  totalA: number;
  totalB: number;
  /** Doubles: the part of the pair's loss each player carries (0.3 to 0.7). Their part of a win is the partner's number. */
  lossShare: Record<string, number>;
  perPlayer: Record<string, PlayerChange>;
};

/**
 * The chance to win, from the two sides' average points. For pairs this is the same as comparing
 * the two totals: 800 points of total (400 each) is ten-to-one odds.
 * Rounded, because JavaScript engines differ in the last digit.
 */
export const winChance = (own: number, opponent: number): number =>
  Math.round(1e9 / (1 + 10 ** ((opponent - own) / 400))) / 1e9;

/**
 * Partners don't move the same. The higher-rated partner was expected to carry the pair,
 * so they take more of a loss and less of a win: 50/50 for equal partners, about 61/39 when
 * 200 points apart, and never more than 70/30.
 */
export const lossShareFor = (own: number, partner: number): number =>
  Math.min(0.7, Math.max(0.3, Math.round(1e6 / (1 + 10 ** ((partner - own) / 1000))) / 1e6));

/** How big the win was: 0 for the closest possible, 1 for a whitewash. */
export function marginOf(format: Format, totalWinner: number, totalLoser: number): number {
  const need = FORMATS[format].games;
  if (need && need > 1) return Math.min(1, Math.max(0, (totalWinner - totalLoser - 1) / (need - 1)));
  return totalWinner + totalLoser ? Math.min(1, Math.max(0, (totalWinner - totalLoser) / (totalWinner + totalLoser))) : 0;
}

type RateInput = { a: string[]; b: string[]; format: Format };
type RatingOnly = Record<string, { rating: number }>;
type RateSettings = Pick<Settings, 'singlesCount' | 'maxPoints' | 'scoreCounts' | 'partnerSplit'>;

/**
 * One finished match -> points for each player. Does not change anything.
 * points = max for the match length x (1 - the winners' chance), times 0.6 to 1 for the score when that counts.
 */
export function rateMatch(match: RateInput, ratings: RatingOnly, settings: RateSettings, score: SetScore[]): MatchRating {
  const rules = pointRules(settings);
  const max = maxFor(match.format, rules);
  const ra = average(match.a.map((i) => ratings[i].rating));
  const rb = average(match.b.map((i) => ratings[i].rating));
  const winChanceA = winChance(ra, rb);
  const level = tierOfRating(average([...match.a, ...match.b].map((i) => ratings[i].rating)));
  const winner = winnerOf(score, match.format) ?? -1;
  const totalA = score.reduce((t, s) => t + s[0], 0);
  const totalB = score.reduce((t, s) => t + s[1], 0);
  const counts = match.a.length > 1 || settings.singlesCount;
  const winnersChance = winner === 1 ? 1 - winChanceA : winChanceA;
  const scoreFactor = winner === -1 || !rules.scoreCounts ? 1
    : CLOSE_WIN + (1 - CLOSE_WIN) * marginOf(match.format, winner ? totalB : totalA, winner ? totalA : totalB);
  // A draw has no winner: even teams stay put, and the outsiders take from the favourites.
  const each = !counts ? 0 : winner === -1 ? Math.abs(max * (0.5 - winChanceA)) : max * (1 - winnersChance) * scoreFactor;
  const signA = winner === -1 ? (winChanceA > 0.5 ? -1 : 1) : winner ? -1 : 1;
  const perPlayer: Record<string, PlayerChange> = {};
  const lossShare: Record<string, number> = {};
  const sides: [string[], number][] = [[match.a, signA], [match.b, -signA]];
  for (const [ids, sign] of sides) {
    if (ids.length !== 2) { for (const i of ids) { perPlayer[i] = { delta: sign * Math.round(each) || 0 }; lossShare[i] = 1 / ids.length; } continue; }
    const [x, y] = ids;
    lossShare[x] = rules.partnerSplit && winner !== -1 ? lossShareFor(ratings[x].rating, ratings[y].rating) : 0.5;
    lossShare[y] = 1 - lossShare[x];
    // The pair's points are shared out, so winners still gain exactly what losers lose.
    // Nobody moves more than the match maximum: the partner takes the rest.
    const pair = Math.round(each * 2);
    const first = Math.max(pair - max, Math.min(max, Math.round(pair * (sign < 0 ? lossShare[x] : lossShare[y]))));
    perPlayer[x] = { delta: sign * first || 0 };
    perPlayer[y] = { delta: sign * (pair - first) || 0 };
  }
  return { winChanceA, level, max, scoreFactor, each, counts, winner, totalA, totalB, lossShare, perPlayer };
}

/** A match counts once it has a score and every seat is taken. */
export const isDone = (m: Match): m is Match & { score: SetScore[]; doneSeq: number; a: string[]; b: string[] } =>
  m.doneSeq !== null && m.score !== null && m.a.every(Boolean) && m.b.every(Boolean);

export type Ladder = { ratings: Ratings; rated: Record<string, MatchRating> };

/** Replay every result from the starting tiers, so edits and undo are always right. */
export function computeLadder(data: Pick<AppData, 'players' | 'matches' | 'settings'>): Ladder {
  const ratings: Ratings = {};
  const rated: Record<string, MatchRating> = {};
  for (const p of data.players) {
    const start = START_RATING[p.start];
    ratings[p.id] = {
      rating: start, tier: p.start, ranked: 0, wins: 0, losses: 0, draws: 0,
      gamesFor: 0, gamesAgainst: 0, line: [start], form: [],
    };
  }
  const done = data.matches.filter(isDone).sort((x, y) => x.doneSeq - y.doneSeq);
  for (const m of done) {
    if ([...m.a, ...m.b].some((i) => !ratings[i])) continue;
    const x = rateMatch(m, ratings, data.settings, m.score);
    rated[m.id] = x;
    const sides: [string[], Team][] = [[m.a, 0], [m.b, 1]];
    for (const [ids, side] of sides) {
      for (const i of ids) {
        const p = ratings[i];
        const res: Result = x.winner === -1 ? 'd' : x.winner === side ? 'w' : 'l';
        if (res === 'w') p.wins++; else if (res === 'l') p.losses++; else p.draws++;
        p.form.push(res);
        p.gamesFor += side ? x.totalB : x.totalA;
        p.gamesAgainst += side ? x.totalA : x.totalB;
        const change = x.perPlayer[i];
        if (!m.ranked) { change.delta = 0; continue; }
        change.from = p.rating;
        change.tierFrom = p.tier;
        p.rating = Math.max(0, p.rating + change.delta);
        p.ranked++;
        while (p.tier < 4 && p.rating >= TIERS[p.tier + 1].from) p.tier = (p.tier + 1) as Tier;
        while (p.tier > 0 && p.rating < TIERS[p.tier].from - data.settings.cushion) p.tier = (p.tier - 1) as Tier;
        change.to = p.rating;
        change.tierTo = p.tier;
        p.line.push(p.rating);
      }
    }
  }
  return { ratings, rated };
}

/** What a player on each side could win, shown before a match: [closest win, biggest win], before sharing between partners. */
export function stakes(a: string[], b: string[], ratings: RatingOnly, counts: boolean, format: Format, settings: RateSettings) {
  const rules = pointRules(settings);
  const max = maxFor(format, rules);
  const chanceA = winChance(average(a.map((i) => ratings[i].rating)), average(b.map((i) => ratings[i].rating)));
  const range = (winnersChance: number): [number, number] => {
    const top = max * (1 - winnersChance);
    return counts ? [Math.round(top * (rules.scoreCounts ? CLOSE_WIN : 1)), Math.round(top)] : [0, 0];
  };
  return { chanceA, chanceB: 1 - chanceA, aWins: range(chanceA), bWins: range(1 - chanceA) };
}
