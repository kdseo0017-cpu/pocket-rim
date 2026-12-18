/**
 * 개편 R7 WLD-252 track-C interval (docs/spec/world.md §12-3) and the recruitment config spec — 1B RED tests.
 */
import { describe, expect, it } from 'vitest';
import { RECRUITMENT_CONFIG } from '../../data/recruitmentConfig';
import { SIM_CONFIG } from '../../data/worldConfig';
import { trackCJoinDays } from './recruitment';

const cfg = RECRUITMENT_CONFIG;

describe('recruitment config spec (the only place these values are pinned)', () => {
  it('[F] SSOT Q11-1 values and [T] candidates', () => {
    expect(cfg).toEqual({
      fixedJoiner: { day: 3, hour: 9, minCraftingLevel: 4 },
      startColonists: 3,
      baseMtbDays: 4,
      minDays: 2,
      survivorChance: 0.35,
      survivorHp: -10,
      cap: 8,
    });
    expect(cfg.startColonists).toBe(SIM_CONFIG.world.colonistCount);
    expect(SIM_CONFIG.recruitment).toBe(cfg);
  });
});

describe('WLD-252 trackCJoinDays (Population Intent — inversely proportional to the colony size)', () => {
  it('mtb(n) = baseMtbDays × n / startColonists; days = minDays + f × (2 × mtb − 2 × minDays)', () => {
    for (const n of [3, 4, 5, 6, 7]) {
      const mtb = (cfg.baseMtbDays * n) / cfg.startColonists;
      for (const f of [0, 0.25, 0.5, 0.999]) {
        expect(trackCJoinDays(n, f, cfg)).toBeCloseTo(cfg.minDays + f * (2 * mtb - 2 * cfg.minDays), 12);
      }
    }
  });
  it('bigger colonies wait longer on average (f = 0.5 is the mean)', () => {
    const means = [3, 4, 5, 6, 7].map((n) => trackCJoinDays(n, 0.5, cfg));
    for (let i = 1; i < means.length; i++) expect(means[i]!).toBeGreaterThan(means[i - 1]!);
    expect(trackCJoinDays(3, 0.5, cfg)).toBeCloseTo(cfg.baseMtbDays, 12);
  });
});
