import type { BlueprintKey, BuildingId, ResourceId, TileIndex } from '../../map/types';
import type { ItemId, TargetKey } from './entities';

/**
 * Jobs (finite state machine per colonist, WLD-41~52).
 * Goal tiles per stage (access tiles = MAP-54 getAccessTiles):
 *   harvest (travel)          -> access tiles of getTargetFootprint(target)
 *   build (travel)            -> access tiles of the blueprint footprint (getBlueprintFootprint)
 *   deliver toStorage         -> [map.hatchIndex];  deliver toSite -> access tiles of the blueprint footprint
 *   haul toItem               -> [item.tile];       haul toStorage  -> [map.hatchIndex]
 *   refuel toStorage          -> [map.hatchIndex];  refuel toSite   -> access tiles of the building footprint
 *   repair (travel)           -> access tiles of the building footprint (getBuildingFootprint)
 *   move                      -> [goal]
 * `reservedKey` is the reservation the job holds (null = none).
 */
export interface HarvestJob {
  readonly kind: 'harvest';
  readonly reservedKey: TargetKey;
  readonly target: TileIndex;
  readonly stage: 'travel' | 'work';
}

export interface BuildJob {
  readonly kind: 'build';
  readonly reservedKey: TargetKey;
  readonly blueprintKey: BlueprintKey;
  readonly target: TileIndex;
  readonly stage: 'travel' | 'work';
}

export interface DeliverJob {
  readonly kind: 'deliver';
  readonly reservedKey: TargetKey;
  readonly blueprintKey: BlueprintKey;
  readonly target: TileIndex;
  readonly resource: ResourceId;
  /** Claimed amount (WLD-44). While stage === 'toStorage' it counts as a storage claim. */
  readonly amount: number;
  readonly stage: 'toStorage' | 'toSite';
}

export interface HaulJob {
  readonly kind: 'haul';
  /** `item:<itemId>` until pick-up, then null. */
  readonly reservedKey: TargetKey | null;
  readonly itemId: ItemId;
  readonly stage: 'toItem' | 'toStorage';
}

export interface MoveJob {
  readonly kind: 'move';
  readonly reservedKey: null;
  readonly goal: TileIndex;
}

/**
 * WLD-55 (PWR-15) refuel: shelter fuel -> a fuel generator. Work type = `WorkConfig.hauling.workType` (no skill).
 * While stage === 'toStorage' `amount` counts as a storage claim of the generator's `fuelItem` (like DeliverJob).
 */
export interface RefuelJob {
  readonly kind: 'refuel';
  /** `refuel:<buildingId>`. */
  readonly reservedKey: TargetKey;
  readonly buildingId: BuildingId;
  /** Claimed fuel units (integer >= 1). */
  readonly amount: number;
  readonly stage: 'toStorage' | 'toSite';
}

/**
 * WLD-56 (PWR-31) repair of a broken building. Work type + skill = `WorkConfig.construction`. `workDone` grows by
 * the WLD-46 work speed every tick of stage 'work' until it reaches `PowerConfig.repair.workTicks`.
 */
export interface RepairJob {
  readonly kind: 'repair';
  /** `repair:<buildingId>`. */
  readonly reservedKey: TargetKey;
  readonly buildingId: BuildingId;
  readonly stage: 'travel' | 'work';
  readonly workDone: number;
}

export type Job = HarvestJob | BuildJob | DeliverJob | HaulJob | MoveJob | RefuelJob | RepairJob;
