import { computeBuildingIdByTile, computeRooms, getStructureHealthAt } from '../map';
import type { MapObjectId, MapState, StructureKind, StructureLayer, TerrainId } from '../map/types';
import { STRUCTURE_LAYERS } from '../map/types';
import { computePowerGrid } from '../power';
import { buildNav } from './create';
import { decodeRle, decodeSparseLayer, isPlainObject, omit } from './saveCodec';
import { migrateSave } from './saveMigrations';
import type { SimConfig, WorldState } from './types';

export { decodeRle, encodeRle, fillSaveDefaults, serializeWorld } from './saveCodec';
export { migrateSave } from './saveMigrations';

/**
 * PR-R WLD-97: config normalisation of the structure HP record — entries at or above the feature's maxHp are dropped
 * (the configured maxHp may have shrunk; invariant 0 < hp < maxHp). migrateSave already checked the keys and values;
 * a key whose feature the config does not know is still invalidSave. The same map is returned when nothing drops.
 */
function normalizeStructureHp(map: MapState, config: SimConfig): MapState {
  const kept: Record<string, number> = {};
  let dropped = false;
  for (const [key, hp] of Object.entries(map.structureHp)) {
    const health = getStructureHealthAt(map, Number(key), config.build);
    if (health === null || health.key !== key) throw new Error('invalidSave');
    if (hp >= health.maxHp) dropped = true;
    else kept[key] = hp;
  }
  return dropped ? { ...map, structureHp: kept } : map;
}

/** WLD-82/83: decode the saved map layers and rebuild the derived caches. */
export function deserializeSave(raw: unknown, config: SimConfig): WorldState {
  const saved = migrateSave(raw).world;
  const savedMap = saved.map;
  const { width, height } = savedMap;
  if (typeof width !== 'number' || typeof height !== 'number' || !Number.isInteger(width) || !Number.isInteger(height)) {
    throw new Error('invalidSave');
  }
  if (width < 1 || height < 1) throw new Error('invalidSave');
  const length = width * height;

  const structures = savedMap.structures;
  if (!isPlainObject(structures)) throw new Error('invalidSave');
  const decodedStructures = {} as Record<StructureLayer, (StructureKind | null)[]>;
  for (const layer of STRUCTURE_LAYERS) {
    const sparse = structures[layer];
    if (!isPlainObject(sparse)) throw new Error('invalidSave');
    decodedStructures[layer] = decodeSparseLayer(sparse, length);
  }
  if (!isPlainObject(savedMap.buildingsById) || !isPlainObject(savedMap.zonesById)) {
    throw new Error('invalidSave');
  }

  const decodedMap: Omit<MapState, 'roomIdByTile' | 'rooms' | 'buildingIdByTile'> = {
    ...omit(savedMap, ['terrain', 'objects', 'structures']),
    terrain: decodeRle<TerrainId>(savedMap.terrain, length),
    objects: decodeRle<MapObjectId | null>(savedMap.objects, length),
    structures: decodedStructures,
  };
  const mapBase: MapState = {
    ...decodedMap,
    roomIdByTile: new Int32Array(0),
    rooms: [],
    buildingIdByTile: new Int32Array(0),
  };
  const buildingIdByTile = computeBuildingIdByTile(mapBase, config.build);
  const withBuildings: MapState = normalizeStructureHp({ ...mapBase, buildingIdByTile }, config);
  const map: MapState = {
    ...withBuildings,
    ...computeRooms(withBuildings, config.map, config.build),
  };
  // WLD-80 / WLD-130: the derived combatNav is never loaded — the key is absent after load (rebuilt in a raid).
  return {
    ...(omit(saved as unknown as Record<string, unknown>, ['combatNav']) as unknown as typeof saved),
    map,
    nav: buildNav(map, config),
    powerGrid: computePowerGrid(map, config.build, config.power),
  };
}
