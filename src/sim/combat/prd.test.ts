/** CMB-15 (AST-20~23) — PRD constant C(p), one nextFloat per shot, colonist PRD / enemy pure roll (PR-W3-1 1B RED). */
import { describe, expect, it } from 'vitest';
import { createRng, nextFloat } from '../rng';
import { rollHitOutcome, solvePrdConstant } from './index';
import type { HitRollInput } from './types';
import { cfg, seeds } from './testHelpers';

/** Mean hit rate 1 / E[attempts until a hit] of the PRD with constant c: P(n-th attempt) = min(1, c × n). */
function prdMeanRate(c: number): number {
  let survive = 1;
  let expected = 0;
  for (let n = 1; survive > 0; n++) {
    const ph = Math.min(1, c * n);
    expected += n * survive * ph;
    survive *= 1 - ph;
    if (ph >= 1) break;
  }
  return 1 / expected;
}

const roll = (patch: Partial<HitRollInput>): HitRollInput => ({ p: 0.3, faction: 'colonist', prdEnabled: true, prdStreak: 0, ...patch });

describe('AST-21 solvePrdConstant', () => {
  it('p <= 0 → 0, p >= 1 → 1', () => {
    expect(solvePrdConstant(0, cfg)).toBe(0);
    expect(solvePrdConstant(-0.2, cfg)).toBe(0);
    expect(solvePrdConstant(1, cfg)).toBe(1);
    expect(solvePrdConstant(1.3, cfg)).toBe(1);
  });

  it('C(p) in (0, p] keeps the long-run mean hit rate at exactly p', () => {
    for (const p of [0.02, 0.1, 0.25, 0.375, 0.5, 0.7, 0.85, 0.95]) {
      const c = solvePrdConstant(p, cfg);
      expect(c, `p ${p}`).toBeGreaterThan(0);
      expect(c, `p ${p}`).toBeLessThanOrEqual(p);
      expect(prdMeanRate(c), `p ${p}`).toBeCloseTo(p, 9);
    }
  });

  it('matches the well-known PRD constants and increases with p', () => {
    expect(solvePrdConstant(0.25, cfg)).toBeCloseTo(0.0847441, 6);
    expect(solvePrdConstant(0.5, cfg)).toBeCloseTo(0.3021030, 6);
    let last = 0;
    for (let k = 1; k < 20; k++) {
      const c = solvePrdConstant(k / 20, cfg);
      expect(c).toBeGreaterThan(last);
      last = c;
    }
  });
});

describe('CMB-15 rollHitOutcome — exactly one nextFloat per shot', () => {
  it('colonist + PRD ON: hit iff f < min(1, C(p)(m + 1)); hit → m = 0, miss → m + 1', () => {
    const p = 0.3;
    const c = solvePrdConstant(p, cfg);
    for (const m of [0, 2, 5]) {
      for (const rng of seeds(200)) {
        const f = nextFloat(rng);
        const r = rollHitOutcome(roll({ p, prdStreak: m }), rng, cfg);
        const hit = f.value < Math.min(1, c * (m + 1));
        expect(r.hit, `m ${m} s ${rng.s}`).toBe(hit);
        expect(r.prdStreak).toBe(hit ? 0 : m + 1);
        expect(r.rng).toEqual(f.rng);
      }
    }
  });

  it('a streak of ⌈1/C⌉ − 1 misses guarantees the next hit', () => {
    const p = 0.25;
    const m = Math.ceil(1 / solvePrdConstant(p, cfg)) - 1;
    for (const rng of seeds(100)) expect(rollHitOutcome(roll({ p, prdStreak: m }), rng, cfg).hit).toBe(true);
  });

  it('colonist + PRD OFF: hit iff f < p, the counter stays 0', () => {
    const p = 0.6;
    for (const rng of seeds(200)) {
      const f = nextFloat(rng);
      const r = rollHitOutcome(roll({ p, prdEnabled: false, prdStreak: 4 }), rng, cfg);
      expect(r.hit).toBe(f.value < p);
      expect(r.prdStreak).toBe(0);
      expect(r.rng).toEqual(f.rng);
    }
  });

  it('enemy: pure roll f < p whatever the PRD setting; its counter is returned unchanged', () => {
    const p = 0.45;
    for (const prdEnabled of [true, false]) {
      for (const rng of seeds(200)) {
        const f = nextFloat(rng);
        const r = rollHitOutcome(roll({ p, faction: 'enemy', prdEnabled, prdStreak: 7 }), rng, cfg);
        expect(r.hit).toBe(f.value < p);
        expect(r.prdStreak).toBe(7);
        expect(r.rng).toEqual(f.rng);
      }
    }
  });

  it('p = 0 never hits and p = 1 always hits — still one draw', () => {
    for (const rng of seeds(100)) {
      const next = nextFloat(rng).rng;
      for (const faction of ['colonist', 'enemy'] as const) {
        const miss = rollHitOutcome(roll({ p: 0, faction, prdStreak: 50 }), rng, cfg);
        const hit = rollHitOutcome(roll({ p: 1, faction, prdStreak: 0 }), rng, cfg);
        expect(miss.hit).toBe(false);
        expect(hit.hit).toBe(true);
        expect(miss.rng).toEqual(next);
        expect(hit.rng).toEqual(next);
      }
    }
  });

  it('long run: the PRD mean stays at p and miss streaks never exceed ⌈1/C⌉ − 1', () => {
    const p = 0.3;
    const cap = Math.ceil(1 / solvePrdConstant(p, cfg)) - 1;
    let rng = createRng(20261208);
    let m = 0;
    let hits = 0;
    let longest = 0;
    const n = 20000;
    for (let k = 0; k < n; k++) {
      const r = rollHitOutcome(roll({ p, prdStreak: m }), rng, cfg);
      rng = r.rng;
      m = r.prdStreak;
      if (r.hit) hits++;
      longest = Math.max(longest, m);
    }
    expect(hits / n).toBeGreaterThan(p - 0.015);
    expect(hits / n).toBeLessThan(p + 0.015);
    expect(longest).toBeLessThanOrEqual(cap);
  });

  it('never mutates the rng state', () => {
    const rng = createRng(7);
    rollHitOutcome(roll({}), rng, cfg);
    expect(rng).toEqual(createRng(7));
  });
});
