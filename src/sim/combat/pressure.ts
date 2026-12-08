/**
 * CMB-36 enemy pressure: shootable-target test, no-target timer and flow-field advance (PR-W3-1).
 *
 * Pure functions over the injected `CombatConfig`: they never mutate their inputs (`docs/spec/combat.md`).
 */

import type { FlowField } from '../pathfinding/types';
import { getShotBlocker } from './accuracy';
import type { CombatConfig, CombatGrid, EnemyPressureState, PressureStep, TileIndex, WeaponId } from './types';

/** CMB-36 true when some target tile has getShotBlocker(...) === null for this shooter tile and weapon. */
export function hasShootableTarget(
  grid: CombatGrid,
  shooter: TileIndex,
  weapon: WeaponId,
  targets: readonly TileIndex[],
  config: CombatConfig,
): boolean {
  for (const target of targets) {
    if (getShotBlocker(grid, shooter, target, weapon, config) === null) return true;
  }
  return false;
}

/** CMB-36 target → reset, no advance; else +1 and at noTargetTicks → advance + reset. */
export function stepEnemyPressure(state: EnemyPressureState, hasTarget: boolean, config: CombatConfig): PressureStep {
  if (hasTarget) return { state: { noTargetTicks: 0 }, advance: false };

  const noTargetTicks = state.noTargetTicks + 1;
  if (noTargetTicks >= config.pressure.noTargetTicks) {
    return { state: { noTargetTicks: 0 }, advance: true };
  }
  return { state: { noTargetTicks }, advance: false };
}

/** CMB-36 follow field.nextTile from `from` up to pressure.advanceTiles times (stop at -1). */
export function planPressureAdvance(field: FlowField, from: TileIndex, config: CombatConfig): readonly TileIndex[] {
  const tiles: TileIndex[] = [];
  let current = from;
  for (let step = 0; step < config.pressure.advanceTiles; step++) {
    const next = field.nextTile[current];
    if (next === undefined || next === -1) break;
    tiles.push(next);
    current = next;
  }
  return tiles;
}
