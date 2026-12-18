import type { GameState } from './types';

/** mulberry32 on the state's single RNG stream. The only randomness in the sim. */
export function rand(s: GameState): number {
  let a = (s.rng + 0x6d2b79f5) | 0;
  s.rng = a;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function randRange(s: GameState, r: readonly [number, number]): number {
  return r[0] + (r[1] - r[0]) * rand(s);
}

export function randInt(s: GameState, lo: number, hi: number): number {
  return lo + Math.floor(rand(s) * (hi - lo + 1));
}

export function pickWeighted<K extends string>(s: GameState, weights: Partial<Record<K, number>>): K {
  const keys = Object.keys(weights) as K[];
  let total = 0;
  for (const k of keys) total += weights[k] ?? 0;
  let r = rand(s) * total;
  for (const k of keys) {
    r -= weights[k] ?? 0;
    if (r <= 0) return k;
  }
  return keys[keys.length - 1];
}
