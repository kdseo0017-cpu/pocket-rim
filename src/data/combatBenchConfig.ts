import type { CombatBenchConfig, TileOffset } from '../sim/__bench__/types';
import { BENCH_CONFIG } from './benchConfig';

/**
 * Formation tiles west of the canyon mouth (the front yard; the bench clears natural objects on these tiles and on the
 * layout tiles — the outpost ruin cluster / trees differ per seed, MAP-19 D).
 */
const FORMATION_OFFSETS: readonly TileOffset[] = [
  { dx: -8, dy: -3 },
  { dx: -8, dy: -1 },
  { dx: -8, dy: 1 },
  { dx: -8, dy: 3 },
];

/**
 * 'cheese': two barricade columns inside the corridor (dx 2 / 4, canyon width 11 = dy -5..5) with gaps at opposite
 * ends — a 1-tile-wide zigzag (no wide route, CMB-40 breachRequired). Protrusions keep a 6-tile end margin, so these
 * columns are corridor tiles (a ruin there is cleared by the bench).
 */
const CHEESE_LAYOUT: readonly TileOffset[] = [
  ...[-5, -4, -3, -2, -1, 0, 1, 2, 3, 4].map((dy) => ({ dx: 2, dy })),
  ...[-4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map((dy) => ({ dx: 4, dy })),
];

/** 'standard': one sandbag row right in front (east) of the formation. */
const STANDARD_LAYOUT: readonly TileOffset[] = [-3, -2, -1, 0, 1, 2, 3].map((dy) => ({ dx: -7, dy }));

/**
 * PR-W3-2A layer-2 combat arena bench (docs/BALANCE_BENCH.md §4-1 BNC-20~24) — `npm run sim:combat`.
 *
 * [F] BALANCE_BENCH §4: tempo tolerance ±15%, commander Δ pass band −25% ~ −10%.
 * [T] Claude 1B candidates (OQ-334 — tuned after the first layer-2 measurements): seeds = the sim:15d seeds (7),
 *     3,000 ticks (5 real minutes at 1x), 2 batteries (hatch offsets), 4 defenders at shooting level 5 (CMB-13
 *     baseline), wave budget 600, energy scenarios 60 / 140 / 220 🔋 (bridge ① placeholders until the BNC-03 dawn / evening / +8h numbers),
 *     layouts and offsets above. Enemy speed = SimConfig.movement.baseTilesPerTick (no bench-only value).
 */
export const COMBAT_BENCH_CONFIG: CombatBenchConfig = {
  seeds: BENCH_CONFIG.seeds,
  maxTicks: 3000,
  arena: {
    // [T] two batteries west of the hatch, inside mapGen.clearRadius (object-free), off the goal 3x3 squares.
    batteryOffsets: [
      { dx: -4, dy: -3 },
      { dx: -4, dy: 3 },
    ],
    defenders: 4,
    formationOffsets: FORMATION_OFFSETS,
    // PR-W3-3B OQ-334 1st tuning (director proposal ①): the 3rd-week researched kit — carbine (t2LightArms) + light
    // armour / helmet (t2BasicArmor), the WLD-140 preset outfit. The pistol line was out-ranged by raider carbines
    // (12 vs 18 tiles: every defender down in every variant, so the commander / anti-cheese deltas sat on the floor).
    defenderLoadout: { weapon: 'carbine', ammo: 'standard', armor: ['lightArmor', 'lightHelmet'], shootingLevel: 5, smokeCharges: 1 },
    waveBudget: 600,
    energy: { low: 60, mid: 140, high: 220 },
    cheeseLayout: CHEESE_LAYOUT,
    standardLayout: STANDARD_LAYOUT,
  },
  kpi: {
    // [T] PR-W3-3B re-fixed after the OQ-334 1st tuning changed the arena (carbine + light armour defenders, armoured
    // x1.6 commander): `baseline` 7-seed means engagement 273.857… ticks (27.4 s at 1x — inside the director's 25~50 s
    // engagement window) and mean TTK 42.285… ticks (exact sums / 7). Previous (PR-W3-2A, pistol line): 1280/7 · 460/7.
    tempoBaseline: { engagementTicks: 1917 / 7, meanTtkTicks: 296 / 7 },
    tempoTolerance: 0.15,
    commanderDelta: { min: -0.25, max: -0.1 },
    pulseBalanceTarget: null,
  },
};
