import {
  buildTournament, emptyData, isDone, nearPlan, planTournament, standings, tournamentWinner, withdrawPlayer, syncTournaments,
  type AppData, type Match, type Player, type TournamentConfig,
} from '..';

const LEVELS: [string, number][] = [['P1', 1520], ['P2', 1500], ['P3', 1490], ['G1', 1320], ['G2', 1290], ['S1', 1160], ['S2', 1140], ['S3', 1120], ['S4', 1100], ['S5', 1090], ['S6', 1070], ['S7', 1050], ['S8', 1040], ['S9', 1030], ['SA', 1020], ['SB', 1010]];
const R: Record<string, { rating: number }> = Object.fromEntries(LEVELS.map(([id, rating]) => [id, { rating }]));
const sum = (ids: (string | null)[]) => ids.reduce((n, i) => n + R[i!].rating, 0);
/** The stronger pair wins; the bigger the gap, the clearer the score. */
const byStrength = (m: Match): [number, number][] => {
  const gap = sum(m.a) - sum(m.b);
  const s: [number, number] = Math.abs(gap) > 200 ? [3, 0] : Math.abs(gap) > 60 ? [3, 1] : [3, 2];
  return [gap >= 0 ? s : [s[1], s[0]]];
};

function make(n: number, mode: 'half' | 'little', courts = 2, seed = 3) {
  const list = LEVELS.slice(0, n).map((x) => x[0]).reverse();
  const players: Player[] = list.map((id) => ({ id, name: id, start: 2, side: 'Both', away: false }));
  let k = 0;
  const newId = () => 'id' + ++k;
  const config: TournamentConfig = { name: 'T', format: 'americano', perSide: 2, matchFormat: 'g5', courts, playerIds: list, ranked: true, rounds: 0, mode, pairing: 'balanced', seed };
  const built = buildTournament(config, R, newId, 0);
  const data: AppData = { ...emptyData(), players, tournaments: [built.tournament], matches: built.matches };
  return { data, config, newId };
}
const finish = (data: AppData, decide: (m: Match) => [number, number][]): AppData =>
  ({ ...data, matches: data.matches.map((m, i) => (isDone(m) ? m : { ...m, score: decide(m), doneSeq: i + 1, doneAt: i + 1 })) });
const place = (id: string) => LEVELS.findIndex((x) => x[0] === id);

describe('americano with less mixing', () => {
  test('12 players: about half the matches, partners near your level, everyone plays the same number', () => {
    expect(nearPlan(12, 2, 'half')).toEqual({ target: 6, reach: 5, rounds: 9 });
    expect(nearPlan(12, 2, 'little')).toEqual({ target: 4, reach: 3, rounds: 6 });
    const { data, config } = make(12, 'half');
    expect(planTournament(config, R)).toMatchObject({ ok: true, matches: 18, rounds: 9, perPlayerMin: 6, perPlayerMax: 6 });
    expect(data.matches).toHaveLength(18);
    expect(data.tournaments[0].mode).toBe('half');
  });

  for (const mode of ['half', 'little'] as const) for (const n of [8, 9, 12, 13, 16]) for (const courts of [2, 3]) {
    test(`${mode}, ${n} players, ${courts} courts: partners stay near, nobody twice in a round`, () => {
      const { data } = make(n, mode, courts);
      const { reach } = nearPlan(n, courts, mode);
      const counts: Record<string, number> = {};
      for (const m of data.matches) for (const s of [m.a, m.b]) {
        expect(Math.abs(place(s[0]!) - place(s[1]!))).toBeLessThanOrEqual(reach + 1); // one place over happens when the turns leave no nearer partner
        for (const i of s) counts[i!] = (counts[i!] || 0) + 1;
      }
      const rounds = new Map<number, string[]>();
      for (const m of data.matches) rounds.set(m.round!, [...(rounds.get(m.round!) ?? []), ...(m.a as string[]), ...(m.b as string[])]);
      for (const on of rounds.values()) expect(new Set(on).size).toBe(on.length);
      const played = Object.values(counts);
      expect(Object.keys(counts)).toHaveLength(n);
      expect(Math.max(...played) - Math.min(...played)).toBeLessThanOrEqual(1);
    });
  }

  test('half, 12 players: a platinum partners platinum and gold, almost never a silver', () => {
    const { data } = make(12, 'half');
    let withSilver = 0; let all = 0;
    for (const m of data.matches) for (const s of [m.a, m.b]) s.forEach((i, k) => { if (i![0] === 'P') { all++; if (s[1 - k]![0] === 'S') withSilver++; } });
    expect(all).toBe(18);
    expect(withSilver).toBeLessThanOrEqual(4);
    // The lowest silvers never partner a platinum.
    for (const m of data.matches) for (const x of [m.a, m.b]) {
      if (x.some((i) => i![0] === 'P')) expect(x.some((i) => ['S4', 'S5', 'S6', 'S7'].includes(i!))).toBe(false);
    }
  });

  for (const mode of ['half', 'little'] as const) for (const seed of [1, 2, 3, 4, 5]) {
    test(`fair table (${mode}, draw ${seed}): results by strength put every platinum above every gold above every silver`, () => {
      const { data } = make(12, mode, 2, seed);
      const done = finish(data, byStrength);
      const table = standings(done.tournaments[0], done.matches, R);
      const letters = table.map((r) => r.ids[0][0]).join('');
      expect(letters).toBe('PPPGGSSSSSSS');
      expect(tournamentWinner(done.tournaments[0], done.matches, R)![0][0]).toBe('P');
    });

    test(`fair table (${mode}, draw ${seed}): a silver who wins every match 3-0 climbs, but stays below every platinum`, () => {
      const { data } = make(12, mode, 2, seed);
      const hero = 'S6';
      const done = finish(data, (m) => (m.a.includes(hero) ? [[3, 0]] : m.b.includes(hero) ? [[0, 3]] : byStrength(m)));
      const t = done.tournaments[0];
      const table = standings(t, done.matches, R);
      const at = (id: string) => table.findIndex((r) => r.ids[0] === id);
      for (const p of ['P1', 'P2', 'P3']) expect(at(hero)).toBeGreaterThan(at(p));
      expect(at(hero)).toBeLessThan(at('S7')); // above the silvers around them
      // By plain points per match the same silver would be first: that is the unfairness the level removes.
      const plain = standings(t, done.matches).map((r) => r.ids[0]);
      expect(plain[0]).toBe(hero);
      expect(tournamentWinner(t, done.matches, R)![0][0]).toBe('P');
    });
  }

  test('a player leaves: finished matches stay, the rest is drawn again near their level', () => {
    const { data, newId } = make(12, 'half');
    const some = { ...data, matches: data.matches.map((m, i) => (m.round! <= 3 ? { ...m, score: byStrength(m), doneSeq: i + 1, doneAt: i + 1 } : m)) };
    const out = withdrawPlayer(some, some.tournaments[0].id, 'S7', R, newId, 0);
    if (typeof out === 'string') throw new Error(out);
    const next = syncTournaments(out, R, newId, 0);
    const open = next.matches.filter((m) => !isDone(m));
    expect(next.matches.filter(isDone)).toHaveLength(6);
    expect(open.length).toBeGreaterThan(0);
    expect(open.some((m) => [...m.a, ...m.b].includes('S7'))).toBe(false);
    const { reach } = nearPlan(11, 2, 'half');
    const left = LEVELS.slice(0, 12).map((x) => x[0]).filter((i) => i !== 'S7');
    for (const m of open) for (const s of [m.a, m.b]) expect(Math.abs(left.indexOf(s[0]!) - left.indexOf(s[1]!))).toBeLessThanOrEqual(reach);
  });
});
