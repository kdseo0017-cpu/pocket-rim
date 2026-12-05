import type { RngDraw, RngState, RngStreams, RngStreamId } from './types';
import { RNG_STREAM_IDS } from './types';

/** Mulberry32 increment (WLD-01). Algorithm constant, not a balance value. */
const MULBERRY32_INCREMENT = 0x6D2B79F5;
/** 32-bit float divisor `2^32` (WLD-01). */
const UINT32_SPACE = 4294967296;
/** Golden-ratio stream-seed mixer (WLD-03). Algorithm constant, not a balance value. */
const STREAM_SEED_MIXER = 0x9E3779B9;

/** `{ s: seed >>> 0 }` (WLD-01). */
export function createRng(seed: number): RngState {
  return { s: seed >>> 0 };
}

/** One Mulberry32 draw, returning the value and the NEXT state (WLD-01). */
export function nextFloat(rng: RngState): RngDraw<number> {
  const a = (rng.s + MULBERRY32_INCREMENT) >>> 0;
  let t = Math.imul(a ^ (a >>> 15), a | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / UINT32_SPACE;
  return { value, rng: { s: a } };
}

/** Integer uniform in [min, max] inclusive, consuming exactly one draw (WLD-02). */
export function nextInt(rng: RngState, min: number, max: number): RngDraw<number> {
  if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
    throw new RangeError(`nextInt requires integer bounds with min <= max, got [${min}, ${max}]`);
  }
  const draw = nextFloat(rng);
  return {
    value: min + Math.floor(draw.value * (max - min + 1)),
    rng: draw.rng,
  };
}

/** `f < probability`, consuming exactly one draw (WLD-02). */
export function nextChance(rng: RngState, probability: number): RngDraw<boolean> {
  const draw = nextFloat(rng);
  return { value: draw.value < probability, rng: draw.rng };
}

/** WLD-02 weighted index: t = f * total, first index whose running sum (index order) exceeds t. */
export function nextWeighted(rng: RngState, weights: readonly number[]): RngDraw<number> {
  if (weights.length === 0) {
    throw new RangeError('nextWeighted requires at least one weight');
  }
  let total = 0;
  for (const weight of weights) {
    if (!Number.isFinite(weight) || weight < 0) {
      throw new RangeError(`nextWeighted requires finite non-negative weights, got ${weight}`);
    }
    total += weight;
  }
  if (total === 0) {
    throw new RangeError('nextWeighted requires a positive weight sum');
  }
  const draw = nextFloat(rng);
  const t = draw.value * total;
  let sum = 0;
  for (let i = 0; i < weights.length; i++) {
    sum += weights[i] ?? 0;
    if (sum > t) return { value: i, rng: draw.rng };
  }
  // Unreachable for f in [0, 1) and a finite positive total; kept as a defensive fallback.
  return { value: weights.length - 1, rng: draw.rng };
}

/** One independent state per domain stream; stream k uses index k of RNG_STREAM_IDS (WLD-03). */
export function createRngStreams(worldSeed: number): RngStreams {
  const streams = {} as Record<RngStreamId, RngState>;
  RNG_STREAM_IDS.forEach((id, k) => {
    streams[id] = createRng((worldSeed ^ Math.imul(k + 1, STREAM_SEED_MIXER)) >>> 0);
  });
  return streams;
}
