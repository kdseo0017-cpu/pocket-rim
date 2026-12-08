import type { PowerSampleWindow, PowerSweepConfig, Sim15dBenchConfig } from '../sim/__bench__/types';

/**
 * BNC-02 (PR-W3-0.5) power sample hours. [F] dawn 05:00 / evening 18:00 (director 2026-12-07, docs/BALANCE_BENCH.md);
 * [T] night 18:00~06:00 (= the solar day ends, PWR-13 sunrise 6 / sunset 18).
 */
const POWER_HOURS = { dawnHour: 5, eveningHour: 18, nightStartHour: 18, nightEndHour: 6 } as const;

/** sim:15d counts every day (warmup 0): the shelter battery pack covers the whole 15 days (PWR-10). */
const SIM15D_POWER_WINDOW: PowerSampleWindow = { ...POWER_HOURS, warmupDays: 0 };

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
  powerWindow: SIM15D_POWER_WINDOW,
};

/**
 * BNC-10~14 (PR-W3-0.5) layer-1 power stress sweep — `npm run sim:power` (docs/BALANCE_BENCH.md §3).
 *
 * [F] director 2026-12-07: 3 physics axes efficiency × selfDischarge × solarPeak around the PWR-16 values
 *     (0.80 / 0.015 / ⚡16), battery count 1 → 2 → 4 (ceiling convergence), raid-warning prep = 8 h of generator
 *     overdrive + 절전, dawn 05:00 / evening 18:00 samples.
 * [T] Claude proposal (2026-12-07, retuned in phase 2 after the first measured table — every change goes in the PR
 *     body): a winter-night base after the shelter pack is gone — 1 wood generator (kept fuelled), 2 solar panels,
 *     5 heaters all day, 3 lamps 18~22, a stove at each meal hour; 14 days, the first 3 days ignored; the warning on
 *     the last day at 14:00 (8 prepared hours up to 22:00); 절전 = lamps and stoves (heaters stay on, ORD-21).
 *     Chosen so that the shipped cell (η 0.80 · k 0.015 · ⚡16 · 1 battery) keeps a dawn low above 0 without an
 *     outage while the weakest cells show night outages (BALANCE_BENCH §3-3 — measured again in phase 2).
 */
export const POWER_SWEEP_CONFIG: PowerSweepConfig = {
  days: 14,
  sampling: { ...POWER_HOURS, warmupDays: 3 },
  batteryKind: 'battery',
  solarKind: 'solarPanel',
  generatorKind: 'woodGenerator',
  solarPanels: 2,
  generators: 1,
  loads: [
    { kind: 'heater', count: 5, fromHour: 0, toHour: 0 },
    { kind: 'lamp', count: 3, fromHour: 18, toHour: 22 },
    { kind: 'electricStove', count: 1, fromHour: 7, toHour: 8 },
    { kind: 'electricStove', count: 1, fromHour: 12, toHour: 13 },
    { kind: 'electricStove', count: 1, fromHour: 18, toHour: 19 },
  ],
  prep: { day: 14, startHour: 14, hours: 8, shedKinds: ['lamp', 'electricStove'] },
  axes: {
    efficiency: [0.7, 0.8, 0.9],
    selfDischargePerHour: [0.01, 0.015, 0.02],
    solarPeak: [12, 16, 20],
    batteryCount: [1, 2, 4],
  },
};
