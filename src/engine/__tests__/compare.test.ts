import { computeLadder, emptyData, everyoneMet, headToHead, insights, type Match, type Player } from '..';

const players: Player[] = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, name: id.toUpperCase(), start: 2, side: 'Both', away: false }));
let seq = 0;
const match = (a: string[], b: string[], score: [number, number] | null): Match => ({
  id: `m${++seq}`, a, b, format: 'g5', ranked: true, at: seq, history: '', score: score ? [score] : null, doneSeq: score ? seq : null, doneAt: score ? seq : null,
});
const matches = [
  match(['a', 'b'], ['c', 'd'], [3, 0]), // a with b, beats c+d
  match(['a', 'c'], ['b', 'd'], [2, 3]), // a against b, loses
  match(['a', 'd'], ['b', 'c'], [3, 2]), // a against b, wins
  match(['a', 'b'], ['c', 'e'], [1, 3]), // a with b, loses
  match(['a', 'e'], ['b', 'c'], null), // not played
  match(['c', 'd'], ['b', 'e'], [3, 1]), // a not in it
];
const ladder = computeLadder({ ...emptyData(), players, matches });

test('me and one other player: against and together, newest first', () => {
  const h = headToHead('a', 'b', matches, ladder);
  expect(h.against).toMatchObject({ wins: 1, losses: 1, draws: 0, gamesFor: 5, gamesAgainst: 5 });
  expect(h.against.matches.map((m) => m.id)).toEqual(['m3', 'm2']);
  expect(h.together).toMatchObject({ wins: 1, losses: 1, gamesFor: 4, gamesAgainst: 3 });
  expect(h.together.matches.map((m) => m.id)).toEqual(['m4', 'm1']);
  // the points are my own rating changes in those matches
  expect(h.against.points).toBe(ladder.rated.m2.perPlayer.a.delta + ladder.rated.m3.perPlayer.a.delta);
  // seen from the other side the wins and losses swap
  expect(headToHead('b', 'a', matches, ladder).against).toMatchObject({ wins: 1, losses: 1 });
  expect(headToHead('a', 'e', matches, ladder).against.matches).toHaveLength(1);
  expect(headToHead('a', 'e', matches, ladder).together.matches).toHaveLength(0);
});

test('everyone met and the profile insights', () => {
  const met = everyoneMet('a', matches, ladder);
  expect(met.map((m) => m.id).sort()).toEqual(['b', 'c', 'd', 'e']);
  expect(met[0].id).toBe('b');
  const i = insights('a', matches, ladder)!;
  expect(i.of).toBe(5);
  expect(i.streak).toEqual({ kind: 'l', length: 1 });
  expect(i.longestWinStreak).toBe(1);
  expect(i.gamesFor).toBe(9);
  expect(i.gamesAgainst).toBe(8);
  expect(i.closeWins).toBe(1);
  expect(i.closeLosses).toBe(1);
  expect(i.biggestWin!.points).toBeGreaterThan(0);
  expect(i.worstLoss!.points).toBeLessThan(0);
  expect(i.best).toBeGreaterThanOrEqual(1300);
  expect(insights('nobody', matches, ladder)).toBeNull();
  const fresh = insights('e', [], computeLadder({ ...emptyData(), players, matches: [] }))!;
  expect(fresh).toMatchObject({ streak: { kind: null, length: 0 }, biggestWin: null, bestPartner: null });
});
