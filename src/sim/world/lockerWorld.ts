/**
 * 개편 R5 combat locker hub · power lever read-only queries (world.md §4-22 WLD-200~213). Contract: LockerWorldApi
 * (./types/api.ts). Pure: no state / rng change.
 *
 * TODO(R5 stage 2): 1B compile stubs — every query returns its "nothing there" value. Replace the bodies.
 */

import type { BuildingId, BuildingInstance } from '../map/types';
import type { ColonistId, CombatPowerSwitchUi, LockerCraftSlot, SimConfig, WorldState } from './types';

const EMPTY_SLOT: LockerCraftSlot = { recipe: null, count: 0, workDone: 0 };

/** WLD-200 / 208. TODO(R5 stage 2): stub. */
export function hasCompletedCombatLocker(_world: WorldState, _config: SimConfig): boolean {
  return false;
}

/** WLD-200. TODO(R5 stage 2): stub. */
export function hasCompletedPowerPanel(_world: WorldState, _config: SimConfig): boolean {
  return false;
}

/** WLD-202 / 207 / ORD-72. TODO(R5 stage 2): stub. */
export function getHighestLockerTier(_world: WorldState, _config: SimConfig): number {
  return 0;
}

/** WLD-206. TODO(R5 stage 2): stub. */
export function readLockerCraftSlots(_building: BuildingInstance): readonly [LockerCraftSlot, LockerCraftSlot] {
  return [EMPTY_SLOT, EMPTY_SLOT];
}

/** WLD-203 / 204. TODO(R5 stage 2): stub. */
export function canSwapAtLocker(_world: WorldState, _config: SimConfig, _lockerId: BuildingId): boolean {
  return false;
}

/** WLD-205. TODO(R5 stage 2): stub. */
export function isGearReleaseImmediate(_world: WorldState, _config: SimConfig, _colonistId: ColonistId): boolean {
  return false;
}

/** WLD-206. TODO(R5 stage 2): stub. */
export function isLockerCraftPaused(_world: WorldState): boolean {
  return false;
}

/** ORD-72. TODO(R5 stage 2): stub. */
export function getCombatPowerSwitchUi(_world: WorldState, _config: SimConfig): CombatPowerSwitchUi {
  return 'hidden';
}

/** WLD-208 / STY-63. TODO(R5 stage 2): stub. */
export function getFirstRaidLockerWarning(_world: WorldState, _config: SimConfig): boolean {
  return false;
}
