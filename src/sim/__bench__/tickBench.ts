/**
 * 개편 R8 WRP-40~43 tick performance bench (docs/spec/act1Wrap.md §5, DAG ③-1).
 *
 * `buildTickBenchWorld` assembles the WRP-40 scene: the WLD-140 raid preset enlarged to ~300 indoor tiles (hvac + room
 * lights at night — values: src/data/act1BenchConfig.ts TICK_BENCH_CONFIG), 4 extra colonists added with the world's own
 * `spawnColonist` (8 in all, each with the preset combat outfit and an outer-row formation slot), the muster Command,
 * and the 24-enemy planned raid stepped until the fight starts (first shot / structure attack — never measured).
 * `measureTickBench` times `samples` bundles of `ticksPerSample` (2) `stepWorld` calls with the injected clock and
 * returns nearest-rank p50 / p95 / p99 in ms; `judgeTickBench` applies the WRP-42 gate (p95 < 5.0 · p99 < 8.0) as a
 * returned verdict — the CI tests never assert wall-clock values (WRP-42).
 *
 * Interpretations (for the PR body): ① the scene steps until the fight starts (first `shotResolved` /
 * `structureAttacked`) — those warmup ticks are never timed; ② the report script first runs `jitWarmupPasses` untimed-for-
 * the-gate passes over the SAME 800 ticks (the sim is pure, so every pass simulates identical ticks) and gates the last
 * pass — a siege happens after hours of play, when the JIT is warm; the first (cold) pass is still printed; ③ nearest-
 * rank percentiles (sorted ascending, index ceil(p·n) − 1).
 *
 * Pure except the injected clock (ARCH-01); game code never imports this module (WRP-36).
 */

import { createHealthState } from '../health';
import { toIndex, toTilePos } from '../map';
import type { TilePos } from '../map/types';
import { assignFormationSlot } from '../orders';
import { createRaidPresetWorld, spawnColonist, stepWorld } from '../world';
import { centerOfTile } from '../world/jobPrimitives';
import type { PresetOffset, RaidPresetConfig, SimCommand, SimConfig, WorldState } from '../world/types';
import type { Act1MusterOptions } from './act1Batch';

/** WRP-40~42 bench settings (values: src/data/act1BenchConfig.ts TICK_BENCH_CONFIG). */
export interface TickBenchConfig {
  /** The enlarged WLD-140 preset (~300 indoor tiles, 24-enemy raid, night hour). */
  readonly preset: RaidPresetConfig;
  /** The extra colonists: start tile (from the hatch) + ORD-30 formation slot (from the hatch). */
  readonly extraColonists: readonly { readonly tile: PresetOffset; readonly slot: PresetOffset }[];
  readonly muster: Act1MusterOptions;
  /** Warmup cap: the scene steps until the first shot / structure attack, at most this many ticks. */
  readonly maxWarmupTicks: number;
  /** [T 400] samples (WRP-41). */
  readonly samples: number;
  /** [F 2] `stepWorld` calls per sample (WRP-41). */
  readonly ticksPerSample: number;
  /** [T 1] measurement passes over the same ticks before the gated pass (JIT warm-up, interpretation ②). */
  readonly jitWarmupPasses: number;
  /** [F] WRP-42 gate (ms, strict `<`). */
  readonly gate: { readonly p95Ms: number; readonly p99Ms: number };
}

/** WRP-40 the assembled scene. */
export interface TickBenchScene {
  /** The world right after the warmup (unpaused) — the measurement starts here. */
  readonly world: WorldState;
  readonly colonists: number;
  /** Enemies alive at the end of the warmup. */
  readonly enemies: number;
  /** Tile count of the largest indoor room. */
  readonly indoorTiles: number;
  /** Completed hvac buildings (dynamicLoad 'hvac'). */
  readonly hvacs: number;
  /** Indoor rooms whose room light is powered at the end of the warmup. */
  readonly litRooms: number;
  /** Ticks stepped before the measurement. */
  readonly warmupTicks: number;
  /** True when the warmup ended on a shot / structure attack (false = maxWarmupTicks reached). */
  readonly engaged: boolean;
}

/** WRP-41 timing result (ms per bundle). */
export interface TickBenchStats {
  readonly samples: number;
  readonly ticksPerSample: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
  readonly mean: number;
  /** Enemies alive when the measurement ended (the fight load over the window). */
  readonly enemiesAtEnd: number;
  /** Active colonists when the measurement ended. */
  readonly activeColonistsAtEnd: number;
  readonly finalTick: number;
}

export interface TickBenchVerdict {
  readonly passed: boolean;
  readonly p95Pass: boolean;
  readonly p99Pass: boolean;
}

const NO_COMMANDS: readonly SimCommand[] = [];

function offsetPos(anchor: TilePos, offset: PresetOffset): TilePos {
  return { x: anchor.x + offset.dx, y: anchor.y + offset.dy };
}

/** Adds the extra colonists with the world's spawn helper; skills / talents / profile copied round-robin from the preset's. */
function addExtraColonists(world: WorldState, config: SimConfig, bench: TickBenchConfig): WorldState {
  const width = world.map.width;
  const hatch = toTilePos(width, world.map.hatchIndex);
  const sources = world.colonistIds;
  let result = world;
  bench.extraColonists.forEach((extra, i) => {
    const source = sources[i % sources.length];
    if (source === undefined) return;
    const tile = offsetPos(hatch, extra.tile);
    const spawned = spawnColonist(
      result,
      {
        position: centerOfTile(width, toIndex(width, tile.x, tile.y)),
        skills: result.skillsById[source]!,
        health: createHealthState(config.health),
        talents: result.skillTalentsById[source],
        profile: result.profileById[source] ?? null,
      },
      config,
    );
    const id = spawned.colonistId;
    const combatState = spawned.world.combat.colonistById[id]!;
    result = {
      ...spawned.world,
      battleFormation: assignFormationSlot(spawned.world.battleFormation, id, offsetPos(hatch, extra.slot)),
      combat: {
        ...spawned.world.combat,
        colonistById: { ...spawned.world.combat.colonistById, [id]: { ...combatState, combatOutfit: bench.preset.outfit } },
      },
    };
  });
  return result;
}

function largestIndoorRoom(world: WorldState): number {
  let best = 0;
  for (const room of world.map.rooms) if (room.indoor && room.tileCount > best) best = room.tileCount;
  return best;
}

/** WRP-40: preset + 4 colonists + muster, stepped until the fight starts (or maxWarmupTicks). */
export function buildTickBenchWorld(config: SimConfig, bench: TickBenchConfig): TickBenchScene {
  let world: WorldState = { ...addExtraColonists(createRaidPresetWorld(config, bench.preset), config, bench), paused: false };
  const muster: SimCommand = {
    type: 'musterBattleFormation',
    combatPowerSwitch: bench.muster.combatPowerSwitch,
    evacuateNonCombatants: bench.muster.evacuateNonCombatants,
  };

  let warmupTicks = 0;
  let engaged = false;
  while (warmupTicks < bench.maxWarmupTicks && !engaged) {
    const stepped = stepWorld(world, warmupTicks === 0 ? [muster] : NO_COMMANDS, config);
    world = stepped.world;
    warmupTicks += 1;
    engaged = stepped.events.some((event) => event.kind === 'shotResolved' || event.kind === 'structureAttacked');
  }

  const hvacs = Object.values(world.map.buildingsById).filter(
    (b) => config.build.buildings[b.kind].dynamicLoad === 'hvac',
  ).length;
  const litRooms = Object.values(world.roomLights).filter((light) => light.powered).length;
  return {
    world,
    colonists: world.colonistIds.length,
    enemies: world.combat.enemies.length,
    indoorTiles: largestIndoorRoom(world),
    hvacs,
    litRooms,
    warmupTicks,
    engaged,
  };
}

/** Nearest-rank percentile of an ascending array (p in (0, 1]); NaN for an empty array. */
export function percentile(sortedAscending: readonly number[], p: number): number {
  if (sortedAscending.length === 0) return Number.NaN;
  const rank = Math.ceil(p * sortedAscending.length);
  const index = Math.min(sortedAscending.length - 1, Math.max(0, rank - 1));
  return sortedAscending[index]!;
}

/** WRP-41: `samples` bundles of `ticksPerSample` steps from `world`; `now` is read before and after each bundle. */
export function measureTickBench(
  world: WorldState,
  config: SimConfig,
  samples: number,
  now: () => number,
  ticksPerSample = 2,
): TickBenchStats {
  const durations: number[] = [];
  let current = world;
  for (let sample = 0; sample < samples; sample++) {
    const startedAt = now();
    for (let k = 0; k < ticksPerSample; k++) current = stepWorld(current, NO_COMMANDS, config).world;
    durations.push(now() - startedAt);
  }
  const sorted = [...durations].sort((a, b) => a - b);
  const total = durations.reduce((sum, d) => sum + d, 0);
  return {
    samples,
    ticksPerSample,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    max: sorted.length === 0 ? Number.NaN : sorted[sorted.length - 1]!,
    mean: samples === 0 ? Number.NaN : total / samples,
    enemiesAtEnd: current.combat.enemies.length,
    activeColonistsAtEnd: current.colonistIds.filter((id) => current.lifeById[id] === 'active').length,
    finalTick: current.tick,
  };
}

/** WRP-42 gate: p95 < gate.p95Ms and p99 < gate.p99Ms (strict). */
export function judgeTickBench(stats: Pick<TickBenchStats, 'p95' | 'p99'>, gate: TickBenchConfig['gate']): TickBenchVerdict {
  const p95Pass = stats.p95 < gate.p95Ms;
  const p99Pass = stats.p99 < gate.p99Ms;
  return { passed: p95Pass && p99Pass, p95Pass, p99Pass };
}

function formatStats(label: string, stats: TickBenchStats): string {
  return (
    `${label} samples=${stats.samples} x ${stats.ticksPerSample} ticks  p50=${stats.p50.toFixed(3)} ms  ` +
    `p95=${stats.p95.toFixed(3)} ms  p99=${stats.p99.toFixed(3)} ms  max=${stats.max.toFixed(3)} ms  ` +
    `mean=${stats.mean.toFixed(3)} ms  enemiesAtEnd=${stats.enemiesAtEnd} activeColonistsAtEnd=${stats.activeColonistsAtEnd}`
  );
}

/** WRP-43 ASCII report: scene line, the cold pass (when timed separately), the gated pass, the verdict line. */
export function formatTickBenchReport(
  scene: TickBenchScene,
  stats: TickBenchStats,
  verdict: TickBenchVerdict,
  gate: TickBenchConfig['gate'],
  coldStats: TickBenchStats | null = null,
): string {
  const lines = [
    `scene colonists=${scene.colonists} enemies=${scene.enemies} indoorTiles=${scene.indoorTiles} hvacs=${scene.hvacs} ` +
      `litRooms=${scene.litRooms} warmupTicks=${scene.warmupTicks} engaged=${scene.engaged ? 'yes' : 'no'}`,
  ];
  if (coldStats !== null) lines.push(formatStats('cold ', coldStats));
  lines.push(formatStats('gated', stats));
  lines.push(
    `${verdict.passed ? 'PASS' : 'FAIL'} gate p95 < ${gate.p95Ms.toFixed(1)} ms (${verdict.p95Pass ? 'ok' : 'over'}), ` +
      `p99 < ${gate.p99Ms.toFixed(1)} ms (${verdict.p99Pass ? 'ok' : 'over'})`,
  );
  return `${lines.join('\n')}\n`;
}

/**
 * Script entry (`npm run bench:tick`): build, `jitWarmupPasses` passes (the first one kept as the cold numbers), the
 * gated pass over the same ticks, judge, format. `samples` defaults to bench.samples.
 */
export function runTickBenchReport(
  config: SimConfig,
  bench: TickBenchConfig,
  now: () => number,
  samples: number = bench.samples,
): {
  readonly text: string;
  readonly passed: boolean;
  readonly scene: TickBenchScene;
  readonly stats: TickBenchStats;
  readonly coldStats: TickBenchStats | null;
} {
  const scene = buildTickBenchWorld(config, bench);
  let coldStats: TickBenchStats | null = null;
  for (let pass = 0; pass < bench.jitWarmupPasses; pass++) {
    const warm = measureTickBench(scene.world, config, samples, now, bench.ticksPerSample);
    if (coldStats === null) coldStats = warm;
  }
  const stats = measureTickBench(scene.world, config, samples, now, bench.ticksPerSample);
  const verdict = judgeTickBench(stats, bench.gate);
  return {
    text: formatTickBenchReport(scene, stats, verdict, bench.gate, coldStats),
    passed: verdict.passed,
    scene,
    stats,
    coldStats,
  };
}
