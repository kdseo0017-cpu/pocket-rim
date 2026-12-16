/**
 * PR-W3-0.5 layer-1 power stress bench — contract (docs/BALANCE_BENCH.md BNC-01~14).
 * `npm test` runs only short custom sweeps; the full 81-cell table is `npm run sim:power` (phase 2).
 * Red until phase 2 (./powerBench.ts is a placeholder).
 */
import { describe, expect, it } from 'vitest';
import { BENCH_CONFIG, POWER_SWEEP_CONFIG } from '../../data/benchConfig';
import { SIM_CONFIG } from '../../data/worldConfig';
import type { BuildingKindId } from '../map/types';
import { getPowerRole } from '../power';
import * as powerBenchModule from './powerBench';
import type {
  PowerBenchApi,
  PowerHourSample,
  PowerSampleWindow,
  PowerSweepCell,
  PowerSweepConfig,
} from './types';

const api = powerBenchModule as unknown as PowerBenchApi;
const cfg = SIM_CONFIG;
const SW = POWER_SWEEP_CONFIG;
const HPD = cfg.world.hoursPerGameDay;
const bat = cfg.power.batteries[SW.batteryKind]!;
const gen = cfg.power.fuelGenerators[SW.generatorKind]!;
const delta = (kind: BuildingKindId): number => cfg.build.buildings[kind].powerDelta;
const nightPerDay = (w: PowerSampleWindow): number =>
  Array.from({ length: HPD }, (_, h) => h).filter((h) => h >= w.nightStartHour || h < w.nightEndHour).length;

/** The default cell = the shipped PWR-16 values (η, k, solar ⚡) with one battery. */
const BASE_CELL: PowerSweepCell = {
  efficiency: bat.efficiency,
  selfDischargePerHour: bat.selfDischargePerHour,
  solarPeak: delta(SW.solarKind),
  batteryCount: 1,
};

/** A 4-day sweep (first day ignored), the warning on day 4: keeps `npm test` short. */
const MINI: PowerSweepConfig = {
  ...SW,
  days: 4,
  sampling: { ...SW.sampling, warmupDays: 1 },
  prep: { ...SW.prep, day: 4 },
};

/** No solar, the generator(s) and all-day stoves only: a steady surplus S every balance. */
function steady(stoves: number, patch: Partial<PowerSweepConfig> = {}): PowerSweepConfig {
  return {
    ...MINI,
    solarPanels: 0,
    generators: 1,
    loads: [{ kind: 'electricStove', count: stoves, fromHour: 0, toHour: 0 }],
    ...patch,
  };
}
const steadySurplus = (stoves: number): number => delta(SW.generatorKind) + stoves * delta('electricStove');
/** Stored after n balances from empty with a steady surplus S (PWR-16: leak before the charge). */
const closed = (n: number, s: number, cell: PowerSweepCell): number =>
  (cell.efficiency * s * (1 - (1 - cell.selfDischargePerHour) ** n)) / cell.selfDischargePerHour;

// ---------------------------------------------------------------------------

describe('BNC config spec (pinned once here)', () => {
  it('[F] sample hours: dawn 05:00 / evening 18:00; sim:15d counts every day; the sweep prep lasts 8 h; batteries 1 → 2 → 4', () => {
    for (const w of [BENCH_CONFIG.powerWindow, SW.sampling]) {
      expect(w.dawnHour).toBe(5);
      expect(w.eveningHour).toBe(18);
      expect(w.nightStartHour).toBeGreaterThan(w.nightEndHour);
    }
    expect(BENCH_CONFIG.powerWindow.warmupDays).toBe(0);
    expect(SW.prep.hours).toBe(8);
    expect(SW.axes.batteryCount).toEqual([1, 2, 4]);
  });

  it('[T] the sweep stays within 4 axes around the shipped values and uses real kinds of the right roles', () => {
    expect(Object.keys(SW.axes)).toHaveLength(4); // guard rail ②: 3 physics axes + battery count
    expect(SW.axes.efficiency).toContain(bat.efficiency);
    expect(SW.axes.selfDischargePerHour).toContain(bat.selfDischargePerHour);
    expect(SW.axes.solarPeak).toContain(delta(SW.solarKind));
    for (const axis of Object.values(SW.axes)) expect(axis.length).toBeGreaterThanOrEqual(1);
    const role = (kind: BuildingKindId) => getPowerRole(kind, cfg.power, cfg.build);
    expect(role(SW.batteryKind)).toBe('battery');
    expect(role(SW.solarKind)).toBe('solar');
    expect(role(SW.generatorKind)).toBe('fuelGenerator');
    for (const load of SW.loads) {
      expect(role(load.kind), load.kind).toBe('consumer');
      expect(Number.isInteger(load.count) && load.count >= 1).toBe(true);
    }
    const loadKinds = SW.loads.map((l) => l.kind);
    for (const kind of SW.prep.shedKinds) {
      expect(loadKinds).toContain(kind);
      expect(kind).not.toBe('hvac');
    }
    expect(SW.sampling.warmupDays).toBeLessThan(SW.days);
    expect((SW.prep.day - 1) * HPD + SW.prep.startHour + SW.prep.hours).toBeLessThanOrEqual(SW.days * HPD);
  });
});

describe('BNC-03 summarizePowerSamples', () => {
  const W: PowerSampleWindow = { dawnHour: 5, eveningHour: 18, nightStartHour: 18, nightEndHour: 6, warmupDays: 1 };
  const day = (d: number, stored: (h: number) => number, shedAt: readonly number[], capacity: number): PowerHourSample[] =>
    Array.from({ length: 24 }, (_, h) => ({ day: d, hour: h, stored: stored(h), capacity, shedCount: shedAt.includes(h) ? 1 : 0 }));

  it('ignores the warmup days; night outage hours / rate; dawn and evening min / mean / max; peaks', () => {
    const samples = Object.freeze([
      ...day(1, () => 1000, [0, 1, 2], 999), // warmup: ignored
      ...day(2, (h) => h, [3, 12, 20], 120), // 12:00 is not a night hour
      ...day(3, (h) => 2 * h, [20], 120),
    ]);
    expect(api.summarizePowerSamples(samples, W)).toEqual({
      samples: 48,
      nightHours: 24,
      nightOutageHours: 3,
      nightOutageRate: 3 / 24,
      dawn: { count: 2, min: 5, mean: 7.5, max: 10 },
      evening: { count: 2, min: 18, mean: 27, max: 36 },
      peakStored: 46,
      peakCapacity: 120,
    });
  });

  it('no counted sample: zero counts, null rate and stats', () => {
    const empty = {
      samples: 0,
      nightHours: 0,
      nightOutageHours: 0,
      nightOutageRate: null,
      dawn: null,
      evening: null,
      peakStored: 0,
      peakCapacity: 0,
    };
    expect(api.summarizePowerSamples([], W)).toEqual(empty);
    expect(api.summarizePowerSamples(day(1, () => 7, [], 120), W)).toEqual(empty);
  });
});

describe('BNC-11 listPowerSweepCells', () => {
  it('cartesian product, last axis fastest, values in their given order', () => {
    const cells = api.listPowerSweepCells({
      efficiency: [0.7, 0.9],
      selfDischargePerHour: [0.01],
      solarPeak: [12, 20],
      batteryCount: [1, 2],
    });
    const c = (efficiency: number, solarPeak: number, batteryCount: number): PowerSweepCell => ({
      efficiency,
      selfDischargePerHour: 0.01,
      solarPeak,
      batteryCount,
    });
    expect(cells).toEqual([c(0.7, 12, 1), c(0.7, 12, 2), c(0.7, 20, 1), c(0.7, 20, 2), c(0.9, 12, 1), c(0.9, 12, 2), c(0.9, 20, 1), c(0.9, 20, 2)]);
    expect(api.listPowerSweepCells({ ...SW.axes, solarPeak: [] })).toEqual([]);
  });
});

describe('BNC-10/12/13 runPowerSweepCell (synthetic net: no shelter pack, generators kept fuelled, clear weather)', () => {
  it('result shape, sample counts and determinism; inputs untouched', () => {
    const frozenSweep = JSON.stringify(MINI);
    const frozenConfig = JSON.stringify(cfg);
    const r = api.runPowerSweepCell(BASE_CELL, MINI, cfg);
    expect(r.cell).toEqual(BASE_CELL);
    expect(r.capacity).toBe(BASE_CELL.batteryCount * bat.capacity);
    const counted = MINI.days - MINI.sampling.warmupDays;
    expect(r.stats.samples).toBe(counted * HPD);
    expect(r.stats.nightHours).toBe(counted * nightPerDay(MINI.sampling));
    expect(r.stats.dawn?.count).toBe(counted);
    expect(r.stats.evening?.count).toBe(counted);
    expect(r.stats.peakCapacity).toBe(r.capacity);
    expect(r.stats.peakStored).toBeLessThanOrEqual(r.capacity + 1e-9);
    expect(api.runPowerSweepCell(BASE_CELL, MINI, cfg)).toEqual(r);
    expect(JSON.stringify(MINI)).toBe(frozenSweep);
    expect(JSON.stringify(cfg)).toBe(frozenConfig);
  });

  it('a steady surplus follows the PWR-16 closed form; self-discharge loss = η·S·N − final stored', () => {
    const stoves = 3;
    const S = steadySurplus(stoves);
    const sweep = steady(stoves);
    const N = sweep.days * HPD;
    expect(S).toBeGreaterThan(0); // premise
    expect(closed(N, S, BASE_CELL)).toBeLessThan(bat.capacity); // premise: never clipped
    const r = api.runPowerSweepCell(BASE_CELL, sweep, cfg);
    expect(r.stats.peakStored).toBeCloseTo(closed(N, S, BASE_CELL), 9);
    expect(r.selfDischargeLoss).toBeCloseTo(BASE_CELL.efficiency * S * N - closed(N, S, BASE_CELL), 6);
    expect(r.stats.nightOutageHours).toBe(0);
  });

  it('ceiling convergence: when one battery clips, more batteries stop helping once the leak ceiling fits (2 = 4)', () => {
    const stoves = 2;
    const S = steadySurplus(stoves);
    const sweep = steady(stoves);
    const N = sweep.days * HPD;
    expect(closed(N, S, BASE_CELL)).toBeGreaterThan(bat.capacity); // premise: one battery fills up
    expect((BASE_CELL.efficiency * S) / BASE_CELL.selfDischargePerHour).toBeLessThan(2 * bat.capacity); // premise
    const peak = (batteryCount: number): number =>
      api.runPowerSweepCell({ ...BASE_CELL, batteryCount }, sweep, cfg).stats.peakStored;
    expect(peak(1)).toBeCloseTo(bat.capacity, 9);
    expect(peak(2)).toBeCloseTo(closed(N, S, BASE_CELL), 9);
    expect(peak(4)).toBeCloseTo(peak(2), 9);
  });

  it('prep: 8 h of generator overdrive (+ 절전) charge more than the baseline — closed form with the overdrive surplus', () => {
    const stoves = 3;
    const sweep = steady(stoves, { prep: { ...MINI.prep, shedKinds: [] } });
    const S = steadySurplus(stoves);
    const S2 = delta(SW.generatorKind) * gen.overdrive.outputMultiplier + stoves * delta('electricStove');
    const H = sweep.prep.hours;
    expect(H * gen.overdrive.heatPerHour).toBeLessThan(1); // premise: no overheat shutdown inside the prep
    const start = (sweep.prep.day - 1) * HPD + sweep.prep.startHour; // balances before the first prepared one
    const k = BASE_CELL.selfDischargePerHour;
    const prepped = closed(start, S, BASE_CELL) * (1 - k) ** H + closed(H, S2, BASE_CELL);
    expect(prepped).toBeLessThan(bat.capacity); // premise
    const r = api.runPowerSweepCell(BASE_CELL, sweep, cfg);
    expect(r.prep.baselineStored).toBeCloseTo(closed(start + H, S, BASE_CELL), 9);
    expect(r.prep.preppedStored).toBeCloseTo(prepped, 9);
  });

  it('prep that changes nothing (no generator, nothing to switch off) leaves the stored energy equal', () => {
    const sweep: PowerSweepConfig = { ...MINI, generators: 0, prep: { ...MINI.prep, shedKinds: [] } };
    const r = api.runPowerSweepCell(BASE_CELL, sweep, cfg);
    expect(r.prep.preppedStored).toBe(r.prep.baselineStored);
  });

  it('limits: no supply and no battery → every night hour is an outage; η 0 stores nothing; k 0 loses nothing', () => {
    const dark: PowerSweepConfig = {
      ...MINI,
      solarPanels: 0,
      generators: 0,
      loads: [{ kind: 'electricStove', count: 1, fromHour: MINI.sampling.nightStartHour, toHour: MINI.sampling.nightEndHour }],
    };
    const r = api.runPowerSweepCell({ ...BASE_CELL, batteryCount: 0 }, dark, cfg);
    expect(r.capacity).toBe(0);
    expect(r.stats.nightOutageHours).toBe(r.stats.nightHours);
    expect(r.stats.nightOutageRate).toBe(1);
    expect(r.stats.peakStored).toBe(0);
    expect(r.selfDischargeLoss).toBe(0);

    const noCharge = api.runPowerSweepCell({ ...BASE_CELL, efficiency: 0 }, MINI, cfg);
    expect(noCharge.stats.peakStored).toBe(0);
    expect(noCharge.selfDischargeLoss).toBe(0);
    expect(api.runPowerSweepCell({ ...BASE_CELL, selfDischargePerHour: 0 }, MINI, cfg).selfDischargeLoss).toBe(0);
  });
});

describe('BNC-11/14 runPowerSweep and the report', () => {
  const small: PowerSweepConfig = {
    ...MINI,
    axes: { ...MINI.axes, efficiency: [bat.efficiency], selfDischargePerHour: [bat.selfDischargePerHour], solarPeak: [delta(SW.solarKind)] },
  };

  it('runs every cell of the axes in listPowerSweepCells order', () => {
    const results = api.runPowerSweep(small, cfg);
    const cells = api.listPowerSweepCells(small.axes);
    expect(results).toEqual(cells.map((cell) => api.runPowerSweepCell(cell, small, cfg)));
  });

  it('ASCII table: a header, then one line per result starting with η, k, solar peak and battery count', () => {
    const results = api.runPowerSweep(small, cfg);
    const text = api.formatPowerSweepReport(results);
    expect(/^[\x20-\x7e\n]*$/.test(text)).toBe(true);
    const lines = text.trimEnd().split('\n');
    expect(lines).toHaveLength(results.length + 1);
    results.forEach((result, i) => {
      const tokens = (lines[i + 1] as string).trim().split(/\s+/).slice(0, 4).map(Number);
      expect(tokens).toEqual([
        result.cell.efficiency,
        result.cell.selfDischargePerHour,
        result.cell.solarPeak,
        result.cell.batteryCount,
      ]);
    });
  });
});

it('BNC-10 합성망은 공조기마다 맑은 날 최대 커버 부하를 반영한다', () => {
  const loads = SW.loads.filter(load => load.kind === 'hvac');
  const sweep = { ...MINI, solarPanels: 0, loads };
  const { tilesPerUnit, demand } = cfg.temp.hvac;
  const draw = demand.clear.base + Math.ceil(tilesPerUnit * demand.clear.perTile);
  const surplus = delta(SW.generatorKind) * sweep.generators - draw * loads.reduce((n, l) => n + l.count, 0);
  expect(api.runPowerSweepCell(BASE_CELL, sweep, cfg).stats.peakStored)
    .toBeCloseTo(closed(sweep.days * HPD, surplus, BASE_CELL), 9);
});
