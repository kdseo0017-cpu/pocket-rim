/**
 * PR-R structure health · roof support · faction traversal (MAP-70~74). SSOT: `docs/spec/map.md` §4-9.
 *
 * HP features = building-layer structures with maxHp and completed buildings; damaged ones are recorded sparsely in
 * `map.structureHp` (key = tile / anchor tile). Pure: inputs are never mutated, unchanged results return the same map.
 */

import { getBuildingAt, getBuildingFootprint, mergeDirtyFlags } from './buildings';
import { blueprintKey, isTilePassable, toTilePos } from './tiles';
import { withdrawAutoClear } from './autoClearWithdraw';
import type {
  Blueprint,
  BlueprintKey,
  BuildConfig,
  BuildingKindId,
  CollapseRoofsResult,
  DamageStructureResult,
  Designation,
  DesignationKey,
  MapConfig,
  MapObjectId,
  MapState,
  NavFaction,
  StructureHealth,
  StructureKind,
  TileIndex,
  TileTraversal,
} from './types';

/** MAP-57 the object left on every tile of a destroyed feature. */
const DEBRIS_ID: MapObjectId = 'debris';

interface HpFeature {
  readonly key: DesignationKey;
  readonly maxHp: number;
  readonly kind: StructureKind | BuildingKindId;
  readonly tiles: readonly TileIndex[];
  readonly isBuilding: boolean;
  readonly buildingId: number;
}

function inRange(map: MapState, tile: TileIndex): boolean {
  return Number.isInteger(tile) && tile >= 0 && tile < map.width * map.height;
}

/** The MAP-70 HP feature on `tile` (structure with maxHp, else the covering building), or null. */
function findFeature(map: MapState, tile: TileIndex, buildConfig: BuildConfig): HpFeature | null {
  if (!inRange(map, tile)) return null;
  const structure = map.structures.building[tile] ?? null;
  if (structure !== null) {
    const maxHp = buildConfig.structures[structure].maxHp;
    if (maxHp !== undefined) {
      return { key: String(tile), maxHp, kind: structure, tiles: [tile], isBuilding: false, buildingId: -1 };
    }
  }
  const building = getBuildingAt(map, tile);
  if (building === null) return null;
  const spec = buildConfig.buildings[building.kind];
  const tiles =
    getBuildingFootprint(map, building.kind, toTilePos(map.width, building.anchorTile), building.rotation, buildConfig) ??
    [];
  return { key: String(building.anchorTile), maxHp: spec.maxHp, kind: building.kind, tiles, isBuilding: true, buildingId: building.id };
}

export function getStructureHealthAt(map: MapState, tile: TileIndex, buildConfig: BuildConfig): StructureHealth | null {
  const feature = findFeature(map, tile, buildConfig);
  if (feature === null) return null;
  return { key: feature.key, hp: map.structureHp[feature.key] ?? feature.maxHp, maxHp: feature.maxHp };
}

export function damageStructureAt(
  map: MapState,
  tile: TileIndex,
  amount: number,
  _mapConfig: MapConfig,
  buildConfig: BuildConfig,
): DamageStructureResult {
  const none: DamageStructureResult = { map, applied: 0, destroyed: null, cancelledBlueprints: [] };
  if (!Number.isFinite(amount) || amount <= 0) return none;
  const feature = findFeature(map, tile, buildConfig);
  if (feature === null) return none;

  const hp = map.structureHp[feature.key] ?? feature.maxHp;
  const newHp = hp - amount;
  if (newHp > 0) {
    return {
      map: { ...map, structureHp: { ...map.structureHp, [feature.key]: newHp } },
      applied: amount,
      destroyed: null,
      cancelledBlueprints: [],
    };
  }

  const tiles = [...feature.tiles].sort((a, b) => a - b);
  const structureHp: Record<DesignationKey, number> = { ...map.structureHp };
  const designations: Record<DesignationKey, Designation> = { ...map.designations };
  const objects = [...map.objects];
  for (const t of tiles) {
    delete structureHp[String(t)];
    delete designations[String(t)];
    objects[t] = DEBRIS_ID;
  }
  delete structureHp[feature.key];
  delete designations[feature.key];

  // MAP-71 S2: drop the facing entry of a destroyed fortification; cancel upgrade (building-layer) blueprints on the tiles.
  let facingByTile = map.facingByTile;
  if (map.facingByTile[feature.key] !== undefined) {
    const copy: Record<DesignationKey, number> = { ...map.facingByTile };
    delete copy[feature.key];
    facingByTile = copy;
  }
  const cancelledBlueprints: Blueprint[] = [];
  const blueprints: Record<BlueprintKey, Blueprint> = { ...map.blueprints };
  for (const t of tiles) {
    const bpKey = blueprintKey('building', t);
    const bp = blueprints[bpKey];
    if (bp !== undefined) {
      cancelledBlueprints.push(bp);
      delete blueprints[bpKey];
    }
  }

  let next: MapState;
  if (feature.isBuilding) {
    const buildingsById = { ...map.buildingsById };
    delete buildingsById[feature.buildingId];
    const buildingIdByTile = new Int32Array(map.buildingIdByTile);
    for (const t of tiles) buildingIdByTile[t] = -1;
    next = { ...map, buildingsById, buildingIdByTile };
  } else {
    const layerArray = [...map.structures.building];
    layerArray[tile] = null;
    next = { ...map, structures: { ...map.structures, building: layerArray } };
  }

  return {
    map: {
      ...next,
      objects,
      structureHp,
      designations,
      facingByTile,
      blueprints: cancelledBlueprints.length > 0 ? blueprints : map.blueprints,
      dirtyFlags: mergeDirtyFlags(map.dirtyFlags, { nav: true, room: true, power: true }),
    },
    applied: hp,
    destroyed: { key: feature.key, kind: feature.kind, tiles },
    cancelledBlueprints,
  };
}

export function repairStructureAt(map: MapState, key: DesignationKey, amount: number, buildConfig: BuildConfig): MapState {
  if (!(amount > 0) || !Number.isFinite(amount)) return map;
  const current = map.structureHp[key];
  if (current === undefined) return map;
  const tile = Number(key);
  const feature = findFeature(map, tile, buildConfig);
  if (feature === null || feature.key !== key) return map;

  const hp = current + amount;
  const structureHp: Record<DesignationKey, number> = { ...map.structureHp };
  if (hp >= feature.maxHp) delete structureHp[key];
  else structureHp[key] = hp;
  return { ...map, structureHp };
}

/** MAP-72: is `t` a support tile (completed features only)? */
function isSupportTile(map: MapState, t: TileIndex, mapConfig: MapConfig, buildConfig: BuildConfig): boolean {
  const object = map.objects[t] ?? null;
  if (object !== null && mapConfig.objects[object].roofSupport === true) return true;
  const structure = map.structures.building[t] ?? null;
  if (structure !== null && buildConfig.structures[structure].roofSupport === true) return true;
  const buildingId = map.buildingIdByTile[t] ?? -1;
  if (buildingId >= 0) {
    const instance = map.buildingsById[buildingId];
    if (instance !== undefined && buildConfig.buildings[instance.kind].roofSupport === true) return true;
  }
  return false;
}

/** All MAP-72 support tiles (completed features only). */
function collectSupportTiles(map: MapState, mapConfig: MapConfig, buildConfig: BuildConfig): TileIndex[] {
  const size = map.width * map.height;
  const result: TileIndex[] = [];
  for (let t = 0; t < size; t++) if (isSupportTile(map, t, mapConfig, buildConfig)) result.push(t);
  return result;
}

export function computeRoofSupportMask(map: MapState, mapConfig: MapConfig, buildConfig: BuildConfig): Uint8Array {
  const { width, height } = map;
  const mask = new Uint8Array(width * height);
  const supports = collectSupportTiles(map, mapConfig, buildConfig);
  if (supports.length === 0) return mask;

  const range = buildConfig.roofSupport.rangeTiles;
  const reach = Math.floor(range);
  const rangeSq = range * range;
  const offsets: { dx: number; dy: number }[] = [];
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      if (dx * dx + dy * dy <= rangeSq) offsets.push({ dx, dy });
    }
  }

  for (const s of supports) {
    const sx = s % width;
    const sy = (s - sx) / width;
    for (const { dx, dy } of offsets) {
      const x = sx + dx;
      const y = sy + dy;
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      mask[y * width + x] = 1;
    }
  }
  return mask;
}

export function isRoofSupported(mask: ArrayLike<number>, tile: TileIndex): boolean {
  return mask[tile] === 1;
}

export function collapseUnsupportedRoofs(map: MapState, mapConfig: MapConfig, buildConfig: BuildConfig): CollapseRoofsResult {
  const { width, height } = map;
  const size = width * height;
  const roofTiles: TileIndex[] = [];
  for (let t = 0; t < size; t++) if ((map.structures.roof[t] ?? null) !== null) roofTiles.push(t);
  const roofBlueprintTiles: TileIndex[] = [];
  for (const key of Object.keys(map.blueprints)) {
    if (!key.startsWith('roof:')) continue;
    const t = Number(key.slice(5));
    if (Number.isInteger(t) && t >= 0 && t < size && blueprintKey('roof', t) === key) roofBlueprintTiles.push(t);
  }
  roofBlueprintTiles.sort((a, b) => a - b);
  if (roofTiles.length === 0 && roofBlueprintTiles.length === 0) {
    return { map, collapsedTiles: [], cancelledRoofBlueprints: [], withdrawn: [] };
  }

  const range = buildConfig.roofSupport.rangeTiles;
  const reach = Math.floor(range);
  const rangeSq = range * range;
  // Nearest offsets first: a roof is usually next to its wall, so the search stops after a few probes.
  const offsets: { dx: number; dy: number; d: number }[] = [];
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const d = dx * dx + dy * dy;
      if (d <= rangeSq) offsets.push({ dx, dy, d });
    }
  }
  offsets.sort((a, b) => a.d - b.d || a.dy - b.dy || a.dx - b.dx);
  const supported = (t: TileIndex): boolean => {
    const tx = t % width;
    const ty = (t - tx) / width;
    for (const { dx, dy } of offsets) {
      const x = tx + dx;
      const y = ty + dy;
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      if (isSupportTile(map, y * width + x, mapConfig, buildConfig)) return true;
    }
    return false;
  };

  const collapsedTiles = roofTiles.filter((t) => !supported(t));
  const cancelledRoofBlueprints: Blueprint[] = [];
  const blueprints: Record<BlueprintKey, Blueprint> = { ...map.blueprints };
  for (const t of roofBlueprintTiles) {
    if (supported(t)) continue;
    const key = blueprintKey('roof', t);
    const blueprint = blueprints[key];
    if (blueprint !== undefined) {
      cancelledRoofBlueprints.push(blueprint);
      delete blueprints[key];
    }
  }

  if (collapsedTiles.length === 0 && cancelledRoofBlueprints.length === 0) {
    return { map, collapsedTiles, cancelledRoofBlueprints, withdrawn: [] };
  }
  // PR-AC MAP-82 ⑤ (review fix 2026-12-15): a roof blueprint over a tree / bush took its autoClear designation with it.
  const { designations, withdrawn } =
    cancelledRoofBlueprints.length > 0
      ? withdrawAutoClear({ ...map, blueprints }, cancelledRoofBlueprints, buildConfig)
      : { designations: map.designations, withdrawn: [] };

  let next: MapState = map;
  if (collapsedTiles.length > 0) {
    const roof = [...map.structures.roof];
    for (const t of collapsedTiles) roof[t] = null;
    next = {
      ...next,
      structures: { ...next.structures, roof },
      dirtyFlags: mergeDirtyFlags(next.dirtyFlags, { nav: false, room: true, power: false }),
    };
  }
  if (cancelledRoofBlueprints.length > 0) next = { ...next, blueprints, designations };
  return { map: next, collapsedTiles, cancelledRoofBlueprints, withdrawn };
}

export function getTileTraversal(
  map: MapState,
  tile: TileIndex,
  faction: NavFaction,
  mapConfig: MapConfig,
  buildConfig: BuildConfig,
): TileTraversal {
  if (!inRange(map, tile)) return 'blocked';
  if (faction === 'colonist') return isTilePassable(map, tile, mapConfig, buildConfig) ? 'open' : 'blocked';

  const object = map.objects[tile] ?? null;
  if (object !== null && !mapConfig.objects[object].passable) return 'blocked';

  const structure = map.structures.building[tile] ?? null;
  if (structure !== null) {
    const spec = buildConfig.structures[structure];
    if (!(spec.enemyPassable ?? spec.passable)) return spec.maxHp !== undefined ? 'breakable' : 'blocked';
  }

  const building = getBuildingAt(map, tile);
  if (building !== null) {
    const spec = buildConfig.buildings[building.kind];
    if (!(spec.enemyPassable ?? spec.passable)) return 'breakable';
  }
  return 'open';
}
