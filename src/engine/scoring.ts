import { FORMATS } from './constants';
import type { Format, SetScore, Team } from './types';

/** The state of a match that is scored one point at a time. */
export type LiveState = {
  sets: SetScore[];
  games: SetScore;
  points: SetScore;
  tiebreak: boolean;
  done: boolean;
  pointsPlayed: number;
  gamesPlayed: number;
};

export const freshState = (): LiveState => ({
  sets: [],
  games: [0, 0],
  points: [0, 0],
  tiebreak: false,
  done: false,
  pointsPlayed: 0,
  gamesPlayed: 0,
});

/** Give one point to a side. Changes and returns the same state. */
export function addPoint(s: LiveState, side: Team, format: Format, goldenPoint: boolean): LiveState {
  if (s.done) return s;
  const info = FORMATS[format];
  const other = (1 - side) as Team;
  s.pointsPlayed++;
  s.points[side]++;
  if (info.points) {
    if (s.pointsPlayed >= info.points) s.done = true;
    return s;
  }
  const lead = s.points[side] - s.points[other];
  const wonGame = s.tiebreak
    ? s.points[side] >= 7 && lead >= 2
    : s.points[side] >= 4 && (lead >= 2 || (goldenPoint && s.points[other] >= 3));
  if (!wonGame) return s;
  s.points = [0, 0];
  s.games[side]++;
  s.gamesPlayed++;
  if (info.games) {
    // Best of N games: the first side to win more than half of them wins the match.
    if (s.games[side] >= info.games) s.done = true;
    return s;
  }
  if (s.tiebreak || (s.games[side] >= 6 && s.games[side] - s.games[other] >= 2)) {
    s.sets.push(s.games);
    s.games = [0, 0];
    s.tiebreak = false;
    const setsWon = s.sets.filter((x) => x[side] > x[other]).length;
    if (setsWon >= (info.sets ?? 1)) s.done = true;
  } else if (s.games[0] === 6 && s.games[1] === 6) {
    s.tiebreak = true;
  }
  return s;
}

/** Replay a point history ('0' = team A, '1' = team B). */
export const replayPoints = (history: string, format: Format, goldenPoint: boolean): LiveState =>
  [...history].reduce((s, c) => addPoint(s, (c === '1' ? 1 : 0) as Team, format, goldenPoint), freshState());

export const finalScore = (s: LiveState, format: Format): SetScore[] =>
  FORMATS[format].points ? [[s.points[0], s.points[1]]]
    : FORMATS[format].games ? [[s.games[0], s.games[1]]]
    : s.sets.map((x) => [x[0], x[1]] as SetScore);

export const isValidSet = ([a, b]: SetScore): boolean => {
  const high = Math.max(a, b);
  const low = Math.min(a, b);
  return (high === 6 && low <= 4) || (high === 7 && (low === 5 || low === 6));
};

/** 0 = team A won, 1 = team B won, -1 = draw, null = no score. */
export function winnerOf(score: SetScore[] | null, format: Format): Team | -1 | null {
  if (!score || !score.length) return null;
  if (FORMATS[format].points || FORMATS[format].games) {
    const [a, b] = score[0];
    return a === b ? -1 : a > b ? 0 : 1;
  }
  const a = score.filter((s) => s[0] > s[1]).length;
  const b = score.length - a;
  return a > b ? 0 : 1;
}

/** Check a typed result. Returns null when fine, or a short message that says what is wrong. */
export function checkScore(score: SetScore[], format: Format): string | null {
  const info = FORMATS[format];
  const whole = (n: number) => Number.isInteger(n) && n >= 0;
  if (score.some(([a, b]) => !whole(a) || !whole(b))) return 'Scores must be whole numbers.';
  if (info.points) {
    if (score.length !== 1) return 'Enter one score for each team.';
    const [a, b] = score[0];
    if (a + b !== info.points) return `The two scores must add up to ${info.points}. They add up to ${a + b}.`;
    return null;
  }
  if (info.games) {
    if (score.length !== 1) return 'Enter the games each team won.';
    const [a, b] = score[0];
    const high = Math.max(a, b);
    const low = Math.min(a, b);
    if (high !== info.games || low >= info.games)
      return `${info.name}: the winners have ${info.games} games and the losers 0 to ${info.games - 1}. ${a}-${b} can't be the result.`;
    return null;
  }
  const need = info.sets ?? 1;
  if (!score.length) return 'Enter the score.';
  const won: [number, number] = [0, 0];
  for (let i = 0; i < score.length; i++) {
    if (won[0] >= need || won[1] >= need) return `Set ${i + 1} can't be played: the match was already won.`;
    if (!isValidSet(score[i]))
      return `Set ${i + 1} can't end ${score[i][0]}-${score[i][1]}. A set ends 6-0 to 6-4, 7-5 or 7-6.`;
    won[score[i][0] > score[i][1] ? 0 : 1]++;
  }
  if (won[0] < need && won[1] < need)
    return need === 1 ? 'Enter the set score.' : `Nobody has won 2 sets yet. Add set ${score.length + 1}.`;
  return null;
}

const POINT_NAMES = ['0', '15', '30', '40'];
/** What the scoreboard shows for the current game, for example ['40', '30'] or ['Ad', '']. */
export function pointLabels(s: LiveState, format: Format, goldenPoint: boolean): { a: string; b: string; note: string } {
  const [a, b] = s.points;
  if (FORMATS[format].points) return { a: String(a), b: String(b), note: '' };
  if (s.tiebreak) return { a: String(a), b: String(b), note: 'Tiebreak' };
  if (a >= 3 && b >= 3) {
    if (a === b) return { a: '40', b: '40', note: goldenPoint ? 'Golden point' : 'Deuce' };
    return a > b ? { a: 'Ad', b: '', note: 'Advantage' } : { a: '', b: 'Ad', note: 'Advantage' };
  }
  return { a: POINT_NAMES[a], b: POINT_NAMES[b], note: '' };
}

/**
 * Who serves now. Serving goes A1, B1, A2, B2 (A, B in 1v1), one game each.
 * In a tiebreak it changes after the first point and then every two points.
 * In points matches it changes every four points.
 */
export function serverNow(s: LiveState, format: Format, perSide: number): { team: Team; player: number } {
  const turns = perSide * 2;
  let turn: number;
  if (FORMATS[format].points) turn = Math.floor(s.pointsPlayed / 4);
  else if (s.tiebreak) turn = s.gamesPlayed + Math.floor((s.points[0] + s.points[1] + 1) / 2);
  else turn = s.gamesPlayed;
  turn %= turns;
  return { team: (turn % 2) as Team, player: Math.floor(turn / 2) };
}

export const scoreText = (score: SetScore[] | null): string => (score ? score.map((s) => `${s[0]}-${s[1]}`).join('  ') : '');
