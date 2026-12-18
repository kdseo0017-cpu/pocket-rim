/**
 * 개편 R8 WRP-40~43 tick performance bench — scene assembly and the measurement / verdict functions only. No wall-clock
 * threshold is asserted here (WRP-42: machine-dependent — `npm run bench:tick` judges); every timing below runs on a
 * fake injected clock.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_BENCH_CONFIG } from '../../data/act1BenchConfig';
import { SIM_CONFIG } from '../../data/worldConfig';
import { toTilePos } from '../map';
import {
  type TickBenchConfig,
  type TickBenchScene,
  buildTickBenchWorld,
  judgeTickBench,
  measureTickBench,
  percentile,
  runTickBenchReport,
} from './tickBench';

const cfg = SIM_CONFIG;
/** Structural check of the data object against the bench contract (ARCH-01). */
const T: TickBenchConfig = TICK_BENCH_CONFIG;

/** A fake clock advancing `step` ms per read. */
function fakeClock(step: number): { now: () => number; calls: () => number } {
  let reads = 0;
  return {
    now: () => {
      reads += 1;
      return reads * step;
    },
    calls: () => reads,
  };
}

describe('WRP-40~42 tick bench config (pinned once here)', () => {
  it('[T] 400 samples, [F] 2-tick bundles, [F] gate p95 < 5.0 ms · p99 < 8.0 ms, [T] one JIT warm-up pass', () => {
    expect(T.samples).toBe(400);
    expect(T.ticksPerSample).toBe(2);
    expect(T.gate).toEqual({ p95Ms: 5.0, p99Ms: 8.0 });
    expect(T.jitWarmupPasses).toBe(1);
    expect(T.maxWarmupTicks).toBeGreaterThan(0);
  });

  it('WRP-40 scene: preset colonists + 4 extra = 8, a 24-enemy raid, a night hour inside the lighting window', () => {
    expect(T.preset.colonistCount + T.extraColonists.length).toBe(8);
    expect(T.extraColonists).toHaveLength(4);
    expect(T.preset.enemyKinds).toHaveLength(24);
    const { startHour, endHour } = cfg.power.lighting;
    expect(T.preset.hour >= startHour || T.preset.hour < endHour).toBe(true);
    expect(T.muster).toEqual({ combatPowerSwitch: false, evacuateNonCombatants: true });
  });
});

describe('WRP-41 percentiles (nearest rank) and WRP-42 verdict', () => {
  it('nearest-rank p50 / p95 / p99 of 1..100 are 50 / 95 / 99; one value is every percentile; empty is NaN', () => {
    const values = Array.from({ length: 100 }, (_, k) => k + 1);
    expect(percentile(values, 0.5)).toBe(50);
    expect(percentile(values, 0.95)).toBe(95);
    expect(percentile(values, 0.99)).toBe(99);
    expect(percentile([7], 0.5)).toBe(7);
    expect(percentile([7], 0.99)).toBe(7);
    expect(Number.isNaN(percentile([], 0.5))).toBe(true);
  });

  it('of 400 samples p99 is the 396th value (4 slower bundles tolerated)', () => {
    const values = Array.from({ length: 400 }, (_, k) => k);
    expect(percentile(values, 0.99)).toBe(395);
    expect(percentile(values, 0.95)).toBe(379);
  });

  it('the gate is strict on both percentiles', () => {
    expect(judgeTickBench({ p95: 4.99, p99: 7.99 }, T.gate)).toEqual({ passed: true, p95Pass: true, p99Pass: true });
    expect(judgeTickBench({ p95: 5.0, p99: 1 }, T.gate)).toEqual({ passed: false, p95Pass: false, p99Pass: true });
    expect(judgeTickBench({ p95: 1, p99: 8.0 }, T.gate)).toEqual({ passed: false, p95Pass: true, p99Pass: false });
  });
});

describe('WRP-40 buildTickBenchWorld', () => {
  let scene: TickBenchScene;
  beforeAll(() => {
    scene = buildTickBenchWorld(cfg, T);
  }, 60_000);

  it('the 120 x 90 map with 8 colonists and 24 enemies present once the fight has started', () => {
    expect(scene.world.map.width).toBe(cfg.map.width);
    expect(scene.world.map.height).toBe(cfg.map.height);
    expect(scene.colonists).toBe(8);
    expect(scene.world.colonistIds).toHaveLength(8);
    expect(scene.enemies).toBe(24);
    expect(scene.world.combat.raid).not.toBeNull();
    expect(scene.engaged).toBe(true);
    expect(scene.warmupTicks).toBeGreaterThan(0);
    expect(scene.warmupTicks).toBeLessThanOrEqual(T.maxWarmupTicks);
    expect(scene.world.paused).toBe(false);
  });

  it('about 300 indoor tiles, fully hvac-covered, with the room light on', () => {
    expect(scene.indoorTiles).toBeGreaterThanOrEqual(285);
    expect(scene.indoorTiles).toBeLessThanOrEqual(315);
    expect(scene.hvacs * cfg.temp.hvac.tilesPerUnit).toBeGreaterThanOrEqual(scene.indoorTiles);
    const covered = Object.values(scene.world.hvacCoverage.coveredCountByHvacId).reduce((sum, n) => sum + n, 0);
    expect(covered).toBe(scene.indoorTiles);
    expect(scene.litRooms).toBeGreaterThanOrEqual(1);
  });

  it('the 4 extra colonists are real colonists: formation slot, combat outfit, mustered with the rest', () => {
    const width = scene.world.map.width;
    const hatch = toTilePos(width, scene.world.map.hatchIndex);
    const extras = scene.world.colonistIds.slice(T.preset.colonistCount);
    expect(extras).toHaveLength(T.extraColonists.length);
    extras.forEach((id, i) => {
      const slot = T.extraColonists[i]!.slot;
      expect(scene.world.battleFormation.preset).toContainEqual({ colonistId: id, tile: { x: hatch.x + slot.dx, y: hatch.y + slot.dy } });
      expect(scene.world.combat.colonistById[id]?.combatOutfit).toEqual(T.preset.outfit);
      expect(scene.world.needsById[id]).toBeDefined();
    });
    expect(scene.world.battleFormation.active).toBe(true);
  });

  it('is deterministic (same config → same scene)', () => {
    const again = buildTickBenchWorld(cfg, T);
    expect(again.warmupTicks).toBe(scene.warmupTicks);
    expect(again.world.tick).toBe(scene.world.tick);
    expect(again.world.combat.enemies).toEqual(scene.world.combat.enemies);
    expect(again.world.positionById).toEqual(scene.world.positionById);
  });

  it('measureTickBench: `samples` bundles of 2 steps, the clock read twice per bundle, percentiles of the bundle times', () => {
    const clock = fakeClock(0.5);
    const samples = 3;
    const tickBefore = scene.world.tick;
    const enemiesBefore = scene.world.combat.enemies;
    const stats = measureTickBench(scene.world, cfg, samples, clock.now, T.ticksPerSample);
    expect(clock.calls()).toBe(2 * samples);
    expect(stats.samples).toBe(samples);
    expect(stats.finalTick).toBe(scene.world.tick + samples * T.ticksPerSample);
    expect(stats).toMatchObject({ p50: 0.5, p95: 0.5, p99: 0.5, max: 0.5, mean: 0.5 });
    // pure: the scene world itself is not advanced or mutated by the measurement
    expect(scene.world.tick).toBe(tickBefore);
    expect(scene.world.combat.enemies).toBe(enemiesBefore);
  });
});

describe('WRP-42 / 43 runTickBenchReport (fake clock, few samples)', () => {
  it('cold pass + gated pass over the same ticks, verdict from the gated pass, ASCII report', () => {
    const clock = fakeClock(0.25);
    const samples = 2;
    const report = runTickBenchReport(cfg, T, clock.now, samples);
    expect(clock.calls()).toBe(2 * samples * (T.jitWarmupPasses + 1));
    expect(report.coldStats?.finalTick).toBe(report.stats.finalTick);
    expect(report.passed).toBe(judgeTickBench(report.stats, T.gate).passed);
    expect(report.passed).toBe(true);
    expect(/^[\x20-\x7e\n]*$/.test(report.text)).toBe(true);
    expect(report.text).toMatch(/^PASS gate p95 < 5\.0 ms/m);
    expect(report.text).toContain('colonists=8 enemies=24');
  }, 60_000);
});
