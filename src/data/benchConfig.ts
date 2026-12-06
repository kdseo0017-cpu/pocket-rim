import type { Sim15dBenchConfig } from '../sim/__bench__/types';

/**
 * ARCH-14 batch simulator settings (docs/spec/world.md WLD-120~122).
 *
 * [F] W2-5 director instruction (2026-12-06): 7 deterministic seeds x 15 game days (135,000 ticks), zero deaths,
 *     Save v9 <= 200KB (WLD-81). The full bench is `npm run sim:15d`; `npm test` runs only the smoke.
 * [T] Claude proposal (2026-12-06, tuned in phase 2): smoke length and every base-policy knob below
 *     (growingCrop added in phase 2 = VIEW_CONFIG.zoneDefaults.growingCrop, injected instead of read from the UI config).
 */
export const BENCH_CONFIG: Sim15dBenchConfig = {
  seeds: [1, 42, 777, 2026, 20261130, 20261206, 3141592653],
  days: 15,
  smokeDays: 1,
  saveBudgetBytes: 200_000,
  policy: {
    researchOrder: ['woodFiredPower', 'electricCooking', 'basicCrafting', 'climateControl'],
    room: { width: 7, height: 5 },
    radius: { site: 24, forage: 30, chop: 25, mine: 30, ruins: 40, growing: 24 },
    woodTarget: 150,
    stoneTarget: 200,
    steelTarget: 120,
    growingTiles: 24,
    growingCrop: 'rice',
    stoveBill: { recipe: 'simpleMeal', target: 10 },
  },
};
