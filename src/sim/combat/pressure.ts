/**
 * CMB-36 enemy pressure: shootable-target test, no-target timer and flow-field advance (PR-W3-1).
 *
 * PHASE-1 COMPILE STUB (PR-W3-1 1단계): placeholder bodies so that `npm run typecheck` stays at 0 errors while the RED
 * tests describe the contract (`docs/spec/combat.md`). The phase-2 worker replaces every body.
 */

import type { FlowField } from '../pathfinding/types';
import type { CombatConfig, CombatGrid, EnemyPressureState, PressureStep, TileIndex, WeaponId } from './types';

/** CMB-36 (stub: false). */
export function hasShootableTarget(
  _grid: CombatGrid,
  _shooter: TileIndex,
  _weapon: WeaponId,
  _targets: readonly TileIndex[],
  _config: CombatConfig,
): boolean {
  return false;
}

/** CMB-36 (stub: unchanged, no advance). */
export function stepEnemyPressure(state: EnemyPressureState, _hasTarget: boolean, _config: CombatConfig): PressureStep {
  return { state, advance: false };
}

/** CMB-36 (stub: []). */
export function planPressureAdvance(_field: FlowField, _from: TileIndex, _config: CombatConfig): readonly TileIndex[] {
  return [];
}
