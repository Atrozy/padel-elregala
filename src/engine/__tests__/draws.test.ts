import {
  partnerOnce,
  americano, bracket, buildTournament, computeLadder, emptyData, fillMatch, isDone, makeRng, makeTeams, mexicanoRound,
  planTournament, roundRobin, splitTeams, standings, syncTournaments, tournamentProgress, tournamentWinner, undoBlocked, withdrawPlayer, addPlayer, activePlayers,
  type AppData, type Player, type TournamentConfig,
} from '..';

const ids = (n: number) => Array.from({ length: n }, (_, i) => 'p' + String(i + 1).padStart(2, '0'));
const ratingsFor = (list: string[]) => Object.fromEntries(list.map((id, i) => [id, { rating: 1700 - i * 35 }]));

describe('americano', () => {
  test('4 to 24 players on 1 to 5 courts: nobody twice in a round, match counts differ by at most 1', () => {
    for (let n = 4; n <= 24; n++) {
      for (let courts = 1; courts <= 5; courts++) {
        const players = ids(n);
        const rounds = americano(players, courts, 7, n % 2 ? 'mix' : 'close', ratingsFor(players), makeRng(n * 10 + courts));
        const played: Record<string, number> = Object.fromEntries(players.map((i) => [i, 0]));
        expect(rounds).toHaveLength(7);
        for (const r of rounds) {
          const seen = new Set<string>();
          const courtsUsed = new Set<number>();
          expect(r.matches).toHaveLength(Math.min(courts, n >> 2));
          for (const m of r.matches) {
            expect(courtsUsed.has(m.court)).toBe(false);
            courtsUsed.add(m.court);
            for (const i of [...m.a, ...m.b]) { expect(seen.has(i)).toBe(false); seen.add(i); played[i]++; }
          }
          for (const i of r.resting) expect(seen.has(i)).toBe(false);
          expect(seen.size + r.resting.length).toBe(n);
          const counts = Object.values(played);
          expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  test('8 players, 7 rounds: everyone partners everyone once', () => {
    const players = ids(8);
    const rounds = americano(players, 2, 7, 'mix', ratingsFor(players), makeRng(1));
    const pairs = new Set<string>();
    for (const r of rounds) for (const m of r.matches) for (const t of [m.a, m.b]) pairs.add(t.slice().sort().join('+'));
    expect(pairs.size).toBe(28);
  });

  test('the same seed always gives the same draw', () => {
    const players = ids(13);
    const draw = (seed: number) => JSON.stringify(americano(players, 3, 6, 'mix', ratingsFor(players), makeRng(seed)));
    expect(draw(42)).toBe(draw(42));
    expect(draw(42)).not.toBe(draw(43));
  });
});

test('mexicano: 1st and 4th v 2nd and 3rd, top court first', () => {
  const players = ids(8);
  const R = ratingsFor(players);
  const r = mexicanoRound(players, 2, (id) => R[id].rating, {}, {}, makeRng(5));
  expect(r.matches[0]).toEqual({ a: ['p01', 'p04'], b: ['p02', 'p03'], court: 1 });
  expect(r.matches[1]).toEqual({ a: ['p05', 'p08'], b: ['p06', 'p07'], court: 2 });
});

describe('round robin', () => {
  test('every pair of sides meets exactly once, no side or court twice in a round', () => {
    for (let n = 3; n <= 12; n++) {
      for (let courts = 1; courts <= 4; courts++) {
        const teams = ids(n).map((i) => [i]);
        const rounds = roundRobin(teams, courts);
        const met = new Map<string, number>();
        for (const r of rounds) {
          const busy = new Set<string>();
          expect(r.matches.length).toBeLessThanOrEqual(courts);
          expect(new Set(r.matches.map((m) => m.court)).size).toBe(r.matches.length);
          for (const m of r.matches) {
            for (const i of [m.a[0], m.b[0]]) { expect(busy.has(i)).toBe(false); busy.add(i); }
            const k = [m.a[0], m.b[0]].sort().join('v');
            met.set(k, (met.get(k) || 0) + 1);
          }
        }
        expect(met.size).toBe((n * (n - 1)) / 2);
        expect([...met.values()].every((v) => v === 1)).toBe(true);
      }
    }
  });
});

describe('fixed pairs', () => {
  const players = ids(8);
  const R = ratingsFor(players);
  test('balanced: strongest with weakest', () => {
    expect(makeTeams(players, 2, 'balanced', R)).toEqual([['p01', 'p08'], ['p02', 'p07'], ['p03', 'p06'], ['p04', 'p05']]);
  });
  test('same level: neighbours', () => {
    expect(makeTeams(players, 2, 'close', R)).toEqual([['p01', 'p02'], ['p03', 'p04'], ['p05', 'p06'], ['p07', 'p08']]);
  });
  test('in the order picked', () => {
    expect(makeTeams(['p03', 'p08', 'p01', 'p02'], 2, 'pick', R)).toEqual([['p03', 'p08'], ['p01', 'p02']]);
  });
});

describe('knockout', () => {
  test('2 to 16 sides: byes go to the top seeds, top two seeds are in opposite halves', () => {
    for (let n = 2; n <= 16; n++) {
      const players = ids(n);
      const R = ratingsFor(players);
      const first = bracket(players.map((i) => [i]), R);
      const size = first.length * 2;
      expect(size).toBeGreaterThanOrEqual(n);
      expect(size).toBeLessThan(n * 2);
      const byes = first.filter(([a, b]) => !a || !b);
      expect(byes).toHaveLength(size - n);
      expect(first.every(([a, b]) => a || b)).toBe(true);
      const byeIds = byes.map(([a, b]) => (a || b)![0]).sort();
      expect(byeIds).toEqual(players.slice(0, size - n));
      const placed = first.flat().filter(Boolean).map((t) => t![0]).sort();
      expect(placed).toEqual(players);
      if (n > 2) {
        const half = (id: string) => (first.findIndex(([a, b]) => a?.[0] === id || b?.[0] === id) < first.length / 2 ? 0 : 1);
        expect(half('p01')).not.toBe(half('p02'));
      }
    }
  });

  test('2 to 16 sides can be played to a winner, and the top seed wins when the favourite always wins', () => {
    for (let n = 2; n <= 16; n++) {
      for (const courts of [1, 3]) {
        const { data, winner } = playOut({ format: 'knockout', perSide: 1, matchFormat: 'set', n, courts }, (m, R) =>
          R[m.a[0]!].rating >= R[m.b[0]!].rating ? [[6, 3]] : [[3, 6]]);
        expect(winner).toEqual(['p01']);
        expect(data.matches).toHaveLength(n - 1);
        checkRounds(data);
      }
    }
  });

  test('doubles knockout with 6 pairs', () => {
    const { data, winner } = playOut({ format: 'knockout', perSide: 2, matchFormat: 'bo3', n: 12, courts: 2 }, () => [[6, 4], [6, 4]]);
    expect(winner).toHaveLength(2);
    expect(data.matches).toHaveLength(5);
  });

  test('a result is locked once the next match has started', () => {
    const { data } = playOut({ format: 'knockout', perSide: 1, matchFormat: 'set', n: 4, courts: 2 }, () => [[6, 0]], 2);
    const t = data.tournaments[0];
    const semi = data.matches.find((m) => 'matchId' in t.rounds[0].matches[0] && m.id === t.rounds[0].matches[0].matchId)!;
    expect(undoBlocked(data, semi)).toBeNull();
    const finalId = (t.rounds[1].matches[0] as { matchId: string }).matchId;
    const startedFinal = { ...data, matches: data.matches.map((m) => (m.id === finalId ? { ...m, history: '0' } : m)) };
    expect(undoBlocked(startedFinal, semi)).toMatch(/locked/);
    // Undo a semi-final: the winner leaves the final again.
    const undone = { ...data, matches: data.matches.map((m) => (m.id === semi.id ? { ...m, score: null, doneSeq: null, doneAt: null } : m)) };
    const synced = syncTournaments(undone, computeLadder(undone).ratings, () => 'x', 0);
    const final = synced.matches.find((m) => m.id === finalId)!;
    expect(final.a).toEqual([null]);
    expect(final.b[0]).not.toBeNull();
  });
});

type Spec = { format: TournamentConfig['format']; perSide: 1 | 2; matchFormat: TournamentConfig['matchFormat']; n: number; courts: number; rounds?: number };
type Decide = (m: AppData['matches'][number], R: Record<string, { rating: number }>) => [number, number][];

function playOut(spec: Spec, decide: Decide, stopAfter = Infinity) {
  const list = ids(spec.n);
  const players: Player[] = list.map((id, i) => ({ id, name: id, start: ((i % 3) + 1) as 1 | 2 | 3, side: 'Both', away: false }));
  let data: AppData = { ...emptyData(), players };
  const fixed = ratingsFor(list);
  let counter = 0;
  const newId = () => 'id' + ++counter;
  const config: TournamentConfig = {
    name: 'Test', format: spec.format, perSide: spec.perSide, matchFormat: spec.matchFormat, courts: spec.courts,
    playerIds: list, ranked: true, rounds: spec.rounds ?? 5, mode: 'mix', pairing: 'balanced', seed: 11,
  };
  const plan = planTournament(config, fixed);
  if (!plan.ok) throw new Error(plan.error);
  const built = buildTournament(config, fixed, newId, 0);
  data = { ...data, tournaments: [built.tournament], matches: built.matches };
  data = syncTournaments(data, fixed, newId, 0);
  let played = 0;
  for (let guard = 0; guard < 500 && played < stopAfter; guard++) {
    const next = data.matches
      .filter((m) => !isDone(m) && m.a.every(Boolean) && m.b.every(Boolean))
      .sort((x, y) => (x.round ?? 0) - (y.round ?? 0) || (x.court ?? 0) - (y.court ?? 0))[0];
    if (!next) break;
    const seq = data.seq + 1;
    data = { ...data, seq, matches: data.matches.map((m) => (m.id === next.id ? { ...m, score: decide(m, fixed) as [number, number][], doneSeq: seq, doneAt: seq } : m)) };
    data = syncTournaments(data, fixed, newId, 0);
    played++;
  }
  const t = data.tournaments[0];
  return { data, plan, winner: tournamentWinner(t, data.matches), table: standings(t, data.matches) };
}

/** A court never has two matches in one round, and a player is never in two matches in one round. */
function checkRounds(data: AppData) {
  const byRound = new Map<number, AppData['matches']>();
  for (const m of data.matches) byRound.set(m.round!, [...(byRound.get(m.round!) ?? []), m]);
  for (const list of byRound.values()) {
    expect(new Set(list.map((m) => m.court)).size).toBe(list.length);
    const people = list.flatMap((m) => [...m.a, ...m.b]);
    expect(new Set(people).size).toBe(people.length);
  }
}

describe('whole tournaments', () => {
  test('americano plays to a winner and the plan matches what is made', () => {
    const { data, plan, winner, table } = playOut({ format: 'americano', perSide: 2, matchFormat: 'g5', n: 9, courts: 2, rounds: 6 }, () => [[3, 1]]);
    if (!plan.ok) throw new Error();
    expect(data.matches).toHaveLength(plan.matches);
    expect(plan.matches).toBe(18);
    expect(plan.rounds).toBe(9);
    expect(plan.perPlayerMin).toBe(8);
    expect(plan.perPlayerMax).toBe(8);
    expect(plan.extraMatches).toBe(0);
    expect(plan.restingPerRound).toBe(1);
    expect(winner).toHaveLength(1);
    const counts = table.map((r) => r.played);
    expect(Math.min(...counts)).toBe(plan.perPlayerMin);
    expect(Math.max(...counts)).toBe(plan.perPlayerMax);
    expect(table[0].average).toBeGreaterThanOrEqual(table[table.length - 1].average);
    checkRounds(data);
  });

  test('mexicano draws each round from the standings and stops after the last round', () => {
    const { data, plan, winner, table } = playOut({ format: 'mexicano', perSide: 2, matchFormat: 'p16', n: 10, courts: 2, rounds: 5 }, () => [[10, 6]]);
    if (!plan.ok) throw new Error();
    expect(data.tournaments[0].rounds).toHaveLength(5);
    expect(data.matches).toHaveLength(plan.matches);
    expect(winner).toHaveLength(1);
    const counts = table.map((r) => r.played);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    checkRounds(data);
  });

  test('mexicano: undoing a result removes the unstarted next round', () => {
    const { data } = playOut({ format: 'mexicano', perSide: 2, matchFormat: 'p16', n: 8, courts: 2, rounds: 3 }, () => [[10, 6]], 2);
    expect(data.tournaments[0].rounds).toHaveLength(2);
    const first = data.matches.find((m) => m.round === 1)!;
    expect(undoBlocked(data, first)).toBeNull();
    const undone = { ...data, matches: data.matches.map((m) => (m.id === first.id ? { ...m, score: null, doneSeq: null, doneAt: null } : m)) };
    const synced = syncTournaments(undone, ratingsFor(ids(8)), () => 'z', 0);
    expect(synced.tournaments[0].rounds).toHaveLength(1);
    expect(synced.matches).toHaveLength(2);
  });

  test('round robin doubles and 1v1 play to a winner', () => {
    const doubles = playOut({ format: 'robin', perSide: 2, matchFormat: 'set', n: 8, courts: 2 }, (m, R) =>
      R[m.a[0]!].rating + R[m.a[1]!].rating >= R[m.b[0]!].rating + R[m.b[1]!].rating ? [[6, 2]] : [[2, 6]]);
    expect(doubles.data.matches).toHaveLength(6);
    expect(doubles.winner).toHaveLength(2);
    checkRounds(doubles.data);
    const singles = playOut({ format: 'robin', perSide: 1, matchFormat: 'p16', n: 5, courts: 2 }, (m, R) =>
      R[m.a[0]!].rating >= R[m.b[0]!].rating ? [[11, 5]] : [[5, 11]]);
    expect(singles.data.matches).toHaveLength(10);
    expect(singles.winner).toEqual(['p01']);
    expect(singles.table.map((r) => r.wins)).toEqual([4, 3, 2, 1, 0]);
  });

  test('plans refuse what the format does not allow', () => {
    const R = ratingsFor(ids(9));
    const base: TournamentConfig = { name: '', format: 'americano', perSide: 2, matchFormat: 'g5', courts: 2, playerIds: ids(9), ranked: true, rounds: 5, mode: 'mix', pairing: 'balanced', seed: 1 };
    expect(planTournament(base, R).ok).toBe(true);
    expect(planTournament({ ...base, matchFormat: 'set' }, R).ok).toBe(false);
    expect(planTournament({ ...base, format: 'knockout', matchFormat: 'g5', playerIds: ids(8) }, R).ok).toBe(true);
    expect(planTournament({ ...base, playerIds: ids(3) }, R).ok).toBe(false);
    expect(planTournament({ ...base, format: 'knockout', matchFormat: 'set' }, R).ok).toBe(false); // 9 players, pairs
    expect(planTournament({ ...base, format: 'knockout', matchFormat: 'p24', playerIds: ids(8) }, R).ok).toBe(false);
    expect(planTournament({ ...base, format: 'knockout', matchFormat: 'set', playerIds: ids(8) }, R).ok).toBe(true);
    expect(planTournament({ ...base, format: 'robin', perSide: 1, matchFormat: 'set' }, R).ok).toBe(true);
  });
});

describe('matchmaking', () => {
  const players = ids(12);
  const R = ratingsFor(players);
  const P = Object.fromEntries(players.map((id, i) => [id, { side: (['Left', 'Right', 'Both'] as const)[i % 3] }]));
  test('best fit picks the closest players and the fairest split', () => {
    const m = fillMatch(['p06'], 4, players.filter((i) => i !== 'p06'), R, P, {})!;
    const all = [...m.a, ...m.b];
    expect(all).toContain('p06');
    expect(new Set(all).size).toBe(4);
    const spread = Math.max(...all.map((i) => R[i].rating)) - Math.min(...all.map((i) => R[i].rating));
    expect(spread).toBeLessThanOrEqual(35 * 4);
    expect(m.gap).toBeLessThanOrEqual(35);
  });
  test('returns null when there are not enough players', () => {
    expect(fillMatch(['p01'], 4, ['p02', 'p03'], R, P, {})).toBeNull();
  });
  test('1v1 picks the nearest opponent', () => {
    const m = fillMatch(['p01'], 2, players.slice(1), R, P, {})!;
    expect([...m.a, ...m.b].sort()).toEqual(['p01', 'p02']);
  });
  test('avoids two same-side players together when pairings are close', () => {
    const four = { a: { rating: 1300 }, b: { rating: 1300 }, c: { rating: 1300 }, d: { rating: 1300 } };
    const sides = { a: { side: 'Left' as const }, b: { side: 'Left' as const }, c: { side: 'Right' as const }, d: { side: 'Right' as const } };
    const s = splitTeams(['a', 'b', 'c', 'd'], four, sides);
    expect(sides[s.a[0] as 'a'].side).not.toBe(sides[s.a[1] as 'a'].side);
  });
});

describe('americano where everyone partners everyone once', () => {
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const spread = (n: number) => Object.fromEntries(ids(n).map((id, i) => [id, { rating: [1500, 1300, 1100][i % 3] + i }]));

  for (const n of [4, 5, 8, 9, 12, 13]) {
    test(`${n} players: every pair plays together exactly once`, () => {
      const players = ids(n);
      const { rounds, missed } = partnerOnce(players, 8, spread(n), makeRng(n));
      const partnered: Record<string, number> = {};
      const played: Record<string, number> = {};
      const rested: Record<string, number> = {};
      for (const r of rounds) {
        const on = r.matches.flatMap((m) => [...m.a, ...m.b]);
        expect(new Set(on).size).toBe(on.length);
        expect([...on, ...r.resting].sort()).toEqual(players.slice().sort());
        for (const m of r.matches) for (const side of [m.a, m.b]) partnered[pairKey(side[0], side[1])] = (partnered[pairKey(side[0], side[1])] || 0) + 1;
        on.forEach((i) => (played[i] = (played[i] || 0) + 1));
        r.resting.forEach((i) => (rested[i] = (rested[i] || 0) + 1));
      }
      expect(missed).toHaveLength(0);
      expect(Object.keys(partnered)).toHaveLength((n * (n - 1)) / 2);
      expect(Object.values(partnered).every((x) => x === 1)).toBe(true);
      expect(players.every((i) => played[i] === n - 1)).toBe(true);
      // An odd number: everyone rests exactly once. An even number: nobody rests.
      expect(players.every((i) => (rested[i] || 0) === n % 2)).toBe(true);
    });
  }

  describe('no court stands empty', () => {
    for (const fair of ['total', 'worst'] as const) for (const courts of [2, 3]) for (const n of [8, 9, 10, 11, 12, 13, 14]) {
      test(`${n} players, ${courts} courts, ${fair}: every round but the last fills the courts`, () => {
        const { rounds } = partnerOnce(ids(n), courts, spread(n), makeRng(n + courts), fair);
        const c = Math.min(courts, n >> 2);
        const games = rounds.reduce((x, r) => x + r.matches.length, 0);
        // 14 players on 3 courts leaves almost nobody free to move: one extra round is allowed there.
        const extra = rounds.length - Math.ceil(games / c);
        expect(extra).toBeLessThanOrEqual(n === 14 && courts === 3 ? 1 : 0);
        if (!extra) rounds.slice(0, -1).forEach((r) => expect(r.matches).toHaveLength(c));
        for (const r of rounds) {
          const on = r.matches.flatMap((m) => [...m.a, ...m.b]);
          expect(new Set(on).size).toBe(on.length);
          expect([...on, ...r.resting].sort()).toEqual(ids(n).sort());
        }
        // nobody waits long: with n players and c courts about n / (4c) rounds pass between two matches
        let wait = 0;
        for (const p of ids(n)) {
          let run = 0;
          const lastOn = rounds.map((r) => r.resting.includes(p)).lastIndexOf(false);
          rounds.slice(0, lastOn).forEach((r) => { run = r.resting.includes(p) ? run + 1 : 0; wait = Math.max(wait, run); });
        }
        expect(wait).toBeLessThanOrEqual(Math.ceil(n / (4 * c)) + 2);
      });
    }
  });

  describe('the two ways to make matches fair', () => {
    const gaps = (n: number, fair: 'total' | 'worst', seed: number) => {
      const R = Object.fromEntries(ids(n).map((id, i) => [id, { rating: 1000 + ((i * 137) % 600) }]));
      const { rounds, missed } = partnerOnce(ids(n), 8, R, makeRng(seed), fair);
      const partnered = new Set<string>();
      const g: number[] = [];
      for (const r of rounds) for (const m of r.matches) {
        partnered.add(pairKey(m.a[0], m.a[1])); partnered.add(pairKey(m.b[0], m.b[1]));
        g.push(Math.abs(R[m.a[0]].rating + R[m.a[1]].rating - R[m.b[0]].rating - R[m.b[1]].rating));
      }
      return { missed, pairs: partnered.size, worst: Math.max(...g), total: g.reduce((x, y) => x + y, 0) };
    };

    for (const n of [5, 6, 8, 9]) {
      test(`${n} players: "no lopsided match" never has a bigger worst match`, () => {
        let better = 0; let sumTotal = 0; let sumWorst = 0;
        for (let seed = 1; seed <= 6; seed++) {
          const total = gaps(n, 'total', seed);
          const worst = gaps(n, 'worst', seed);
          expect(worst.missed).toHaveLength(0);
          expect(worst.pairs).toBe((n * (n - 1)) / 2); // everyone still partners everyone
          expect(worst.worst).toBeLessThanOrEqual(total.worst);
          sumTotal += total.total; sumWorst += worst.total;
          if (worst.worst < total.worst) better++;
        }
        // The search tries a limited number of draws, so compare over several draws, not each one.
        expect(sumTotal).toBeLessThanOrEqual(sumWorst);
      });
    }
  });

  for (const n of [6, 7, 10, 11, 14]) {
    test(`${n} players: every pair still plays together, with at most a few extra matches`, () => {
      const players = ids(n);
      const { rounds, missed, repeats } = partnerOnce(players, 8, spread(n), makeRng(n));
      const partnered: Record<string, number> = {};
      for (const r of rounds) {
        const on = r.matches.flatMap((m) => [...m.a, ...m.b]);
        expect(new Set(on).size).toBe(on.length);
        for (const m of r.matches) for (const side of [m.a, m.b]) partnered[pairKey(side[0], side[1])] = (partnered[pairKey(side[0], side[1])] || 0) + 1;
      }
      expect(missed).toHaveLength(0);
      expect(Object.keys(partnered)).toHaveLength((n * (n - 1)) / 2); // nobody misses a partner
      const twice = Object.values(partnered).filter((x) => x === 2).length;
      expect(Object.values(partnered).every((x) => x <= 2)).toBe(true);
      expect(twice).toBe(repeats);
      expect(repeats).toBeGreaterThanOrEqual(1);
      expect(repeats).toBeLessThanOrEqual(3);
    });
  }

  test('pairs in a match are even: platinum + silver meets gold + gold, not silver + silver', () => {
    const R = { p: { rating: 1500 }, s1: { rating: 1100 }, s2: { rating: 1100 }, s3: { rating: 1100 }, g1: { rating: 1300 }, g2: { rating: 1300 }, g3: { rating: 1300 }, g4: { rating: 1300 } };
    const { rounds } = partnerOnce(Object.keys(R), 2, R, makeRng(3));
    const sum = (side: string[]) => side.reduce((t, i) => t + R[i as keyof typeof R].rating, 0);
    const gaps = rounds.flatMap((r) => r.matches.map((m) => Math.abs(sum(m.a) - sum(m.b))));
    expect(gaps.reduce((a, b) => a + b, 0) / gaps.length).toBeLessThan(120);
    // Whenever an exactly even opponent pair exists in the round, it is used.
    for (const r of rounds) if (r.matches.length === 2) {
      const pairs = r.matches.flatMap((m) => [m.a, m.b]);
      const options = [[0, 1, 2, 3], [0, 2, 1, 3], [0, 3, 1, 2]].map(([a, b, c, d]) => Math.abs(sum(pairs[a]) - sum(pairs[b])) + Math.abs(sum(pairs[c]) - sum(pairs[d])));
      expect(Math.abs(sum(pairs[0]) - sum(pairs[1])) + Math.abs(sum(pairs[2]) - sum(pairs[3]))).toBe(Math.min(...options));
    }
  });

  test('with one court a two-match round is played in two turns', () => {
    const { rounds } = partnerOnce(ids(9), 1, spread(9), makeRng(1));
    expect(rounds).toHaveLength(18);
    expect(rounds.every((r) => r.matches.length === 1 && r.matches[0].court === 1)).toBe(true);
  });
});

describe("a player can't continue", () => {
  const partners = (data: AppData) => {
    const set = new Set<string>();
    for (const m of data.matches) for (const side of [m.a, m.b]) set.add(side.slice().sort().join('+'));
    return set;
  };
  const leave = (data: AppData, who: string, n: number) => {
    let k = 0;
    const out = withdrawPlayer(data, data.tournaments[0].id, who, ratingsFor(ids(n)), () => 'w' + ++k, 0);
    if (typeof out === 'string') throw new Error(out);
    return out;
  };
  const finish = (data: AppData, n: number) => {
    let d = data;
    let k = 0;
    for (let guard = 0; guard < 300; guard++) {
      const next = d.matches.find((m) => !isDone(m));
      if (!next) break;
      const seq = d.seq + 1;
      d = { ...d, seq, matches: d.matches.map((m) => (m.id === next.id ? { ...m, score: [[3, 1]] as [number, number][], doneSeq: seq, doneAt: seq } : m)) };
      d = syncTournaments(d, ratingsFor(ids(n)), () => 'x' + ++k, 0);
    }
    return d;
  };

  test('americano with 5, 6, 9 and 14 players: finished matches stay, the rest is drawn again without them', () => {
    for (const [n, courts, playedFirst] of [[5, 1, 2], [6, 1, 3], [9, 2, 7], [14, 3, 10], [9, 2, 0]] as const) {
      const before = playOut({ format: 'americano', perSide: 2, matchFormat: 'g5', n, courts }, () => [[3, 1]], playedFirst).data;
      const who = ids(n)[1];
      const ladderBefore = computeLadder(before);
      const after = leave(before, who, n);
      const t = after.tournaments[0];
      expect(t.withdrawn).toEqual([who]);
      // Every finished match is still there, untouched, and the ladder has not moved.
      const done = before.matches.filter(isDone);
      expect(done).toHaveLength(playedFirst);
      for (const m of done) expect(after.matches.find((x) => x.id === m.id)).toMatchObject({ a: m.a, b: m.b, score: m.score });
      expect(computeLadder(after).ratings).toEqual(ladderBefore.ratings);
      // No unplayed match has the player who left.
      for (const m of after.matches.filter((x) => !isDone(x))) expect([...m.a, ...m.b]).not.toContain(who);
      // Everyone still in partners everyone else still in.
      const rest = ids(n).filter((i) => i !== who);
      const had = partners(after);
      rest.forEach((a, i) => rest.forEach((b, j) => { if (j > i) expect(had.has([a, b].sort().join('+'))).toBe(true); }));
      // Rounds and matches agree with each other.
      const inRounds = t.rounds.flatMap((r) => r.matches.map((e) => ('matchId' in e ? e.matchId : '')));
      expect(inRounds.slice().sort()).toEqual(after.matches.map((m) => m.id).sort());
      t.rounds.forEach((r, k) => r.matches.forEach((e) => { if ('matchId' in e) expect(after.matches.find((m) => m.id === e.matchId)!.round).toBe(k + 1); }));
      checkRounds(after);
      // It plays out to a winner who did not leave, and the one who left is last in the table.
      const end = finish(after, n);
      expect(tournamentWinner(t, end.matches)).not.toEqual([who]);
      expect(tournamentWinner(t, end.matches)).toHaveLength(1);
      const table = standings(end.tournaments[0], end.matches);
      expect(table[table.length - 1].ids).toEqual([who]);
      const counts = table.filter((r) => r.ids[0] !== who).map((r) => r.played);
      expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(n === 5 ? 2 : 3);
    }
  });

  test('a second player leaves, and with fewer than 4 left the tournament ends', () => {
    const before = playOut({ format: 'americano', perSide: 2, matchFormat: 'g3', n: 5, courts: 1 }, () => [[2, 0]], 1).data;
    const one = leave(before, 'p01', 5);
    expect(one.matches.filter((m) => !isDone(m)).length).toBeGreaterThan(0);
    const two = leave(one, 'p02', 5);
    expect(two.tournaments[0].withdrawn).toEqual(['p01', 'p02']);
    expect(two.matches.filter((m) => !isDone(m))).toHaveLength(0);
    expect(two.matches.filter(isDone)).toHaveLength(1);
    expect(leave(two, 'p02', 5)).toBe(two);
  });

  test('mexicano: their unplayed match goes, and later rounds are drawn without them', () => {
    const before = playOut({ format: 'mexicano', perSide: 2, matchFormat: 'p16', n: 9, courts: 2, rounds: 4 }, () => [[10, 6]], 2).data;
    const open = before.matches.filter((m) => !isDone(m));
    expect(open).toHaveLength(2);
    const who = open[0].a[0] as string;
    const after = syncTournaments(leave(before, who, 9), ratingsFor(ids(9)), () => 'y' + Math.random(), 0);
    expect(after.matches.find((m) => m.id === open[0].id)).toBeUndefined();
    expect(after.matches.find((m) => m.id === open[1].id)).toBeDefined();
    const end = finish(after, 9);
    const t = end.tournaments[0];
    expect(t.rounds).toHaveLength(4);
    for (const m of end.matches.filter((x) => (x.round ?? 0) > 2)) expect([...m.a, ...m.b]).not.toContain(who);
    const { done, total } = tournamentProgress(t, end.matches);
    expect(done).toBe(total);
    expect(tournamentWinner(t, end.matches)).toHaveLength(1);
    expect(standings(t, end.matches).at(-1)!.ids).toEqual([who]);
  });

  const join = (data: AppData, who: string, n: number) => {
    let k = 0;
    const out = addPlayer(data, data.tournaments[0].id, who, ratingsFor(ids(n)), () => 'j' + Math.random().toString(36).slice(2) + ++k, 0);
    if (typeof out === 'string') throw new Error(out);
    return out;
  };

  test('americano: a player arrives in the middle and partners everyone, finished matches stay', () => {
    for (const [n, courts, playedFirst] of [[5, 1, 2], [8, 2, 4], [8, 2, 12], [9, 2, 7], [13, 3, 10], [6, 1, 0]] as const) {
      // The tournament starts with the first n players; the last one of n + 1 arrives later.
      const all = ids(n + 1);
      const who = all[n];
      const before = playOut({ format: 'americano', perSide: 2, matchFormat: 'g5', n, courts }, () => [[3, 1]], playedFirst).data;
      const ladderBefore = computeLadder(before);
      const after = join(before, who, n + 1);
      const t = after.tournaments[0];
      expect(t.playerIds).toEqual(all);
      expect(t.joined).toEqual([who]);
      const done = before.matches.filter(isDone);
      expect(done).toHaveLength(playedFirst);
      for (const m of done) expect(after.matches.find((x) => x.id === m.id)).toMatchObject({ a: m.a, b: m.b, score: m.score });
      for (const p of ids(n)) expect(computeLadder(after).ratings[p]).toEqual(ladderBefore.ratings[p]);
      // Everyone, the newcomer included, partners everyone.
      const had = partners(after);
      all.forEach((a, i) => all.forEach((b, j) => { if (j > i) expect(had.has([a, b].sort().join('+'))).toBe(true); }));
      // The newcomer partners each player exactly once.
      const theirs = after.matches.filter((m) => [...m.a, ...m.b].includes(who));
      expect(theirs).toHaveLength(n);
      const inRounds = t.rounds.flatMap((r) => r.matches.map((e) => ('matchId' in e ? e.matchId : '')));
      expect(inRounds.slice().sort()).toEqual(after.matches.map((m) => m.id).sort());
      t.rounds.forEach((r, k) => r.matches.forEach((e) => { if ('matchId' in e) expect(after.matches.find((m) => m.id === e.matchId)!.round).toBe(k + 1); }));
      checkRounds(after);
      const end = finish(after, n + 1);
      expect(tournamentWinner(end.tournaments[0], end.matches)).toHaveLength(1);
      expect(standings(end.tournaments[0], end.matches).find((r) => r.ids[0] === who)!.played).toBe(n);
    }
  });

  test('injury swap: one leaves, another arrives, and the one who left can come back', () => {
    const before = playOut({ format: 'americano', perSide: 2, matchFormat: 'g5', n: 8, courts: 2 }, () => [[3, 1]], 6).data;
    const swapped = join(leave(before, 'p01', 9), 'p09', 9);
    const t = swapped.tournaments[0];
    expect(activePlayers(t)).toEqual(['p02', 'p03', 'p04', 'p05', 'p06', 'p07', 'p08', 'p09']);
    for (const m of swapped.matches.filter((x) => !isDone(x))) expect([...m.a, ...m.b]).not.toContain('p01');
    const had = partners(swapped);
    for (const p of activePlayers(t)) if (p !== 'p09') expect(had.has([p, 'p09'].sort().join('+'))).toBe(true);
    const back = join(swapped, 'p01', 9);
    expect(back.tournaments[0].withdrawn).toBeUndefined();
    expect(back.tournaments[0].joined).toEqual(['p09']);
    expect(back.matches.filter((x) => !isDone(x)).some((m) => [...m.a, ...m.b].includes('p01'))).toBe(true);
    expect(join(back, 'p01', 9)).toBe(back);
    checkRounds(back);
  });

  test('mexicano: the newcomer plays from the next round', () => {
    const before = playOut({ format: 'mexicano', perSide: 2, matchFormat: 'p16', n: 8, courts: 2, rounds: 4 }, () => [[10, 6]], 3).data;
    const after = join(before, 'p09', 9);
    expect(after.matches).toHaveLength(before.matches.length);
    expect(after.matches.some((m) => [...m.a, ...m.b].includes('p09'))).toBe(false);
    const end = finish(after, 9);
    const t = end.tournaments[0];
    expect(t.rounds).toHaveLength(4);
    expect(end.matches.filter((m) => m.round === 3).some((m) => [...m.a, ...m.b].includes('p09'))).toBe(true);
    const { done, total } = tournamentProgress(t, end.matches);
    expect(done).toBe(total);
  });

  test('fixed sides: not possible, with a reason', () => {
    const before = playOut({ format: 'robin', perSide: 2, matchFormat: 'g5', n: 8, courts: 2 }, () => [[3, 1]], 1).data;
    expect(typeof addPlayer(before, before.tournaments[0].id, 'p09', ratingsFor(ids(9)), () => 'z', 0)).toBe('string');
    expect(typeof withdrawPlayer(before, before.tournaments[0].id, 'p01', ratingsFor(ids(8)), () => 'z', 0)).toBe('string');
  });
});
