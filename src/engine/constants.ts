import type { Format, MaxPoints, Settings, StartTier, Tier } from './types';

export const TIERS: { key: string; name: string; from: number }[] = [
  { key: 'bronze', name: 'Bronze', from: 0 },
  { key: 'silver', name: 'Silver', from: 1000 },
  { key: 'gold', name: 'Gold', from: 1200 },
  { key: 'platinum', name: 'Platinum', from: 1400 },
  { key: 'diamond', name: 'Diamond', from: 1600 },
];

/** The most one player wins or loses in a match, unless the admins change it in Settings. */
export const DEFAULT_MAX: MaxPoints = { g3: 30, g5: 40, g7: 50, g9: 60 };
export const MAX_LIMITS = { min: 10, max: 100, step: 5 };
/** The older formats borrow the maximum of the games format closest in length. */
const MAX_KEY: Record<Format, keyof MaxPoints> = { g3: 'g3', g5: 'g5', g7: 'g7', g9: 'g9', bo3: 'g9', set: 'g5', p32: 'g5', p24: 'g5', p16: 'g3' };
export type PointRules = { maxPoints: MaxPoints; scoreCounts: boolean; partnerSplit: boolean };
/** The points settings with the defaults filled in. */
export const pointRules = (s: Pick<Settings, 'maxPoints' | 'scoreCounts' | 'partnerSplit'>): PointRules => ({
  maxPoints: { ...DEFAULT_MAX, ...(s.maxPoints ?? {}) },
  scoreCounts: s.scoreCounts ?? false,
  partnerSplit: s.partnerSplit ?? true,
});
export const maxFor = (format: Format, rules: PointRules): number => rules.maxPoints[MAX_KEY[format]];
/** With "score counts" on, the closest possible win is worth this part of a whitewash. */
export const CLOSE_WIN = 0.6;

/** New players start in Silver, Gold or Platinum. */
export const START_RATING: Record<StartTier, number> = { 1: 1100, 2: 1300, 3: 1500 };

/** `games`: games needed to win a best-of-N-games match. `sets`: sets needed. `points`: points played in total. */
export type FormatInfo = { name: string; short: string; minutes: number; sets?: number; points?: number; games?: number };
export const FORMATS: Record<Format, FormatInfo> = {
  g3: { name: 'Best of 3 games', short: 'Best of 3', minutes: 10, games: 2 },
  g5: { name: 'Best of 5 games', short: 'Best of 5', minutes: 16, games: 3 },
  g7: { name: 'Best of 7 games', short: 'Best of 7', minutes: 22, games: 4 },
  g9: { name: 'Best of 9 games', short: 'Best of 9', minutes: 28, games: 5 },
  bo3: { name: 'Best of 3 sets', short: 'Best of 3', minutes: 80, sets: 2 },
  set: { name: 'One set', short: 'One set', minutes: 35, sets: 1 },
  p32: { name: '32 points', short: '32 pts', minutes: 20, points: 32 },
  p24: { name: '24 points', short: '24 pts', minutes: 15, points: 24 },
  p16: { name: '16 points', short: '16 pts', minutes: 11, points: 16 },
};
/** What can be chosen for a new match or tournament. The older formats stay readable for matches already played. */
export const FORMAT_ORDER: Format[] = ['g3', 'g5', 'g7', 'g9'];
export const POINT_FORMATS: Format[] = ['p32', 'p24', 'p16'];
export const SET_FORMATS: Format[] = ['bo3', 'set'];
export const isPointsFormat = (f: Format): boolean => FORMATS[f].points !== undefined;

/** Minutes between tournament rounds. */
export const CHANGEOVER_MINUTES = 3;

export const tierOfRating = (rating: number): Tier =>
  rating >= 1600 ? 4 : rating >= 1400 ? 3 : rating >= 1200 ? 2 : rating >= 1000 ? 1 : 0;
