import {
  addPlayer, buildTournament, emptyData, groupSizes, groupsOf, isDone, isStarMatch, planTournament, standings, starRounds,
  syncTournaments, tournamentProgress, tournamentWinner, undoBlocked, withdrawPlayer,
  type AppData, type Match, type Player, type TournamentConfig,
} from '..';

// 3 platinum, 2 gold, 7 silver: the group the format was made for.
const R: Record<string, { rating: number }> = Object.fromEntries(
  [['P1', 1520], ['P2', 1500], ['P3', 1490], ['G1', 1320], ['G2', 1290], ['S1', 1160], ['S2', 1140], ['S3', 1120], ['S4', 1100], ['S5', 1090], ['S6', 1070], ['S7', 1050], ['S8', 1040]]
    .map(([id, rating]) => [id, { rating: rating as number }]),
);
const sum = (ids: (string | null)[]) => ids.reduce((n, i) => n + R[i!].rating, 0);
const strongerWins = (m: Match): [number, number][] => (sum(m.a) >= sum(m.b) ? [[3, 1]] : [[1, 3]]);

function start(n: number, over: Partial<TournamentConfig> = {}) {
  // Picked in a mixed-up order: the groups must come from the ratings, not from the order.
  const list = Object.keys(R).slice(0, n).reverse();
  const players: Player[] = list.map((id) => ({ id, name: id, start: 2, side: 'Both', away: false }));
  let counter = 0;
  const newId = () => 'id' + ++counter;
  const config: TournamentConfig = {
    name: 'Test', format: 'stars', perSide: 2, matchFormat: 'g5', courts: 2, playerIds: list, ranked: true,
    rounds: 6, stars: 3, mode: 'mix', pairing: 'balanced', seed: 5, ...over,
  };
  const built = buildTournament(config, R, newId, 0);
  const data: AppData = syncTournaments({ ...emptyData(), players, tournaments: [built.tournament], matches: built.matches }, R, newId, 0);
  return { data, config, newId };
}
function play(data: AppData, newId: () => string, stopAfter = Infinity): AppData {
  for (let n = 0; n < stopAfter; n++) {
    const next = data.matches.filter((m) => !isDone(m)).sort((x, y) => x.round! - y.round! || x.court! - y.court!)[0];
    if (!next) break;
    const seq = data.seq + 1;
    data = { ...data, seq, matches: data.matches.map((m) => (m.id === next.id ? { ...m, score: strongerWins(m), doneSeq: seq, doneAt: seq } : m)) };
    data = syncTournaments(data, R, newId, 0);
  }
  return data;
}

describe('two groups with star matches', () => {
  test('where the star rounds fall, and how the courts are shared', () => {
    expect(starRounds(6, 3)).toEqual([2, 4, 6]);
    expect(starRounds(6, 2)).toEqual([3, 6]);
    expect(starRounds(5, 9)).toEqual([2, 5]); // never more than half the rounds, never round 1
    expect(starRounds(6, 0)).toEqual([]);
    expect(groupSizes(12, 2)).toEqual({ top: 6, topCourts: 1, lowCourts: 1 });
    expect(groupSizes(13, 2).top).toBe(6);
    expect(groupSizes(12, 2, 5).top).toBe(5);
    expect(groupSizes(12, 2, 11).top).toBe(8); // group 2 keeps at least 4
    expect(groupSizes(12, 3)).toEqual({ top: 4, topCourts: 1, lowCourts: 2 });
  });

  test('it says why it cannot be made', () => {
    const { config } = start(12);
    expect(planTournament({ ...config, playerIds: config.playerIds.slice(0, 7) }, R)).toMatchObject({ ok: false });
    expect(planTournament({ ...config, courts: 1 }, R)).toMatchObject({ ok: false });
    expect(planTournament({ ...config, stars: 4 }, R)).toMatchObject({ ok: false });
    expect(planTournament(config, R)).toMatchObject({ ok: true, matches: 12, rounds: 6, courtsUsed: 2, restingPerRound: 4 });
  });

  test('12 players, 2 courts, 6 rounds, 3 star matches: played to the end', () => {
    const { data: first, newId } = start(12);
    const t0 = first.tournaments[0];
    expect(t0.playerIds.slice(0, 6)).toEqual(['P1', 'P2', 'P3', 'G1', 'G2', 'S1']);
    expect(t0.top).toBe(6);
    expect(first.matches).toHaveLength(2); // only round 1 is drawn

    const data = play(first, newId);
    const t = data.tournaments[0];
    const top = new Set(t.playerIds.slice(0, 6));
    expect(t.rounds).toHaveLength(6);
    expect(data.matches).toHaveLength(12);
    expect(tournamentProgress(t, data.matches)).toEqual({ done: 12, total: 12 });

    const guests: string[] = [];
    for (let r = 1; r <= 6; r++) {
      const round = data.matches.filter((m) => m.round === r);
      const on = round.flatMap((m) => [...m.a, ...m.b]);
      expect(new Set(on).size).toBe(8); // nobody twice in a round
      expect([...on, ...t.rounds[r - 1].resting].sort()).toEqual(t.playerIds.slice().sort());
      const court1 = round.find((m) => m.court === 1)!;
      const court2 = round.find((m) => m.court === 2)!;
      expect([...court2.a, ...court2.b].every((i) => !top.has(i!))).toBe(true); // court 2 is always group 2 only
      if ([2, 4, 6].includes(r)) {
        expect(isStarMatch(t, court1)).toBe(true);
        const side = [court1.a, court1.b].find((s) => s.some((i) => !top.has(i!)))!;
        const guest = side.find((i) => !top.has(i!))!;
        const others = [...court1.a, ...court1.b].filter((i) => i !== guest) as string[];
        expect(others.every((i) => top.has(i))).toBe(true); // exactly one player comes up
        // The guest's partner is the strongest of the three group-1 players on court.
        expect(side.find((i) => i !== guest)).toBe(others.sort((x, y) => R[y].rating - R[x].rating)[0]);
        guests.push(guest);
      } else {
        expect(isStarMatch(t, court1)).toBe(false);
      }
    }
    expect(new Set(guests).size).toBe(3); // three different players get a star match

    // The first guest was the leader of group 2 after round 1.
    const afterOne = data.matches.filter((m) => m.round === 1);
    const leader = standings(t, afterOne).map((r) => r.ids[0]).find((i) => !top.has(i));
    expect(guests[0]).toBe(leader);

    const played = standings(t, data.matches).map((r) => r.played);
    expect(Math.min(...played)).toBeGreaterThanOrEqual(3);
    expect(Math.max(...played)).toBeLessThanOrEqual(5);
    const winner = tournamentWinner(t, data.matches);
    expect(winner).toHaveLength(1);
    expect(top.has(winner![0])).toBe(true); // the winner comes from group 1
  });

  test('no star matches: the groups never mix', () => {
    const { data: first, newId } = start(12, { stars: 0 });
    const data = play(first, newId);
    expect(data.matches).toHaveLength(12);
    expect(data.matches.some((m) => isStarMatch(data.tournaments[0], m))).toBe(false);
  });

  test('a new partner where possible inside a group', () => {
    const { data: first, newId } = start(12, { stars: 0 });
    const data = play(first, newId);
    const pairs = data.matches.filter((m) => m.court === 2).flatMap((m) => [m.a.slice().sort().join('+'), m.b.slice().sort().join('+')]);
    expect(new Set(pairs).size).toBe(pairs.length); // 12 pairs out of 15 possible: no repeat needed
  });

  test('undo: the next round goes while nobody has started it, and is locked once somebody has', () => {
    const { data: first, newId } = start(12);
    const data = play(first, newId, 2);
    expect(data.tournaments[0].rounds).toHaveLength(2);
    const last = data.matches.find((m) => m.round === 1 && m.court === 2)!;
    expect(undoBlocked(data, last)).toBeNull();
    const undone = syncTournaments({ ...data, matches: data.matches.map((m) => (m.id === last.id ? { ...m, score: null, doneSeq: null, doneAt: null } : m)) }, R, newId, 0);
    expect(undone.tournaments[0].rounds).toHaveLength(1);
    const begun = { ...data, matches: data.matches.map((m) => (m.round === 2 && m.court === 1 ? { ...m, history: '0' } : m)) };
    expect(undoBlocked(begun, last)).not.toBeNull();
  });

  test('a player leaves, another arrives: finished matches stay, the newcomer is in group 2', () => {
    const { data: first, newId } = start(12);
    let data = play(first, newId, 2);
    const id = data.tournaments[0].id;
    const out = withdrawPlayer(data, id, 'S7', R, newId, 0);
    if (typeof out === 'string') throw new Error(out);
    data = syncTournaments(out, R, newId, 0);
    const player: Player = { id: 'S8', name: 'S8', start: 2, side: 'Both', away: false };
    const joined = addPlayer({ ...data, players: [...data.players, player] }, id, 'S8', R, newId, 0);
    if (typeof joined === 'string') throw new Error(joined);
    data = play(syncTournaments(joined, R, newId, 0), newId);
    const t = data.tournaments[0];
    expect(groupsOf(t)[0]).toEqual(['P1', 'P2', 'P3', 'G1', 'G2', 'S1']);
    expect(groupsOf(t)[1]).toContain('S8');
    expect(groupsOf(t)[1]).not.toContain('S7');
    expect(t.rounds).toHaveLength(6);
    expect(data.matches.every(isDone)).toBe(true);
    const later = data.matches.filter((m) => m.round! > 2);
    expect(later.some((m) => [...m.a, ...m.b].includes('S7'))).toBe(false);
    expect(later.some((m) => [...m.a, ...m.b].includes('S8'))).toBe(true);
    expect(tournamentWinner(t, data.matches)).toHaveLength(1);
  });

  test('8 to 13 players on 2 to 4 courts play to the end with nobody twice in a round', () => {
    for (const n of [8, 9, 10, 13]) for (const courts of [2, 3, 4]) {
      const { data: first, newId } = start(n, { courts, rounds: 5, stars: 2 });
      const data = play(first, newId);
      const t = data.tournaments[0];
      expect(t.rounds).toHaveLength(5);
      for (let r = 1; r <= 5; r++) {
        const round = data.matches.filter((m) => m.round === r);
        const on = round.flatMap((m) => [...m.a, ...m.b]);
        expect(new Set(on).size).toBe(on.length);
        expect(new Set(round.map((m) => m.court)).size).toBe(round.length);
        expect(round.length).toBeGreaterThanOrEqual(1);
      }
    }
  });
});
