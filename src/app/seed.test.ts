import { describe, expect, it } from 'vitest';
import { initialSeed, randomSeed, seedFromQuery } from './seed';

/**
 * PR-D D-6 new-game seed (app layer — ARCH-05 keeps Math.random out of src/sim only; the random source is injected):
 * - seedFromQuery(search): the `seed` parameter of a `location.search` string when it is a plain decimal integer
 *   (optional leading '-', digits only) within Number.MIN_SAFE_INTEGER..MAX_SAFE_INTEGER -> `n >>> 0` (the uint32 seed
 *   the world stores, WLD-20); anything else (missing, empty, decimals, exponents, words, spaces) -> null.
 * - randomSeed(random): floor(random() * 2^32) for a source in [0, 1) -> integer in [0, 2^32).
 * - initialSeed(search, random): the query seed when present (random is not called), otherwise randomSeed(random).
 */
describe('D-6 new-game seed', () => {
  it('seedFromQuery reads ?seed=<integer> as a uint32 seed', () => {
    expect(seedFromQuery('?seed=1')).toBe(1);
    expect(seedFromQuery('?x=2&seed=42')).toBe(42);
    expect(seedFromQuery('seed=7')).toBe(7);
    expect(seedFromQuery('?seed=0')).toBe(0);
    expect(seedFromQuery('?seed=-5')).toBe(-5 >>> 0);
    expect(seedFromQuery('?seed=4294967296')).toBe(0);
    expect(seedFromQuery('?seed=20261130')).toBe(20261130);
  });

  it('seedFromQuery returns null for a missing or non-integer seed', () => {
    for (const search of ['', '?', '?x=1', '?seed=', '?seed=abc', '?seed=1.5', '?seed=1e3', '?seed=%201', '?seed=0x10', '?seed=99999999999999999999']) {
      expect(seedFromQuery(search), search).toBeNull();
    }
  });

  it('randomSeed maps [0, 1) onto every uint32', () => {
    expect(randomSeed(() => 0)).toBe(0);
    expect(randomSeed(() => 0.5)).toBe(2 ** 31);
    expect(randomSeed(() => 1 - 2 ** -53)).toBe(2 ** 32 - 1);
    for (const r of [0.1, 0.25, 0.999]) {
      const seed = randomSeed(() => r);
      expect(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32).toBe(true);
      expect(seed).toBe(Math.floor(r * 2 ** 32));
    }
  });

  it('initialSeed prefers the query seed and only draws a random seed without one', () => {
    let draws = 0;
    const random = (): number => {
      draws++;
      return 0.25;
    };
    expect(initialSeed('?seed=9', random)).toBe(9);
    expect(draws).toBe(0);
    expect(initialSeed('', random)).toBe(2 ** 30);
    expect(initialSeed('?seed=x', random)).toBe(2 ** 30);
    expect(draws).toBe(2);
  });
});
