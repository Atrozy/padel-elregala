import {
  buildTournament, emptyData, endTournament, isDone, standings, syncTournaments, tournamentProgress, tournamentWinner,
  type AppData, type Match, type Player, type TournamentConfig, type TournamentFormat,
} from '..';

const IDS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
const R: Record<string, { rating: number }> = Object.fromEntries(IDS.map((id, i) => [id, { rating: 1500 - i * 40 }]));
const sum = (ids: (string | null)[]) => ids.reduce((n, i) => n + R[i!].rating, 0);

function start(format: TournamentFormat, over: Partial<TournamentConfig> = {}) {
  const players: Player[] = IDS.map((id) => ({ id, name: id, start: 2, side: 'Both', away: false }));
  let counter = 0;
  const newId = () => 'id' + ++counter;
  const config: TournamentConfig = {
    name: 'Test', format, perSide: format === 'robin' || format === 'knockout' ? 1 : 2, matchFormat: 'g5', courts: 2, playerIds: IDS.slice(0, format === 'robin' ? 5 : 9), ranked: true,
    rounds: 5, stars: 2, mode: 'mix', pairing: 'balanced', seed: 3, ...over,
  };
  const built = buildTournament(config, R, newId, 0);
  const data: AppData = syncTournaments({ ...emptyData(), players, tournaments: [built.tournament], matches: built.matches }, R, newId, 0);
  return { data, newId };
}
/** Play the first `n` open matches that have every seat filled; the stronger side wins 3-1. */
function play(data: AppData, newId: () => string, n: number): AppData {
  for (let k = 0; k < n; k++) {
    const m = data.matches.find((x) => !isDone(x) && [...x.a, ...x.b].every(Boolean));
    if (!m) break;
    const score: [number, number][] = sum(m.a) >= sum(m.b) ? [[3, 1]] : [[1, 3]];
    const done: Match = { ...m, score, doneSeq: k + 1, doneAt: k + 1 };
    data = syncTournaments({ ...data, matches: data.matches.map((x) => (x.id === m.id ? done : x)) }, R, newId, 0);
  }
  return data;
}

describe('ending a tournament early', () => {
  for (const format of ['americano', 'mexicano', 'stars', 'robin'] as TournamentFormat[]) {
    test(`${format}: played matches stay, the rest goes, and there is a winner`, () => {
      const { data, newId } = start(format);
      const mid = play(data, newId, 3);
      const t = mid.tournaments[0];
      const before = tournamentProgress(t, mid.matches);
      expect(before.done).toBe(3);
      expect(before.total).toBeGreaterThan(3);
      expect(tournamentWinner(t, mid.matches, R)).toBeNull();
      const played = mid.matches.filter(isDone);

      const out = endTournament(mid, t.id);
      if (typeof out === 'string') throw new Error(out);
      const ended = syncTournaments(out, R, newId, 0);
      const e = ended.tournaments[0];
      // every played match is still there, untouched, and nothing else
      expect(ended.matches).toEqual(played);
      expect(tournamentProgress(e, ended.matches)).toEqual({ done: 3, total: 3 });
      // the table is the same as before ending
      expect(standings(e, ended.matches, R)).toEqual(standings(t, mid.matches, R));
      expect(tournamentWinner(e, ended.matches, R)).not.toBeNull();
      // every round left holds only played matches, and no new round is drawn
      for (const r of e.rounds) for (const x of r.matches) if ('matchId' in x) expect(ended.matches.some((m) => m.id === x.matchId)).toBe(true);
      expect(syncTournaments(ended, R, newId, 0)).toBe(ended);
      // ending twice changes nothing
      const again = endTournament(ended, e.id);
      expect(typeof again === 'string' ? again : again.matches).toEqual(ended.matches);
    });
  }

  test('nothing played yet: refused', () => {
    const { data } = start('americano');
    expect(typeof endTournament(data, data.tournaments[0].id)).toBe('string');
  });
  test('a knockout is refused', () => {
    const { data, newId } = start('knockout');
    const mid = play(data, newId, 1);
    expect(typeof endTournament(mid, mid.tournaments[0].id)).toBe('string');
  });
  test('other tournaments and loose matches are not touched', () => {
    const { data, newId } = start('americano');
    const loose: Match = { id: 'loose', a: ['A'], b: ['B'], format: 'g5', ranked: true, at: 0, history: '', score: null, doneSeq: null, doneAt: null };
    const mid = play({ ...data, matches: [...data.matches, loose] }, newId, 2);
    const out = endTournament(mid, mid.tournaments[0].id);
    if (typeof out === 'string') throw new Error(out);
    expect(out.matches.some((m) => m.id === 'loose')).toBe(true);
  });
});
