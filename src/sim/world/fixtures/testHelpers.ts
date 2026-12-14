import { expect } from 'vitest';
import { SCHEDULE_PRESET_IDS, SKILL_IDS, SKILL_TALENTS } from '../../ai/types';
import type { ColonistProfile, SkillTalents, SkillXp } from '../../ai/types';
import { createHealthState } from '../../health';
import type { ItemKindId } from '../../items/types';
import {
  completeBlueprint,
  computeRooms,
  createZone,
  placeBuildingBlueprint,
} from '../../map';
import type { MapState, TilePos } from '../../map';
import type { MoodState } from '../../mood/types';
import { RESEARCH_NODE_IDS } from '../../research/types';
import { computePowerGrid } from '../../power';
import { createRngStreams } from '../../rng';
import { createClimateState } from '../../temp';
import { buildNav, serializeWorld, spawnColonist } from '../index';
import { EVENT_LOG_EXCLUDED_KINDS } from '../types';
import type { SimEvent, WorldState } from '../types';
import {
  CLEAN,
  HATCH,
  W0,
  at,
  centerOf,
  cfg,
  idxOf,
  must,
  run,
  withBuilt,
  withItem,
} from '../testHelpers';

/**
 * Director budget for one save: serialized JSON <= 200KB for a late-game base on 160x120 (PR-D 2026-12-02: 150KB;
 * raised to 200KB by the 2026-12-03 W2-1 directive §0 for power / climate state).
 */
export const SAVE_BUDGET_BYTES = 200_000;

export const busy = (): WorldState =>
  run(W0, 200, [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0), at(3, 0)] }]).world;

export type JsonRecord = Record<string, unknown>;

/** Plain-JSON deep copy (what a save file read back from disk looks like). */
export const json = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Plain-JSON deep copy viewed as an untyped record. */
export const jsonRecord = <R>(value: unknown): R => JSON.parse(JSON.stringify(value)) as R;

// Independent oracles for the WLD-81 layer formats (test-side expectations, not the implementation).
export const rleOracle = (layer: readonly unknown[]): { values: unknown[]; runs: number[] } => {
  const values: unknown[] = [];
  const runs: number[] = [];
  layer.forEach((v, i) => {
    if (i > 0 && layer[i - 1] === v) runs[runs.length - 1] = (runs[runs.length - 1] ?? 0) + 1;
    else {
      values.push(v);
      runs.push(1);
    }
  });
  return { values, runs };
};

export const sparseOracle = (layer: readonly unknown[]): JsonRecord => {
  const out: JsonRecord = {};
  layer.forEach((v, i) => {
    if (v !== null) out[String(i)] = v;
  });
  return out;
};

/** The saved (v3 / v4) form of a plain (array-layer) map, built from the oracles: every structure layer present. */
export const compactMapOracle = (map: JsonRecord): JsonRecord => {
  const structures = map.structures as Record<string, unknown[]>;
  const out: JsonRecord = {
    ...map,
    terrain: rleOracle(map.terrain as unknown[]),
    objects: rleOracle(map.objects as unknown[]),
    structures: Object.fromEntries(Object.entries(structures).map(([layer, cells]) => [layer, sparseOracle(cells)])),
  };
  delete out.roomIdByTile;
  delete out.rooms;
  delete out.buildingIdByTile;
  return out;
};

export const mapValues = (record: unknown, f: (v: JsonRecord) => unknown): JsonRecord =>
  Object.fromEntries(Object.entries(record as Record<string, JsonRecord>).map(([k, v]) => [k, f(v)]));

/**
 * WLD-85 test-side oracle: the v4 form of a v3 saved world (independent of the implementation). gridDirty ->
 * dirtyFlags, + wire layer / buildings / zones, blueprint rotation 0, item `resource` -> `itemKind` + freshness null,
 * + storageFreshness / nextEventSeq / eventLog.
 */
export const v4WorldOracle = (w3: JsonRecord): JsonRecord => {
  const map: JsonRecord = { ...(w3.map as JsonRecord) };
  const g = map.gridDirty === true;
  delete map.gridDirty;
  map.dirtyFlags = { nav: g, room: g, power: g };
  map.structures = { ...(map.structures as JsonRecord), wire: {} };
  map.buildingsById = {};
  map.nextBuildingSeq = 1;
  map.zonesById = {};
  map.nextZoneSeq = 1;
  map.blueprints = mapValues(map.blueprints, (b) => ({ ...b, rotation: 0 }));
  const toItem = (stack: JsonRecord): JsonRecord => {
    const { resource, ...rest } = stack;
    return { ...rest, itemKind: resource, freshness: null };
  };
  return {
    ...w3,
    map,
    items: mapValues(w3.items, toItem),
    carryById: mapValues(w3.carryById, (c) => (c === null ? null : toItem(c))),
    storageFreshness: {},
    nextEventSeq: 1,
    eventLog: [],
  };
};

/**
 * WLD-85 test-side oracle: the v5 form of a v4 saved world — + empty climate, eventLog without the
 * EVENT_LOG_EXCLUDED_KINDS entries (order kept).
 */
export const v5WorldOracle = (w4: JsonRecord): JsonRecord => ({
  ...w4,
  climate: { weather: { rain: null, anomaly: null }, roomTemps: {} },
  eventLog: (w4.eventLog as JsonRecord[]).filter((e) => !(EVENT_LOG_EXCLUDED_KINDS as readonly unknown[]).includes(e.kind)),
});

/** NDS-01 createNeedsState() (test-side literal). */
export const FRESH_NEEDS = { hunger: 100, rest: 100, recreation: 100, wellFedUntilTick: null, lastMealStartTick: null };

/** WLD-86 W2-2 world defaults of a migrated v5 save (test-side literal). */
export const V6_DEFAULTS = {
  foodPolicyById: {},
  rationOverride: { mode: 'none' },
  cropsByTile: {},
  berryRegrowByTile: {},
  billsByBuildingId: {},
  nextBillSeq: 1,
  stockpileHaul: { lastTick: null, lastTickByKind: {} },
} as const;

/**
 * WLD-86 test-side oracle: the v6 form of a v5 saved world — needs for every colonist, W2-2 defaults, health need
 * severities 0, job sources / haul destinations, the `food` stream from the seed (WLD-84). Storage is not topped up.
 */
export const v6WorldOracle = (w5: JsonRecord): JsonRecord => {
  const job = (j: JsonRecord | null): JsonRecord | null => {
    if (j === null) return null;
    if (j.kind === 'deliver' || j.kind === 'refuel') return { source: { kind: 'storage' }, ...j };
    if (j.kind === 'haul') return { destination: { kind: 'storage' }, slotKey: null, ...j };
    return j;
  };
  const present = (w5.needsById ?? {}) as JsonRecord;
  return {
    ...V6_DEFAULTS,
    ...w5,
    needsById: Object.fromEntries((w5.colonistIds as string[]).map((id) => [id, present[id] ?? FRESH_NEEDS])),
    healthById: mapValues(w5.healthById, (h) => ({ malnutrition: 0, exhaustion: 0, ...h })),
    jobById: mapValues(w5.jobById, (j) => job(j as JsonRecord | null)),
    rng: { food: json(createRngStreams(w5.seed as number).food), ...(w5.rng as JsonRecord) },
  };
};

/** AI-30/33 per-colonist defaults of a migrated v6 save (test-side literals, WLD-87). */
export const NONE_TALENTS = Object.fromEntries(SKILL_IDS.map((s) => [s, 'none'])) as unknown as SkillTalents;
export const ZERO_XP = Object.fromEntries(SKILL_IDS.map((s) => [s, 0])) as unknown as SkillXp;

/** WLD-87 W2-3 world tables (all absent from a v6 save). */
export const V7_KEYS = ['schedulePresetById', 'skillTalentsById', 'skillXpById', 'profileById', 'workedSkillsById'] as const;

/**
 * WLD-87 test-side oracle: the v7 form of a v6 saved world — schedulePresetById {} (sparse), and for every colonist
 * without an entry: talents all 'none', XP all 0, profile null, worked skills []; sleep jobs emergency false, eat jobs
 * resumeSleepEmergency false. Skill levels, the RNG streams and every other field are kept.
 */
export const v7WorldOracle = (w6: JsonRecord): JsonRecord => {
  const ids = w6.colonistIds as string[];
  const fill = (key: string, value: unknown): JsonRecord => ({
    ...Object.fromEntries(ids.map((id) => [id, value])),
    ...((w6[key] ?? {}) as JsonRecord),
  });
  const job = (j: JsonRecord | null): JsonRecord | null => {
    if (j === null) return null;
    if (j.kind === 'sleep') return { emergency: false, ...j };
    if (j.kind === 'eat') return { resumeSleepEmergency: false, ...j };
    return j;
  };
  return {
    ...w6,
    schedulePresetById: (w6.schedulePresetById ?? {}) as JsonRecord,
    skillTalentsById: fill('skillTalentsById', NONE_TALENTS),
    skillXpById: fill('skillXpById', ZERO_XP),
    profileById: fill('profileById', null),
    workedSkillsById: fill('workedSkillsById', []),
    jobById: mapValues(w6.jobById, (j) => job(j as JsonRecord | null)),
  };
};

/**
 * WLD-88 legacy v7 strings (test side; the implementation keeps its own copies in save.ts). A v7 map stores the
 * 1x1 legacy power sites under LEGACY_V7_NODE_LIST_KEY and as LEGACY_V7_NODE_ID object tiles.
 */
export const LEGACY_V7_NODE_LIST_KEY = 'geyserIndices';
export const LEGACY_V7_NODE_ID = 'geyser';

/**
 * WLD-88 test-side oracle: the v8 form of a v7 saved world — the legacy list moves unchanged to
 * map.orbitalBeamNodeAnchors, legacy object values (RLE) become 'orbitalBeamNode' with the runs kept, nothing else.
 */
export const v8WorldOracle = (w7: JsonRecord): JsonRecord => {
  const map: JsonRecord = { ...(w7.map as JsonRecord) };
  map.orbitalBeamNodeAnchors = map[LEGACY_V7_NODE_LIST_KEY];
  delete map[LEGACY_V7_NODE_LIST_KEY];
  const objects = map.objects as { values: unknown[]; runs: number[] };
  map.objects = { values: objects.values.map((v) => (v === LEGACY_V7_NODE_ID ? 'orbitalBeamNode' : v)), runs: objects.runs };
  return { ...w7, map };
};

/** WLD-88: a pre-v8 plain objects layer as a v8 load restores it — legacy ids renamed in place, nothing widened. */
export const v8Objects = (objects: readonly unknown[]): unknown[] =>
  objects.map((o) => (o === LEGACY_V7_NODE_ID ? 'orbitalBeamNode' : o));

// ---------------------------------------------------------------------------
// W2-4 Save v9 (WLD-89) — test-side oracles, independent of the implementation
// ---------------------------------------------------------------------------

/** WLD-89 the two W2-4 world tables (absent from a v8 save). */
export const V9_KEYS = ['research', 'moodById'] as const;

/** RES-10 a fresh research state (what v8 -> v9 writes). */
export const FRESH_RESEARCH = { completed: [], progressById: {}, activeId: null } as const;

/** MOOD-01 every memory slot empty. */
export const NO_MOOD_MEMORIES: MoodState['memoryUntilTick'] = {
  wellRested: null,
  sleptOnFloor: null,
  ateFineMeal: null,
  ateRawFood: null,
  ateWithoutTable: null,
};

/** MOOD-01 a fresh mood (base mood from config, unlatched, no memory) — what v8 -> v9 writes per colonist. */
export const FRESH_MOOD: MoodState = { mood: cfg.mood.baseMood, criticalLatched: false, memoryUntilTick: NO_MOOD_MEMORIES };

/**
 * WLD-89 test-side oracle: the v9 form of a v8 saved world — research { [], {}, null } and moodById {} when absent,
 * a fresh mood for every colonist without one, and every non-null eat job gets table null + plannedUnits 1 (present
 * values kept, fillSaveDefaults). No research completion is inferred (locked kinds already built stay, RES-14).
 */
export const v9WorldOracle = (w8: JsonRecord): JsonRecord => {
  const ids = w8.colonistIds as string[];
  return {
    ...w8,
    research: (w8.research ?? json(FRESH_RESEARCH)) as JsonRecord,
    moodById: { ...Object.fromEntries(ids.map((id) => [id, json(FRESH_MOOD)])), ...((w8.moodById ?? {}) as JsonRecord) },
    jobById: mapValues(w8.jobById, (j) => (j !== null && j.kind === 'eat' ? { table: null, plannedUnits: 1, ...j } : j)),
  };
};

/**
 * The v8 form of a current world (test-side downgrade of the W2-4 fields, WLD-89). Only for worlds a v8 save could hold:
 * no research job and no eat job in stage 'toTable' (checked).
 */
export const v8World = (w: WorldState): JsonRecord => {
  const world = jsonRecord<JsonRecord>(serializeWorld(w).world);
  for (const key of V9_KEYS) delete world[key];
  world.jobById = mapValues(world.jobById, (j) => {
    if (j === null) return null;
    if (j.kind === 'research' || (j.kind === 'eat' && j.stage === 'toTable')) throw new Error('v8World: a W2-4-only job');
    if (j.kind !== 'eat') return j;
    const { table: _t, plannedUnits: _p, ...rest } = j;
    return rest;
  });
  return world;
};

/** The world as a pre-v9 save restores it (WLD-89): no research, fresh moods, eat jobs without a table, 1 planned unit. */
export const withV9Defaults = (w: WorldState): WorldState => ({
  ...w,
  research: { completed: [], progressById: {}, activeId: null },
  moodById: Object.fromEntries(w.colonistIds.map((id) => [id, FRESH_MOOD])),
  jobById: Object.fromEntries(
    Object.entries(w.jobById).map(([id, j]) => [id, j !== null && j.kind === 'eat' ? { ...j, table: null, plannedUnits: 1 } : j]),
  ),
});

// ---------------------------------------------------------------------------
// PR-W3-0 Save v10 (WLD-95) — test-side oracles, independent of the implementation
// ---------------------------------------------------------------------------

/** WLD-95 the two map layout meta keys (absent from a v9 save). */
export const V10_MAP_KEYS = ['layout', 'canyon'] as const;

/**
 * WLD-95 test-side oracle: the v10 form of a v9 saved world — map.layout 'legacy' and map.canyon null when absent
 * (fillSaveDefaults: a present value, null included, is kept), nothing else (no canyon / bedrock is generated).
 * The other downgrade helpers here (v8World ... legacyWorld) keep map.layout / map.canyon of the current world (a
 * present value survives every migration step); only v9World strips them, and the real fixtures have none.
 */
export const v10WorldOracle = (w9: JsonRecord): JsonRecord => {
  const map = { ...(w9.map as JsonRecord) };
  if (map.layout === undefined) map.layout = 'legacy';
  if (map.canyon === undefined) map.canyon = null;
  return { ...w9, map };
};

/** The v9 form of a current world (test-side downgrade of the WLD-95 map keys). */
export const v9World = (w: WorldState): JsonRecord & { map: JsonRecord } => {
  const world = jsonRecord<JsonRecord & { map: JsonRecord }>(serializeWorld(w).world);
  for (const key of V10_MAP_KEYS) delete world.map[key];
  return world;
};

/** The world as a v9 save restores it (WLD-95): the map becomes a legacy layout without canyon meta, nothing else. */
export const withV10Defaults = (w: WorldState): WorldState => ({ ...w, map: { ...w.map, layout: 'legacy', canyon: null } });

/** The v7 form of a (plain JSON) map: anchors under the legacy key, every node tile as the legacy id (array or RLE). */
export const v7Map = (map: JsonRecord): JsonRecord => {
  const out: JsonRecord = { ...map, [LEGACY_V7_NODE_LIST_KEY]: map.orbitalBeamNodeAnchors };
  delete out.orbitalBeamNodeAnchors;
  const rename = (v: unknown): unknown => (v === 'orbitalBeamNode' ? LEGACY_V7_NODE_ID : v);
  const objects = map.objects;
  out.objects = Array.isArray(objects)
    ? objects.map(rename)
    : { ...(objects as JsonRecord), values: ((objects as JsonRecord).values as unknown[]).map(rename) };
  return out;
};

/** The v7 form of a current world (test-side downgrade of the WLD-89 fields, then of the WLD-88 map fields). */
export const v7World = (w: WorldState): JsonRecord => {
  const world = v8World(w);
  world.map = v7Map(world.map as JsonRecord);
  return world;
};

/** The v6 form of a current world (test-side downgrade of the W2-3 fields, WLD-87). */
export const v6World = (w: WorldState): JsonRecord => {
  const world = v7World(w);
  for (const key of V7_KEYS) delete world[key];
  world.jobById = mapValues(world.jobById, (j) => {
    if (j === null) return null;
    const { emergency: _e, resumeSleepEmergency: _r, ...rest } = j as JsonRecord;
    return rest;
  });
  return world;
};

/** The world as a pre-v7 save restores it (WLD-87): standard schedules, talents 'none', XP 0, no profile, nothing worked. */
export const withV7Defaults = (w: WorldState): WorldState => ({
  ...w,
  schedulePresetById: {},
  skillTalentsById: Object.fromEntries(w.colonistIds.map((id) => [id, NONE_TALENTS])),
  skillXpById: Object.fromEntries(w.colonistIds.map((id) => [id, ZERO_XP])),
  profileById: Object.fromEntries(w.colonistIds.map((id) => [id, null])),
  workedSkillsById: Object.fromEntries(w.colonistIds.map((id) => [id, []])),
});

/** The v5 form of a current world (test-side downgrade of the W2-2 fields; storage food removed like a v5 start). */
export const v5World = (w: WorldState): JsonRecord => {
  const world = v6World(w);
  for (const key of [...Object.keys(V6_DEFAULTS), 'needsById']) delete world[key];
  world.healthById = mapValues(world.healthById, (h) => {
    const { malnutrition: _m, exhaustion: _e, ...rest } = h;
    return rest;
  });
  world.jobById = mapValues(world.jobById, (j) => {
    if (j === null) return null;
    const { source: _s, destination: _d, slotKey: _k, ...rest } = j as JsonRecord;
    return rest;
  });
  const { food: _f, ...rng } = world.rng as JsonRecord;
  world.rng = rng;
  const { preservedMeal: _p, ...storage } = world.storage as JsonRecord;
  world.storage = storage;
  return world;
};

/**
 * The world as an older save restores it: no event history (v4 adds the log empty, WLD-85), no climate (v5), fresh
 * needs and W2-2 defaults, no shelter food (v6 does not top storage up, WLD-86).
 */
export const withoutEventLog = (w: WorldState): WorldState => {
  const { preservedMeal: _p, ...storage } = w.storage;
  return {
    ...withV9Defaults(withV7Defaults(w)),
    ...V6_DEFAULTS,
    eventLog: [],
    nextEventSeq: 1,
    climate: createClimateState(),
    needsById: Object.fromEntries(w.colonistIds.map((id) => [id, FRESH_NEEDS])),
    storage,
    rng: { ...w.rng, food: createRngStreams(w.seed).food },
  };
};

/**
 * A week-1-feature world shaped like an older save (test-side downgrade of the v4 fields): v3 = compact layers +
 * seed, v2 = array layers without seed / caches, v1 = the full week-1 world with plain-array caches.
 */
export const legacyWorld = (w: WorldState, version: 1 | 2 | 3): JsonRecord => {
  const world = jsonRecord<JsonRecord & { map: JsonRecord }>(w);
  world.map = v7Map(world.map);
  const v5 = v5World(w);
  for (const key of [...Object.keys(V6_DEFAULTS), 'needsById', ...V7_KEYS, ...V9_KEYS]) delete world[key];
  world.healthById = v5.healthById;
  world.jobById = v5.jobById;
  world.rng = v5.rng;
  world.storage = v5.storage;
  delete world.climate;
  delete world.powerGrid;
  delete world.storageFreshness;
  delete world.nextEventSeq;
  delete world.eventLog;
  const toResource = (stack: JsonRecord): JsonRecord => {
    const { itemKind, freshness: _f, ...rest } = stack;
    return { ...rest, resource: itemKind };
  };
  world.items = mapValues(world.items, toResource);
  world.carryById = mapValues(world.carryById, (c) => (c === null ? null : toResource(c)));
  const map = world.map;
  const flags = w.map.dirtyFlags;
  delete map.dirtyFlags;
  map.gridDirty = flags.nav || flags.room || flags.power;
  for (const key of ['buildingsById', 'nextBuildingSeq', 'buildingIdByTile', 'zonesById', 'nextZoneSeq']) delete map[key];
  const structures = { ...(map.structures as JsonRecord) };
  delete structures.wire;
  map.structures = structures;
  map.blueprints = mapValues(map.blueprints, (b) => {
    const { rotation: _r, ...rest } = b;
    return rest;
  });
  map.roomIdByTile = Array.from(w.map.roomIdByTile);
  world.nav = {
    width: w.nav.width,
    height: w.nav.height,
    passable: Array.from(w.nav.passable, (p) => p === 1),
    moveCost: Array.from(w.nav.moveCost),
    regionByTile: Array.from(w.nav.regionByTile),
  };
  if (version === 3) {
    delete world.nav;
    world.map = compactMapOracle(map);
    return world;
  }
  delete world.seed;
  if (version === 2) {
    delete world.nav;
    delete map.roomIdByTile;
    delete map.rooms;
  }
  return world;
};

export const RESOURCE_ORDER: readonly ItemKindId[] = ['wood', 'stone', 'steel', 'parts'];

/** A late-game base on the current map: walls on a 6-tile room grid (doors mid-wall), floors, roofs over a
 *  50x50 square around the hatch (natural objects skipped), 8 colonists and 60 ground items. */
export const lateBase = (): WorldState => {
  let w = W0;
  const building = [...w.map.structures.building];
  const floor = [...w.map.structures.floor];
  const roof = [...w.map.structures.roof];
  const side = 50;
  const x0 = HATCH.x - side / 2;
  const y0 = HATCH.y - side / 2;
  for (let y = y0; y < y0 + side; y++) {
    for (let x = x0; x < x0 + side; x++) {
      const i = idxOf({ x, y });
      if (w.map.objects[i] !== null) continue;
      const rx = (x - x0) % 6;
      const ry = (y - y0) % 6;
      if (rx === 0 || ry === 0) building[i] = rx === 3 || ry === 3 ? 'door' : 'wall';
      else floor[i] = 'floor';
      roof[i] = 'roof';
    }
  }
  const map: MapState = { ...w.map, structures: { ...w.map.structures, building, floor, roof } };
  const withRooms: MapState = { ...map, ...computeRooms(map, cfg.map, cfg.build) };
  w = { ...w, map: withRooms, nav: buildNav(withRooms, cfg), powerGrid: computePowerGrid(withRooms, cfg.build, cfg.power) };
  while (w.colonistIds.length < 8) {
    w = spawnColonist(w, { position: centerOf(HATCH), skills: must(W0.skillsById.c1), health: createHealthState(cfg.health) }, cfg).world;
  }
  for (let k = 0; k < 60; k++) w = withItem(w, RESOURCE_ORDER[k % RESOURCE_ORDER.length] ?? 'wood', 75, idxOf(at(-30 + k, 40)));
  return w;
};

/**
 * A W2-1 worst-case base: the late base + 20 buildings with every power slot (and a target temperature) filled with
 * long floats, 3 zones, a 60-tile wire line, food items, a full 200-event log of milestone kinds, rain and a
 * temperature for every indoor room.
 */
export const w2Base = (): WorldState => {
  let w = lateBase();
  let map = w.map;
  const kinds = ['bed', 'table', 'researchBench', 'electricStove', 'battery', 'lamp', 'heater', 'woodGenerator', 'solarPanel'] as const;
  let placed = 0;
  for (let k = 0; placed < 20 && k < 400; k++) {
    const kind = kinds[k % kinds.length] ?? 'bed';
    const anchor = at(-40 + (k % 27) * 3, 28 + Math.floor(k / 27) * 4);
    const r = placeBuildingBlueprint(map, kind, anchor, 0, cfg.map, cfg.build);
    if (r.placed === null) continue;
    map = completeBlueprint(r.map, r.placed, cfg.build);
    placed++;
  }
  expect(placed).toBe(20);
  const zoneRect = (x0: number, y0: number): TilePos[] =>
    Array.from({ length: 100 }, (_, k) => at(x0 + (k % 10), y0 + Math.floor(k / 10)));
  map = createZone(map, { kind: 'stockpile', priority: 'high', allowedCategories: ['material', 'rawFood'], deniedItems: [] }, zoneRect(30, -10), cfg.map, cfg.build).map;
  map = createZone(map, { kind: 'stockpile', priority: 'normal', allowedCategories: ['cookedMeal'], deniedItems: ['fineMeal'] }, zoneRect(30, 2), cfg.map, cfg.build).map;
  map = createZone(map, { kind: 'growing', crop: 'rice' }, zoneRect(-42, -10), cfg.map, cfg.build).map;
  expect(Object.keys(map.zonesById)).toHaveLength(3);
  const buildingsById = Object.fromEntries(
    Object.entries(map.buildingsById).map(([id, b], k) => [
      id,
      {
        ...b,
        state: {
          fuel: 12.345678901234,
          overdrive: k % 2 === 0,
          autoRefuel: true,
          heat: 0.123456789012,
          stored: 87.65432101234,
          durability: 0.712345678901,
          broken: false,
          repairRequested: false,
          powered: true,
          shed: false,
          restartTick: 1_234_567,
          output: 9.876543210123,
          targetTemp: 21,
        },
      },
    ]),
  );
  map = { ...map, buildingsById, dirtyFlags: CLEAN, ...computeRooms(map, cfg.map, cfg.build) };
  w = { ...w, map, nav: buildNav(map, cfg) };
  w = withBuilt(w, 'wire', Array.from({ length: 60 }, (_, k) => at(-30 + k, 26)), false);
  const roomTemps = Object.fromEntries(
    w.map.rooms.filter((r) => r.indoor).map((r) => [String(r.id), 18.5 + r.id * 0.0123456789012]),
  );
  // Every indoor room of the late base gets a temperature (the count depends on the seed map: natural objects —
  // the 2x2 orbital beam node footprints included — are skipped, leaving those rooms unroofed).
  expect(Object.keys(roomTemps)).toHaveLength(w.map.rooms.filter((r) => r.indoor).length);
  expect(Object.keys(roomTemps).length).toBeGreaterThan(1);
  w = { ...w, climate: { weather: { rain: { untilTick: 1_234_567 }, anomaly: null }, roomTemps } };
  for (let k = 0; k < 30; k++) w = withItem(w, k % 2 === 0 ? 'rice' : 'simpleMeal', k % 2 === 0 ? 75 : 10, idxOf(at(-30 + k, 41)), 1 - k / 97);
  const log: SimEvent[] = Array.from({ length: cfg.world.eventLog.maxEntries }, (_, k): SimEvent => {
    const base = { id: 100_000 + k, tick: 1_000_000 + k * 40 };
    const x = 80 + (k % 20);
    const y = 60 + (k % 9);
    const colonistId = `c${1 + (k % 8)}`;
    switch (k % 4) {
      case 0:
        return { ...base, kind: 'buildingCompleted', causeKey: 'labor', payload: { building: 'electricStove', buildingId: 1000 + k, x, y, colonistId } };
      case 1:
        return { ...base, kind: 'powerShed', causeKey: 'power', payload: { building: 'heater', buildingId: 1000 + k, x, y } };
      case 2:
        return { ...base, kind: 'temperatureIllness', causeKey: 'temp', payload: { colonistId, illness: 'hypothermia', stage: 1 + (k % 3), severity: 0.2500001234 + k / 1000 } };
      default:
        return { ...base, kind: 'roomFormed', causeKey: 'labor', payload: { roomId: k, tileCount: 25, x, y } };
    }
  });
  // W2-2 worst case: long-float needs for 8 colonists, a crop on every growing tile, 10 bills on the stove, 40 regrowing
  // bushes, personal policies, an active override and both haul cooldown records.
  const stove = must(Object.values(w.map.buildingsById).find((b) => b.kind === 'electricStove'));
  const growing = must(Object.values(w.map.zonesById).find((z) => z.kind === 'growing'));
  return {
    ...w,
    eventLog: log,
    nextEventSeq: 100_000 + log.length,
    storageFreshness: { rice: 0.8123456789 },
    storage: { ...w.storage, rice: 140 },
    needsById: Object.fromEntries(
      w.colonistIds.map((id, k) => [
        id,
        {
          hunger: 12.345678901234 + k,
          rest: 45.678901234567,
          recreation: 78.901234567891,
          wellFedUntilTick: 1_234_567,
          lastMealStartTick: 1_230_000 + k,
        },
      ]),
    ),
    healthById: Object.fromEntries(
      w.colonistIds.map((id) => [id, { ...must(w.healthById[id]), malnutrition: 0.123456789012, exhaustion: 0.012345678901 }]),
    ),
    foodPolicyById: Object.fromEntries(w.colonistIds.map((id) => [id, 'ration' as const])),
    rationOverride: { mode: 'survival' },
    cropsByTile: Object.fromEntries(
      growing.tiles.map((t, k) => [String(t), { crop: 'rice' as const, growth: 0.123456789012 + k / 1000, frost: 0.0123456789012 }]),
    ),
    berryRegrowByTile: Object.fromEntries(Array.from({ length: 40 }, (_, k) => [String(idxOf(at(-40 + k, -45))), 1_250_000 + k])),
    billsByBuildingId: {
      [String(stove.id)]: Array.from({ length: must(cfg.food.stoves.electricStove).maxBills }, (_, k) => ({
        id: k + 1,
        recipe: 'fineMeal' as const,
        mode: 'doUntilX' as const,
        target: 99,
        done: k,
      })),
    },
    nextBillSeq: 11,
    stockpileHaul: { lastTick: 1_234_560, lastTickByKind: { wood: 1_234_500, rice: 1_234_560, simpleMeal: 1_234_000 } },
  };
};

/**
 * WLD-87 W2-3 worst case: the W2-2 base plus, for all 8 colonists, every skill at level 12 with long-float XP, mixed
 * talents, the longest bucket / occupation keys with a flaw slot, every skill in the worked list and a schedule entry.
 */
export const w3Base = (): WorldState => {
  const w = w2Base();
  const ids = w.colonistIds;
  const profile: ColonistProfile = {
    bucketId: 'plantConst',
    occupationKey: 'precisionTechnician',
    age: 48,
    flawTraitId: cfg.ai.generation.geniusFlawTraitId,
  };
  return {
    ...w,
    skillsById: Object.fromEntries(ids.map((id) => [id, Object.fromEntries(SKILL_IDS.map((s) => [s, cfg.ai.skill.maxLevel]))])) as WorldState['skillsById'],
    schedulePresetById: Object.fromEntries(ids.map((id, k) => [id, must(SCHEDULE_PRESET_IDS[k % SCHEDULE_PRESET_IDS.length])])),
    skillTalentsById: Object.fromEntries(
      ids.map((id, k) => [id, Object.fromEntries(SKILL_IDS.map((s, i) => [s, must(SKILL_TALENTS[(k + i) % SKILL_TALENTS.length])])) as unknown as SkillTalents]),
    ),
    skillXpById: Object.fromEntries(
      ids.map((id, k) => [id, Object.fromEntries(SKILL_IDS.map((s, i) => [s, 12345.678901234567 + k * 7 + i])) as unknown as SkillXp]),
    ),
    profileById: Object.fromEntries(ids.map((id) => [id, profile])),
    workedSkillsById: Object.fromEntries(ids.map((id) => [id, [...SKILL_IDS]])),
  };
};

/**
 * WLD-89 W2-4 worst case: the W2-3 worst base plus 6 of the 12 research nodes completed and 5 in progress (long-float
 * RP), one active, every colonist (8) at a long-float mood with all 5 memories active (large tick values), two research
 * jobs (bench reservations) and one table meal on its way (stage 'toTable', table and plannedUnits set).
 * Shape-only (save size / round trip): the jobs are written directly, not simulated.
 */
export const w4Base = (): WorldState => {
  const w = w3Base();
  const ids = w.colonistIds;
  const done = RESEARCH_NODE_IDS.slice(0, 6);
  const inProgress = RESEARCH_NODE_IDS.slice(6, 11);
  const bigTick = 9_876_543;
  const memories: MoodState['memoryUntilTick'] = {
    wellRested: bigTick + 1,
    sleptOnFloor: bigTick + 2,
    ateFineMeal: bigTick + 3,
    ateRawFood: bigTick + 4,
    ateWithoutTable: bigTick + 5,
  };
  const benchIds = [90_001, 90_002];
  const jobById: Record<string, WorldState['jobById'][string]> = { ...w.jobById };
  ids.slice(0, 2).forEach((id, k) => {
    const benchId = must(benchIds[k]);
    jobById[id] = { kind: 'research', reservedKey: `bench:${benchId}`, benchId, stage: 'work', sessionTicks: 701 + k };
  });
  const eater = must(ids[2]);
  jobById[eater] = {
    kind: 'eat',
    reservedKey: null,
    source: { kind: 'storage' },
    itemKind: 'fineMeal',
    stage: 'toTable',
    table: { buildingId: 90_003, tile: idxOf(at(5, 5)) },
    plannedUnits: 3,
    progress: 0,
    unitsEaten: 0,
    resumeSleep: false,
    resumeSleepEmergency: false,
  };
  return {
    ...w,
    research: {
      completed: done,
      progressById: Object.fromEntries(inProgress.map((id, k) => [id, 12.345678901234567 + k])),
      activeId: must(inProgress[0]),
    },
    moodById: Object.fromEntries(
      ids.map((id, k) => [id, { mood: 37.123456789012345 + k, criticalLatched: k % 2 === 0, memoryUntilTick: memories }]),
    ),
    jobById,
  };
};

// ---------------------------------------------------------------------------
// PR-W3-2A Save v11 (WLD-96) — test-side oracles, independent of the implementation
// ---------------------------------------------------------------------------

/** WLD-130 the five combat-world keys added by v11 (absent from a v10 save). */
export const V11_WORLD_KEYS = ['storyteller', 'battleFormation', 'shelter', 'shelterLinkedToMuster', 'combat'] as const;

/** WLD-130 / WLD-96 default ColonistCombatState (combatWorld.colonistLoadout [F] pistol + workwear). */
export const V11_DEFAULT_COLONIST_COMBAT = {
  weapon: 'pistol',
  armor: ['workwear'],
  combatOutfit: null,
  smokeCharges: 0,
  prdStreak: 0,
  nextShotTick: 0,
  gearSwapTicksLeft: null,
} as const;

/** WLD-96 default combat block for the given colonists (STY-01 / ORD / WLD-130 literals). */
export const v11DefaultCombat = (colonistIds: readonly string[]): JsonRecord => ({
  raid: null,
  enemies: [],
  nextEnemySeq: 1,
  smokeAreas: [],
  supportReadyAtTick: { weakPulse: 0, strongPulse: 0 },
  lastHitTickByTile: {},
  ammoKind: 'standard',
  gate: null,
  colonistById: Object.fromEntries(colonistIds.map((id) => [id, jsonRecord(V11_DEFAULT_COLONIST_COMBAT)])),
});

const PRE_V11_ALL_CATEGORIES = ['material', 'rawFood', 'cookedMeal', 'preservedFood'];

/**
 * WLD-96 test-side oracle: the v11 form of a v10 saved world — ② the five combat-world keys when absent (a present
 * value is kept), ③ storage.textile 0 when absent (no kit retroactively), ④ 'equipment' appended to stockpiles that
 * allowed all four pre-v11 categories. Nothing else.
 */
export const v11WorldOracle = (w10: JsonRecord): JsonRecord => {
  const out: JsonRecord = { ...w10 };
  const colonistIds = Array.isArray(w10.colonistIds) ? (w10.colonistIds as string[]) : [];
  const defaults: JsonRecord = {
    storyteller: { nextRaidTick: null, plannedRaid: null, raidsLaunched: 0, lastRaidEndedTick: null, supplySamples: [] },
    battleFormation: { preset: [], active: false, deployment: [], drafted: [] },
    shelter: { active: false, mode: 'auto', safeZone: [] },
    shelterLinkedToMuster: false,
    combat: v11DefaultCombat(colonistIds),
  };
  for (const key of V11_WORLD_KEYS) if (out[key] === undefined) out[key] = defaults[key];
  const storage = w10.storage as JsonRecord | undefined;
  if (storage !== undefined && storage.textile === undefined) out.storage = { ...storage, textile: 0 };
  const map = w10.map as JsonRecord | undefined;
  const zones = map?.zonesById as Record<string, JsonRecord> | undefined;
  if (map !== undefined && zones !== undefined) {
    out.map = {
      ...map,
      zonesById: Object.fromEntries(
        Object.entries(zones).map(([id, z]) => {
          const allowed = z.allowedCategories as string[] | undefined;
          const wasAll = z.kind === 'stockpile' && allowed !== undefined && PRE_V11_ALL_CATEGORIES.every((c) => allowed.includes(c));
          return [id, wasAll && !allowed.includes('equipment') ? { ...z, allowedCategories: [...allowed, 'equipment'] } : z];
        }),
      ),
    };
  }
  return out;
};

/** The v10 form of a current world (test-side downgrade of the WLD-96 keys: the five keys and storage.textile). */
export const v10World = (w: WorldState): JsonRecord & { map: JsonRecord } => {
  const world = jsonRecord<JsonRecord & { map: JsonRecord }>(serializeWorld(w).world);
  for (const key of V11_WORLD_KEYS) delete world[key];
  const storage = { ...(world.storage as JsonRecord) };
  delete storage.textile;
  world.storage = storage;
  return world;
};

/**
 * The world as a v10 save restores it (WLD-96): default combat world (one default ColonistCombatState per colonist),
 * storage.textile 0 and the pre-v11 'all' stockpiles widened to 'equipment'.
 */
export const withV11Defaults = (w: WorldState): WorldState => {
  const zonesById = Object.fromEntries(
    Object.entries(w.map.zonesById).map(([id, z]) => {
      if (z.kind !== 'stockpile') return [id, z];
      const wasAll = PRE_V11_ALL_CATEGORIES.every((c) => (z.allowedCategories as readonly string[]).includes(c));
      return [id, wasAll && !z.allowedCategories.includes('equipment') ? { ...z, allowedCategories: [...z.allowedCategories, 'equipment' as const] } : z];
    }),
  );
  return {
    ...w,
    storyteller: { nextRaidTick: null, plannedRaid: null, raidsLaunched: 0, lastRaidEndedTick: null, supplySamples: [] },
    battleFormation: { preset: [], active: false, deployment: [], drafted: [] },
    shelter: { active: false, mode: 'auto', safeZone: [] },
    shelterLinkedToMuster: false,
    combat: v11DefaultCombat(w.colonistIds) as unknown as WorldState['combat'],
    storage: { ...w.storage, textile: 0 },
    map: { ...w.map, zonesById },
  };
};

// ---------------------------------------------------------------------------
// PR-R Save v12 (WLD-97) — test-side oracles, independent of the implementation
// ---------------------------------------------------------------------------

const isRecord = (v: unknown): v is JsonRecord => typeof v === 'object' && v !== null && !Array.isArray(v);

/** WLD-97 / WLD-133: the v12 default combat block = the v11 one without the gate key (the gate is gone). */
export const v12DefaultCombat = (colonistIds: readonly string[]): JsonRecord => {
  const combat = v11DefaultCombat(colonistIds);
  delete combat.gate;
  return combat;
};

/**
 * WLD-97 test-side oracle: the v12 form of a v11 saved world — ② map.structureHp {} when absent (a present value is
 * kept — fillSaveDefaults), ③ the combat.gate key deleted whatever its value, ④ map.dirtyFlags.room = true (the first
 * simulated tick after load collapses the out-of-range roofs, WLD-152). Nothing else.
 */
export const v12WorldOracle = (w11: JsonRecord): JsonRecord => {
  const out: JsonRecord = { ...w11 };
  const map = w11.map;
  if (isRecord(map)) {
    out.map = {
      ...map,
      structureHp: map.structureHp === undefined ? {} : map.structureHp,
      dirtyFlags: { ...(map.dirtyFlags as JsonRecord), room: true },
    };
  }
  const combat = w11.combat;
  if (isRecord(combat)) {
    const next: JsonRecord = { ...combat };
    delete next.gate;
    out.combat = next;
  }
  return out;
};

/** The v11 form of a current world (test-side downgrade of WLD-97: no map.structureHp, combat.gate null). */
export const v11World = (w: WorldState): JsonRecord & { map: JsonRecord; combat: JsonRecord } => {
  const world = jsonRecord<JsonRecord & { map: JsonRecord; combat: JsonRecord }>(serializeWorld(w).world);
  const map: JsonRecord = { ...world.map };
  delete map.structureHp;
  world.map = map;
  world.combat = { ...world.combat, gate: null };
  return world;
};

/**
 * The world as a v11 save restores it (WLD-97): structureHp {} when absent (every feature at full HP — interpretation
 * f), no gate key, the room flag on (the first tick's recompute collapses the out-of-range roofs — WLD-152).
 */
export const withV12Defaults = (w: WorldState): WorldState => {
  const combat: Record<string, unknown> = { ...w.combat };
  delete combat.gate;
  return {
    ...w,
    combat: combat as unknown as WorldState['combat'],
    map: { ...w.map, structureHp: w.map.structureHp ?? {}, dirtyFlags: { ...w.map.dirtyFlags, room: true } },
  };
};
