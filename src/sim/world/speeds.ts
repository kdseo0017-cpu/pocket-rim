import type { GaitMode, MovementConfig } from '../map/types';
import type { WorkConfig } from './types';

/**
 * WLD-46 / WLD-174 (ARCH-11, overhaul R1): skill level -> work speed.
 * `table[level] × (1 − injuryWorkPenalty)`, clamped below by `minWorkSpeed`.
 * The skill level is clamped to the table's index range.
 */
export function getWorkSpeed(skillLevel: number, injuryWorkPenalty: number, config: WorkConfig): number {
  return getWorkSpeedWithModifiers(skillLevel, injuryWorkPenalty, 0, config);
}

/** WLD-30 (PR-GAIT): tiles per tick of a gait = baseTilesPerTick × gaitMultiplier[gait]. */
export function getGaitTilesPerTick(gait: GaitMode, config: MovementConfig): number {
  return config.baseTilesPerTick * config.gaitMultiplier[gait];
}

/**
 * WLD-30 / WLD-174 (PR-GAIT, overhaul R1): gait tiles/tick × (1 − injury move penalty) × tile speed.
 * No percentage modifiers are applied here (consumers apply them, ARCH-11).
 */
export function getMoveSpeed(injuryMovePenalty: number, tileSpeed: number, gait: GaitMode, config: MovementConfig): number {
  return getGaitTilesPerTick(gait, config) * (1 - injuryMovePenalty) * tileSpeed;
}

/** ARCH-11: apply a derived % modifier (e.g. NDS-42 malnutrition) to a speed value. */
export function applyPercentModifier(value: number, percent: number): number {
  return value * (1 + percent / 100);
}

/**
 * WLD-46 / WLD-174 with the NDS-42 malnutrition % in the sum: `max(minWorkSpeed, table[level] × (1 + pct/100) ×
 * (1 − injuryWorkPenalty))`. `pct = 0` equals `getWorkSpeed`.
 */
export function getWorkSpeedWithModifiers(
  skillLevel: number,
  injuryWorkPenalty: number,
  percent: number,
  config: WorkConfig,
): number {
  const table = config.skillSpeedByLevel;
  const last = table.length - 1;
  const level = Math.min(Math.max(skillLevel, 0), last);
  const base = table[level] ?? 0;
  return Math.max(
    config.minWorkSpeed,
    base * (1 + percent / 100) * (1 - injuryWorkPenalty),
  );
}
