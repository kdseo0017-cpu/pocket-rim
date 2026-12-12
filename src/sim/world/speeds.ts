import type { Capacities, PainPenalty } from '../health/types';
import type { GaitMode, MovementConfig } from '../map/types';
import type { WorkConfig } from './types';

/**
 * WLD-46 (ARCH-11): skill level -> work speed.
 * `table[level] * manipulation * consciousness`, clamped below by `minWorkSpeed`.
 * The skill level is clamped to the table's index range.
 */
export function getWorkSpeed(skillLevel: number, capacities: Capacities, config: WorkConfig): number {
  const table = config.skillSpeedByLevel;
  const last = table.length - 1;
  const level = Math.min(Math.max(skillLevel, 0), last);
  const base = table[level] ?? 0;
  return Math.max(config.minWorkSpeed, base * capacities.manipulation * capacities.consciousness);
}

/**
 * WLD-30 (PR-GAIT) base tiles per tick of a gait (contract: baseTilesPerTick × gaitMultiplier[gait]).
 * 1B MINIMAL COMPILE STUB (behaviour unchanged): ignores the gait — stage 2 applies the multiplier.
 */
export function getGaitTilesPerTick(_gait: GaitMode, config: MovementConfig): number {
  return config.baseTilesPerTick;
}

/**
 * WLD-30: base speed x (1 - pain penalty) x moving capacity x tile speed.
 * No percentage modifiers are applied here (consumers apply them, ARCH-11).
 * PR-GAIT contract: base × gaitMultiplier[gait] × … — 1B MINIMAL COMPILE STUB (behaviour unchanged): the new `gait`
 * argument is accepted and ignored until stage 2.
 */
export function getMoveSpeed(
  painPenalty: PainPenalty,
  capacities: Capacities,
  tileSpeed: number,
  _gait: GaitMode,
  config: MovementConfig,
): number {
  return config.baseTilesPerTick * (1 - painPenalty.moveSpeed) * capacities.moving * tileSpeed;
}

/** ARCH-11: apply a derived % modifier (e.g. NDS-42 malnutrition) to a speed value. */
export function applyPercentModifier(value: number, percent: number): number {
  return value * (1 + percent / 100);
}

/**
 * WLD-46 with the NDS-42 malnutrition % in the sum: `max(minWorkSpeed, table[level] × (1 + pct/100) ×
 * manipulation × consciousness)`. `pct = 0` equals `getWorkSpeed`.
 */
export function getWorkSpeedWithModifiers(
  skillLevel: number,
  capacities: Capacities,
  percent: number,
  config: WorkConfig,
): number {
  const table = config.skillSpeedByLevel;
  const last = table.length - 1;
  const level = Math.min(Math.max(skillLevel, 0), last);
  const base = table[level] ?? 0;
  return Math.max(
    config.minWorkSpeed,
    base * (1 + percent / 100) * capacities.manipulation * capacities.consciousness,
  );
}
