import type {
  BlueprintKey,
  BuildConfig,
  MapConfig,
  MapState,
  MovementConfig,
  StructureLayer,
  TileIndex,
  TilePos,
} from './types';

/** `y * width + x` (MAP-01). */
export function toIndex(width: number, x: number, y: number): TileIndex {
  return y * width + x;
}

/** Inverse of `toIndex` (MAP-01). */
export function toTilePos(width: number, index: TileIndex): TilePos {
  const x = index % width;
  const y = (index - x) / width;
  return { x, y };
}

/** `"<layer>:<index>"` (MAP-21). */
export function blueprintKey(layer: StructureLayer, index: TileIndex): BlueprintKey {
  return `${layer}:${index}`;
}

/** MAP-30. Out-of-range index => false. */
export function isTilePassable(
  map: MapState,
  index: TileIndex,
  mapConfig: MapConfig,
  buildConfig: BuildConfig,
): boolean {
  if (index < 0 || index >= map.width * map.height) return false;

  const object = map.objects[index] ?? null;
  if (object !== null && !mapConfig.objects[object].passable) return false;

  const building = map.structures.building[index] ?? null;
  if (building !== null && !buildConfig.structures[building].passable) return false;

  const buildingId = map.buildingIdByTile[index] ?? -1;
  if (buildingId >= 0) {
    const instance = map.buildingsById[buildingId];
    if (instance !== undefined && !buildConfig.buildings[instance.kind].passable) return false;
  }

  return true;
}

/** MAP-31 tile speed multiplier (> 0). */
export function getTileSpeed(map: MapState, index: TileIndex, movement: MovementConfig): number {
  const terrain = map.terrain[index] ?? 'soil';
  const floorKind = map.structures.floor[index] ?? null;
  const base =
    floorKind !== null
      ? (movement.structureSpeed[floorKind] ?? 1)
      : movement.terrainSpeed[terrain];

  const buildingKind = map.structures.building[index] ?? null;
  const multiplier = buildingKind !== null ? (movement.structureSpeed[buildingKind] ?? 1) : 1;

  return base * multiplier;
}
