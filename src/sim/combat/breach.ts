/**
 * CMB-43 · CMB-44 combat debris / repair lock (PR-W3-1) and the PR-R structure attack (CMB-45~48).
 * SSOT: docs/spec/combat.md. PR-R: the CMB-40~42 contact breach (wide-route test, bait pillar, 3-tile detonation) is
 * abolished — enemies break structures one attack cycle at a time (CMB-47) along the CMB-46 enemy path grid.
 *
 * 1B compile stubs (phase 2 implements the spec): buildEnemyPathGrid ignores breakable tiles (= the colonist grid with
 * openCost), planStructureAttack never fires, createStructureAttackEvents returns [].
 */

import type { BuildingId } from '../map/types';
import type { PathGrid } from '../pathfinding/types';
import type {
  CombatConfig,
  CombatEventDraft,
  CombatGrid,
  StructureAttackCycle,
  StructureAttackOutcome,
  TileIndex,
  WeaponId,
} from './types';

export function buildEnemyPathGrid(grid: CombatGrid, openCost: ArrayLike<number>, _config: CombatConfig): PathGrid {
  return { width: grid.width, height: grid.height, passable: grid.passable, moveCost: openCost };
}

export function planStructureAttack(
  _weapon: WeaponId,
  _tick: number,
  nextShotTick: number,
  _config: CombatConfig,
): StructureAttackCycle {
  return { fired: false, damage: 0, nextShotTick };
}

export function createStructureAttackEvents(_outcome: StructureAttackOutcome): readonly CombatEventDraft[] {
  return [];
}

/** CMB-44: a structure hit recently enough is not repairable. */
export function isRepairLockedByCombat(lastHitTick: number | null, tick: number, config: CombatConfig): boolean {
  return lastHitTick !== null && tick - lastHitTick < config.repairLock.ticks;
}

/** CMB-44: repairBlockedByCombat draft with unlockAtTick = lastHitTick + repairLock.ticks. */
export function createRepairBlockedEvent(
  tile: TileIndex,
  buildingId: BuildingId | null,
  lastHitTick: number,
  config: CombatConfig,
): CombatEventDraft {
  return {
    kind: 'repairBlockedByCombat',
    payload: { tile, buildingId, unlockAtTick: lastHitTick + config.repairLock.ticks },
  };
}
