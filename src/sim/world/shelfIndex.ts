/**
 * Overhaul R3 물류안 A (docs/spec/foodLogistics.md WLD-190 / 191, FOOD-53): shelf index, storage rank and the binary
 * spoilage "cooled" test. Pure, read-only (ARCH-02).
 *
 * R3 1B: MINIMAL COMPILE STUBS — the R3 stage 2 implements them against src/sim/world/shelfIndex.test.ts.
 */

import type { ItemKindId } from '../items/types';
import type { MapState, TileIndex } from '../map/types';
import type { FoodLogisticsWorldApi, ShelfIndexCache, SimConfig, StoragePlace, WorldState } from './types';

/** WLD-190 STUB (R3 stage 2): empty index. */
export function computeShelfIndex(_map: MapState, _config: SimConfig): ShelfIndexCache {
  return { freezerTiles: new Int32Array(0), storageTiles: new Int32Array(0) };
}

/** WLD-191 STUB (R3 stage 2). */
export function getStorageRank(_map: MapState, _place: StoragePlace, _kind: ItemKindId, _config: SimConfig): number {
  return 0;
}

/** FOOD-53 STUB (R3 stage 2). */
export function isTileCooled(_world: WorldState, _tile: TileIndex, _config: SimConfig): boolean {
  return false;
}

const _api: Omit<FoodLogisticsWorldApi, 'inProgressCookCount'> = { computeShelfIndex, getStorageRank, isTileCooled };
void _api;
