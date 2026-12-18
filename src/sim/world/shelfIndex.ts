/**
 * Overhaul R3 물류안 A (docs/spec/foodLogistics.md WLD-190 / 191, FOOD-53): shelf index, storage rank and the binary
 * spoilage "cooled" test. Pure, read-only (ARCH-02). Logic reads `StructureSpec.shelf` only (ARCH-18).
 */

import type { ItemKindId } from '../items/types';
import type { MapState, TileIndex } from '../map/types';
import type { FoodLogisticsWorldApi, ShelfIndexCache, SimConfig, StoragePlace, WorldState } from './types';

/** WLD-190 freezer / storage rack tiles, each by hatch Manhattan distance then tile index. */
export function computeShelfIndex(map: MapState, config: SimConfig): ShelfIndexCache {
  const width = map.width;
  const hx = map.hatchIndex % width;
  const hy = Math.floor(map.hatchIndex / width);
  const freezer: number[] = [];
  const storage: number[] = [];
  const building = map.structures.building;
  for (let tile = 0; tile < building.length; tile++) {
    const kind = building[tile];
    if (kind === null || kind === undefined) continue;
    const shelf = config.build.structures[kind].shelf;
    if (shelf === undefined) continue;
    (shelf.cooling ? freezer : storage).push(tile);
  }
  const dist = (t: number): number => Math.abs((t % width) - hx) + Math.abs(Math.floor(t / width) - hy);
  const order = (a: number, b: number): number => dist(a) - dist(b) || a - b;
  freezer.sort(order);
  storage.sort(order);
  return { freezerTiles: Int32Array.from(freezer), storageTiles: Int32Array.from(storage) };
}

/** WLD-191 rank of an item of `kind` at `place` (see FoodLogisticsWorldApi). */
export function getStorageRank(map: MapState, place: StoragePlace, kind: ItemKindId, config: SimConfig): number {
  const perishable = config.item.items[kind].spoilageGroup !== 'none';
  const rules = config.world.storage.rank;
  if (place.kind === 'storage') return perishable ? rules.hatch.perishable : rules.hatch.nonPerishable;
  const structure = map.structures.building[place.tile] ?? null;
  const shelf = structure === null ? undefined : config.build.structures[structure].shelf;
  if (shelf === undefined) return perishable ? rules.ground.perishable : rules.ground.nonPerishable;
  return (perishable ? shelf.perishableRank : shelf.nonPerishableRank) ?? 0;
}

/**
 * 개편 R7 WLD-273 (R7 독립 검수 B3) rank of a ground stack where it lies: a supply crate stack (`inCrate`) ranks as the
 * ground wherever it lies (never as the rack under it), so it is always hauled out.
 */
export function getItemStorageRank(
  map: MapState,
  item: { readonly tile: TileIndex; readonly itemKind: ItemKindId; readonly inCrate?: true },
  config: SimConfig,
): number {
  if (item.inCrate !== true) return getStorageRank(map, { kind: 'tile', tile: item.tile }, item.itemKind, config);
  const rules = config.world.storage.rank;
  return config.item.items[item.itemKind].spoilageGroup !== 'none' ? rules.ground.perishable : rules.ground.nonPerishable;
}

/** FOOD-53 the tile's structure has `shelf.cooling` and its cold hold is > 0. */
export function isTileCooled(world: WorldState, tile: TileIndex, config: SimConfig): boolean {
  const structure = world.map.structures.building[tile] ?? null;
  if (structure === null || config.build.structures[structure].shelf?.cooling !== true) return false;
  return (world.coolingBuffer.values[tile] ?? 0) > 0;
}

const _api: Omit<FoodLogisticsWorldApi, 'inProgressCookCount'> = { computeShelfIndex, getStorageRank, isTileCooled };
void _api;
