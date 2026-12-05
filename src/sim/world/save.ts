import { computeBuildingIdByTile, computeRooms } from '../map';
import type { MapObjectId, MapState, StructureKind, StructureLayer, TerrainId } from '../map/types';
import { STRUCTURE_LAYERS } from '../map/types';
import { computePowerGrid } from '../power';
import { createNeedsState } from '../needs';
import { createRngStreams } from '../rng';
import { buildNav } from './create';
import type { RleLayer, SaveFile, SavedWorld, SimConfig, SimEventKind, SparseLayer, WorldState } from './types';
import { CURRENT_SCHEMA_VERSION, EVENT_LOG_EXCLUDED_KINDS, SKILL_IDS } from './types';

/** Copy of `value` without `keys` (never mutates the input). */
function omit<T extends object, K extends keyof T>(value: T, keys: readonly K[]): Omit<T, K> {
  const copy = { ...value } as T;
  for (const key of keys) delete (copy as Partial<T>)[key];
  return copy;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const UINT32_SPACE = 2 ** 32;

function isUint32(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < UINT32_SPACE;
}

/**
 * WLD-82. Rebuilds `ruinClusterByTile` for a v1 save: `ruin` tiles grouped into 8-connected
 * components, ids 0, 1, 2, ... by ascending smallest tile index. Throws `Error('invalidSave')`
 * when the map dimensions / objects array are unusable.
 */
function backfillRuinClusters(map: Record<string, unknown>): Record<string, number> {
  const width = map.width;
  const height = map.height;
  const objects = map.objects;
  if (
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    !Array.isArray(objects) ||
    objects.length !== width * height
  ) {
    throw new Error('invalidSave');
  }

  const total = width * height;
  const visited = new Array<boolean>(total).fill(false);
  const ruinClusterByTile: Record<string, number> = {};
  let nextId = 0;

  for (let start = 0; start < total; start++) {
    if (objects[start] !== 'ruin' || visited[start]) continue;
    const id = nextId++;
    const stack: number[] = [start];
    visited[start] = true;
    while (stack.length > 0) {
      const tile: number = stack.pop() as number;
      ruinClusterByTile[String(tile)] = id;
      const x: number = tile % width;
      const y: number = Math.floor(tile / width);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx: number = x + dx;
          const ny: number = y + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const neighbour: number = ny * width + nx;
          if (visited[neighbour] || objects[neighbour] !== 'ruin') continue;
          visited[neighbour] = true;
          stack.push(neighbour);
        }
      }
    }
  }

  return ruinClusterByTile;
}

/** WLD-82 v1 -> v2: drop `world.nav`, `world.map.roomIdByTile` / `rooms` and backfill ruin clusters. */
function migrateV1ToV2(raw: Record<string, unknown>): Record<string, unknown> {
  const world = raw.world;
  if (!isPlainObject(world)) return { ...raw, schemaVersion: 2 };

  const savedWorld = omit(world, ['nav']);
  const map = world.map;
  if (!isPlainObject(map)) {
    return { ...raw, schemaVersion: 2, world: { ...savedWorld, map } };
  }

  const ruinClusterByTile = isPlainObject(map.ruinClusterByTile)
    ? map.ruinClusterByTile
    : backfillRuinClusters(map);
  return {
    ...raw,
    schemaVersion: 2,
    world: {
      ...savedWorld,
      map: { ...omit(map, ['roomIdByTile', 'rooms']), ruinClusterByTile },
    },
  };
}

/** WLD-81 canonical run-length encoding. Pure. */
export function encodeRle<T>(layer: readonly T[]): RleLayer<T> {
  const values: T[] = [];
  const runs: number[] = [];
  for (const value of layer) {
    const last = values.length - 1;
    if (last >= 0 && values[last] === value) runs[last] = (runs[last] ?? 0) + 1;
    else {
      values.push(value);
      runs.push(1);
    }
  }
  return { values, runs };
}

/** WLD-82 inverse of encodeRle; malformed layers throw `Error('invalidSave')`. */
export function decodeRle<T>(layer: unknown, length: number): T[] {
  if (!isPlainObject(layer)) throw new Error('invalidSave');
  const values = layer.values;
  const runs = layer.runs;
  if (!Array.isArray(values) || !Array.isArray(runs) || values.length !== runs.length) {
    throw new Error('invalidSave');
  }

  const out: T[] = [];
  let total = 0;
  for (let k = 0; k < runs.length; k++) {
    const run = runs[k];
    if (!Number.isInteger(run) || run < 1) throw new Error('invalidSave');
    total += run;
    if (total > length) throw new Error('invalidSave');
    for (let i = 0; i < run; i++) out.push(values[k] as T);
  }
  if (total !== length) throw new Error('invalidSave');
  return out;
}

/** WLD-84 shallow default filler; existing values (null / 0 / false / objects) are kept. Pure. */
export function fillSaveDefaults<T extends object>(
  value: Readonly<Record<string, unknown>>,
  defaults: T,
): Record<string, unknown> & T {
  const out: Record<string, unknown> = { ...value };
  for (const key of Object.keys(defaults)) {
    if (!(key in out) || out[key] === undefined) {
      out[key] = (defaults as Record<string, unknown>)[key];
    }
  }
  return out as Record<string, unknown> & T;
}

/** WLD-81 sparse structure layer: `String(tileIndex) -> kind` for non-null cells, ascending tile order. */
function encodeSparseLayer(layer: readonly (StructureKind | null)[]): SparseLayer<StructureKind> {
  const out: Record<string, StructureKind> = {};
  layer.forEach((kind, index) => {
    if (kind !== null) out[String(index)] = kind;
  });
  return out;
}

function encodeStructureLayers(
  structures: Readonly<Record<StructureLayer, readonly (StructureKind | null)[]>>,
  layers: readonly StructureLayer[] = STRUCTURE_LAYERS,
): Readonly<Record<StructureLayer, SparseLayer<StructureKind>>> {
  const out = {} as Record<StructureLayer, SparseLayer<StructureKind>>;
  for (const layer of layers) out[layer] = encodeSparseLayer(structures[layer]);
  return out;
}

/** WLD-81. v3 save: derived caches dropped, terrain / objects run-length encoded, structures sparse. */
export function serializeWorld(world: WorldState): SaveFile {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    world: {
      ...omit(world, ['nav', 'powerGrid']),
      map: {
        ...omit(world.map, [
          'roomIdByTile',
          'rooms',
          'buildingIdByTile',
          'terrain',
          'objects',
          'structures',
        ]),
        terrain: encodeRle(world.map.terrain),
        objects: encodeRle(world.map.objects),
        structures: encodeStructureLayers(world.map.structures),
      },
    },
  };
}

/** WLD-82. Original seed from the never-consumed `combat` stream (WLD-03 k = 1). */
function recoverSeed(world: Record<string, unknown>): number {
  const rng = world.rng;
  const combat = isPlainObject(rng) ? rng.combat : undefined;
  const s = isPlainObject(combat) ? combat.s : undefined;
  if (!isUint32(s)) throw new Error('invalidSave');
  return (s ^ Math.imul(2, 0x9E3779B9)) >>> 0;
}

/** Week-1 / v2 structure layers (v2 saves have no wire layer). */
const WEEK1_LAYERS: readonly StructureLayer[] = ['building', 'floor', 'roof'];

/** WLD-82 v2 -> v3: compact the plain array layers and backfill the missing seed. */
function migrateV2ToV3(raw: Record<string, unknown>): Record<string, unknown> {
  const world = raw.world;
  if (!isPlainObject(world)) throw new Error('invalidSave');

  const map = world.map;
  if (!isPlainObject(map)) throw new Error('invalidSave');

  const { width, height } = map;
  if (typeof width !== 'number' || typeof height !== 'number' || !Number.isInteger(width) || !Number.isInteger(height)) {
    throw new Error('invalidSave');
  }
  if (width < 1 || height < 1) throw new Error('invalidSave');
  const length = width * height;

  const { terrain, objects, structures } = map;
  if (!Array.isArray(terrain) || terrain.length !== length) throw new Error('invalidSave');
  if (!Array.isArray(objects) || objects.length !== length) throw new Error('invalidSave');
  if (!isPlainObject(structures)) throw new Error('invalidSave');
  for (const layer of WEEK1_LAYERS) {
    const cells = structures[layer];
    if (!Array.isArray(cells) || cells.length !== length) throw new Error('invalidSave');
  }

  const withSeed =
    world.seed === undefined ? fillSaveDefaults(world, { seed: recoverSeed(world) }) : world;

  return {
    ...raw,
    schemaVersion: 3,
    world: {
      ...withSeed,
      map: {
        ...omit(map, ['terrain', 'objects', 'structures']),
        terrain: encodeRle(terrain as readonly TerrainId[]),
        objects: encodeRle(objects as readonly (MapObjectId | null)[]),
        structures: encodeStructureLayers(
          structures as Readonly<Record<StructureLayer, readonly (StructureKind | null)[]>>,
          WEEK1_LAYERS,
        ),
      },
    },
  };
}

function mapRecord(
  value: Readonly<Record<string, unknown>>,
  transform: (entry: unknown) => unknown,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value)) out[key] = transform(value[key]);
  return out;
}

/** WLD-85 v3 -> v4 item stack: `resource` becomes `itemKind`, freshness defaults to null. */
function migrateStack(stack: unknown): unknown {
  if (!isPlainObject(stack)) return stack;
  const out: Record<string, unknown> = { ...stack };
  if (out.itemKind === undefined) {
    out.itemKind = out.resource;
    delete out.resource;
  }
  return fillSaveDefaults(out, { freshness: null });
}

/** WLD-85 v3 -> v4: dirtyFlags, wire, buildings, zones, rotation, item kinds, event fields. */
function migrateV3ToV4(raw: Record<string, unknown>): Record<string, unknown> {
  const world = raw.world;
  if (!isPlainObject(world)) throw new Error('invalidSave');

  const map = world.map;
  if (!isPlainObject(map)) throw new Error('invalidSave');
  if (
    !isPlainObject(map.structures) ||
    !isPlainObject(map.blueprints) ||
    !isPlainObject(world.items) ||
    !isPlainObject(world.carryById)
  ) {
    throw new Error('invalidSave');
  }

  const gridDirty = map.gridDirty === true;
  let savedMap: Record<string, unknown> = { ...map };
  if (savedMap.dirtyFlags === undefined) {
    savedMap.dirtyFlags = { nav: gridDirty, room: gridDirty, power: gridDirty };
  }
  delete savedMap.gridDirty;
  savedMap = fillSaveDefaults(savedMap, {
    buildingsById: {},
    nextBuildingSeq: 1,
    zonesById: {},
    nextZoneSeq: 1,
  });
  savedMap.structures = fillSaveDefaults(map.structures, { wire: {} });
  savedMap.blueprints = mapRecord(map.blueprints, (blueprint) =>
    isPlainObject(blueprint) ? fillSaveDefaults(blueprint, { rotation: 0 }) : blueprint,
  );

  const items = mapRecord(world.items, migrateStack);
  const carryById = mapRecord(world.carryById, (carry) => (carry === null ? null : migrateStack(carry)));

  const savedWorld = fillSaveDefaults(
    { ...world, map: savedMap, items, carryById },
    { storageFreshness: {}, nextEventSeq: 1, eventLog: [] },
  );

  return { ...raw, schemaVersion: 4, world: savedWorld };
}

/** WLD-85 v4 -> v5: default climate and keep only the milestone event log (WLD-19 / W2-1). */
function migrateV4ToV5(raw: Record<string, unknown>): Record<string, unknown> {
  const world = raw.world;
  if (!isPlainObject(world)) throw new Error('invalidSave');

  const eventLog = world.eventLog;
  if (eventLog !== undefined && !Array.isArray(eventLog)) throw new Error('invalidSave');
  const keptLog = (eventLog ?? []).filter(
    (event) => !(isPlainObject(event) && EVENT_LOG_EXCLUDED_KINDS.includes(event.kind as SimEventKind)),
  );

  const savedWorld = fillSaveDefaults(world, {
    climate: { weather: { rain: null, anomaly: null }, roomTemps: {} },
  });

  return { ...raw, schemaVersion: 5, world: { ...savedWorld, eventLog: keptLog } };
}

/** WLD-86 v5 -> v6: defaults for needs / food / stockpiles, health need severities, job supply fields (W2-2). */
function migrateV5ToV6(raw: Record<string, unknown>): Record<string, unknown> {
  const world = raw.world;
  if (!isPlainObject(world)) throw new Error('invalidSave');

  const colonistIds = world.colonistIds;
  const healthById = world.healthById;
  const jobById = world.jobById;
  if (!Array.isArray(colonistIds) || !isPlainObject(healthById) || !isPlainObject(jobById)) {
    throw new Error('invalidSave');
  }

  const filled = fillSaveDefaults(world, {
    needsById: {},
    foodPolicyById: {},
    rationOverride: { mode: 'none' },
    cropsByTile: {},
    berryRegrowByTile: {},
    billsByBuildingId: {},
    nextBillSeq: 1,
    stockpileHaul: { lastTick: null, lastTickByKind: {} },
  });

  // Every colonist gets a needs entry (a present one is kept as is).
  const presentNeeds = isPlainObject(filled.needsById) ? filled.needsById : {};
  const needsById: Record<string, unknown> = { ...presentNeeds };
  for (const colonistId of colonistIds) {
    if (typeof colonistId !== 'string') continue;
    if (needsById[colonistId] === undefined) needsById[colonistId] = createNeedsState();
  }

  const migratedHealth = mapRecord(healthById, (health) =>
    isPlainObject(health) ? fillSaveDefaults(health, { malnutrition: 0, exhaustion: 0 }) : health,
  );

  // 'deliver' / 'refuel' pick up from storage and 'haul' goes to storage in v5 (WLD-100 / WLD-103).
  const migratedJobs = mapRecord(jobById, (job) => {
    if (!isPlainObject(job)) return job;
    if (job.kind === 'deliver' || job.kind === 'refuel') {
      return fillSaveDefaults(job, { source: { kind: 'storage' } });
    }
    if (job.kind === 'haul') {
      return fillSaveDefaults(job, { destination: { kind: 'storage' }, slotKey: null });
    }
    return job;
  });

  return {
    ...raw,
    schemaVersion: 6,
    world: {
      ...filled,
      needsById,
      healthById: migratedHealth,
      jobById: migratedJobs,
    },
  };
}

/** WLD-87 v6 -> v7: W2-3 defaults (schedules, talents, XP, profiles, worked skills, sleep / eat job flags). */
function migrateV6ToV7(raw: Record<string, unknown>): Record<string, unknown> {
  const world = raw.world;
  if (!isPlainObject(world)) throw new Error('invalidSave');

  const colonistIds = world.colonistIds;
  const skillsById = world.skillsById;
  const jobById = world.jobById;
  if (!Array.isArray(colonistIds) || !isPlainObject(skillsById) || !isPlainObject(jobById)) {
    throw new Error('invalidSave');
  }

  const filled = fillSaveDefaults(world, {
    schedulePresetById: {},
    skillTalentsById: {},
    skillXpById: {},
    profileById: {},
    workedSkillsById: {},
  });

  const fillPerColonist = (key: string, make: () => unknown): Record<string, unknown> => {
    const present = isPlainObject(filled[key]) ? filled[key] : {};
    const out: Record<string, unknown> = { ...present };
    for (const colonistId of colonistIds) {
      if (typeof colonistId !== 'string') continue;
      if (out[colonistId] === undefined) out[colonistId] = make();
    }
    return out;
  };
  const noneTalents = (): Record<string, string> => {
    const talents: Record<string, string> = {};
    for (const skill of SKILL_IDS) talents[skill] = 'none';
    return talents;
  };
  const zeroXp = (): Record<string, number> => {
    const xp: Record<string, number> = {};
    for (const skill of SKILL_IDS) xp[skill] = 0;
    return xp;
  };

  // schedulePresetById stays sparse (a missing entry = the default preset), so it is not filled per colonist.
  const skillTalentsById = fillPerColonist('skillTalentsById', noneTalents);
  const skillXpById = fillPerColonist('skillXpById', zeroXp);
  const profileById = fillPerColonist('profileById', () => null);
  const workedSkillsById = fillPerColonist('workedSkillsById', () => []);

  const migratedJobs = mapRecord(jobById, (job) => {
    if (!isPlainObject(job)) return job;
    if (job.kind === 'sleep') return fillSaveDefaults(job, { emergency: false });
    if (job.kind === 'eat') return fillSaveDefaults(job, { resumeSleepEmergency: false });
    return job;
  });

  return {
    ...raw,
    schemaVersion: 7,
    world: {
      ...filled,
      skillTalentsById,
      skillXpById,
      profileById,
      workedSkillsById,
      jobById: migratedJobs,
    },
  };
}

/** WLD-88 v7 map field holding the legacy 1x1 power-site tile indices (renamed to orbitalBeamNodeAnchors in v8). */
const LEGACY_V7_NODE_LIST_KEY = 'geyserIndices';
/** WLD-88 v7 map object id of a legacy 1x1 power site (renamed to 'orbitalBeamNode' in v8). */
const LEGACY_V7_NODE_ID = 'geyser';

/** WLD-88 v7 -> v8: rename the legacy 1x1 power sites to orbital beam nodes (list key + objects RLE values only). */
function migrateV7ToV8(raw: Record<string, unknown>): Record<string, unknown> {
  const world = raw.world;
  if (!isPlainObject(world)) throw new Error('invalidSave');

  const map = world.map;
  if (!isPlainObject(map)) throw new Error('invalidSave');

  const list = map[LEGACY_V7_NODE_LIST_KEY];
  const objects = map.objects;
  if (!Array.isArray(list) || !isPlainObject(objects) || !Array.isArray(objects.values)) {
    throw new Error('invalidSave');
  }

  const newMap: Record<string, unknown> = {
    ...omit(map, [LEGACY_V7_NODE_LIST_KEY]),
    orbitalBeamNodeAnchors: list,
    objects: {
      ...objects,
      values: objects.values.map((value) => (value === LEGACY_V7_NODE_ID ? 'orbitalBeamNode' : value)),
    },
  };

  return { ...raw, schemaVersion: 8, world: { ...world, map: newMap } };
}

/** Version N -> N+1 migration table. */
const SAVE_MIGRATIONS: Readonly<Record<number, (raw: Record<string, unknown>) => Record<string, unknown>>> = {
  1: migrateV1ToV2,
  2: migrateV2ToV3,
  3: migrateV3ToV4,
  4: migrateV4ToV5,
  5: migrateV5ToV6,
  6: migrateV6ToV7,
  7: migrateV7ToV8,
};

/** WLD-82/84. Common post-chain normalization: validate the seed / rng / climate and fill missing streams. */
function normalizeSavedWorld(world: Record<string, unknown>): SavedWorld {
  const map = world.map;
  if (!isPlainObject(map)) throw new Error('invalidSave');

  const seed = world.seed;
  if (!isUint32(seed)) throw new Error('invalidSave');

  const rng = world.rng;
  if (!isPlainObject(rng)) throw new Error('invalidSave');
  const normalizedRng = fillSaveDefaults(rng, createRngStreams(seed));

  const climate = world.climate;
  if (!isPlainObject(climate) || !isPlainObject(climate.weather) || !isPlainObject(climate.roomTemps)) {
    throw new Error('invalidSave');
  }

  return { ...world, rng: normalizedRng } as unknown as SavedWorld;
}

/**
 * WLD-82. Validates the envelope, applies migrations up to the current schema version and returns
 * `{ schemaVersion, world }`. Throws `Error('invalidSave')` / `Error('unsupportedSchemaVersion')`.
 */
export function migrateSave(raw: unknown): SaveFile {
  if (!isPlainObject(raw)) throw new Error('invalidSave');

  let migrated = raw;
  const version = migrated.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new Error('invalidSave');
  }
  if (version > CURRENT_SCHEMA_VERSION) throw new Error('unsupportedSchemaVersion');

  for (let from = version; from < CURRENT_SCHEMA_VERSION; from++) {
    const migration = SAVE_MIGRATIONS[from];
    if (migration === undefined) throw new Error('invalidSave');
    migrated = migration(migrated);
  }

  const world = migrated.world;
  if (!isPlainObject(world)) throw new Error('invalidSave');
  return { schemaVersion: CURRENT_SCHEMA_VERSION, world: normalizeSavedWorld(world) };
}

/** WLD-82/83. Expand one sparse structure layer to a `width * height` array. */
function decodeSparseLayer(layer: Record<string, unknown>, length: number): (StructureKind | null)[] {
  const cells = new Array<StructureKind | null>(length).fill(null);
  for (const key of Object.keys(layer)) {
    const index = Number(key);
    if (!Number.isInteger(index) || String(index) !== key || index < 0 || index >= length) {
      throw new Error('invalidSave');
    }
    cells[index] = layer[key] as StructureKind;
  }
  return cells;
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
  const withBuildings: MapState = { ...mapBase, buildingIdByTile };
  const map: MapState = {
    ...withBuildings,
    ...computeRooms(withBuildings, config.map, config.build),
  };
  return {
    ...saved,
    map,
    nav: buildNav(map, config),
    powerGrid: computePowerGrid(map, config.build, config.power),
  };
}
