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

/** One independent state per domain stream; stream k uses index k of RNG_STREAM_IDS (WLD-03). */
export function createRngStreams(worldSeed: number): RngStreams {
  const streams = {} as Record<RngStreamId, RngState>;
  RNG_STREAM_IDS.forEach((id, k) => {
    streams[id] = createRng((worldSeed ^ Math.imul(k + 1, STREAM_SEED_MIXER)) >>> 0);
  });
  return streams;
}
