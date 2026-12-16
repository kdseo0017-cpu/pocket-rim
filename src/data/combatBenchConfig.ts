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

/** 'standard': one barricade row right in front (east) of the formation (overhaul R0: sandbags deleted). */
const STANDARD_LAYOUT: readonly TileOffset[] = [-3, -2, -1, 0, 1, 2, 3].map((dy) => ({ dx: -7, dy }));

/**
 * PR-W3-2A layer-2 combat arena bench (docs/BALANCE_BENCH.md §4-1 BNC-20~24) — `npm run sim:combat`.
 *
 * [F] BALANCE_BENCH §4: tempo tolerance ±15%, commander Δ pass band −25% ~ −10%.
 * [T] Claude 1B candidates (OQ-334 — tuned after the first layer-2 measurements): seeds = the sim:15d seeds (7),
 *     3,000 ticks (5 real minutes at 1x), 2 batteries (hatch offsets), 4 defenders at shooting level 5 (CMB-13
 *     baseline), wave budget 600, energy scenarios 600 / 1400 / 2200 🔋 (bridge ① placeholders until the BNC-03 dawn / evening / +8h numbers),
 *     layouts and offsets above. Enemy speed = SimConfig.movement.baseTilesPerTick × gaitMultiplier.run (PR-GAIT — the
 *     world's symmetric enemy run, CMB-37; no bench-only value).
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
    // [T] overhaul R0 (canyon deleted): anchor 30 tiles east of the hatch, wave entering on an 11-row east-edge strip.
    anchorFromHatch: { dx: 30, dy: 0 },
    entranceHalfHeight: 5,
    defenders: 4,
    formationOffsets: FORMATION_OFFSETS,
    // PR-W3-3B OQ-334 1st tuning (director proposal ①): the 3rd-week researched kit — carbine (t2LightArms) + light
    // armour / helmet (t2BasicArmor), the WLD-140 preset outfit. The pistol line was out-ranged by raider carbines
    // (12 vs 18 tiles: every defender down in every variant, so the commander / anti-cheese deltas sat on the floor).
    defenderLoadout: { weapon: 'carbine', ammo: 'standard', armor: ['lightArmor', 'lightHelmet'], shootingLevel: 5, smokeCharges: 1 },
    waveBudget: 600,
    energy: { low: 600, mid: 1400, high: 2200 },
    cheeseLayout: CHEESE_LAYOUT,
    standardLayout: STANDARD_LAYOUT,
  },
  kpi: {
    // [T] overhaul R1 (OQ-336 bench exception: re-pin only): single-HP health (enemy HP 100 base, eHP scaled by
    // hp/maxHp), simple-sum armour defence and the severe-injury roll replacing the part roll re-measured `baseline`
    // 7-seed means as engagement 338.14… ticks and mean TTK 145.29… ticks (exact 2367/7 · 1017/7). Previous (R0)
    // 2051/7 · 1141/7.
    // [T] overhaul R0 (OQ-336 bench exception: re-pin only): the 120×90 open map with the hatch at its centre moves the
    // arena anchor (hatch + (30, 0)) and the spawn edge, so `baseline` 7-seed means re-measured as engagement 293 ticks
    // and mean TTK 163 ticks (exact 2051/7 · 1141/7). Previous (가속 W2 시험) 1506/7 · 139.
    // 가속 W2 시험 (director 2026-12-13, CLAUDE.md OQ-336 bench exception: re-pin only, no tuning): re-fixed after
    // the temporary long-fight enemy health ×3.5 (`W2_LONG_FIGHT_ENEMY_HEALTH`, combatConfig.ts): `baseline` 7-seed
    // means engagement 215.142… ticks and mean TTK 139 ticks (exact 1506/7 · 139); against the PR-GAIT reference the
    // tempo KPI read `fail` (TTK +267%) — expected while the long-fight value stands (not a balance pass).
    // Re-pin whenever the gait table or enemy toughness changes (combatBench.test.ts self-consistency).
    // Previous: PR-GAIT (OQ-335, M1, enemies run) 1697/7 · 796/21; PR-W3-3B (OQ-334 1st tuning — carbine + light
    // armour defenders, armoured x1.6 commander) 1917/7 · 296/7; PR-W3-2A (pistol line) 1280/7 · 460/7.
    tempoBaseline: { engagementTicks: 2367 / 7, meanTtkTicks: 1017 / 7 },
    tempoTolerance: 0.15,
    commanderDelta: { min: -0.25, max: -0.1 },
    pulseBalanceTarget: null,
  },
};
