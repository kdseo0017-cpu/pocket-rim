import type { PresetOffset, RaidPresetConfig } from '../sim/world/types';
import { BENCH_CONFIG } from './benchConfig';
import { RAID_PRESET_CONFIG } from './raidPresetConfig';

/**
 * 개편 R8 WRP-30~36 35-day act-1 batch simulator settings (docs/spec/act1Wrap.md §4) — `npm run sim:act1`.
 *
 * [F] days 35 (WRP-30, SSOT Q10-1 30~35-day standard breath).
 * [T] relayHorizonDays 6 (WRP-32), cycleFlips 4 (WRP-33); 10 deterministic seeds (the 7 sim:15d seeds + 3 more).
 * The play policy is the sim:15d base policy (WLD-121, BENCH_CONFIG.policy) + the WRP-31 muster / dismiss; the relay
 * scenario is the WLD-140 raid preset plus one completed old-world relay just outside the south wall (walls conduct
 * power — PWR-01, so the relay sits on the preset's battery net; the oldWorldRelay node is added to the research list
 * so the scene stays legal — MAP-127).
 *
 * The object is typed structurally by `Act1BenchConfig` (src/sim/__bench__/act1Batch.ts) at the call site — src/data
 * imports only `types.ts` contracts (ARCH-01).
 */
export const ACT1_BENCH_CONFIG = {
  seeds: [1, 42, 777, 2026, 20261130, 20261206, 3141592653, 7, 99, 20261218],
  days: 35,
  policy: BENCH_CONFIG.policy,
  muster: { combatPowerSwitch: false, evacuateNonCombatants: true },
  cycleFlips: 4,
  relay: {
    horizonDays: 6,
    preset: RAID_PRESET_CONFIG,
    // [T] 2x2 relay at hatch + (4, 5): south of the south wall (dy 4), east of the alarm radar (2, 5).
    building: { kind: 'oldWorldRelay', dx: 4, dy: 5, rotation: 0 },
    researchNode: 'oldWorldRelay',
  },
} as const;

/**
 * [T] WRP-40 tick-bench scene: the WLD-140 preset enlarged to ~300 indoor tiles — interior 25 x 12 (dx -12..12,
 * dy -6..5 = 300 tiles incl. the hatch tile; every tile within roofSupport.rangeTiles 6 of the wall ring), 5 hvacs
 * (5 x tilesPerUnit 60 = 300 covered tiles), 4 batteries, a 33 x 22 rampart ring (inner dx -16..16, dy -11..10)
 * with the north gate, 24 enemies arriving 1 real second after the preset tick at 21:00 (room lights on —
 * lighting 19:00~06:00). The 4 extra colonists (8 in all) come from TICK_BENCH_CONFIG.extraColonists.
 */
const TICK_BENCH_PRESET: RaidPresetConfig = {
  ...RAID_PRESET_CONFIG,
  hour: 21,
  arrivalRealSeconds: 1,
  detectorLeadRealSeconds: 1,
  enemyKinds: [
    'raiderCommander',
    ...Array.from({ length: 11 }, () => 'raiderShooter' as const),
    ...Array.from({ length: 8 }, () => 'raiderAssault' as const),
    ...Array.from({ length: 4 }, () => 'raiderSupport' as const),
  ],
  base: {
    interior: { x0: -12, y0: -6, x1: 12, y1: 5 },
    doors: [{ dx: 13, dy: 0 }],
    buildings: [
      ...Array.from({ length: 8 }, (_, i) => ({ kind: 'bed' as const, dx: -12 + i, dy: -6, rotation: 0 })),
      { kind: 'researchBench', dx: 2, dy: -6, rotation: 0 },
      { kind: 'electricStove', dx: 5, dy: -6, rotation: 0 },
      { kind: 'combatLocker', dx: 2, dy: -3, rotation: 0 },
      { kind: 'hvac', dx: -10, dy: 4, rotation: 0 },
      { kind: 'hvac', dx: -5, dy: 4, rotation: 0 },
      { kind: 'hvac', dx: -1, dy: 4, rotation: 0 },
      { kind: 'hvac', dx: 4, dy: 4, rotation: 0 },
      { kind: 'hvac', dx: 8, dy: 4, rotation: 0 },
      { kind: 'battery', dx: 9, dy: 1, rotation: 0 },
      { kind: 'battery', dx: 10, dy: 1, rotation: 0 },
      { kind: 'battery', dx: 11, dy: 1, rotation: 0 },
      { kind: 'battery', dx: 12, dy: 1, rotation: 0 },
      { kind: 'solarPanel', dx: -4, dy: 7, rotation: 0 },
      { kind: 'solarPanel', dx: -1, dy: 7, rotation: 0 },
      { kind: 'alarmRadar', dx: 2, dy: 7, rotation: 0 },
    ],
    colonistTiles: [
      { dx: -2, dy: -1 },
      { dx: -1, dy: 1 },
      { dx: 1, dy: 1 },
      { dx: 0, dy: -2 },
    ],
  },
  defense: {
    ringInner: { x0: -16, y0: -11, x1: 16, y1: 10 },
    ringThickness: 2,
    gates: [{ x0: 0, y0: -13, x1: 1, y1: -12 }],
    barricades: [
      { dx: -1, dy: -10 },
      { dx: 2, dy: -10 },
    ],
    // wall (dx 13, dy 1) → wires dx 14..16 → ring (dx 17, dy 1): the ring joins the battery net (PWR-80).
    wires: [
      { dx: 14, dy: 1 },
      { dx: 15, dy: 1 },
      { dx: 16, dy: 1 },
    ],
    formationSlots: [
      { dx: 2, dy: -13 },
      { dx: 3, dy: -13 },
      { dx: -2, dy: -13 },
      { dx: -3, dy: -13 },
    ],
  },
};

/** [T] the 4 extra colonists of WRP-40: start tile inside the room + an outer-row firing slot (ORD-30). */
const TICK_BENCH_EXTRA_COLONISTS: readonly { readonly tile: PresetOffset; readonly slot: PresetOffset }[] = [
  { tile: { dx: -3, dy: 1 }, slot: { dx: 4, dy: -13 } },
  { tile: { dx: 4, dy: 1 }, slot: { dx: 5, dy: -13 } },
  { tile: { dx: 5, dy: -1 }, slot: { dx: -4, dy: -13 } },
  { tile: { dx: -4, dy: -2 }, slot: { dx: -5, dy: -13 } },
];

/**
 * 개편 R8 WRP-40~43 tick performance bench (docs/spec/act1Wrap.md §5) — `npm run bench:tick`.
 *
 * [T] samples 400 two-tick bundles (WRP-41); [F] gate p95 < 5.0 ms · p99 < 8.0 ms (DAG ③-1, WRP-42).
 * [T] warmup: the scene steps (no measurement) until the first shot or structure attack, at most maxWarmupTicks;
 * [T] jitWarmupPasses 1: one pass over the same 800 ticks before the gated pass (the report prints both).
 * Typed structurally by `TickBenchConfig` (src/sim/__bench__/tickBench.ts) at the call site (ARCH-01).
 */
export const TICK_BENCH_CONFIG = {
  preset: TICK_BENCH_PRESET,
  extraColonists: TICK_BENCH_EXTRA_COLONISTS,
  muster: { combatPowerSwitch: false, evacuateNonCombatants: true },
  maxWarmupTicks: 6000,
  samples: 400,
  ticksPerSample: 2,
  jitWarmupPasses: 1,
  gate: { p95Ms: 5.0, p99Ms: 8.0 },
} as const;
