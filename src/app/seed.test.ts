import { describe, expect, it } from 'vitest';
import * as seedModule from './seed';
import { SIM_CONFIG } from '../data/worldConfig';
import { appEntry, initialSeed, raidPresetFromQuery, raidsOffFromQuery, randomSeed, seedFromQuery, sessionSimConfig } from './seed';
import { RAID_PRESET_CONFIG } from '../data/raidPresetConfig';
import type { AppEntryApi } from './types';

/** W2-6 phase-1 contract: setupFromQuery / appEntry are implemented in src/app/seed.ts in phase 2. */
const entryApi = seedModule as unknown as AppEntryApi;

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

/**
 * W2-6 AI-36 app entry (docs/spec/ai.md AI-36):
 * - setupFromQuery(search): the `setup` parameter is exactly '1'.
 * - appEntry(search, random): a valid `seed` without setup=1 -> field (legacy audit / dev entry, viewport-audit `?seed=1`);
 *   a valid seed with setup=1 -> the start screen with that seed; no / invalid seed -> the start screen with
 *   randomSeed(random) (random called exactly once, and only then).
 */
describe('AI-36 app entry (start screen)', () => {
  const counting = (value: number): { readonly random: () => number; readonly draws: () => number } => {
    let draws = 0;
    return {
      random: () => {
        draws++;
        return value;
      },
      draws: () => draws,
    };
  };

  it('AI-36 setupFromQuery is true only for setup=1', () => {
    for (const search of ['?setup=1', 'setup=1', '?seed=1&setup=1', '?setup=1&seed=4', '?x=2&setup=1']) {
      expect(entryApi.setupFromQuery(search), search).toBe(true);
    }
    for (const search of ['', '?', '?seed=1', '?setup=', '?setup=0', '?setup=true', '?setup=01', '?setup=%201', '?setups=1']) {
      expect(entryApi.setupFromQuery(search), search).toBe(false);
    }
  });

  it('AI-36 appEntry: ?seed=<int> opens the field directly (legacy audit / dev entry), random never called', () => {
    const r = counting(0.25);
    expect(entryApi.appEntry('?seed=1', r.random)).toEqual({ kind: 'field', seed: 1 });
    expect(entryApi.appEntry('?seed=-5', r.random)).toEqual({ kind: 'field', seed: -5 >>> 0 });
    expect(entryApi.appEntry('?seed=7&setup=0', r.random)).toEqual({ kind: 'field', seed: 7 });
    expect(entryApi.appEntry('?seed=7&setup=', r.random)).toEqual({ kind: 'field', seed: 7 });
    expect(r.draws()).toBe(0);
  });

  it('AI-36 appEntry: ?seed=<int>&setup=1 opens the start screen with that seed', () => {
    const r = counting(0.25);
    expect(entryApi.appEntry('?seed=1&setup=1', r.random)).toEqual({ kind: 'setup', seed: 1 });
    expect(entryApi.appEntry('?setup=1&seed=20261206', r.random)).toEqual({ kind: 'setup', seed: 20261206 });
    expect(entryApi.appEntry('?seed=4294967296&setup=1', r.random)).toEqual({ kind: 'setup', seed: 0 });
    expect(r.draws()).toBe(0);
  });

  it('AI-36 appEntry: no or invalid seed opens the start screen with one random seed', () => {
    for (const search of ['', '?', '?setup=1', '?seed=abc', '?seed=1.5', '?seed=&setup=1', '?x=1']) {
      const r = counting(0.5);
      expect(entryApi.appEntry(search, r.random), search).toEqual({ kind: 'setup', seed: randomSeed(() => 0.5) });
      expect(r.draws(), search).toBe(1);
    }
  });
});

/**
 * PR-W3-2A (world.md §10 scenario regression) dev / audit entry: `raids=0` runs the session with raids off (STY-02);
 * any other value or no parameter keeps the given config (same reference).
 */
describe('PR-W3-2A session raids flag', () => {
  it('raidsOffFromQuery is true only for raids=0', () => {
    for (const search of ['?raids=0', 'raids=0', '?seed=1&raids=0', '?raids=0&seed=1']) {
      expect(raidsOffFromQuery(search), search).toBe(true);
    }
    for (const search of ['', '?seed=1', '?raids=1', '?raids=', '?raids=false', '?raids=00', '?Raids=0']) {
      expect(raidsOffFromQuery(search), search).toBe(false);
    }
  });

  it('sessionSimConfig: base itself without the flag; a raids-off copy with it (base not mutated)', () => {
    expect(sessionSimConfig('?seed=1', SIM_CONFIG)).toBe(SIM_CONFIG);
    const before = JSON.stringify(SIM_CONFIG.storyteller);
    const off = sessionSimConfig('?seed=1&raids=0', SIM_CONFIG);
    expect(off.storyteller.raids.enabled).toBe(false);
    expect({ ...off, storyteller: SIM_CONFIG.storyteller }).toEqual(SIM_CONFIG);
    expect({ ...off.storyteller, raids: SIM_CONFIG.storyteller.raids }).toEqual(SIM_CONFIG.storyteller);
    expect(JSON.stringify(SIM_CONFIG.storyteller)).toBe(before);
    expect(SIM_CONFIG.storyteller.raids.enabled).toBe(true);
  });
});

/** PR-W3-3A playtest entry: `preset=raid` opens the WLD-140 raid preset; plain entries are unchanged. */
describe('PR-W3-3A ?preset=raid entry', () => {
  it('raidPresetFromQuery is true only for preset=raid', () => {
    for (const search of ['?preset=raid', 'preset=raid', '?seed=1&preset=raid', '?preset=raid&setup=1']) {
      expect(raidPresetFromQuery(search), search).toBe(true);
    }
    for (const search of ['', '?seed=1', '?preset=', '?preset=Raid', '?preset=raids', '?Preset=raid']) {
      expect(raidPresetFromQuery(search), search).toBe(false);
    }
  });

  it('appEntry: preset=raid wins (seed / setup ignored, random never called); the audit entries keep their result', () => {
    let draws = 0;
    const random = (): number => {
      draws += 1;
      return 0.5;
    };
    for (const search of ['?preset=raid', '?seed=9&preset=raid', '?preset=raid&setup=1', '?preset=raid&raids=0']) {
      expect(appEntry(search, random), search).toEqual({ kind: 'raid', seed: RAID_PRESET_CONFIG.seed });
    }
    expect(draws).toBe(0);
    expect(appEntry('?seed=1&raids=0', random)).toEqual({ kind: 'field', seed: 1 });
    expect(appEntry('?seed=1&setup=1', random)).toEqual({ kind: 'setup', seed: 1 });
    expect(draws).toBe(0);
  });
});
