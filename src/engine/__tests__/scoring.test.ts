import { checkScore, finalScore, pointLabels, replayPoints, serverNow, winnerOf } from '..';

const game = (side: '0' | '1') => side.repeat(4);
const games = (pattern: string) => [...pattern].map((c) => game(c as '0' | '1')).join('');

describe('live scoring', () => {
  test('6-0 6-0', () => {
    const s = replayPoints(games('0'.repeat(12)), 'bo3', true);
    expect(s.done).toBe(true);
    expect(finalScore(s, 'bo3')).toEqual([[6, 0], [6, 0]]);
    expect(winnerOf(finalScore(s, 'bo3'), 'bo3')).toBe(0);
  });

  test('nothing is added after the match is over', () => {
    const s = replayPoints(games('0'.repeat(12)) + '1111', 'bo3', true);
    expect(finalScore(s, 'bo3')).toEqual([[6, 0], [6, 0]]);
  });

  test('a tiebreak to 7-6', () => {
    const toSixAll = games('010101010101');
    let s = replayPoints(toSixAll, 'set', true);
    expect(s.tiebreak).toBe(true);
    expect(s.done).toBe(false);
    // 6-6 in the tiebreak: no winner yet, must lead by 2.
    s = replayPoints(toSixAll + '000000' + '111111', 'set', true);
    expect(s.done).toBe(false);
    expect(s.points).toEqual([6, 6]);
    s = replayPoints(toSixAll + '000000' + '111111' + '1', 'set', true);
    expect(s.done).toBe(false);
    s = replayPoints(toSixAll + '000000' + '111111' + '11', 'set', true);
    expect(s.done).toBe(true);
    expect(finalScore(s, 'set')).toEqual([[6, 7]]);
    expect(winnerOf(finalScore(s, 'set'), 'set')).toBe(1);
  });

  test('7-5 ends the set without a tiebreak', () => {
    const s = replayPoints(games('010101010100'), 'set', true);
    expect(s.done).toBe(true);
    expect(finalScore(s, 'set')).toEqual([[7, 5]]);
  });

  test('golden point: the next point at 40-40 wins the game', () => {
    const s = replayPoints('000111' + '1', 'set', true);
    expect(s.games).toEqual([0, 1]);
    expect(pointLabels(replayPoints('000111', 'set', true), 'set', true).note).toBe('Golden point');
  });

  test('advantage: a game needs a lead of 2 after 40-40', () => {
    let s = replayPoints('000111' + '1', 'set', false);
    expect(s.games).toEqual([0, 0]);
    expect(pointLabels(s, 'set', false)).toEqual({ a: '', b: 'Ad', note: 'Advantage' });
    s = replayPoints('000111' + '10', 'set', false);
    expect(s.games).toEqual([0, 0]);
    expect(pointLabels(s, 'set', false).note).toBe('Deuce');
    s = replayPoints('000111' + '1011', 'set', false);
    expect(s.games).toEqual([0, 1]);
  });

  test('points matches end when all points are played, and can be drawn', () => {
    let s = replayPoints('01'.repeat(12), 'p24', true);
    expect(s.done).toBe(true);
    expect(finalScore(s, 'p24')).toEqual([[12, 12]]);
    expect(winnerOf(finalScore(s, 'p24'), 'p24')).toBe(-1);
    s = replayPoints('0'.repeat(15), 'p16', true);
    expect(s.done).toBe(false);
  });

  test('best of 3 goes to a third set at one set all', () => {
    const s = replayPoints(games('000000' + '111111'), 'bo3', true);
    expect(s.done).toBe(false);
    expect(s.sets).toEqual([[6, 0], [0, 6]]);
  });

  test('serving goes round all four players, and changes in a tiebreak', () => {
    expect(serverNow(replayPoints('', 'set', true), 'set', 2)).toEqual({ team: 0, player: 0 });
    expect(serverNow(replayPoints(games('0'), 'set', true), 'set', 2)).toEqual({ team: 1, player: 0 });
    expect(serverNow(replayPoints(games('00'), 'set', true), 'set', 2)).toEqual({ team: 0, player: 1 });
    expect(serverNow(replayPoints(games('000'), 'set', true), 'set', 2)).toEqual({ team: 1, player: 1 });
    expect(serverNow(replayPoints(games('0000'), 'set', true), 'set', 2)).toEqual({ team: 0, player: 0 });
    const tb = games('010101010101');
    expect(serverNow(replayPoints(tb, 'set', true), 'set', 1).team).toBe(0);
    expect(serverNow(replayPoints(tb + '0', 'set', true), 'set', 1).team).toBe(1);
    expect(serverNow(replayPoints(tb + '00', 'set', true), 'set', 1).team).toBe(1);
    expect(serverNow(replayPoints(tb + '000', 'set', true), 'set', 1).team).toBe(0);
    expect(serverNow(replayPoints('0000', 'p16', true), 'p16', 2)).toEqual({ team: 1, player: 0 });
  });
});

describe('typed results', () => {
  test('accepts real scores', () => {
    expect(checkScore([[6, 4], [6, 4]], 'bo3')).toBeNull();
    expect(checkScore([[6, 4], [5, 7], [7, 6]], 'bo3')).toBeNull();
    expect(checkScore([[7, 5]], 'set')).toBeNull();
    expect(checkScore([[20, 12]], 'p32')).toBeNull();
  });
  test('rejects impossible sets and says which one', () => {
    expect(checkScore([[6, 4], [6, 5]], 'bo3')).toMatch(/Set 2/);
    expect(checkScore([[8, 6], [6, 0]], 'bo3')).toMatch(/Set 1/);
    expect(checkScore([[7, 4]], 'set')).toMatch(/Set 1/);
    expect(checkScore([[6, 4], [6, 4], [6, 4]], 'bo3')).toMatch(/Set 3/);
    expect(checkScore([[6, 4], [4, 6]], 'bo3')).toMatch(/set 3/i);
    expect(checkScore([[10, 10]], 'p24')).toMatch(/24/);
  });
});

describe('best of N games', () => {
  const play = (winners: string) => [...winners].flatMap((w) => [w, w, w, w]).join(''); // each game won to love
  test('best of 5 ends when a team has 3 games', () => {
    let s = replayPoints(play('010'), 'g5', true);
    expect(s.done).toBe(false);
    expect(s.games).toEqual([2, 1]);
    s = replayPoints(play('0100'), 'g5', true);
    expect(s.done).toBe(true);
    expect(finalScore(s, 'g5')).toEqual([[3, 1]]);
    expect(winnerOf(finalScore(s, 'g5'), 'g5')).toBe(0);
    // Points after the end change nothing.
    expect(replayPoints(play('0100') + '1111', 'g5', true).games).toEqual([3, 1]);
  });
  test('best of 3, 7 and 9 need 2, 4 and 5 games', () => {
    expect(replayPoints(play('11'), 'g3', true).done).toBe(true);
    expect(replayPoints(play('111'), 'g7', true).done).toBe(false);
    expect(replayPoints(play('1111'), 'g7', true).done).toBe(true);
    expect(replayPoints(play('01010101'), 'g9', true).done).toBe(false);
    expect(finalScore(replayPoints(play('010101011'), 'g9', true), 'g9')).toEqual([[4, 5]]);
  });
  test('typed results: the winners have exactly the games needed', () => {
    expect(checkScore([[3, 2]], 'g5')).toBeNull();
    expect(checkScore([[0, 3]], 'g5')).toBeNull();
    expect(checkScore([[3, 3]], 'g5')).not.toBeNull();
    expect(checkScore([[2, 1]], 'g5')).not.toBeNull();
    expect(checkScore([[4, 1]], 'g5')).not.toBeNull();
    expect(checkScore([[5, 4]], 'g9')).toBeNull();
  });
});
