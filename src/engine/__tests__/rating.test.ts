import {
  computeLadder, emptyData, makeRng, rateMatch, FORMATS, FORMAT_ORDER, checkScore, winnerOf,
  type AppData, type Format, type Match, type Player, type SetScore,
} from '..';

const settings = { singlesCount: true };
const pointsForA = (ra: number, rb: number, score: SetScore[], format: Format) =>
  rateMatch({ a: ['a1', 'a2'], b: ['b1', 'b2'], format },
    { a1: { rating: ra }, a2: { rating: ra }, b1: { rating: rb }, b2: { rating: rb } }, settings, score).perPlayer.a1.delta;

describe('points per match', () => {
  // Defaults: 30 / 40 / 50 / 60 points at most in a best of 3 / 5 / 7 / 9; only the winner matters.
  const rows: [number, number, SetScore[], Format, number][] = [
    [1300, 1300, [[2, 0]], 'g3', 15], // even pairs: half the maximum
    [1300, 1300, [[2, 1]], 'g3', 15], // the score does not count by default
    [1300, 1300, [[3, 1]], 'g5', 20],
    [1300, 1300, [[4, 0]], 'g7', 25],
    [1300, 1300, [[5, 4]], 'g9', 30],
    [1650, 1200, [[2, 0]], 'g3', 2], // 3300 v 2400: the favourites win almost nothing
    [1650, 1200, [[0, 2]], 'g3', -28], // and lose almost the maximum
    [1300, 1300, [[12, 12]], 'p24', 0],
    [1700, 1200, [[12, 12]], 'p24', -18],
  ];
  test.each(rows)('%i v %i %j %s -> %i', (ra, rb, score, format, expected) => {
    expect(pointsForA(ra, rb, score, format)).toBe(expected);
  });

  test('the admins\' maximums are used, and a missing setting falls back to the default', () => {
    const custom = { singlesCount: true, maxPoints: { g3: 20, g5: 30, g7: 40, g9: 50 } };
    const R = { a1: { rating: 1300 }, a2: { rating: 1300 }, b1: { rating: 1300 }, b2: { rating: 1300 } };
    const m = (format: Format) => ({ a: ['a1', 'a2'], b: ['b1', 'b2'], format });
    expect(rateMatch(m('g3'), R, custom, [[2, 0]]).perPlayer.a1.delta).toBe(10);
    expect(rateMatch(m('g9'), R, custom, [[5, 0]]).perPlayer.a1.delta).toBe(25);
    expect(rateMatch(m('g9'), R, { singlesCount: true }, [[5, 0]]).perPlayer.a1.delta).toBe(30);
  });

  test('with "score counts" the closest win is worth 60% of a whitewash', () => {
    const on = { singlesCount: true, scoreCounts: true };
    const R = { a1: { rating: 1300 }, a2: { rating: 1300 }, b1: { rating: 1300 }, b2: { rating: 1300 } };
    const m = { a: ['a1', 'a2'], b: ['b1', 'b2'], format: 'g5' as Format };
    expect(rateMatch(m, R, on, [[3, 0]]).perPlayer.a1.delta).toBe(20);
    expect(rateMatch(m, R, on, [[3, 1]]).perPlayer.a1.delta).toBe(16);
    expect(rateMatch(m, R, on, [[3, 2]]).perPlayer.a1.delta).toBe(12);
  });

  test('10,000 random results: nobody moves more than the maximum, and gains equal losses', () => {
    const rnd = makeRng(7);
    const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
    const randomSet = (): SetScore => {
      const options: SetScore[] = [[6, 0], [6, 1], [6, 2], [6, 3], [6, 4], [7, 5], [7, 6]];
      const s = options[int(0, options.length - 1)];
      return rnd() < 0.5 ? s : [s[1], s[0]];
    };
    for (let n = 0; n < 10000; n++) {
      const all = Object.keys(FORMATS) as (keyof typeof FORMATS)[];
      const format = all[int(0, all.length - 1)];
      const info = FORMATS[format];
      let score: SetScore[];
      if (info.points) { const a = int(0, info.points); score = [[a, info.points - a]]; }
      else if (info.games) { const low = int(0, info.games - 1); score = [rnd() < 0.5 ? [info.games, low] : [low, info.games]]; }
      else {
        score = [];
        const won = [0, 0];
        while (won[0] < info.sets! && won[1] < info.sets!) { const s = randomSet(); score.push(s); won[s[0] > s[1] ? 0 : 1]++; }
      }
      expect(checkScore(score, format)).toBeNull();
      const doubles = rnd() < 0.8;
      const ids = doubles ? ['a1', 'a2', 'b1', 'b2'] : ['a1', 'b1'];
      const ratings = Object.fromEntries(ids.map((i) => [i, { rating: int(0, 2400) }]));
      const m = { a: ids.filter((i) => i[0] === 'a'), b: ids.filter((i) => i[0] === 'b'), format };
      const rules = { singlesCount: true, scoreCounts: rnd() < 0.5, partnerSplit: rnd() < 0.5 };
      const x = rateMatch(m, ratings, rules, score);
      const w = winnerOf(score, format);
      const sumA = m.a.reduce((t, i) => t + x.perPlayer[i].delta, 0);
      const sumB = m.b.reduce((t, i) => t + x.perPlayer[i].delta, 0);
      expect(sumA + sumB).toBe(0); // winners gain exactly what losers lose
      for (const i of ids) {
        const d = x.perPlayer[i].delta;
        expect(Math.abs(d)).toBeLessThanOrEqual(x.max);
        if (w !== -1 && d !== 0) expect(Math.sign(d)).toBe((i[0] === 'a') === (w === 0) ? 1 : -1);
      }
      if (!rules.partnerSplit && doubles) expect(Math.abs(x.perPlayer.a1.delta - x.perPlayer.a2.delta)).toBeLessThanOrEqual(1);
    }
  });

  test('the stronger partner loses more and gains less; outsiders who win gain a lot', () => {
    const R = { plat: { rating: 1500 }, gold: { rating: 1300 }, s1: { rating: 1100 }, s2: { rating: 1100 } };
    const m = { a: ['plat', 'gold'], b: ['s1', 's2'], format: 'g5' as Format };
    const lost = rateMatch(m, R, settings, [[1, 3]]).perPlayer;
    expect(lost.plat.delta).toBeLessThan(lost.gold.delta); // both negative: platinum loses more
    expect(lost.plat.delta).toBe(-40); // would be more, but nobody passes the maximum
    expect(lost.plat.delta + lost.gold.delta + lost.s1.delta + lost.s2.delta).toBe(0);
    expect(lost.s1.delta).toBeGreaterThan(30);
    const won = rateMatch(m, R, settings, [[3, 1]]).perPlayer;
    expect(won.plat.delta).toBeLessThanOrEqual(won.gold.delta); // the favourite gains less than the partner
    expect(won.plat.delta + won.gold.delta + won.s1.delta + won.s2.delta).toBe(0);
    expect(won.s1.delta).toBeGreaterThan(-10); // losing to favourites costs little
    const same = rateMatch(m, R, { singlesCount: true, partnerSplit: false }, [[1, 3]]).perPlayer;
    expect(Math.abs(same.plat.delta - same.gold.delta)).toBeLessThanOrEqual(1);
  });

  test('30 December 2026: the two tournaments played give the agreed numbers', () => {
    const names = ['atrozy', 'yousef', 'dorrah', 'abdallah', 'ahmed'];
    const start: (1 | 2 | 3)[] = [3, 3, 2, 2, 1];
    const played: [Format, SetScore, string[], string[]][] = [
      ['g5', [3, 2], ['yousef', 'abdallah'], ['dorrah', 'atrozy']],
      ['g5', [1, 3], ['ahmed', 'abdallah'], ['yousef', 'dorrah']],
      ['g5', [3, 2], ['ahmed', 'atrozy'], ['abdallah', 'dorrah']],
      ['g5', [1, 3], ['ahmed', 'dorrah'], ['atrozy', 'yousef']],
      ['g5', [0, 3], ['ahmed', 'yousef'], ['atrozy', 'abdallah']],
      ['g3', [0, 2], ['dorrah', 'abdallah'], ['ahmed', 'yousef']],
      ['g3', [2, 0], ['atrozy', 'abdallah'], ['dorrah', 'ahmed']],
      ['g3', [2, 0], ['atrozy', 'yousef'], ['abdallah', 'ahmed']],
      ['g3', [0, 2], ['atrozy', 'ahmed'], ['yousef', 'dorrah']],
      ['g3', [1, 2], ['atrozy', 'dorrah'], ['yousef', 'abdallah']],
    ];
    const data: AppData = {
      ...emptyData(),
      players: names.map((id, k) => ({ id, name: id, start: start[k], side: 'Both', away: false })),
      matches: played.map(([format, score, a, b], k) => ({ id: 'd' + k, a, b, format, ranked: true, at: 0, history: '', score: [score], doneSeq: k + 1, doneAt: 0 })),
    };
    const l = computeLadder(data);
    expect(l.rated.d0.perPlayer).toMatchObject({ yousef: { delta: 15 }, abdallah: { delta: 25 }, dorrah: { delta: -15 }, atrozy: { delta: -25 } });
    expect(l.rated.d7.perPlayer).toMatchObject({ atrozy: { delta: 5 }, yousef: { delta: 4 }, abdallah: { delta: -5 }, ahmed: { delta: -4 } });
    expect(names.map((n) => l.ratings[n].rating)).toEqual([1482, 1537, 1254, 1317, 1110]);
  });

  test('1v1 moves no points when it is switched off', () => {
    const x = rateMatch({ a: ['a'], b: ['b'], format: 'set' }, { a: { rating: 1300 }, b: { rating: 1300 } }, { singlesCount: false }, [[6, 0]]);
    expect(x.perPlayer.a.delta).toBe(0);
    expect(x.perPlayer.b.delta).toBe(0);
  });
});

const player = (id: string, start: 1 | 2 | 3): Player => ({ id, name: id, start, side: 'Both', away: false });
let seq = 0;
const done = (a: string[], b: string[], score: SetScore[], ranked = true, format: Format = 'bo3'): Match => ({
  id: 'm' + ++seq, a, b, format, ranked, at: 0, history: '', score, doneSeq: seq, doneAt: 0,
});
const base = (cushion: 0 | 20 | 40 = 20): AppData => ({
  ...emptyData(),
  players: [player('a1', 3), player('a2', 3), player('b1', 3), player('b2', 3)],
  settings: { cushion, singlesCount: true, goldenPoint: true },
});

describe('tiers', () => {
  test('tier up at the exact boundary', () => {
    const data = base();
    // Even pairs: Diamond exactly at 1600, not before.
    for (let n = 0; n < 3; n++) data.matches.push(done(['a1', 'a2'], ['b1', 'b2'], [[6, 0], [6, 0]]));
    let l = computeLadder(data);
    expect(l.ratings.a1.rating).toBeLessThan(1600);
    expect(l.ratings.a1.tier).toBe(3);
    while (computeLadder(data).ratings.a1.rating < 1600) data.matches.push(done(['a1', 'a2'], ['b1', 'b2'], [[6, 4], [6, 4]]));
    l = computeLadder(data);
    expect(l.ratings.a1.tier).toBe(4);
    const line = l.ratings.a1.line;
    const firstAt = line.findIndex((r) => r >= 1600);
    expect(line[firstAt - 1]).toBeLessThan(1600);
  });

  test('exactly on the first point of the next tier moves up', () => {
    const data: AppData = { ...emptyData(), players: [player('a', 2), player('b', 2)] };
    // 1300 v 1300, then the odds shrink; walk until 1400 is crossed or hit.
    const seen: [number, number][] = [];
    for (let n = 0; n < 12; n++) {
      data.matches.push(done(['a'], ['b'], [[6, 0], [6, 0]]));
      const p = computeLadder(data).ratings.a;
      seen.push([p.rating, p.tier]);
    }
    for (const [rating, tier] of seen) expect(tier).toBe(rating >= 1600 ? 4 : rating >= 1400 ? 3 : 2);
  });

  test.each([0, 20, 40] as const)('tier down only after the cushion (%i)', (cushion) => {
    const data = base(cushion);
    const history: [number, number][] = [];
    for (let n = 0; n < 12; n++) {
      data.matches.push(done(['a1', 'a2'], ['b1', 'b2'], [[4, 6], [4, 6]]));
      const p = computeLadder(data).ratings.a1;
      history.push([p.rating, p.tier]);
    }
    // Started Platinum at 1500. Platinum starts at 1400, Gold at 1200.
    for (const [rating, tier] of history) {
      if (rating >= 1400 - cushion) expect(tier).toBe(3);
      else if (rating >= 1200 - cushion) expect(tier).toBe(2);
    }
    expect(history.some(([, tier]) => tier === 2)).toBe(true);
    if (cushion) expect(history.some(([rating, tier]) => rating < 1400 && tier === 3)).toBe(true);
  });

  test('a Platinum player drops to Gold at 1379, not at 1399 or 1380', () => {
    const data: AppData = { ...emptyData(), players: [player('p', 3), player('q', 3)] };
    const l = computeLadder(data);
    expect(l.ratings.p.tier).toBe(3);
    // Check the rule directly on the replay loop with crafted ratings through many small losses.
    const tiers: Record<number, number> = {};
    for (let n = 0; n < 30; n++) {
      data.matches.push(done(['p'], ['q'], [[5, 7], [6, 7]]));
      const p = computeLadder(data).ratings.p;
      tiers[p.rating] = p.tier;
    }
    for (const [rating, tier] of Object.entries(tiers)) {
      const r = Number(rating);
      if (r >= 1380 && r < 1500) expect(tier).toBe(3);
      if (r < 1380 && r >= 1180) expect(tier).toBe(2);
    }
  });

  test('a rating never goes below 0', () => {
    const data: AppData = { ...emptyData(), players: [player('a', 1), player('b', 3)] };
    for (let n = 0; n < 200; n++) data.matches.push(done(['a'], ['b'], [[0, 6], [0, 6]]));
    const l = computeLadder(data);
    expect(l.ratings.a.rating).toBeGreaterThanOrEqual(0);
    expect(l.ratings.a.tier).toBe(0);
    expect(Math.min(...l.ratings.a.line)).toBeGreaterThanOrEqual(0);
  });
});

describe('replay', () => {
  test('undoing a result returns every rating and tier to the earlier value', () => {
    const data = base();
    const rnd = makeRng(3);
    for (let n = 0; n < 25; n++)
      data.matches.push(rnd() < 0.5 ? done(['a1', 'b1'], ['a2', 'b2'], [[6, 3], [2, 6], [7, 5]]) : done(['a1', 'a2'], ['b1', 'b2'], [[1, 6], [3, 6]]));
    const before = JSON.stringify(computeLadder(data).ratings);
    const extra = done(['a1', 'b2'], ['a2', 'b1'], [[6, 0], [6, 0]]);
    const withExtra = { ...data, matches: [...data.matches, extra] };
    expect(JSON.stringify(computeLadder(withExtra).ratings)).not.toBe(before);
    const undone = { ...withExtra, matches: withExtra.matches.map((m) => (m.id === extra.id ? { ...m, score: null, doneSeq: null, doneAt: null } : m)) };
    expect(JSON.stringify(computeLadder(undone).ratings)).toBe(before);
  });

  test('friendly matches move no points but count in the record', () => {
    const data = base();
    data.matches.push(done(['a1', 'a2'], ['b1', 'b2'], [[6, 0], [6, 0]], false));
    const l = computeLadder(data);
    expect(l.ratings.a1.rating).toBe(1500);
    expect(l.ratings.a1.wins).toBe(1);
    expect(l.ratings.b1.losses).toBe(1);
    expect(l.ratings.a1.ranked).toBe(0);
  });

  test('results replay in doneSeq order, whatever the order in the list', () => {
    const data = base();
    data.matches.push(done(['a1', 'a2'], ['b1', 'b2'], [[6, 0], [6, 0]]), done(['a1', 'b1'], ['a2', 'b2'], [[6, 4], [6, 4]]));
    const forward = JSON.stringify(computeLadder(data).ratings);
    const reversed = JSON.stringify(computeLadder({ ...data, matches: data.matches.slice().reverse() }).ratings);
    expect(reversed).toBe(forward);
  });
});
