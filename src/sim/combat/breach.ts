/**
 * CMB-40~44 anti-cheese B: wide-route test, bait pillar, contact breach and the repair lock (PR-W3-1).
 *
 * PHASE-1 COMPILE STUB (PR-W3-1 1단계): placeholder bodies so that `npm run typecheck` stays at 0 errors while the RED
 * tests describe the contract (`docs/spec/combat.md`). The phase-2 worker replaces every body.
 */

import type { BuildingId } from '../map/types';
import type { CombatConfig, CombatEventDraft, CombatGrid, ContactBreachInput, ContactBreachResult, TileIndex } from './types';

/** CMB-40 (stub: all 0). */
export function computeWideTiles(grid: CombatGrid, _config: CombatConfig): Uint8Array {
  return new Uint8Array(grid.width * grid.height);
}

/** CMB-40 (stub: true). */
export function wideRouteExists(
  _grid: CombatGrid,
  _sources: readonly TileIndex[],
  _goals: readonly TileIndex[],
  _config: CombatConfig,
): boolean {
  return true;
}

/** CMB-41 (stub: true). */
export function isBaitPillar(_grid: CombatGrid, _tile: TileIndex): boolean {
  return true;
}

/** CMB-42 (stub: no breach). */
export function planContactBreach(_input: ContactBreachInput, _config: CombatConfig): ContactBreachResult {
  return { tiles: [], debrisTiles: [], event: null };
}

/** CMB-44 (stub: false). */
export function isRepairLockedByCombat(_lastHitTick: number | null, _tick: number, _config: CombatConfig): boolean {
  return false;
}

/** CMB-44 (stub: unlockAtTick 0). */
export function createRepairBlockedEvent(
  tile: TileIndex,
  buildingId: BuildingId | null,
  _lastHitTick: number,
  _config: CombatConfig,
): CombatEventDraft {
  return { kind: 'repairBlockedByCombat', payload: { tile, buildingId, unlockAtTick: 0 } };
}
