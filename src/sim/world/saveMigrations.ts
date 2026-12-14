import { COMBAT_WORLD_CONFIG } from '../../data/combatWorldConfig';
import { MOOD_CONFIG } from '../../data/moodConfig';
import type { MapObjectId, StructureKind, StructureLayer, TerrainId } from '../map/types';
import { createMoodState } from '../mood';
import { createNeedsState } from '../needs';
import { createOrdersState } from '../orders';
import { createRngStreams } from '../rng';
import { createStorytellerState } from '../storyteller';
import {
  encodeRle,
  encodeStructureLayers,
  fillSaveDefaults,
  isPlainObject,
  isUint32,
  omit,
} from './saveCodec';
import { validateCombatWorldSave } from './saveValidateCombat';
import type { SaveFile, SavedWorld, SimEventKind } from './types';
import { CURRENT_SCHEMA_VERSION, EVENT_LOG_EXCLUDED_KINDS, SKILL_IDS } from './types';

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

/** WLD-89 v8 -> v9: W2-4 research / mood tables and the eat job table / planned units. */
function migrateV8ToV9(raw: Record<string, unknown>): Record<string, unknown> {
  const world = raw.world;
  if (!isPlainObject(world)) throw new Error('invalidSave');

  const colonistIds = world.colonistIds;
  const jobById = world.jobById;
  if (!Array.isArray(colonistIds) || !isPlainObject(jobById)) {
    throw new Error('invalidSave');
  }

  const filled = fillSaveDefaults(world, {
    research: { completed: [], progressById: {}, activeId: null },
    moodById: {},
  });

  // Every colonist gets a fresh mood (a present entry is kept as is). A non-plain moodById is left for the
  // post-chain validation to reject.
  let moodById: unknown = filled.moodById;
  if (isPlainObject(filled.moodById)) {
    const presentMoods: Record<string, unknown> = { ...filled.moodById };
    for (const colonistId of colonistIds) {
      if (typeof colonistId !== 'string') continue;
      if (presentMoods[colonistId] === undefined) presentMoods[colonistId] = createMoodState(MOOD_CONFIG);
    }
    moodById = presentMoods;
  }

  const migratedJobs = mapRecord(jobById, (job) => {
    if (!isPlainObject(job)) return job;
    if (job.kind === 'eat') return fillSaveDefaults(job, { table: null, plannedUnits: 1 });
    return job;
  });

  return {
    ...raw,
    schemaVersion: 9,
    world: {
      ...filled,
      moodById,
      jobById: migratedJobs,
    },
  };
}

/** WLD-95 v9 -> v10: fill the map layout meta only; every existing map field is kept byte-for-byte. */
function migrateV9ToV10(raw: Record<string, unknown>): Record<string, unknown> {
  const world = raw.world;
  if (!isPlainObject(world)) throw new Error('invalidSave');

  const map = world.map;
  if (!isPlainObject(map)) throw new Error('invalidSave');

  return {
    ...raw,
    schemaVersion: 10,
    world: { ...world, map: fillSaveDefaults(map, { layout: 'legacy', canyon: null }) },
  };
}

/** WLD-96 the four categories of the pre-v11 'all' stockpile preset (v11 appends 'equipment'). */
const PRE_V11_ALL_CATEGORIES = ['material', 'rawFood', 'cookedMeal', 'preservedFood'] as const;

/**
 * WLD-96 v10 -> v11 (PR-W3-2A): default fill only — ② the combat world fields (STY-01 / ORD defaults, an empty combat
 * block with one default ColonistCombatState per saved colonist), ③ storage.textile 0 (the shelter kit is not granted
 * retroactively), ④ 'equipment' appended to stockpiles that allowed all four pre-v11 categories. Nothing else changes.
 * The post-chain checks (WLD-96 체인 이후 검사) run for every save in normalizeSavedWorld (saveValidateCombat.ts).
 */
function migrateV10ToV11(raw: Record<string, unknown>): Record<string, unknown> {
  const world = raw.world;
  if (!isPlainObject(world)) throw new Error('invalidSave');

  const colonistIds = Array.isArray(world.colonistIds) ? world.colonistIds.filter((id) => typeof id === 'string') : [];
  const loadout = COMBAT_WORLD_CONFIG.colonistLoadout;
  const colonistById = Object.fromEntries(
    colonistIds.map((id) => [
      id,
      {
        weapon: loadout.weapon,
        armor: [...loadout.armor],
        combatOutfit: null,
        smokeCharges: 0,
        prdStreak: 0,
        nextShotTick: 0,
        gearSwapTicksLeft: null,
      },
    ]),
  );
  const orders = createOrdersState();
  const filled = fillSaveDefaults(world, {
    storyteller: createStorytellerState(),
    battleFormation: orders.battleFormation,
    shelter: orders.shelter,
    shelterLinkedToMuster: false,
    combat: {
      raid: null,
      enemies: [],
      nextEnemySeq: 1,
      smokeAreas: [],
      supportReadyAtTick: { weakPulse: 0, strongPulse: 0 },
      lastHitTickByTile: {},
      ammoKind: 'standard',
      gate: null,
      colonistById,
    },
  });
  const storage = isPlainObject(world.storage) ? fillSaveDefaults(world.storage, { textile: 0 }) : world.storage;

  let map = world.map;
  if (isPlainObject(map) && isPlainObject(map.zonesById)) {
    const zonesById = Object.fromEntries(
      Object.entries(map.zonesById).map(([id, zone]) => {
        if (!isPlainObject(zone) || zone.kind !== 'stockpile' || !Array.isArray(zone.allowedCategories)) return [id, zone];
        const allowed = zone.allowedCategories as readonly unknown[];
        const wasAll = PRE_V11_ALL_CATEGORIES.every((c) => allowed.includes(c));
        return [id, wasAll && !allowed.includes('equipment') ? { ...zone, allowedCategories: [...allowed, 'equipment'] } : zone];
      }),
    );
    map = { ...map, zonesById };
  }

  return { ...raw, schemaVersion: 11, world: { ...filled, storage, map } };
}

/**
 * PR-R WLD-97 v11 -> v12 (input not mutated): ② map.structureHp {} — every saved structure / building loads at full
 * HP (해석 f) ③ the combat.gate key is deleted (WLD-133 gate removed, whatever its value) ④ map.dirtyFlags.room on —
 * the first simulated tick's stage-2 recompute collapses the out-of-range roofs once (WLD-152, 해석 e). Nothing else
 * changes; no new rng stream. The post-chain structureHp checks run in normalizeSavedWorld (validateStructureHpSave).
 */
function migrateV11ToV12(raw: Record<string, unknown>): Record<string, unknown> {
  const world = raw.world;
  if (!isPlainObject(world)) throw new Error('invalidSave');

  let map = world.map;
  if (isPlainObject(map)) {
    const filled = fillSaveDefaults(map, { structureHp: {} });
    const dirtyFlags = isPlainObject(filled.dirtyFlags) ? filled.dirtyFlags : {};
    map = { ...filled, dirtyFlags: { ...dirtyFlags, room: true } };
  }
  let combat = world.combat;
  if (isPlainObject(combat)) {
    const next = { ...combat };
    delete next.gate;
    combat = next;
  }
  return { ...raw, schemaVersion: 12, world: { ...world, map, combat } };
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
  8: migrateV8ToV9,
  9: migrateV9ToV10,
  10: migrateV10ToV11,
  11: migrateV11ToV12,
};

/** WLD-95. Integer in `[0, max)`; strings such as `'5'` and `1.5` are not integers. */
function isIndexBelow(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < max;
}

/** WLD-95. Post-chain map layout meta check (`layout` / `canyon`), also applied to saves already at v10. */
function validateMapLayoutMeta(map: Record<string, unknown>): void {
  const layout = map.layout;
  if (layout !== 'mountainEast' && layout !== 'legacy') throw new Error('invalidSave');

  const canyon = map.canyon;
  if (layout === 'legacy') {
    if (canyon !== null) throw new Error('invalidSave');
    return;
  }
  if (!isPlainObject(canyon)) throw new Error('invalidSave');

  const width = map.width;
  const height = map.height;
  if (typeof width !== 'number' || !Number.isInteger(width) || width < 1) throw new Error('invalidSave');
  if (typeof height !== 'number' || !Number.isInteger(height) || height < 1) throw new Error('invalidSave');

  const { entry, x0, x1, y0, y1, mouthTile, entranceTiles } = canyon;
  if (entry !== 'east') throw new Error('invalidSave');
  if (!isIndexBelow(x0, width) || !isIndexBelow(x1, width) || x0 > x1) throw new Error('invalidSave');
  if (!isIndexBelow(y0, height) || !isIndexBelow(y1, height) || y0 > y1) throw new Error('invalidSave');

  const tileCount = width * height;
  if (!isIndexBelow(mouthTile, tileCount)) throw new Error('invalidSave');
  if (!Array.isArray(entranceTiles) || !entranceTiles.every((tile) => isIndexBelow(tile, tileCount))) {
    throw new Error('invalidSave');
  }
}

/**
 * PR-R WLD-97 체인 이후 검사 (no config needed — the `≥ maxHp` drop lives in deserializeSave): map.structureHp is a
 * plain object whose keys are canonical decimal tile indices inside the grid (`String(n) === key`) naming an HP
 * feature key (MAP-70: a tile with a building-layer structure, or the anchorTile of a completed building), and whose
 * values are finite numbers > 0. Anything else → invalidSave.
 */
function validateStructureHpSave(map: Record<string, unknown>): void {
  const structureHp = map.structureHp;
  if (!isPlainObject(structureHp)) throw new Error('invalidSave');
  const entries = Object.entries(structureHp);
  if (entries.length === 0) return;

  const { width, height } = map;
  if (typeof width !== 'number' || !Number.isInteger(width) || width < 1) throw new Error('invalidSave');
  if (typeof height !== 'number' || !Number.isInteger(height) || height < 1) throw new Error('invalidSave');
  const tileCount = width * height;

  const structures = map.structures;
  if (!isPlainObject(structures) || !isPlainObject(structures.building)) throw new Error('invalidSave');
  const building = structures.building;
  const buildingsById = map.buildingsById;
  if (!isPlainObject(buildingsById)) throw new Error('invalidSave');
  const anchors = new Set<number>();
  for (const b of Object.values(buildingsById)) {
    if (isPlainObject(b) && isIndexBelow(b.anchorTile, tileCount)) anchors.add(b.anchorTile);
  }

  for (const [key, value] of entries) {
    const tile = Number(key);
    if (!isIndexBelow(tile, tileCount) || String(tile) !== key) throw new Error('invalidSave');
    const kind = building[key];
    const hasStructure = kind !== undefined && kind !== null;
    if (!hasStructure && !anchors.has(tile)) throw new Error('invalidSave');
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) throw new Error('invalidSave');
  }
}

/** WLD-82/84/95/96. Common post-chain normalization: validate the seed / rng / climate / W2-4 tables / map layout meta / combat-world fields and fill missing streams. */
function normalizeSavedWorld(world: Record<string, unknown>): SavedWorld {
  const map = world.map;
  if (!isPlainObject(map)) throw new Error('invalidSave');

  // WLD-95: the map layout meta (also validated for saves already at v10).
  validateMapLayoutMeta(map);

  const seed = world.seed;
  if (!isUint32(seed)) throw new Error('invalidSave');

  const rng = world.rng;
  if (!isPlainObject(rng)) throw new Error('invalidSave');
  const normalizedRng = fillSaveDefaults(rng, createRngStreams(seed));

  const climate = world.climate;
  if (!isPlainObject(climate) || !isPlainObject(climate.weather) || !isPlainObject(climate.roomTemps)) {
    throw new Error('invalidSave');
  }

  // WLD-89: the W2-4 saved tables (also validated for saves already at v9).
  const research = world.research;
  if (!isPlainObject(research) || !Array.isArray(research.completed) || !isPlainObject(research.progressById)) {
    throw new Error('invalidSave');
  }
  if (!isPlainObject(world.moodById)) throw new Error('invalidSave');

  // WLD-96 (PR-W3-2A): the combat-world fields (also validated for saves already at v11).
  validateCombatWorldSave(world, map);

  // WLD-97 (PR-R): the structure HP record (also validated for saves already at v12).
  validateStructureHpSave(map);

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
