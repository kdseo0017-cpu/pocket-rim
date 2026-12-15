import { BUILDING_KIND_IDS, STRUCTURE_LAYERS } from './types';
import type {
  Blueprint,
  BlueprintKind,
  BuildingInstance,
  BuildingKindId,
  BuildingPlacementRejectReason,
  BuildingSpec,
  BuildConfig,
  DirtyFlags,
  MapConfig,
  MapState,
  PlaceBuildingResult,
  Rotation,
  TileIndex,
  TilePos,
} from './types';
import { blueprintKey, isTilePassable, toIndex, toTilePos } from './tiles';
import { blocksBlueprint, issueAutoClearDesignations } from './autoClear';

/** `{w, h}` after applying the rotation (odd rotations swap the sides, MAP-51). */
function rotatedSize(spec: BuildingSpec, rotation: Rotation): { readonly w: number; readonly h: number } {
  return rotation === 1 || rotation === 3 ? { w: spec.size.h, h: spec.size.w } : spec.size;
}

function tilePosition(map: MapState, index: TileIndex): TilePos {
  return toTilePos(map.width, index);
}

/** MAP-50. true when `kind` is a BUILDING_KIND_IDS entry. */
export function isBuildingKind(kind: BlueprintKind): kind is BuildingKindId {
  return (BUILDING_KIND_IDS as readonly BlueprintKind[]).includes(kind);
}

/**
 * MAP-51. Footprint tiles of building `kind` anchored (top-left) at `anchor` with `rotation`:
 * rotated size (odd rotation swaps w / h), row-major ascending. null when any tile is outside the grid.
 */
export function getBuildingFootprint(
  map: MapState,
  kind: BuildingKindId,
  anchor: TilePos,
  rotation: Rotation,
  buildConfig: BuildConfig,
): readonly TileIndex[] | null {
  if (!Number.isInteger(anchor.x) || !Number.isInteger(anchor.y)) return null;

  const size = rotatedSize(buildConfig.buildings[kind], rotation);
  const tiles: TileIndex[] = [];
  for (let dy = 0; dy < size.h; dy++) {
    for (let dx = 0; dx < size.w; dx++) {
      const x = anchor.x + dx;
      const y = anchor.y + dy;
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) return null;
      tiles.push(toIndex(map.width, x, y));
    }
  }
  return tiles;
}

/** MAP-51. Front (facing) and back neighbour of a 1x1 device; -1 when outside the grid. */
export function getEmbedSides(
  map: MapState,
  tile: TileIndex,
  rotation: Rotation,
): { readonly front: TileIndex; readonly back: TileIndex } {
  const dirs: readonly (readonly [number, number])[] = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ];
  const [dx, dy] = dirs[rotation] ?? [0, 0];
  const x = tile % map.width;
  const y = (tile - x) / map.width;

  const step = (sx: number, sy: number): TileIndex => {
    const nx = x + sx;
    const ny = y + sy;
    if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) return -1;
    return ny * map.width + nx;
  };

  return { front: step(dx, dy), back: step(-dx, -dy) };
}

/** MAP-52. The completed building covering tile `index`, or null. */
export function getBuildingAt(map: MapState, index: TileIndex): BuildingInstance | null {
  if (!Number.isInteger(index) || index < 0 || index >= map.buildingIdByTile.length) return null;
  const id = map.buildingIdByTile[index] ?? -1;
  if (id < 0) return null;
  return map.buildingsById[id] ?? null;
}

/** MAP-52. Fresh occupancy cache built from `map.buildingsById`; throws Error('invalidSave') on bad data. */
export function computeBuildingIdByTile(map: MapState, buildConfig: BuildConfig): Int32Array {
  const size = map.width * map.height;
  const result = new Int32Array(size).fill(-1);
  const buildings = Object.values(map.buildingsById).sort((a, b) => a.id - b.id);

  for (const building of buildings) {
    if (!isBuildingKind(building.kind) || !(building.kind in buildConfig.buildings)) {
      throw new Error('invalidSave');
    }
    if (
      !Number.isInteger(building.rotation) ||
      building.rotation < 0 ||
      building.rotation > 3
    ) {
      throw new Error('invalidSave');
    }
    const anchorTile = building.anchorTile;
    if (!Number.isInteger(anchorTile) || anchorTile < 0 || anchorTile >= size) {
      throw new Error('invalidSave');
    }
    const footprint = getBuildingFootprint(
      map,
      building.kind,
      tilePosition(map, anchorTile),
      building.rotation,
      buildConfig,
    );
    if (footprint === null) {
      throw new Error('invalidSave');
    }
    for (const tile of footprint) {
      if (result[tile] !== -1) {
        throw new Error('invalidSave');
      }
      result[tile] = building.id;
    }
  }

  return result;
}

/** MAP-54. Tiles a blueprint occupies: [tile] for a structure, its footprint for a building. */
export function getBlueprintFootprint(
  map: MapState,
  blueprint: Blueprint,
  buildConfig: BuildConfig,
): readonly TileIndex[] {
  if (!isBuildingKind(blueprint.kind)) return [blueprint.tile];
  return (
    getBuildingFootprint(map, blueprint.kind, tilePosition(map, blueprint.tile), blueprint.rotation, buildConfig) ?? []
  );
}

/** MAP-54. Tiles a harvest / demolish target occupies. */
export function getTargetFootprint(
  map: MapState,
  index: TileIndex,
  buildConfig: BuildConfig,
): readonly TileIndex[] {
  const building = getBuildingAt(map, index);
  if (building === null) return [index];
  return (
    getBuildingFootprint(
      map,
      building.kind,
      tilePosition(map, building.anchorTile),
      building.rotation,
      buildConfig,
    ) ?? [index]
  );
}

/** MAP-54. Passable in-grid tiles 4-adjacent to the footprint, outside it, ascending, no duplicates. */
export function getAccessTiles(
  map: MapState,
  footprint: readonly TileIndex[],
  mapConfig: MapConfig,
  buildConfig: BuildConfig,
): readonly TileIndex[] {
  const width = map.width;
  const height = map.height;
  const inFootprint = new Set<TileIndex>(footprint);
  const access = new Set<TileIndex>();

  for (const tile of footprint) {
    const x = tile % width;
    const y = (tile - x) / width;
    const neighbours = [
      y > 0 ? tile - width : -1,
      x > 0 ? tile - 1 : -1,
      x < width - 1 ? tile + 1 : -1,
      y < height - 1 ? tile + width : -1,
    ];
    for (const neighbour of neighbours) {
      if (neighbour < 0 || inFootprint.has(neighbour) || access.has(neighbour)) continue;
      if (isTilePassable(map, neighbour, mapConfig, buildConfig)) access.add(neighbour);
    }
  }

  return [...access].sort((a, b) => a - b);
}

/** MAP-28. Change flags raised when a building with `spec` is completed / removed. */
export function getBuildingDirtyFlags(spec: BuildingSpec): DirtyFlags {
  return {
    nav: !spec.passable,
    room: !spec.passable || spec.roomBoundary,
    power: !spec.passable || spec.conductsPower,
  };
}

/** MAP-28. Field-wise OR; returns `a` itself when `b` adds no new flag. */
export function mergeDirtyFlags(a: DirtyFlags, b: DirtyFlags): DirtyFlags {
  if ((!b.nav || a.nav) && (!b.room || a.room) && (!b.power || a.power)) return a;
  return { nav: a.nav || b.nav, room: a.room || b.room, power: a.power || b.power };
}

/**
 * MAP-21 / MAP-53. true when the tile carries a building-layer blueprint: a wall / door blueprint on the tile
 * (`building:<tile>`) or a building blueprint whose footprint covers it.
 */
export function isTileCoveredByBuildingBlueprint(
  map: MapState,
  tile: TileIndex,
  buildConfig: BuildConfig,
): boolean {
  if (map.blueprints[blueprintKey('building', tile)] !== undefined) return true;
  return getBuildingBlueprintCovering(map, tile, buildConfig) !== undefined;
}

/**
 * PR-AC MAP-82 ⑤ / ⑦ (review fix 2026-12-15). true when some blueprint covers the tile: a `"<layer>:<tile>"` blueprint
 * of any layer or a building blueprint whose footprint holds it. Out-of-range tiles -> false.
 */
export function isTileUnderBlueprint(map: MapState, tile: TileIndex, buildConfig: BuildConfig): boolean {
  if (!Number.isInteger(tile) || tile < 0 || tile >= map.width * map.height) return false;
  if (STRUCTURE_LAYERS.some((layer) => map.blueprints[blueprintKey(layer, tile)] !== undefined)) return true;
  return getBuildingBlueprintCovering(map, tile, buildConfig) !== undefined;
}

/** MAP-22. A building-kind blueprint (not a wall / door blueprint) whose footprint covers the tile. */
export function getBuildingBlueprintCovering(
  map: MapState,
  tile: TileIndex,
  buildConfig: BuildConfig,
): Blueprint | undefined {
  for (const blueprint of Object.values(map.blueprints)) {
    if (!isBuildingKind(blueprint.kind)) continue;
    if (getBlueprintFootprint(map, blueprint, buildConfig).includes(tile)) return blueprint;
  }
  return undefined;
}

/**
 * MAP-53. Place one building blueprint. Checks run in the contract order and only the first failing reason is
 * reported; a rejected placement returns the same map object.
 */
export function placeBuildingBlueprint(
  map: MapState,
  kind: BuildingKindId,
  anchor: TilePos,
  rotation: number,
  mapConfig: MapConfig,
  buildConfig: BuildConfig,
): PlaceBuildingResult {
  const spec = buildConfig.buildings[kind];
  const reject = (reason: BuildingPlacementRejectReason): PlaceBuildingResult => ({
    map,
    placed: null,
    rejected: reason,
  });

  if (!Number.isInteger(rotation) || rotation < 0 || rotation > 3 || (!spec.rotatable && rotation !== 0)) {
    return reject('invalidRotation');
  }
  const rot = rotation as Rotation;

  const footprint = getBuildingFootprint(map, kind, anchor, rot, buildConfig);
  if (footprint === null) return reject('outOfBounds');

  // MAP-82 ①: trees / berry bushes (clearForBuild) do not block — they get auto clear designations below.
  for (const tile of footprint) {
    if (blocksBlueprint(map, tile, mapConfig)) return reject('naturalObject');
  }
  for (const tile of footprint) {
    if ((map.structures.building[tile] ?? null) !== null || (map.buildingIdByTile[tile] ?? -1) >= 0) {
      return reject('layerOccupied');
    }
  }
  for (const tile of footprint) {
    if (isTileCoveredByBuildingBlueprint(map, tile, buildConfig)) return reject('blueprintExists');
  }
  if (spec.maxPerBase !== null) {
    const completed = Object.values(map.buildingsById).filter((building) => building.kind === kind).length;
    const blueprinted = Object.values(map.blueprints).filter((blueprint) => blueprint.kind === kind).length;
    if (completed + blueprinted >= spec.maxPerBase) return reject('maxPerBase');
  }
  if (spec.wallEmbedded) {
    const anchorIndex = toIndex(map.width, anchor.x, anchor.y);
    const { front, back } = getEmbedSides(map, anchorIndex, rot);
    if (front === -1 || back === -1) return reject('embedSideBlocked');
    if (!isTilePassable(map, front, mapConfig, buildConfig) || !isTilePassable(map, back, mapConfig, buildConfig)) {
      return reject('embedSideBlocked');
    }
  }

  const anchorIndex = toIndex(map.width, anchor.x, anchor.y);
  const key = blueprintKey('building', anchorIndex);
  return {
    map: {
      ...map,
      blueprints: {
        ...map.blueprints,
        [key]: { kind, tile: anchorIndex, rotation: rot, delivered: {}, workDone: 0 },
      },
      // MAP-82 ② / ③: one auto clear designation per plant tile of the footprint (row-major).
      designations: issueAutoClearDesignations(map, footprint, mapConfig),
      lastPlacement: [key],
    },
    placed: key,
    rejected: null,
  };
}
