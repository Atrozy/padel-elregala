import { computeLadder, emptyData, withStats, type AppData, type Match, type Player } from '..';

const players: Player[] = [
  { id: 'a', name: 'Ali', start: 3, side: 'Left', away: false, by: 'u1', uid: 'u1' },
  { id: 'b', name: 'Bob', start: 2, side: 'Right', away: false, by: 'u1' },
  { id: 'c', name: 'Cam', start: 2, side: 'Both', away: true, by: 'u1' },
  { id: 'd', name: 'Dan', start: 1, side: 'Both', away: false, by: 'u1' },
];
const match = (id: string, seq: number | null, score: [number, number][] | null, extra: Partial<Match> = {}): Match => ({
  id, a: ['a', 'd'], b: ['b', 'c'], format: 'g5', ranked: true, at: 1000 + (seq ?? 9), history: '', score, doneSeq: seq, doneAt: seq === null ? null : 2000 + seq, by: 'u1', ...extra,
});
const data = (): AppData => ({ ...emptyData(), players, matches: [match('m1', 1, [[3, 1]]), match('m2', 2, [[0, 3]], { tournamentId: 't', round: 2, court: 1 }), match('m3', null, null, { history: '0101' })] });

describe('the saved ladder outcome', () => {
  test('withStats puts ratings on players and points on finished matches, and is stable', () => {
    const d = data();
    const out = withStats(d);
    const ladder = computeLadder(d);
    for (const p of out.players) {
      expect(p.stats!.rating).toBe(ladder.ratings[p.id].rating);
      expect(p.stats!.played).toBe(2);
    }
    expect(out.players[0].stats).toMatchObject({ wins: 1, losses: 1, draws: 0 });
    expect(out.matches[0].points).toEqual(Object.fromEntries(Object.entries(ladder.rated.m1.perPlayer).map(([k, v]) => [k, v.delta])));
    expect(Object.values(out.matches[0].points!).reduce((x, y) => x + y, 0)).toBe(0);
    expect(out.matches[2].points).toBeUndefined();
    expect(withStats(out)).toBe(out);
    // Saved numbers never change the calculation.
    expect(computeLadder(out)).toEqual(ladder);
  });
  test('a result is undone: its points go, the ratings go back', () => {
    const out = withStats(data());
    const undone = withStats({ ...out, matches: out.matches.map((m) => (m.id === 'm2' ? { ...m, score: null, doneSeq: null, doneAt: null } : m)) });
    expect(undone.matches[1].points).toBeUndefined();
    expect('points' in undone.matches[1]).toBe(false);
    expect(undone.players[0].stats!.played).toBe(1);
    expect(undone.matches[0]).toBe(out.matches[0]);
  });
});
