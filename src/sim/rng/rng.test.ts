import { describe, expect, it } from 'vitest';
import * as rngModule from './index';
import { createRng, createRngStreams, nextChance, nextFloat, nextInt } from './index';
import { RNG_STREAM_IDS } from './types';
import type { RngApi, RngState } from './types';

// `import.meta.glob` is a Vite compile-time feature; declared here because tsconfig has no Vite types.
declare global {
  interface ImportMeta {
    glob(
      patterns: string | readonly string[],
      options: { readonly query: '?raw'; readonly import: 'default'; readonly eager: true },
    ): Record<string, string>;
  }
}

/** Draws n floats, threading the state. */
function drawFloats(start: RngState, n: number): { values: number[]; rng: RngState } {
  let rng = start;
  const values: number[] = [];
  for (let i = 0; i < n; i++) {
    const d = nextFloat(rng);
    values.push(d.value);
    rng = d.rng;
  }
  return { values, rng };
}

describe('rng module surface', () => {
  it('implements the RngApi contract', () => {
    const api: RngApi = rngModule;
    expect(typeof api.createRng).toBe('function');
    expect(typeof api.nextFloat).toBe('function');
    expect(typeof api.nextInt).toBe('function');
    expect(typeof api.nextChance).toBe('function');
    expect(typeof api.createRngStreams).toBe('function');
  });
});

describe('WLD-01 Mulberry32 state PRNG', () => {
  it('WLD-01 createRng normalizes the seed to uint32', () => {
    expect(createRng(12345)).toEqual({ s: 12345 });
    expect(createRng(-1)).toEqual({ s: 4294967295 });
    expect(createRng(2 ** 32 + 5)).toEqual({ s: 5 });
  });

  it('WLD-01 known-answer values for seed 12345 (pins the algorithm)', () => {
    const { values, rng } = drawFloats(createRng(12345), 3);
    expect(values).toEqual([0.9797282677609473, 0.3067522644996643, 0.484205421525985]);
    expect(rng).toEqual({ s: 1199742488 });
  });

  it('WLD-01 known-answer value for seed 0', () => {
    const d = nextFloat(createRng(0));
    expect(d.value).toBe(0.26642920868471265);
    expect(d.rng).toEqual({ s: 1831565813 });
  });

  it('WLD-01 is pure: same input state gives the same draw, input not mutated', () => {
    const state = Object.freeze({ s: 777 });
    const a = nextFloat(state);
    const b = nextFloat(state);
    expect(a).toEqual(b);
    expect(state).toEqual({ s: 777 });
    expect(a.rng).not.toBe(state);
  });

  it('WLD-01 values stay in [0, 1)', () => {
    const { values } = drawFloats(createRng(99), 5000);
    for (const v of values) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('WLD-01 state survives a JSON round trip', () => {
    const { rng } = drawFloats(createRng(5), 10);
    const restored = JSON.parse(JSON.stringify(rng)) as RngState;
    expect(drawFloats(restored, 5).values).toEqual(drawFloats(rng, 5).values);
  });
});

describe('WLD-02 derived draws', () => {
  it('WLD-02 nextInt = min + floor(f * (max - min + 1)) and consumes exactly one draw', () => {
    let rng = createRng(2024);
    for (let i = 0; i < 200; i++) {
      const f = nextFloat(rng);
      const d = nextInt(rng, -3, 9);
      expect(d.value).toBe(-3 + Math.floor(f.value * 13));
      expect(d.rng).toEqual(f.rng);
      rng = d.rng;
    }
  });

  it('WLD-02 nextInt covers both inclusive ends', () => {
    let rng = createRng(1);
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const d = nextInt(rng, 4, 7);
      expect(d.value).toBeGreaterThanOrEqual(4);
      expect(d.value).toBeLessThanOrEqual(7);
      seen.add(d.value);
      rng = d.rng;
    }
    expect([...seen].sort()).toEqual([4, 5, 6, 7]);
  });

  it('WLD-02 nextInt with min === max returns min', () => {
    expect(nextInt(createRng(3), 5, 5).value).toBe(5);
  });

  it('WLD-02 nextInt throws RangeError on invalid ranges', () => {
    expect(() => nextInt(createRng(3), 5, 4)).toThrow(RangeError);
    expect(() => nextInt(createRng(3), 0.5, 4)).toThrow(RangeError);
    expect(() => nextInt(createRng(3), 0, 4.5)).toThrow(RangeError);
  });

  it('WLD-02 nextChance = f < p and consumes exactly one draw', () => {
    let rng = createRng(31337);
    for (let i = 0; i < 200; i++) {
      const f = nextFloat(rng);
      const d = nextChance(rng, 0.3);
      expect(d.value).toBe(f.value < 0.3);
      expect(d.rng).toEqual(f.rng);
      rng = d.rng;
    }
    expect(nextChance(createRng(8), 0).value).toBe(false);
    expect(nextChance(createRng(8), 1).value).toBe(true);
  });
});

describe('WLD-03 domain streams', () => {
  it('WLD-03 has exactly the six streams in order (W2-2 appends food, k = 5)', () => {
    expect(RNG_STREAM_IDS).toEqual(['mapGen', 'combat', 'storyteller', 'wildlife', 'social', 'food']);
    expect(Object.keys(createRngStreams(1)).sort()).toEqual([...RNG_STREAM_IDS].sort());
  });

  it('WLD-03 stream seeds = (seed ^ imul(k + 1, 0x9E3779B9)) >>> 0 (known answers for seed 42)', () => {
    expect(createRngStreams(42)).toEqual({
      mapGen: { s: 2654435731 },
      combat: { s: 1013904216 },
      storyteller: { s: 3668339969 },
      wildlife: { s: 2027808462 },
      social: { s: 387276983 },
      food: { s: 3041712764 },
    });
  });

  it('WLD-03 streams are distinct and deterministic', () => {
    const a = createRngStreams(7);
    const b = createRngStreams(7);
    expect(a).toEqual(b);
    const states = RNG_STREAM_IDS.map((id) => a[id].s);
    expect(new Set(states).size).toBe(RNG_STREAM_IDS.length);
    expect(createRngStreams(8)).not.toEqual(a);
  });

  it('WLD-03 drawing from one stream does not change another', () => {
    const streams = createRngStreams(11);
    const before = { ...streams };
    const drawn = { ...streams, mapGen: drawFloats(streams.mapGen, 50).rng };
    expect(drawn.combat).toBe(before.combat);
    expect(drawFloats(drawn.storyteller, 3).values).toEqual(drawFloats(before.storyteller, 3).values);
  });
});

describe('WLD-04 no nondeterministic calls in src/sim', () => {
  it('WLD-04 no Math.random / Date.now / performance.now calls in simulation sources', () => {
    const sources = import.meta.glob(['../**/*.ts', '!../**/*.test.ts'], {
      query: '?raw',
      import: 'default',
      eager: true,
    });
    const files = Object.keys(sources);
    expect(files.length).toBeGreaterThan(5);
    const forbidden = /\b(?:Math\.random|Date\.now|performance\.now)\s*\(/;
    const offenders = files.filter((f) => forbidden.test(sources[f] ?? ''));
    expect(offenders).toEqual([]);
  });
});
