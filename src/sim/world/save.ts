import { coverage } from "./realtime";
import { computeShelfIndex } from './shelfIndex';
import { validateFoodLogisticsSave } from './saveValidateFood';
import type { RoomLightCache } from "../power/types";
import {
  computeFunctionalRooms,
  computeBuildingIdByTile,
  computeRooms,
  getStructureHealthAt,
} from "../map";
import type {
  BuildingKindId,
  MapObjectId,
  MapState,
  StructureKind,
  StructureLayer,
  TerrainId,
} from "../map/types";
import { STRUCTURE_LAYERS } from "../map/types";
import { computePowerGrid } from "../power";
import { buildNav } from "./create";
import { decodeRle, decodeSparseLayer, isPlainObject, omit } from "./saveCodec";
import { checkSave } from "./saveEnvelope";
import { validateHubSave } from './saveValidateCombat';
import type { SimConfig, WorldState } from "./types";

export { decodeRle, encodeRle, serializeWorld } from "./saveCodec";
export { checkSave, readSaveEnvelope } from "./saveEnvelope";

/**
 * PR-R WLD-97: config normalisation of the structure HP record — entries at or above the feature's maxHp are dropped
 * (the configured maxHp may have shrunk; invariant 0 < hp < maxHp). checkSave already checked the keys and values;
 * a key whose feature the config does not know is still invalidSave. The same map is returned when nothing drops.
 */
function normalizeStructureHp(map: MapState, config: SimConfig): MapState {
  const kept: Record<string, number> = {};
  let dropped = false;
  for (const [key, hp] of Object.entries(map.structureHp)) {
    const health = getStructureHealthAt(map, Number(key), config.build);
    if (health === null) {
      // 개편 R5 MAP-121: an invulnerable hub has no HP feature, but an old save may still carry a valid-shaped entry.
      const building = map.buildingsById[map.buildingIdByTile[Number(key)] ?? -1];
      const invulnerable =
        building !== undefined &&
        String(building.anchorTile) === key &&
        config.build.buildings[building.kind].invulnerable === true;
      if (!invulnerable) throw new Error("invalidSave");
      const maxHp = config.build.buildings[building.kind].maxHp;
      if (hp >= maxHp) dropped = true;
      else kept[key] = hp;
      continue;
    }
    if (health.key !== key) throw new Error("invalidSave");
    if (hp >= health.maxHp) dropped = true;
    else kept[key] = hp;
  }
  return dropped ? { ...map, structureHp: kept } : map;
}

const isIntIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= min &&
  value <= max;
/** CARDINAL_BIT masks are 4 bits; a gate holds exactly one. */
const MASK_MAX = 15;
const isSingleBit = (mask: number): boolean =>
  mask > 0 && (mask & (mask - 1)) === 0;

/**
 * PR-S S2 WLD-98 fortification checks (config needed for the fortification role, like WLD-97): every saved structure /
 * blueprint kind is known to the config (an old `firingPlatform` → invalidSave); `facingByTile` keys are canonical
 * in-grid tile indices holding a building-layer fortification, values 0..15 integers, a gate exactly one bit, and
 * every fortification tile has its entry (MAP-76 invariant); a blueprint `facing` is a 0..15 integer; an `edgeWait`
 * is { from, to in-grid integers, kind climb | descend, readyAtTick integer }. Anything else → invalidSave.
 * PR-AC WLD-98 (MAP-82): a designation's optional `autoClear` key, when present, is exactly `true` (v13 unchanged).
 */
function validateFortificationSave(
  map: MapState,
  movementById: unknown,
  config: SimConfig,
): void {
  const length = map.width * map.height;
  for (const layer of STRUCTURE_LAYERS) {
    for (const kind of map.structures[layer]) {
      if (kind !== null && config.build.structures[kind] === undefined)
        throw new Error("invalidSave");
    }
  }
  for (const blueprint of Object.values(map.blueprints) as unknown[]) {
    if (!isPlainObject(blueprint)) throw new Error("invalidSave");
    const kind = blueprint.kind as string;
    if (
      config.build.structures[kind as StructureKind] === undefined &&
      config.build.buildings[kind as BuildingKindId] === undefined
    ) {
      throw new Error("invalidSave");
    }
    if ("facing" in blueprint && !isIntIn(blueprint.facing, 0, MASK_MAX))
      throw new Error("invalidSave");
  }
  const designations: unknown = map.designations;
  if (isPlainObject(designations)) {
    for (const designation of Object.values(designations)) {
      if (
        isPlainObject(designation) &&
        "autoClear" in designation &&
        designation.autoClear !== true
      )
        throw new Error("invalidSave");
    }
  }

  const facingByTile: unknown = map.facingByTile;
  if (!isPlainObject(facingByTile)) throw new Error("invalidSave");
  for (const [key, value] of Object.entries(facingByTile)) {
    const tile = Number(key);
    if (!isIntIn(tile, 0, length - 1) || String(tile) !== key)
      throw new Error("invalidSave");
    const kind = map.structures.building[tile] ?? null;
    const role =
      kind === null ? undefined : config.build.structures[kind].fortification;
    if (role === undefined || !isIntIn(value, 0, MASK_MAX))
      throw new Error("invalidSave");
    if (role === "gate" && !isSingleBit(value)) throw new Error("invalidSave");
  }
  map.structures.building.forEach((kind, tile) => {
    if (
      kind !== null &&
      config.build.structures[kind].fortification !== undefined &&
      !(String(tile) in facingByTile)
    ) {
      throw new Error("invalidSave");
    }
  });

  if (!isPlainObject(movementById)) throw new Error("invalidSave");
  for (const movement of Object.values(movementById)) {
    if (!isPlainObject(movement) || !("edgeWait" in movement)) continue;
    const wait = movement.edgeWait;
    if (
      !isPlainObject(wait) ||
      !isIntIn(wait.from, 0, length - 1) ||
      !isIntIn(wait.to, 0, length - 1) ||
      (wait.kind !== "climb" && wait.kind !== "descend") ||
      typeof wait.readyAtTick !== "number" ||
      !Number.isInteger(wait.readyAtTick)
    ) {
      throw new Error("invalidSave");
    }
  }
}

/** WLD-82/83: decode the saved map layers and rebuild the derived caches. */
export function deserializeSave(raw: unknown, config: SimConfig): WorldState {
  const saved = checkSave(raw).world;
  // Overhaul R3 WLD-195: food / logistics fields (shape and range, config-bound maxTarget).
  validateFoodLogisticsSave(saved as unknown as Record<string, unknown>, config);
  // 개편 R5 WLD-210: hub blueprints / locker craft state (config-bound).
  validateHubSave(saved as unknown as Record<string, unknown>, config);
  const savedMap = saved.map;
  const { width, height } = savedMap;
  if (
    typeof width !== "number" ||
    typeof height !== "number" ||
    !Number.isInteger(width) ||
    !Number.isInteger(height)
  ) {
    throw new Error("invalidSave");
  }
  if (width < 1 || height < 1) throw new Error("invalidSave");
  const length = width * height;

  const structures = savedMap.structures;
  if (!isPlainObject(structures)) throw new Error("invalidSave");
  const decodedStructures = {} as Record<
    StructureLayer,
    (StructureKind | null)[]
  >;
  for (const layer of STRUCTURE_LAYERS) {
    const sparse = structures[layer];
    if (!isPlainObject(sparse)) throw new Error("invalidSave");
    decodedStructures[layer] = decodeSparseLayer(sparse, length);
  }
  if (!isPlainObject(savedMap.buildingsById)) {
    throw new Error("invalidSave");
  }

  for (const b of Object.values(savedMap.buildingsById)) {
    if (!Object.hasOwn(config.build.buildings, b.kind))
      throw new Error("invalidSave");
  }
  const decodedMap: Omit<
    MapState,
    "roomIdByTile" | "enclosedDoors" | "rooms" | "buildingIdByTile"
  > = {
    ...omit(savedMap, ["terrain", "objects", "structures"]),
    terrain: decodeRle<TerrainId>(savedMap.terrain, length),
    objects: decodeRle<MapObjectId | null>(savedMap.objects, length),
    structures: decodedStructures,
  };
  const mapBase: MapState = {
    ...decodedMap,
    enclosedDoors: [],
    roomIdByTile: new Int32Array(0),
    rooms: [],
    buildingIdByTile: new Int32Array(0),
  };
  // PR-S S2 WLD-98: fortification state (also rejects kinds the config does not know).
  validateFortificationSave(mapBase, saved.movementById, config);
  const buildingIdByTile = computeBuildingIdByTile(mapBase, config.build);
  const withBuildings: MapState = normalizeStructureHp(
    { ...mapBase, buildingIdByTile },
    config,
  );
  const map: MapState = {
    ...withBuildings,
    ...computeRooms(withBuildings, config.map, config.build),
  };
  // WLD-80 / WLD-130: the derived combatNav is never loaded — the key is absent after load (rebuilt in a raid).
  const thermalBuffer = {
    values: new Float32Array(length),
    activeBits: new Uint32Array(Math.ceil(length / 32)),
  };
  for (const [key, value] of Object.entries(saved.thermalBuffer)) {
    const t = Number(key);
    thermalBuffer.values[t] = value;
    thermalBuffer.activeBits[t >>> 5] =
      thermalBuffer.activeBits[t >>> 5]! | (1 << (t & 31));
  }
  // Overhaul R3 WLD-195: the cold hold is rebuilt like thermalBuffer (values + active bits).
  const coolingBuffer = {
    values: new Float32Array(length),
    activeBits: new Uint32Array(Math.ceil(length / 32)),
  };
  for (const [key, value] of Object.entries(saved.coolingBuffer)) {
    const t = Number(key);
    coolingBuffer.values[t] = value;
    coolingBuffer.activeBits[t >>> 5] = coolingBuffer.activeBits[t >>> 5]! | (1 << (t & 31));
  }
  const powerGrid = computePowerGrid(map, config.build, config.power);
  const functionalRooms = computeFunctionalRooms(
    map,
    thermalBuffer.values,
    powerGrid.netByTile,
    config.power.lighting,
    config.build,
  );
  const roomLights: Record<number, RoomLightCache[number]> = {};
  for (const r of Object.values(functionalRooms)) {
    const restartTick = saved.lightRestartByTile[r.firstTile];
    if (r.indoor && r.powerNetId >= 0 && restartTick !== undefined)
      roomLights[r.roomId] = { powered: restartTick === 0, restartTick };
  }
  const hvacCoverage = coverage(
    { map, tick: saved.tick, climate: saved.climate },
    config,
    false,
  );
  return {
    ...omit(saved as typeof saved & { combatNav?: unknown }, [
      "combatNav",
      "lightRestartByTile",
    ]),
    map,
    nav: buildNav(map, config),
    powerGrid,
    thermalBuffer,
    coolingBuffer,
    shelfIndex: computeShelfIndex(map, config),
    roomLights,
    functionalRooms,
    hvacCoverage,
  };
}
