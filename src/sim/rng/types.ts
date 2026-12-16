/**
 * Deterministic seeded PRNG contract (headless). SSOT: `docs/spec/world.md` §4-1 (WLD-01~04), ARCH-05.
 *
 * The state is a plain JSON object (ARCH-13). Every function is pure: it never mutates its input state
 * and returns `{ value, rng }` with the NEXT state. `Math.random`, `Date.now` and `performance.now`
 * are forbidden anywhere under `src/sim/**`.
 */

/** Mulberry32 internal state (WLD-01). `s` is an unsigned 32-bit integer in [0, 2^32). */
export interface RngState {
  readonly s: number;
}

/** Result of one draw: the drawn value and the next state. */
export interface RngDraw<T> {
  readonly value: T;
  readonly rng: RngState;
}

/**
 * Independent domain streams (WLD-03, overhaul R0 WLD-163). Order matters: it defines each stream's seed index k.
 * R0 keeps four: `colonist` (k = 3) carries the colonist-side rolls (until R3 the cooking hygiene failure FOOD-36,
 * formerly the `food` stream); `wildlife` / `social` / `food` are deleted. New streams are only appended.
 */
export type RngStreamId = 'mapGen' | 'combat' | 'storyteller' | 'colonist';

export const RNG_STREAM_IDS: readonly RngStreamId[] = ['mapGen', 'combat', 'storyteller', 'colonist'];

export type RngStreams = Readonly<Record<RngStreamId, RngState>>;

export interface RngApi {
  /** `{ s: seed >>> 0 }` (WLD-01). */
  createRng(seed: number): RngState;

  /**
   * One Mulberry32 draw (WLD-01):
   *   a = (s + 0x6D2B79F5) >>> 0
   *   t = Math.imul(a ^ (a >>> 15), a | 1)
   *   t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
   *   value = ((t ^ (t >>> 14)) >>> 0) / 4294967296      // in [0, 1)
   *   next state = { s: a }
   */
  nextFloat(rng: RngState): RngDraw<number>;

  /**
   * Integer uniform in [min, max] inclusive (WLD-02): min + floor(f * (max - min + 1)) with f = one
   * nextFloat draw. Throws RangeError when min or max is not an integer or max < min.
   */
  nextInt(rng: RngState, min: number, max: number): RngDraw<number>;

  /** `f < probability` with f = one nextFloat draw (WLD-02). */
  nextChance(rng: RngState, probability: number): RngDraw<boolean>;

  /**
   * W2-3 weighted index (WLD-02, AI-31/32): t = f × Σweights with f = one nextFloat draw (Σ summed in index order);
   * returns the first index whose running sum (index order) is > t. A weight-0 index is never drawn. Throws RangeError
   * when `weights` is empty, holds a non-finite or negative weight, or sums to 0.
   */
  nextWeighted(rng: RngState, weights: readonly number[]): RngDraw<number>;

  /**
   * One state per stream (WLD-03). Stream k = index in RNG_STREAM_IDS:
   *   createRng((worldSeed ^ Math.imul(k + 1, 0x9E3779B9)) >>> 0)
   */
  createRngStreams(worldSeed: number): RngStreams;
}
