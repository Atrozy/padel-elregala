/** Small seeded random number generator (mulberry32). The same seed always gives the same numbers. */
export type Rng = () => number;
export function makeRng(seed: number): Rng {
  let s = seed;
  return () => {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const average = (values: number[]): number => values.reduce((x, y) => x + y, 0) / values.length;
