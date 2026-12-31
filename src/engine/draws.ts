import { average, type Rng } from './rng';
import type { AmericanoMode, Fairness, Pairing } from './types';

/** 'worst' ranks a draw by its most lopsided match first, and only then by all gaps added up. */
const BIG = 1e6;

type RatingOnly = Record<string, { rating: number }>;
export type DrawMatch = { a: string[]; b: string[]; court: number };
export type DrawRound = { matches: DrawMatch[]; resting: string[] };

/** Who plays this round: fewest matches first, then those who just rested, then by lot. */
export function takeTurns(
  ids: string[], seats: number, played: Record<string, number>, rested: Record<string, boolean>, rnd: Rng,
): string[] {
  return ids
    .map((i) => [i, played[i] || 0, rested[i] ? 0 : 1, rnd()] as [string, number, number, number])
    .sort((x, y) => x[1] - y[1] || x[2] - y[2] || x[3] - y[3])
    .slice(0, seats)
    .map((x) => x[0]);
}

const key = (a: string, b: string): string => (a < b ? a + '|' + b : b + '|' + a);

/** Americano: a new partner every round. Works with any number of players from 4 up. */
export function americano(
  ids: string[], courts: number, rounds: number, mode: AmericanoMode, ratings: RatingOnly, rnd: Rng, reach?: number,
): DrawRound[] {
  const c = Math.min(courts, ids.length >> 2);
  // `reach`: partners are at most this many places apart when the players are lined up by rating.
  const place = new Map(ids.slice().sort((x, y) => ratings[y].rating - ratings[x].rating).map((i, n) => [i, n]));
  const far = (x: string, y: string) => (reach ? Math.max(0, Math.abs(place.get(x)! - place.get(y)!) - reach) : 0);
  const partnered: Record<string, number> = {};
  const opposed: Record<string, number> = {};
  const played: Record<string, number> = {};
  let rested: Record<string, boolean> = {};
  const out: DrawRound[] = [];
  const cost = (g: string[]): number => {
    const [a, b, x, y] = g;
    const q = [a, b, x, y].map((i) => ratings[i].rating);
    let s = 0;
    for (const k of [key(a, b), key(x, y)]) { const n = partnered[k] || 0; s += 60 * n * (n + 1); }
    for (const k of [key(a, x), key(a, y), key(b, x), key(b, y)]) { const n = opposed[k] || 0; s += 7 * n * (n + 1); }
    const spread = mode !== 'mix' ? (Math.max(...q) - Math.min(...q)) / 6 : 0;
    s += 5000 * (far(a, b) + far(x, y));
    return Math.round((s + Math.abs(q[0] + q[1] - q[2] - q[3]) / 40 + spread) * 100);
  };
  for (let r = 0; r < rounds; r++) {
    const on = takeTurns(ids, c * 4, played, rested, rnd);
    let best: string[] = on;
    let bestCost = 1e12;
    for (let t = 0; t < 6; t++) {
      const s = on.map((i) => [i, rnd()] as [string, number]).sort((x, y) => x[1] - y[1]).map((x) => x[0]);
      const group = (i: number) => s.slice(i * 4, i * 4 + 4);
      const costs = Array.from({ length: c }, (_, i) => cost(group(i)));
      for (let n = 0; n < 900; n++) {
        const i = (rnd() * s.length) | 0;
        const j = (rnd() * s.length) | 0;
        const x = i >> 2;
        const y = j >> 2;
        if (i === j) continue;
        const old = costs[x] + (x === y ? 0 : costs[y]);
        [s[i], s[j]] = [s[j], s[i]];
        const nx = cost(group(x));
        const ny = x === y ? 0 : cost(group(y));
        if (nx + ny <= old) { costs[x] = nx; if (x !== y) costs[y] = ny; }
        else [s[i], s[j]] = [s[j], s[i]];
      }
      const total = costs.reduce((a, b) => a + b, 0);
      if (total < bestCost) { bestCost = total; best = s.slice(); }
    }
    const groups = Array.from({ length: c }, (_, i) => best.slice(i * 4, i * 4 + 4)).sort(
      (x, y) => average(y.map((i) => ratings[i].rating)) - average(x.map((i) => ratings[i].rating)),
    );
    for (const [a, b, x, y] of groups) {
      for (const k of [key(a, b), key(x, y)]) partnered[k] = (partnered[k] || 0) + 1;
      for (const k of [key(a, x), key(a, y), key(b, x), key(b, y)]) opposed[k] = (opposed[k] || 0) + 1;
    }
    on.forEach((i) => (played[i] = (played[i] || 0) + 1));
    const resting = ids.filter((i) => !on.includes(i));
    rested = Object.fromEntries(resting.map((i) => [i, true]));
    out.push({ matches: groups.map((g, i) => ({ a: g.slice(0, 2), b: g.slice(2), court: i + 1 })), resting });
  }
  return out;
}

/** Mexicano: one round drawn from the standings. Higher rank plays on court 1; 1st and 4th v 2nd and 3rd. */
export function mexicanoRound(
  ids: string[], courts: number, rank: (id: string) => number,
  played: Record<string, number>, rested: Record<string, boolean>, rnd: Rng,
): DrawRound {
  const c = Math.min(courts, ids.length >> 2);
  const on = takeTurns(ids, c * 4, played, rested, rnd).sort((x, y) => rank(y) - rank(x));
  return {
    matches: Array.from({ length: c }, (_, i) => {
      const g = on.slice(i * 4, i * 4 + 4);
      return { a: [g[0], g[3]], b: [g[1], g[2]], court: i + 1 };
    }),
    resting: ids.filter((i) => !on.includes(i)),
  };
}

/**
 * One round inside a group: who plays goes by turns, then the pairs are the closest the ratings allow, with a
 * new partner where possible. `guest` is a player from outside the group who must play, on the first court,
 * with the strongest of the three group players on that court.
 */
export function groupRound(
  ids: string[], courts: number, ratings: RatingOnly, played: Record<string, number>, rested: Record<string, boolean>,
  had: [string, string][], rnd: Rng, firstCourt = 1, guest?: string,
): DrawRound {
  const extra = guest ? 1 : 0;
  const c = Math.min(courts, (ids.length + extra) >> 2);
  if (c < 1) return { matches: [], resting: ids.slice() };
  const on = takeTurns(ids, c * 4 - extra, played, rested, rnd);
  const partnered: Record<string, number> = {};
  for (const [a, b] of had) partnered[key(a, b)] = (partnered[key(a, b)] || 0) + 1;
  const q = (i: string) => ratings[i]?.rating ?? 0;
  const pairs = (g: string[]): { a: string[]; b: string[]; cost: number } => {
    let options: [string[], string[]][] = [[[g[0], g[1]], [g[2], g[3]]], [[g[0], g[2]], [g[1], g[3]]], [[g[0], g[3]], [g[1], g[2]]]];
    if (guest && g.includes(guest)) {
      const best = g.filter((i) => i !== guest).sort((x, y) => q(y) - q(x))[0];
      options = options.filter(([x, y]) => [x, y].some((s) => s.includes(guest) && s.includes(best)));
    }
    return options
      .map(([a, b]) => ({ a, b, cost: Math.abs(q(a[0]) + q(a[1]) - q(b[0]) - q(b[1])) + 300 * ((partnered[key(a[0], a[1])] || 0) + (partnered[key(b[0], b[1])] || 0)) }))
      .sort((x, y) => x.cost - y.cost)[0];
  };
  let best: { a: string[]; b: string[]; cost: number }[] = [];
  let bestCost = Infinity;
  for (let t = 0; t < (c === 1 ? 1 : 200); t++) {
    const s = on.map((i) => [i, rnd()] as [string, number]).sort((x, y) => x[1] - y[1]).map((x) => x[0]);
    if (guest) s.unshift(guest);
    const games = Array.from({ length: c }, (_, i) => pairs(s.slice(i * 4, i * 4 + 4)));
    const cost = games.reduce((n, g) => n + g.cost, 0);
    if (cost < bestCost) { bestCost = cost; best = games; }
  }
  return {
    matches: best.map((g, i) => ({ a: g.a, b: g.b, court: firstCourt + i })),
    resting: ids.filter((i) => !on.includes(i)),
  };
}

/** Fixed sides: balanced (strongest with weakest), same level (neighbours), or in the order picked. */
export function makeTeams(ids: string[], perSide: 1 | 2, how: Pairing, ratings: RatingOnly): string[][] {
  if (perSide === 1) return ids.map((i) => [i]);
  if (how === 'pick') {
    const teams: string[][] = [];
    for (let n = 0; n + 1 < ids.length; n += 2) teams.push([ids[n], ids[n + 1]]);
    return teams;
  }
  const s = ids.slice().sort((x, y) => ratings[y].rating - ratings[x].rating);
  return Array.from({ length: s.length >> 1 }, (_, i) =>
    how === 'close' ? [s[i * 2], s[i * 2 + 1]] : [s[i], s[s.length - 1 - i]],
  );
}

/** Round robin: every side plays every other side once. */
export function roundRobin(teams: string[][], courts: number): DrawRound[] {
  let left: [number, number][] = [];
  teams.forEach((_, i) => teams.forEach((__, j) => { if (j > i) left.push([i, j]); }));
  const n = teams.map(() => 0);
  const last = teams.map(() => -1);
  const out: DrawRound[] = [];
  while (left.length) {
    const busy = new Set<number>();
    const picked: [number, number][] = [];
    left.sort((x, y) => n[x[0]] + n[x[1]] - n[y[0]] - n[y[1]] || last[x[0]] + last[x[1]] - last[y[0]] - last[y[1]]);
    for (const p of left) {
      if (picked.length === courts) break;
      if (busy.has(p[0]) || busy.has(p[1])) continue;
      busy.add(p[0]).add(p[1]);
      picked.push(p);
    }
    left = left.filter((p) => !picked.includes(p));
    picked.forEach((p) => p.forEach((i) => { n[i]++; last[i] = out.length; }));
    const playing = new Set(picked.flat());
    out.push({
      matches: picked.map(([i, j], k) => ({ a: teams[i], b: teams[j], court: k + 1 })),
      resting: teams.filter((_, i) => !playing.has(i)).flat(),
    });
  }
  return out;
}

/** Knockout first round: seeded by rating, top seeds kept apart, byes (null) go to the top seeds. */
export function bracket(teams: string[][], ratings: RatingOnly): [string[] | null, string[] | null][] {
  const s = teams.slice().sort(
    (x, y) => average(y.map((i) => ratings[i].rating)) - average(x.map((i) => ratings[i].rating)),
  );
  let order = [0];
  while (order.length < s.length) {
    const n = order.length * 2;
    order = order.flatMap((x) => [x, n - 1 - x]);
  }
  const first: [string[] | null, string[] | null][] = [];
  for (let i = 0; i < order.length; i += 2) first.push([s[order[i]] || null, s[order[i + 1]] || null]);
  return first;
}

/**
 * Everyone partners everyone else once, and the two pairs in a match are as even as the ratings allow.
 * With 4, 5, 8, 9, 12 or 13 players it works out exactly: each player plays (players - 1) matches,
 * and with an odd number each player rests once. With other numbers a pair is left without opponents,
 * so it gets an extra match against a pair that has already played together (`repeats` counts those).
 * No pair is ever missed.
 */
export function partnerOnce(
  ids: string[], courts: number, ratings: RatingOnly, rnd: Rng, fair: Fairness = 'total',
): { rounds: DrawRound[]; missed: [string, string][]; repeats: number } {
  const n = ids.length;
  if (n < 4) return { rounds: [], missed: [], repeats: 0 };
  type Pair = [string, string];
  type Game = [Pair, Pair];
  const sum = (p: Pair) => ratings[p[0]].rating + ratings[p[1]].rating;
  const gap = (x: Pair, y: Pair) => Math.abs(sum(x) - sum(y));

  /** What a set of matches costs: all gaps added up, or (for 'worst') the biggest gap first. */
  const score = (total: number, worst: number) => (fair === 'worst' ? worst * BIG + total : total);

  /** Split the pairs of one round into the fairest matches. An odd pair is left out. */
  type Grouped = { games: Game[]; out: Pair | null; cost: number; total: number; worst: number };
  const group = (pairs: Pair[], rests: Record<string, number>): Grouped => {
    let best: Grouped = { games: [], out: null, cost: Infinity, total: 0, worst: 0 };
    const walk = (left: Pair[], games: Game[], out: Pair | null, total: number, worst: number) => {
      const cost = score(total, worst);
      if (cost >= best.cost) return;
      if (!left.length) { best = { games: games.slice(), out, cost, total, worst }; return; }
      const [first, ...rest] = left;
      for (let i = 0; i < rest.length; i++) {
        games.push([first, rest[i]]);
        const d = gap(first, rest[i]);
        walk(rest.filter((_, k) => k !== i), games, out, total + d, Math.max(worst, d));
        games.pop();
      }
      // Leaving a pair out is only for an odd number of pairs; those who have rested least go first.
      if (left.length % 2 && !out) walk(rest, games, first, total + 5 * ((rests[first[0]] || 0) + (rests[first[1]] || 0)), worst);
    };
    if (pairs.length <= 9) walk(pairs, [], null, 0, 0);
    else {
      // Many pairs: sort by strength and match neighbours.
      const sorted = pairs.slice().sort((x, y) => sum(y) - sum(x));
      const games: Game[] = [];
      let total = 0;
      let worst = 0;
      for (let i = 0; i + 1 < sorted.length; i += 2) { const d = gap(sorted[i], sorted[i + 1]); games.push([sorted[i], sorted[i + 1]]); total += d; worst = Math.max(worst, d); }
      best = { games, out: sorted.length % 2 ? sorted[sorted.length - 1] : null, cost: score(total, worst), total, worst };
    }
    return best;
  };

  /** One full schedule from one seating order (the round-robin circle, used for partners). */
  const build = (order: string[]) => {
    const seats: (string | null)[] = order.length % 2 ? [...order, null] : order.slice();
    const m = seats.length;
    const rounds: { games: Game[]; resting: string[] }[] = [];
    const spare: Pair[] = [];
    const rests: Record<string, number> = {};
    let cost = 0;
    let worst = 0;
    for (let r = 0; r < m - 1; r++) {
      const pairs: Pair[] = [];
      const resting: string[] = [];
      for (let i = 0; i < m / 2; i++) {
        const a = seats[i];
        const b = seats[m - 1 - i];
        if (a && b) pairs.push([a, b]); else resting.push((a || b) as string);
      }
      const g = group(pairs, rests);
      if (g.out) { spare.push(g.out); resting.push(...g.out); }
      resting.forEach((i) => (rests[i] = (rests[i] || 0) + 1));
      cost += g.total;
      worst = Math.max(worst, g.worst);
      rounds.push({ games: g.games, resting });
      seats.splice(1, 0, seats.pop() as string | null); // turn the circle, first seat stays
    }
    // Pairs that were left out meet each other in extra rounds at the end, fairest first.
    let left = spare.slice();
    while (left.length > 1) {
      const options: { x: Pair; y: Pair; d: number }[] = [];
      left.forEach((x, i) => left.forEach((y, j) => { if (j > i && !x.some((p) => y.includes(p))) options.push({ x, y, d: gap(x, y) }); }));
      if (!options.length) break;
      options.sort((p, q) => p.d - q.d);
      const games: Game[] = [];
      const busy = new Set<string>();
      for (const o of options) {
        if ([...o.x, ...o.y].some((p) => busy.has(p))) continue;
        games.push([o.x, o.y]);
        [...o.x, ...o.y].forEach((p) => busy.add(p));
        cost += o.d;
        worst = Math.max(worst, o.d);
      }
      left = left.filter((p) => !games.some((g) => g[0] === p || g[1] === p));
      rounds.push({ games, resting: order.filter((p) => !busy.has(p)) });
    }
    // A pair still without opponents meets the fairest two of the others, who then play together a second time.
    const played: Record<string, number> = {};
    for (const r of rounds) for (const g of r.games) for (const p of [...g[0], ...g[1]]) played[p] = (played[p] || 0) + 1;
    const repeats = left.length;
    for (const pair of left) {
      const others = order.filter((p) => !pair.includes(p));
      let pick: { x: string; y: string; c: number } | null = null;
      for (let i = 0; i < others.length; i++) for (let j = i + 1; j < others.length; j++) {
        const c = gap(pair, [others[i], others[j]]) * 100 + (played[others[i]] || 0) + (played[others[j]] || 0);
        if (!pick || c < pick.c) pick = { x: others[i], y: others[j], c };
      }
      if (!pick) continue;
      const rival: Pair = [pick.x, pick.y];
      [...pair, ...rival].forEach((p) => (played[p] = (played[p] || 0) + 1));
      cost += gap(pair, rival);
      worst = Math.max(worst, gap(pair, rival));
      rounds.push({ games: [[pair, rival]], resting: order.filter((p) => !pair.includes(p) && !rival.includes(p)) });
    }
    return { rounds, missed: [] as Pair[], repeats, cost: score(cost, worst) + repeats * 1000 * BIG };
  };

  let best = build(ids);
  for (let t = 0; t < (fair === 'worst' ? 120 : 40); t++) {
    const order = ids.map((i) => [i, rnd()] as [string, number]).sort((x, y) => x[1] - y[1]).map((x) => x[0]);
    const tried = build(order);
    if (tried.cost < best.cost) best = tried;
  }

  // Lay the matches on the courts so that no court stands empty while matches are still to be played.
  const c = Math.max(1, Math.min(courts, n >> 2));
  const out: DrawRound[] = [];
  for (const round of fillCourts(best.rounds.flatMap((r) => r.games), c, rnd)) {
    const now = round.slice().sort((x, y) => sum(y[0]) + sum(y[1]) - sum(x[0]) - sum(x[1]));
    const playing = new Set(now.flat(2));
    out.push({
      matches: now.map((g, k) => ({ a: g[0].slice(), b: g[1].slice(), court: k + 1 })),
      resting: ids.filter((p) => !playing.has(p)),
    });
  }
  return { rounds: out, missed: best.missed, repeats: best.repeats };
}

/**
 * Put matches into rounds so that every court is busy: each round takes as many matches as there are courts,
 * nobody plays twice in a round, and only the last round may be short. Among such orders, the one where
 * nobody waits (or plays) too many rounds in a row is kept.
 */
function fillCourts<G extends [string[], string[]]>(games: G[], courts: number, rnd: Rng): G[][] {
  const c = Math.max(1, courts);
  if (!games.length) return [];
  const people = (g: G) => [...g[0], ...g[1]];
  let best: { rounds: G[][]; cost: number } | null = null;
  for (let t = 0; t < 120; t++) {
    let left = games.slice();
    const rem: Record<string, number> = {};
    for (const g of left) for (const p of people(g)) rem[p] = (rem[p] || 0) + 1;
    const last: Record<string, number> = {};
    const sat: Record<string, number> = {};
    const ran: Record<string, number> = {};
    let longWait = 0;
    let longRun = 0;
    const rounds: G[][] = [];
    while (left.length) {
      const r = rounds.length;
      const roundsLeft = Math.ceil(left.length / c);
      const scored = left.map((g) => {
        let v = rnd() * 2;
        for (const p of people(g)) {
          const slack = Math.max(0, roundsLeft - rem[p]); // rounds this player can still sit out
          v += 1000 / ((1 + slack) * (1 + slack)) + (t % 2 ? 3 : 1) * (r - (last[p] ?? -1) - 1);
        }
        return { g, v };
      }).sort((x, y) => y.v - x.v);
      let now: G[] = [];
      for (let start = 0; start < Math.min(scored.length, 8) && now.length < Math.min(c, left.length); start++) {
        const picked: G[] = [];
        const busy = new Set<string>();
        for (const o of [scored[start], ...scored]) {
          if (picked.length === c) break;
          const ps = people(o.g);
          if (picked.includes(o.g) || ps.some((p) => busy.has(p))) continue;
          picked.push(o.g);
          ps.forEach((p) => busy.add(p));
        }
        if (picked.length > now.length) now = picked;
      }
      const on = new Set(now.flatMap(people));
      for (const p of Object.keys(rem)) {
        if (on.has(p)) { rem[p]--; last[p] = r; sat[p] = 0; ran[p] = (ran[p] || 0) + 1; longRun = Math.max(longRun, ran[p]); }
        else if (rem[p] > 0) { ran[p] = 0; sat[p] = (sat[p] || 0) + 1; longWait = Math.max(longWait, sat[p]); }
      }
      left = left.filter((g) => !now.includes(g));
      rounds.push(now);
    }
    const short = rounds.slice(0, -1).filter((x) => x.length < c).length;
    const cost = rounds.length * 1e6 + short * 1e4 + longWait * 100 + longRun;
    if (!best || cost < best.cost) best = { rounds, cost };
  }
  return best ? best.rounds : [];
}

/**
 * The rest of an Americano after someone has left: the players still in partner everyone they have not
 * partnered yet (`had` lists the pairs that already played together), against the fairest pair available.
 * A pair that ends up without opponents meets the fairest two others, who then play together again (`repeats`).
 */
export function partnerRest(
  ids: string[], courts: number, ratings: RatingOnly, rnd: Rng, had: [string, string][], fair: Fairness = 'total',
): { rounds: DrawRound[]; repeats: number } {
  if (ids.length < 4) return { rounds: [], repeats: 0 };
  type Pair = [string, string];
  type Game = [Pair, Pair];
  const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const done = new Set(had.map(([a, b]) => key(a, b)));
  const sum = (p: Pair) => ratings[p[0]].rating + ratings[p[1]].rating;
  const gap = (x: Pair, y: Pair) => Math.abs(sum(x) - sum(y));
  const c = Math.max(1, Math.min(courts, ids.length >> 2));
  const score = (total: number, worst: number) => (fair === 'worst' ? worst * BIG + total : total);

  const build = () => {
    const need = new Set<string>();
    ids.forEach((a, i) => ids.forEach((b, j) => { if (j > i && !done.has(key(a, b))) need.add(key(a, b)); }));
    const played: Record<string, number> = Object.fromEntries(ids.map((i) => [i, 0]));
    const rounds: Game[][] = [];
    let cost = 0;
    let worst = 0;
    for (;;) {
      const open: Record<string, number> = Object.fromEntries(ids.map((i) => [i, 0]));
      for (const k of need) for (const p of k.split('|')) open[p]++;
      let best: { games: Game[]; cost: number; total: number; worst: number } | null = null;
      for (let t = 0; t < 30; t++) {
        // Those with the most partners still to meet, and the fewest matches so far, are seated first.
        const order = ids.map((p) => [p, open[p] * 2 - played[p] + rnd() * 1.5] as [string, number])
          .sort((x, y) => y[1] - x[1]).map((x) => x[0]);
        const free = new Set(order);
        const pairs: Pair[] = [];
        for (const p of order) {
          if (!free.has(p)) continue;
          const q = order.find((o) => o !== p && free.has(o) && need.has(key(p, o)));
          if (!q) continue;
          free.delete(p); free.delete(q);
          pairs.push([p, q]);
        }
        const options: { i: number; j: number; d: number }[] = [];
        pairs.forEach((_, i) => pairs.forEach((__, j) => { if (j > i) options.push({ i, j, d: gap(pairs[i], pairs[j]) }); }));
        options.sort((x, y) => x.d - y.d);
        const used = new Set<number>();
        const games: Game[] = [];
        let d = 0;
        let w = 0;
        for (const o of options) {
          if (games.length === c) break;
          if (used.has(o.i) || used.has(o.j)) continue;
          used.add(o.i).add(o.j);
          games.push([pairs[o.i], pairs[o.j]]);
          d += o.d;
          w = Math.max(w, o.d);
        }
        if (games.length && (!best || games.length > best.games.length || (games.length === best.games.length && score(d, w) < best.cost)))
          best = { games, cost: score(d, w), total: d, worst: w };
      }
      if (!best) break;
      for (const g of best.games) for (const p of g) { need.delete(key(p[0], p[1])); played[p[0]]++; played[p[1]]++; }
      cost += best.total;
      worst = Math.max(worst, best.worst);
      rounds.push(best.games);
    }
    // Pairs left without opponents: each meets the fairest two others.
    const repeats = need.size;
    const extraFrom = rounds.length;
    for (const k of need) {
      const pair = k.split('|') as Pair;
      const others = ids.filter((p) => !pair.includes(p));
      let pick: { rival: Pair; c: number } | null = null;
      for (let i = 0; i < others.length; i++) for (let j = i + 1; j < others.length; j++) {
        const rival: Pair = [others[i], others[j]];
        const score = gap(pair, rival) * 100 + played[others[i]] + played[others[j]];
        if (!pick || score < pick.c) pick = { rival, c: score };
      }
      if (!pick) continue;
      [...pair, ...pick.rival].forEach((p) => played[p]++);
      cost += gap(pair, pick.rival);
      worst = Math.max(worst, gap(pair, pick.rival));
      const game: Game = [pair, pick.rival];
      const room = rounds.slice(extraFrom).find((r) => r.length < c && !r.flat(2).some((p) => game.flat().includes(p)));
      if (room) room.push(game); else rounds.push([game]);
    }
    return { rounds, repeats, cost: score(cost + rounds.length * 50, worst) + repeats * 1000 * BIG };
  };

  let best = build();
  for (let t = 0; t < (fair === 'worst' ? 40 : 20); t++) { const tried = build(); if (tried.cost < best.cost) best = tried; }
  return {
    rounds: fillCourts(best.rounds.flat(), c, rnd).map((games) => {
      const playing = new Set(games.flat(2));
      return {
        matches: games.map((g, k) => ({ a: g[0].slice(), b: g[1].slice(), court: k + 1 })),
        resting: ids.filter((p) => !playing.has(p)),
      };
    }),
    repeats: best.repeats,
  };
}
