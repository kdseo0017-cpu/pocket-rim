import { describe, expect, it } from 'vitest';
import { SCHEDULE_PRESET_IDS, SKILL_IDS, SKILL_TALENTS } from '../ai/types';
import type { ColonistProfile, SkillTalents, SkillXp } from '../ai/types';
import { createHealthState } from '../health';
import type { ItemKindId } from '../items/types';
import {
  completeBlueprint,
  completeHarvest,
  createZone,
  computeRooms,
  getOrbitalBeamNodeFootprints,
  getRuinClusterTiles,
  placeBuildingBlueprint,
  toTilePos,
} from '../map';
import type { MapState, TileIndex, TilePos } from '../map';
import { computePowerGrid } from '../power';
import { createRngStreams } from '../rng';
import {
  createClimateState,
} from '../temp';
import {
  buildNav,
  decodeRle,
  deserializeSave,
  encodeRle,
  fillSaveDefaults,
  migrateSave,
  serializeWorld,
  spawnColonist,
} from './index';
import { CURRENT_SCHEMA_VERSION, EVENT_LOG_EXCLUDED_KINDS } from './types';
import type { SimEvent, WorldState } from './types';
import {
  ALL_DIRTY,
  CLEAN,
  HATCH,
  SEED,
  W0,
  at,
  centerOf,
  cfg,
  eventsOf,
  expectReservationInvariant,
  idxOf,
  must,
  run,
  runUntil,
  withBuilt,
  withItem,
} from './testHelpers';
/**
 * A real week-1 save (ARCH-13 regression, PR #11 independent review): `JSON.stringify(serializeWorld(w))` written by
 * the week-1 release code (commit f4aa9f6 = PR #9 merge: schema v1, 56x56 map, caches included, no
 * `map.ruinClusterByTile`) for `createWorld(20261130)` + `designateHarvest` deconstruct (one tile of a 2-tile ruin
 * piece) and chop (nearest reachable tree) at tick 0, saved at tick 31 with both designations still pending.
 * Keep it byte-for-byte; never regenerate it with current code.
 */
import WEEK1_V1_SAVE from './fixtures/week1-v1-save.json';
/**
 * A real week-1.5 v3 save (W2-0 regression): `exportSaveJson(world)` (src/save/transfer.ts) written by the PR-D release
 * code (commit 4f1ff34 = PR #15 merge: schema v3, 160x120 map, RLE / sparse layers, `seed`, `gridDirty`, ground items
 * with `resource`, no wire / buildings / zones / event ids) for `createWorld(20261202)` driven headlessly like a
 * player: a 5x5 walled room with a door and floors east of the hatch, 4 trees chopped and 3 rocks mined, +120 stone
 * +30 wood, speed 6x; after 4,500 ticks roofs over the room, 4 more trees, 2 ruin tiles and a 3-wall line north-west,
 * c3 arm damage; saved at tick 4920 mid-work (3 blueprints, 6 designations, 2 harvest jobs + 1 build job working).
 * Keep it byte-for-byte; never regenerate it with current code.
 */
import WEEK1_5_V3_SAVE from './fixtures/week1_5-v3-save.json';
/**
 * A real week-1.5 save (PR-D regression): `exportSaveJson(world)` (src/save/transfer.ts) written by the 1.5-week
 * release code (commit dfadfb2 = PR #14 merge: schema v2, 128x128 map, caches dropped, array layers, no `seed`) for
 * `createWorld(1)` (the app's default seed then) driven headlessly like a player: a 5x5 walled room with a door,
 * floors and later roofs east of the hatch, chop / deconstruct-cluster / mine designations, +100 stone +30 wood,
 * c2 arm damage, speed 3x; then a second batch (a 4x4 wall ring north-west, more trees / rock / a ruin cluster and one
 * wall demolition) saved at tick 7923 mid-work (12 blueprints, 16 designations, 4 ground items, 3 harvest jobs).
 * Keep it byte-for-byte; never regenerate it with current code.
 */
import WEEK1_5_V2_SAVE from './fixtures/week1_5-v2-save.json';
/**
 * A real W2-0 v4 save (W2-1 regression): `JSON.stringify(serializeWorld(w))` written by the W2-0 release code (commit
 * 87da4b2 = PR #16 merge: schema v4, 160x120 map, dirtyFlags, wire layer, buildings with empty `state`, zones,
 * event ids + a 126-event log of blueprintPlaced / blueprintRejected / structureCompleted) for `createWorld(20261203)`
 * driven headlessly like a player: power panel, wood generator, lamp and a rotated cooler completed, 4 wires, a
 * 2-tile stockpile zone, a walled + roofed room in progress; saved at tick 2000 mid-work (11 blueprints, a delivery
 * and two build jobs running, c1 carrying stone). Keep it byte-for-byte; never regenerate it with current code.
 */
import WEEK2_0_V4_SAVE from './fixtures/week2_0-v4-save.json';
/**
 * A real W2-1 v5 save (W2-2 regression): `JSON.stringify(serializeWorld(w))` written by the W2-1 release code (main
 * before the W2-2 branch: schema v5, 160x120, power slots, climate, milestone event log) for `createWorld(20261204)`
 * driven headlessly like a player: lamp, power panel, wood generator (fuel 29) and a bed completed, a 6-tile stockpile
 * and a 9-tile rice growing zone, an indoor room at 14.9 °C, 273 designations; saved at tick 6903 mid-work (three
 * harvest jobs working, 2 blueprints, 2 ground items). No needs / food / bill state, no `food` RNG stream.
 * Keep it byte-for-byte; never regenerate it with current code.
 */
import WEEK2_1_V5_SAVE from './fixtures/week2_1-v5-save.json';
/**
 * A real W2-2 v6 save (W2-3 regression, WLD-87): `JSON.stringify(serializeWorld(w))` written by the W2-2 release code
 * (main after PR #19: schema v6, 160x120, needs / food / stockpiles) for `createWorld(20261205)` driven headlessly like a
 * player; saved at tick 7,899 (day 2 03:03) with c1 walking to eat ground wild berries (feast), c2 walking to forage
 * (ration), c3 asleep on the floor (rest 78): 2 beds, an electric stove with one bill (simple meal until 6), a 6-tile
 * stockpile and a 9-tile rice growing zone, 8 regrowing bushes, 325 wood in the shelter, 7 ground stacks. No W2-3 tables,
 * no sleep `emergency` / eat `resumeSleepEmergency` flags. Keep it byte-for-byte; never regenerate it with current code.
 */
import WEEK2_2_V6_SAVE from './fixtures/week2_2-v6-save.json';
/**
 * A W2-3 v7 save (setting-sync regression, WLD-88): `JSON.stringify(serializeWorld(w))` written by the W2-3 release code
 * (commit e6aa9ca = PR #21 merge: schema v7, 160x120, 1x1 legacy power sites) for `createWorld(20261210)` driven
 * headlessly like a player: +150 stone +80 wood, walls east (82, 76) and south (81, 77) and a floor south-east (82, 77)
 * of the near legacy site at (81, 76) — exactly the tiles a 2x2 widening would cover — completed at tick 828, c2 on the
 * nightShift schedule; then 3 walls north-east of the hatch and 4 trees designated for chopping, saved at tick 1,228
 * mid-work (2 blueprints, 4 designations, c1 / c2 building, c3 chopping). Keep it byte-for-byte; never regenerate it.
 */
import WEEK2_3_V7_SAVE from './fixtures/week2_3-v7-save.json';

describe('WLD-80~88 save schema v8', () => {
  /**
   * Director budget for one save: serialized JSON <= 200KB for a late-game base on 160x120 (PR-D 2026-12-02: 150KB;
   * raised to 200KB by the 2026-12-03 W2-1 directive §0 for power / climate state).
   */
  const SAVE_BUDGET_BYTES = 200_000;
  const busy = (): WorldState =>
    run(W0, 200, [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0), at(3, 0)] }]).world;

  type JsonRecord = Record<string, unknown>;
  /** Plain-JSON deep copy (what a save file read back from disk looks like). */
  const json = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
  /** Plain-JSON deep copy viewed as an untyped record. */
  const jsonRecord = <R>(value: unknown): R => JSON.parse(JSON.stringify(value)) as R;

  // Independent oracles for the WLD-81 layer formats (test-side expectations, not the implementation).
  const rleOracle = (layer: readonly unknown[]): { values: unknown[]; runs: number[] } => {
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
  const sparseOracle = (layer: readonly unknown[]): JsonRecord => {
    const out: JsonRecord = {};
    layer.forEach((v, i) => {
      if (v !== null) out[String(i)] = v;
    });
    return out;
  };
  /** The saved (v3 / v4) form of a plain (array-layer) map, built from the oracles: every structure layer present. */
  const compactMapOracle = (map: JsonRecord): JsonRecord => {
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
  const mapValues = (record: unknown, f: (v: JsonRecord) => unknown): JsonRecord =>
    Object.fromEntries(Object.entries(record as Record<string, JsonRecord>).map(([k, v]) => [k, f(v)]));
  /**
   * WLD-85 test-side oracle: the v4 form of a v3 saved world (independent of the implementation). gridDirty ->
   * dirtyFlags, + wire layer / buildings / zones, blueprint rotation 0, item `resource` -> `itemKind` + freshness null,
   * + storageFreshness / nextEventSeq / eventLog.
   */
  const v4WorldOracle = (w3: JsonRecord): JsonRecord => {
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
  const v5WorldOracle = (w4: JsonRecord): JsonRecord => ({
    ...w4,
    climate: { weather: { rain: null, anomaly: null }, roomTemps: {} },
    eventLog: (w4.eventLog as JsonRecord[]).filter((e) => !(EVENT_LOG_EXCLUDED_KINDS as readonly unknown[]).includes(e.kind)),
  });
  /** NDS-01 createNeedsState() (test-side literal). */
  const FRESH_NEEDS = { hunger: 100, rest: 100, recreation: 100, wellFedUntilTick: null, lastMealStartTick: null };
  /** WLD-86 W2-2 world defaults of a migrated v5 save (test-side literal). */
  const V6_DEFAULTS = {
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
  const v6WorldOracle = (w5: JsonRecord): JsonRecord => {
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
  const NONE_TALENTS = Object.fromEntries(SKILL_IDS.map((s) => [s, 'none'])) as unknown as SkillTalents;
  const ZERO_XP = Object.fromEntries(SKILL_IDS.map((s) => [s, 0])) as unknown as SkillXp;
  /** WLD-87 W2-3 world tables (all absent from a v6 save). */
  const V7_KEYS = ['schedulePresetById', 'skillTalentsById', 'skillXpById', 'profileById', 'workedSkillsById'] as const;
  /**
   * WLD-87 test-side oracle: the v7 form of a v6 saved world — schedulePresetById {} (sparse), and for every colonist
   * without an entry: talents all 'none', XP all 0, profile null, worked skills []; sleep jobs emergency false, eat jobs
   * resumeSleepEmergency false. Skill levels, the RNG streams and every other field are kept.
   */
  const v7WorldOracle = (w6: JsonRecord): JsonRecord => {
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
  const LEGACY_V7_NODE_LIST_KEY = 'geyserIndices';
  const LEGACY_V7_NODE_ID = 'geyser';
  /**
   * WLD-88 test-side oracle: the v8 form of a v7 saved world — the legacy list moves unchanged to
   * map.orbitalBeamNodeAnchors, legacy object values (RLE) become 'orbitalBeamNode' with the runs kept, nothing else.
   */
  const v8WorldOracle = (w7: JsonRecord): JsonRecord => {
    const map: JsonRecord = { ...(w7.map as JsonRecord) };
    map.orbitalBeamNodeAnchors = map[LEGACY_V7_NODE_LIST_KEY];
    delete map[LEGACY_V7_NODE_LIST_KEY];
    const objects = map.objects as { values: unknown[]; runs: number[] };
    map.objects = { values: objects.values.map((v) => (v === LEGACY_V7_NODE_ID ? 'orbitalBeamNode' : v)), runs: objects.runs };
    return { ...w7, map };
  };
  /** WLD-88: a pre-v8 plain objects layer as a v8 load restores it — legacy ids renamed in place, nothing widened. */
  const v8Objects = (objects: readonly unknown[]): unknown[] => objects.map((o) => (o === LEGACY_V7_NODE_ID ? 'orbitalBeamNode' : o));
  /** The v7 form of a (plain JSON) map: anchors under the legacy key, every node tile as the legacy id (array or RLE). */
  const v7Map = (map: JsonRecord): JsonRecord => {
    const out: JsonRecord = { ...map, [LEGACY_V7_NODE_LIST_KEY]: map.orbitalBeamNodeAnchors };
    delete out.orbitalBeamNodeAnchors;
    const rename = (v: unknown): unknown => (v === 'orbitalBeamNode' ? LEGACY_V7_NODE_ID : v);
    const objects = map.objects;
    out.objects = Array.isArray(objects)
      ? objects.map(rename)
      : { ...(objects as JsonRecord), values: ((objects as JsonRecord).values as unknown[]).map(rename) };
    return out;
  };
  /** The v7 form of a current world (test-side downgrade of the WLD-88 map fields). */
  const v7World = (w: WorldState): JsonRecord => {
    const world = jsonRecord<JsonRecord>(serializeWorld(w).world);
    world.map = v7Map(world.map as JsonRecord);
    return world;
  };
  /** The v6 form of a current world (test-side downgrade of the W2-3 fields, WLD-87). */
  const v6World = (w: WorldState): JsonRecord => {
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
  const withV7Defaults = (w: WorldState): WorldState => ({
    ...w,
    schedulePresetById: {},
    skillTalentsById: Object.fromEntries(w.colonistIds.map((id) => [id, NONE_TALENTS])),
    skillXpById: Object.fromEntries(w.colonistIds.map((id) => [id, ZERO_XP])),
    profileById: Object.fromEntries(w.colonistIds.map((id) => [id, null])),
    workedSkillsById: Object.fromEntries(w.colonistIds.map((id) => [id, []])),
  });
  /** The v5 form of a current world (test-side downgrade of the W2-2 fields; storage food removed like a v5 start). */
  const v5World = (w: WorldState): JsonRecord => {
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
  const withoutEventLog = (w: WorldState): WorldState => {
    const { preservedMeal: _p, ...storage } = w.storage;
    return {
      ...withV7Defaults(w),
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
  const legacyWorld = (w: WorldState, version: 1 | 2 | 3): JsonRecord => {
    const world = jsonRecord<JsonRecord & { map: JsonRecord }>(w);
    world.map = v7Map(world.map);
    const v5 = v5World(w);
    for (const key of [...Object.keys(V6_DEFAULTS), 'needsById', ...V7_KEYS]) delete world[key];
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
  /** A late-game base on the current map: walls on a 6-tile room grid (doors mid-wall), floors, roofs over a
   *  50x50 square around the hatch (natural objects skipped), 8 colonists and 60 ground items. */
  const lateBase = (): WorldState => {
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
  const RESOURCE_ORDER: readonly ItemKindId[] = ['wood', 'stone', 'steel', 'parts'];

  it('WLD-81/87/88 serializeWorld v8: caches (powerGrid included) dropped, terrain / objects run-length encoded, structures (wire included) sparse, the rest unchanged', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(8);
    const built = withBuilt(
      withBuilt(withBuilt(withBuilt(W0, 'wall', [at(2, 0), at(3, 0)], false), 'floor', [at(2, 1)], false), 'roof', [at(2, 1), at(3, 1)], false),
      'wire',
      [at(3, 0), at(4, 0)],
      false,
    );
    const before = serializeWorld(built);
    const save = serializeWorld(built);
    expect(save.schemaVersion).toBe(8);
    // WLD-88: the 2x2 node anchors and the 'orbitalBeamNode' object tiles are saved as they are.
    expect(save.world.map.orbitalBeamNodeAnchors).toEqual(built.map.orbitalBeamNodeAnchors);
    expect(save.world.map.objects.values).toContain('orbitalBeamNode');
    expect(LEGACY_V7_NODE_LIST_KEY in save.world.map).toBe(false);
    expect((save.world.map.objects.values as unknown[]).includes(LEGACY_V7_NODE_ID)).toBe(false);
    // W2-3 tables travel as plain JSON (WLD-87).
    for (const key of V7_KEYS) expect(save.world[key]).toEqual(built[key]);
    const expected = jsonRecord<JsonRecord & { map: JsonRecord }>(built);
    delete expected.nav;
    delete expected.powerGrid;
    // The TypedArray caches become plain objects through JSON; the oracle needs the plain-array layers only.
    expect(json(save.world)).toEqual({ ...expected, map: compactMapOracle({ ...expected.map, structures: json(built.map.structures) }) });
    expect(save.world.seed).toBe(SEED);
    expect('nav' in save.world).toBe(false);
    expect('powerGrid' in save.world).toBe(false);
    expect(save.world.climate).toEqual(built.climate);
    expect('roomIdByTile' in save.world.map).toBe(false);
    expect('buildingIdByTile' in save.world.map).toBe(false);
    expect('rooms' in save.world.map).toBe(false);
    expect(save.world.map.structures.building).toEqual({ [String(idxOf(at(2, 0)))]: 'wall', [String(idxOf(at(3, 0)))]: 'wall' });
    expect(save.world.map.structures.wire).toEqual({ [String(idxOf(at(3, 0)))]: 'wire', [String(idxOf(at(4, 0)))]: 'wire' });
    expect(Object.keys(save.world.map.structures.roof).map(Number)).toEqual([idxOf(at(2, 1)), idxOf(at(3, 1))]);
    expect(save.world.map.dirtyFlags).toEqual(CLEAN);
    // Pure: the input still has its caches and array layers.
    expect(serializeWorld(built)).toEqual(before);
    expect(built.nav).toEqual(buildNav(built.map, cfg));
  });

  it('WLD-81 encodeRle is canonical; WLD-82 decodeRle inverts it and accepts non-canonical runs', () => {
    expect(encodeRle([])).toEqual({ values: [], runs: [] });
    expect(encodeRle(['a', 'a', null, null, null, 'b', 'a'])).toEqual({ values: ['a', null, 'b', 'a'], runs: [2, 3, 1, 1] });
    for (const layer of [W0.map.terrain, W0.map.objects, [null], ['x', 'x', 'x']]) {
      const input = [...layer];
      const rle = encodeRle(input);
      expect(rle).toEqual(rleOracle(layer));
      expect(input).toEqual(layer); // not mutated
      rle.values.forEach((v, k) => {
        if (k > 0) expect(v).not.toBe(rle.values[k - 1]);
      });
      expect(decodeRle(json(rle), layer.length)).toEqual(layer);
    }
    expect(decodeRle({ values: ['a', 'a'], runs: [1, 2] }, 3)).toEqual(['a', 'a', 'a']);
    expect(decodeRle({ values: [], runs: [] }, 0)).toEqual([]);
  });

  it('WLD-82 decodeRle rejects malformed layers with invalidSave', () => {
    const bad: unknown[] = [
      null,
      7,
      [],
      { values: ['a'] },
      { runs: [1] },
      { values: 'a', runs: [1] },
      { values: ['a'], runs: 1 },
      { values: ['a', 'b'], runs: [3] },
      { values: ['a'], runs: [0] },
      { values: ['a', 'b'], runs: [-1, 4] },
      { values: ['a'], runs: [1.5] },
      { values: ['a'], runs: ['3'] },
      { values: ['a'], runs: [2] },
      { values: ['a'], runs: [4] },
    ];
    for (const layer of bad) expect(() => decodeRle(layer, 3), JSON.stringify(layer)).toThrow('invalidSave');
  });

  it('WLD-84 fillSaveDefaults fills only absent / undefined keys, shallowly, without mutating', () => {
    const value: JsonRecord = { a: null, b: 0, c: false, d: { x: 1 }, e: undefined, extra: 'kept' };
    const defaults = { a: 1, b: 2, c: true, d: { x: 9, y: 9 }, e: 'filled', f: [1] };
    const frozenValue = { ...value };
    const frozenDefaults = json(defaults);
    const out = fillSaveDefaults(value, defaults);
    expect(out).toEqual({ a: null, b: 0, c: false, d: { x: 1 }, e: 'filled', f: [1], extra: 'kept' });
    expect(out).not.toBe(value);
    expect(value).toEqual(frozenValue);
    expect(defaults).toEqual(frozenDefaults);
    expect(fillSaveDefaults({}, {})).toEqual({});
  });

  it('WLD-81 160x120 save JSON stays within the 200KB budget (fresh map and a late-game base)', () => {
    expect([W0.map.width, W0.map.height]).toEqual([cfg.map.width, cfg.map.height]);
    const base = lateBase();
    const counts = (['building', 'floor', 'roof'] as const).map((layer) => base.map.structures[layer].filter((s) => s !== null).length);
    // The late base really is big (natural-object tiles skipped): ~600 walls / doors, > 1,000 floors,
    // > 1,500 roofs, 8 colonists (seed 20261130: 597 / 1,264 / 1,861).
    expect(counts[0]).toBeGreaterThan(500);
    expect(counts[1]).toBeGreaterThan(1000);
    expect(counts[2]).toBeGreaterThan(1500);
    expect(base.colonistIds).toHaveLength(8);
    for (const w of [W0, busy(), base]) {
      const text = JSON.stringify(serializeWorld(w));
      expect(/^[\x20-\x7e]*$/.test(text)).toBe(true); // ASCII only -> string length = UTF-8 bytes
      expect(text.length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
      expect(deserializeSave(JSON.parse(text), cfg)).toEqual(w);
    }
  });

  it('WLD-82 migrateSave rejects invalid and future saves', () => {
    for (const raw of [null, 7, 'x', {}, { schemaVersion: '1', world: {} }, { schemaVersion: 0, world: {} }, { schemaVersion: 1.5, world: {} }]) {
      expect(() => migrateSave(raw)).toThrow('invalidSave');
    }
    expect(() => migrateSave({ schemaVersion: CURRENT_SCHEMA_VERSION + 1, world: {} })).toThrow('unsupportedSchemaVersion');
  });

  it('WLD-82/85/86/87/88 v1, v2 and v3 saves migrate along v1 -> ... -> v8, recover the seed and load identically', () => {
    // Mid-work: pending wall blueprints, deliveries in progress (carried stacks) and an event history (W2-1: only
    // milestone kinds are logged, so a debug weather change provides the logged `weatherChanged`; older saves have
    // neither the log nor the climate).
    const w = run(W0, 3, [
      { type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0), at(3, 0), at(4, 0), at(5, 0), at(6, 0)] },
      { type: 'debugSetWeather', weather: 'rain', hours: 1 },
    ]).world;
    expect(Object.keys(w.map.blueprints).length).toBeGreaterThan(0);
    expect(w.colonistIds.some((id) => w.carryById[id] !== null)).toBe(true);
    expect(w.eventLog.length).toBeGreaterThan(0);
    for (const version of [1, 2, 3] as const) {
      const raw: unknown = json({ schemaVersion: version, world: legacyWorld(w, version) });
      const frozen = json(raw);
      const save = migrateSave(raw);
      expect(raw).toEqual(frozen); // input not mutated
      expect(save, `v${version}`).toEqual(json(serializeWorld(withoutEventLog(w))));
      expect(save.world.seed).toBe(SEED);
      expect(deserializeSave(raw, cfg), `v${version}`).toEqual(withoutEventLog(w));
    }
  });

  it('WLD-82 v2 -> v3 recovers seed = (rng.combat.s ^ imul(2, 0x9E3779B9)) >>> 0 for any seed; an existing seed is kept', () => {
    for (const seed of [0, 1, 7, 0xffffffff]) {
      const fake = { ...W0, seed, rng: createRngStreams(seed) };
      const save = migrateSave(json({ schemaVersion: 2, world: legacyWorld(fake, 2) }));
      expect(save.world.seed).toBe(seed);
      expect(save.world.rng).toEqual(createRngStreams(seed));
    }
    const kept = { ...legacyWorld(W0, 2), seed: 12345 };
    expect(migrateSave({ schemaVersion: 2, world: kept }).world.seed).toBe(12345);
  });

  it('WLD-80/82 JSON round trip restores an identical world', () => {
    const w = busy();
    const raw: unknown = json(serializeWorld(w));
    expect(migrateSave(raw)).toEqual(serializeWorld(w));
    expect(deserializeSave(raw, cfg)).toEqual(w);
  });

  it('WLD-82 caches are rebuilt from the saved map with the given config (dirtyFlags kept)', () => {
    const dirty = withBuilt(W0, 'wall', [at(2, 0)], true);
    const restored = deserializeSave(json(serializeWorld(dirty)), cfg);
    expect(restored.map.dirtyFlags).toEqual(ALL_DIRTY);
    expect(restored.map.structures).toEqual(dirty.map.structures);
    expect(restored.nav).toEqual(buildNav(dirty.map, cfg));
    expect(restored.powerGrid).toEqual(computePowerGrid(dirty.map, cfg.build, cfg.power));
    expect(restored.powerGrid.netByTile).toBeInstanceOf(Int32Array);
    const rooms = computeRooms(dirty.map, cfg.map, cfg.build);
    expect(restored.map.roomIdByTile).toEqual(rooms.roomIdByTile);
    expect(restored.map.rooms).toEqual(rooms.rooms);
  });

  it('WLD-84 RNG streams missing from a save are derived from the seed; present streams are kept', () => {
    const w = busy();
    const raw = jsonRecord<JsonRecord & { world: JsonRecord & { rng: JsonRecord } }>(serializeWorld(w));
    delete raw.world.rng.social;
    delete raw.world.rng.wildlife;
    const fresh = createRngStreams(SEED);
    const save = migrateSave(raw);
    expect(save.world.rng).toEqual({ ...w.rng, social: fresh.social, wildlife: fresh.wildlife });
    expect(save.world.rng.mapGen).toEqual(w.rng.mapGen); // a consumed stream is never reset
    expect(deserializeSave(raw, cfg).rng).toEqual(save.world.rng);
  });

  it('WLD-82/84 invalid seeds, rng tables and v3 layers throw invalidSave', () => {
    const v3 = (): JsonRecord & { world: JsonRecord & { map: JsonRecord } } =>
      jsonRecord<JsonRecord & { world: JsonRecord & { map: JsonRecord } }>(serializeWorld(W0));
    const withWorld = (patch: JsonRecord): unknown => {
      const raw = v3();
      return { ...raw, world: { ...raw.world, ...patch } };
    };
    const withMap = (patch: JsonRecord): unknown => {
      const raw = v3();
      return { ...raw, world: { ...raw.world, map: { ...raw.world.map, ...patch } } };
    };
    const noSeed = v3();
    delete noSeed.world.seed;
    const migrateFails: unknown[] = [
      noSeed, // v3 never backfills the seed
      withWorld({ seed: -1 }),
      withWorld({ seed: 1.5 }),
      withWorld({ seed: 2 ** 32 }),
      withWorld({ seed: '1' }),
      withWorld({ rng: null }),
      withWorld({ rng: [] }),
    ];
    for (const raw of migrateFails) {
      expect(() => migrateSave(raw), JSON.stringify(raw).slice(0, 60)).toThrow('invalidSave');
      expect(() => deserializeSave(raw, cfg)).toThrow('invalidSave');
    }
    // v2 seed backfill needs a usable combat stream.
    for (const combat of [null, { s: -1 }, { s: 1.5 }, { s: 2 ** 32 }, {}]) {
      const world = { ...legacyWorld(W0, 2), rng: { ...json(W0.rng), combat } };
      expect(() => migrateSave({ schemaVersion: 2, world }), JSON.stringify(combat)).toThrow('invalidSave');
    }
    // Decoding happens on load: broken RLE or out-of-range sparse keys.
    const n = W0.map.width * W0.map.height;
    const terrain = encodeRle(W0.map.terrain);
    const decodeFails: unknown[] = [
      withMap({ terrain: { values: terrain.values, runs: [...terrain.runs.slice(0, -1), (terrain.runs.at(-1) ?? 0) + 1] } }),
      withMap({ objects: null }),
      withMap({ structures: { building: { [String(n)]: 'wall' }, floor: {}, roof: {}, wire: {} } }),
      withMap({ structures: { building: { '-1': 'wall' }, floor: {}, roof: {}, wire: {} } }),
      withMap({ structures: { building: { abc: 'wall' }, floor: {}, roof: {}, wire: {} } }),
      withMap({ structures: { building: { '1.5': 'wall' }, floor: {}, roof: {}, wire: {} } }),
      withMap({ structures: { building: {}, floor: {}, roof: {}, wire: { [String(n)]: 'wire' } } }),
      withMap({ structures: { building: {}, floor: {}, roof: {} } }),
      withMap({ structures: null }),
      // WLD-85: buildings / zones must be plain objects; a building must fit the grid without overlaps (MAP-52).
      withMap({ buildingsById: null }),
      withMap({ zonesById: [] }),
      withMap({ buildingsById: { 1: { id: 1, kind: 'table', anchorTile: n - 1, rotation: 0, enabled: true, state: {} } } }),
      withMap({ buildingsById: { 1: { id: 1, kind: 'sofa', anchorTile: 0, rotation: 0, enabled: true, state: {} } } }),
    ];
    for (const raw of decodeFails) {
      expect(() => deserializeSave(raw, cfg), JSON.stringify(raw).slice(0, 60)).toThrow('invalidSave');
    }
  });

  // --- Real week-1 v1 save (WLD-82 ruinClusterByTile backfill) -------------------------------------------------

  /** A fresh deep copy of the week-1 save file, as untyped JSON. */
  const week1Save = (): { schemaVersion: number; world: JsonRecord & { map: JsonRecord } } =>
    jsonRecord<{ schemaVersion: number; world: JsonRecord & { map: JsonRecord } }>(WEEK1_V1_SAVE);
  /** The week-1 save with fields of its map replaced. */
  const week1SaveWithMap = (patch: JsonRecord): unknown => {
    const raw = week1Save();
    return { ...raw, world: { ...raw.world, map: { ...raw.world.map, ...patch } } };
  };
  const V1_MAP = week1Save().world.map as unknown as Omit<MapState, 'ruinClusterByTile'>;
  const V1_RUINS: readonly TileIndex[] = V1_MAP.objects.flatMap((o, i) => (o === 'ruin' ? [i] : []));
  const chebyshev = (a: TileIndex, b: TileIndex): number => {
    const pa = toTilePos(V1_MAP.width, a);
    const pb = toTilePos(V1_MAP.width, b);
    return Math.max(Math.abs(pa.x - pb.x), Math.abs(pa.y - pb.y));
  };
  const ascending = (tiles: readonly number[]): number[] => [...tiles].sort((a, b) => a - b);
  const pendingTile = (map: MapState, kind: 'chop' | 'deconstruct'): TileIndex =>
    must(Object.values(map.designations).find((d) => d.kind === kind)).tile;

  it('WLD-82 a real week-1 v1 save (no ruinClusterByTile) migrates with one cluster id per 8-connected ruin component', () => {
    // The fixture really is a week-1 save.
    const raw = week1Save();
    expect(raw.schemaVersion).toBe(1);
    expect(V1_MAP.width * V1_MAP.height).toBe(V1_MAP.objects.length);
    expect('ruinClusterByTile' in raw.world.map).toBe(false);
    expect('seed' in raw.world).toBe(false);
    expect('nav' in raw.world && 'roomIdByTile' in raw.world.map && 'rooms' in raw.world.map).toBe(true);

    const save = migrateSave(raw);
    expect(raw).toEqual(week1Save()); // input not mutated
    expect(save.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect('nav' in save.world).toBe(false);
    expect('roomIdByTile' in save.world.map).toBe(false);
    expect('rooms' in save.world.map).toBe(false);

    // The fixture was made by createWorld(20261130): the seed is recovered exactly (WLD-82 v2 -> v3).
    expect(save.world.seed).toBe(20261130);
    const streams = createRngStreams(20261130);
    const rawRng = raw.world.rng as JsonRecord;
    expect(save.world.rng).toEqual({ ...streams, mapGen: rawRng.mapGen });

    // Everything except the dropped caches, the backfilled ruinClusterByTile, the seed and the compacted layers
    // is the saved value.
    const byTile = save.world.map.ruinClusterByTile;
    const expectedWorld: JsonRecord = { ...raw.world, seed: 20261130 };
    delete expectedWorld.nav;
    const expectedMap = compactMapOracle({ ...raw.world.map, ruinClusterByTile: byTile });
    expect(json(save.world)).toEqual(
      v8WorldOracle(v7WorldOracle(v6WorldOracle(v5WorldOracle(v4WorldOracle({ ...expectedWorld, map: expectedMap }))))),
    );
    // Regression (W2-3 phase 2): the v1 chain ends at v7 — W2-3 tables filled, no generation info, default schedules.
    // Setting sync (WLD-88): ... and at v8 — the week-1 1x1 legacy sites become 1x1 orbital beam nodes.
    expect(save.world.map.orbitalBeamNodeAnchors).toEqual((raw.world.map as JsonRecord)[LEGACY_V7_NODE_LIST_KEY]);
    expect(save.world.schedulePresetById).toEqual({});
    expect(save.world.colonistIds.map((id) => save.world.profileById[id])).toEqual(save.world.colonistIds.map(() => null));

    // MAP-08 invariant: keys = exactly the ruin tiles.
    expect(V1_RUINS.length).toBeGreaterThan(0);
    expect(ascending(Object.keys(byTile).map(Number))).toEqual(V1_RUINS);
    // 8-adjacent ruin tiles share an id.
    for (const a of V1_RUINS) {
      for (const b of V1_RUINS) {
        if (chebyshev(a, b) === 1) expect(byTile[String(a)], `${a}~${b}`).toBe(byTile[String(b)]);
      }
    }
    // Ids are 0, 1, 2, ... by first appearance in ascending tile order (= each component's smallest tile).
    let nextId = 0;
    for (const i of V1_RUINS) {
      const id = must(byTile[String(i)]);
      if (id === nextId) nextId++;
      else expect(id).toBeLessThan(nextId);
    }
    // Known answer for this fixture (components counted independently of the implementation): 25 tiles, 10 clusters.
    const sizes = Array.from({ length: nextId }, (_, id) => V1_RUINS.filter((i) => byTile[String(i)] === id).length);
    expect(sizes).toEqual([4, 2, 4, 2, 1, 4, 2, 2, 2, 2]);

    // A ruinClusterByTile that is not a plain object is backfilled the same way.
    for (const broken of [null, [], 3]) {
      expect(migrateSave(week1SaveWithMap({ ruinClusterByTile: broken })).world.map.ruinClusterByTile).toEqual(byTile);
    }
  });

  it('WLD-82 a loaded week-1 v1 save supports getRuinClusterTiles and completeHarvest (tree, ruin)', () => {
    const w = deserializeSave(week1Save(), cfg);
    const map = w.map;
    expect(map.width).toBe(V1_MAP.width);
    expect(map.terrain).toEqual(V1_MAP.terrain);
    // WLD-88: the legacy 1x1 sites keep their single stored tile (renamed, not widened) and are reported 1x1 (MAP-16).
    expect(map.objects).toEqual(v8Objects(V1_MAP.objects));
    const legacyAnchors = (V1_MAP as unknown as JsonRecord)[LEGACY_V7_NODE_LIST_KEY] as number[];
    expect(legacyAnchors.length).toBeGreaterThan(0);
    expect(map.orbitalBeamNodeAnchors).toEqual(legacyAnchors);
    expect(map.objects.filter((o) => o === 'orbitalBeamNode')).toHaveLength(legacyAnchors.length);
    expect(getOrbitalBeamNodeFootprints(map, cfg.map)).toEqual(legacyAnchors.map((anchor) => ({ anchor, w: 1, h: 1 })));
    expect(map.structures).toEqual({ ...V1_MAP.structures, wire: new Array(map.width * map.height).fill(null) });
    expect(w.nav).toEqual(buildNav(map, cfg));
    const rooms = computeRooms(map, cfg.map, cfg.build);
    expect(map.roomIdByTile).toEqual(rooms.roomIdByTile);
    expect(map.rooms).toEqual(rooms.rooms);

    const ruinTile = pendingTile(map, 'deconstruct');
    const treeTile = pendingTile(map, 'chop');
    expect(map.objects[ruinTile]).toBe('ruin');
    expect(map.objects[treeTile]).toBe('tree');

    // MAP-15 on the backfilled clusters.
    const cluster = getRuinClusterTiles(map, ruinTile);
    expect(cluster).toContain(ruinTile);
    expect(cluster.length).toBeGreaterThan(1); // the fixture designates one tile of a 2-tile piece
    expect(cluster).toEqual(ascending(cluster));
    for (const i of cluster) expect(getRuinClusterTiles(map, i)).toEqual(cluster);
    expect(getRuinClusterTiles(map, map.hatchIndex)).toEqual([]);
    expect(getRuinClusterTiles(map, treeTile)).toEqual([]);

    // MAP-26: chopping a tree leaves the cluster record untouched (same reference).
    const chopped = completeHarvest(map, treeTile, cfg.map, cfg.build);
    expect(chopped.map.objects[treeTile]).toBeNull();
    expect(chopped.map.ruinClusterByTile).toBe(map.ruinClusterByTile);

    // MAP-26: deconstructing the ruin removes only its entry; the rest of the cluster keeps the id.
    const clusterId = must(map.ruinClusterByTile[String(ruinTile)]);
    const cleared = completeHarvest(chopped.map, ruinTile, cfg.map, cfg.build);
    expect(cleared.map.objects[ruinTile]).toBeNull();
    expect(cleared.map.ruinClusterByTile[String(ruinTile)]).toBeUndefined();
    expect(getRuinClusterTiles(cleared.map, ruinTile)).toEqual([]);
    const rest = cluster.filter((i) => i !== ruinTile);
    for (const i of rest) {
      expect(cleared.map.ruinClusterByTile[String(i)]).toBe(clusterId);
      expect(getRuinClusterTiles(cleared.map, i)).toEqual(rest);
    }
  });

  it('WLD-82 a loaded week-1 v1 save keeps simulating until its pending chop and deconstruct complete', () => {
    const w = deserializeSave(week1Save(), cfg);
    expect(Object.keys(w.map.designations)).toHaveLength(2);
    const ruinTile = pendingTile(w.map, 'deconstruct');

    const r = runUntil(w, (current) => Object.keys(current.map.designations).length === 0, 3000);
    const done = eventsOf(r.events, 'harvestCompleted').map((e) => e.payload.designation);
    expect([...done].sort()).toEqual(['chop', 'deconstruct']);
    expect(r.world.map.objects[ruinTile]).toBeNull();
    const ruinsNow = r.world.map.objects.flatMap((o, i) => (o === 'ruin' ? [i] : []));
    expect(ruinsNow).toHaveLength(V1_RUINS.length - 1);
    expect(ascending(Object.keys(r.world.map.ruinClusterByTile).map(Number))).toEqual(ruinsNow);
  });

  it('WLD-82 corrupted saves (no map object, unusable v1 / v2 map) throw invalidSave', () => {
    const v2 = (patch: JsonRecord): unknown => {
      const world = legacyWorld(W0, 2) as JsonRecord & { map: JsonRecord };
      return { schemaVersion: 2, world: { ...world, map: { ...world.map, ...patch } } };
    };
    const corrupted: unknown[] = [
      { schemaVersion: CURRENT_SCHEMA_VERSION, world: {} },
      { schemaVersion: CURRENT_SCHEMA_VERSION, world: { map: null } },
      { schemaVersion: CURRENT_SCHEMA_VERSION, world: { map: 7 } },
      { schemaVersion: CURRENT_SCHEMA_VERSION, world: { map: [] } },
      { schemaVersion: 1, world: {} },
      { schemaVersion: 1, world: { map: 'x' } },
      { schemaVersion: 2, world: {} },
      { schemaVersion: 2, world: { map: null } },
      week1SaveWithMap({ objects: null }),
      week1SaveWithMap({ objects: [] }),
      week1SaveWithMap({ width: 0 }),
      week1SaveWithMap({ width: V1_MAP.width + 0.5 }),
      week1SaveWithMap({ height: String(V1_MAP.height) }),
      week1SaveWithMap({ terrain: [] }),
      v2({ terrain: null }),
      v2({ terrain: W0.map.terrain.slice(1) }),
      v2({ objects: 'x' }),
      v2({ structures: null }),
      v2({ structures: { ...W0.map.structures, floor: W0.map.structures.floor.slice(1) } }),
      v2({ structures: { building: W0.map.structures.building, floor: W0.map.structures.floor } }),
      v2({ width: -1 }),
    ];
    for (const raw of corrupted) {
      expect(() => migrateSave(raw), JSON.stringify(raw).slice(0, 80)).toThrow('invalidSave');
      expect(() => deserializeSave(raw, cfg), JSON.stringify(raw).slice(0, 80)).toThrow('invalidSave');
    }
  });

  // --- Real week-1.5 v2 save (PR-D regression: 128x128, schema v2, no seed) -------------------------------------

  const week15Save = (): { schemaVersion: number; world: JsonRecord & { map: JsonRecord } } =>
    jsonRecord<{ schemaVersion: number; world: JsonRecord & { map: JsonRecord } }>(WEEK1_5_V2_SAVE);

  it('WLD-82 a real week-1.5 v2 save (128x128, no seed) migrates to v3: seed recovered, layers compacted, the rest kept', () => {
    const raw = week15Save();
    // The fixture really is a 1.5-week save.
    expect(raw.schemaVersion).toBe(2);
    expect([raw.world.map.width, raw.world.map.height]).toEqual([128, 128]);
    expect('seed' in raw.world).toBe(false);
    expect('nav' in raw.world || 'rooms' in raw.world.map).toBe(false);
    expect(Array.isArray(raw.world.map.terrain)).toBe(true);

    const save = migrateSave(raw);
    expect(raw).toEqual(week15Save()); // input not mutated
    expect(save.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    // Saved from createWorld(1) (the app's default seed at the time).
    expect(save.world.seed).toBe(1);
    expect(json(save.world)).toEqual(
      v8WorldOracle(v7WorldOracle(v6WorldOracle(v5WorldOracle(v4WorldOracle({ ...raw.world, seed: 1, map: compactMapOracle(raw.world.map) }))))),
    );
    // Regression (W2-3 phase 2): the v2 chain ends at v7 (every colonist gets the W2-3 per-colonist entries).
    expect(Object.keys(save.world.skillTalentsById).sort()).toEqual([...save.world.colonistIds].sort());

    // v3 / v4 / v5 is far smaller than the v2 file and within the save budget.
    const v2Bytes = JSON.stringify(raw).length;
    const v3Bytes = JSON.stringify(save).length;
    expect(v3Bytes).toBeLessThan(v2Bytes / 4);
    expect(v3Bytes).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
  });

  it('WLD-82/83 the loaded week-1.5 v2 save round-trips through v3 and keeps simulating identically', () => {
    const raw = week15Save();
    const w = deserializeSave(raw, cfg);
    const v2Map = raw.world.map as unknown as MapState;
    expect(w.map.terrain).toEqual(v2Map.terrain);
    // WLD-88: legacy 1x1 sites renamed in place (never widened), reported 1x1 (MAP-16).
    expect(w.map.objects).toEqual(v8Objects(v2Map.objects));
    const legacyAnchors = (v2Map as unknown as JsonRecord)[LEGACY_V7_NODE_LIST_KEY] as number[];
    expect(legacyAnchors.length).toBeGreaterThan(0);
    expect(w.map.objects.filter((o) => o === 'orbitalBeamNode')).toHaveLength(legacyAnchors.length);
    expect(getOrbitalBeamNodeFootprints(w.map, cfg.map)).toEqual(legacyAnchors.map((anchor) => ({ anchor, w: 1, h: 1 })));
    expect(w.map.structures).toEqual({ ...v2Map.structures, wire: new Array(128 * 128).fill(null) });
    expect(w.nav).toEqual(buildNav(w.map, cfg));
    expect(Object.keys(w.map.designations).length).toBeGreaterThan(0);
    expect(Object.keys(w.map.blueprints).length).toBeGreaterThan(0);
    expect(w.colonistIds.some((id) => w.jobById[id] !== null)).toBe(true);

    // v5 round trip of the loaded world is lossless.
    const again = deserializeSave(json(serializeWorld(w)), cfg);
    expect(again).toEqual(w);

    // Both continue identically and the pending work keeps progressing.
    const a = run(w, 3000);
    const b = run(again, 3000);
    expect(b.world).toEqual(a.world);
    expect(b.events).toEqual(a.events);
    expect(eventsOf(a.events, 'harvestCompleted').length).toBeGreaterThan(0);
    expect(eventsOf(a.events, 'structureCompleted').length).toBeGreaterThan(0);
    expectReservationInvariant(a.world);
  });

  // --- W2-0 / W2-1 (WLD-85): v4 / v5 fields, real v3 / v4 saves, the 200KB budget with buildings / zones / events -----

  /**
   * A W2-1 worst-case base: the late base + 20 buildings with every power slot (and a target temperature) filled with
   * long floats, 3 zones, a 60-tile wire line, food items, a full 200-event log of milestone kinds, rain and a
   * temperature for every indoor room.
   */
  const w2Base = (): WorldState => {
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

  it('WLD-81/85/86 160x120 W2-2 base (late base + 20 slotted buildings, 3 zones, wires, food, crops, bills, needs, room temperatures, a full 200-event log) stays within 200KB', () => {
    const w = w2Base();
    const text = JSON.stringify(serializeWorld(w));
    expect(/^[\x20-\x7e]*$/.test(text)).toBe(true);
    expect(text.length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
    expect(deserializeSave(JSON.parse(text), cfg)).toEqual(w);
  });

  it('WLD-85/86 buildings (power slots), zones, wires, freshness, climate, needs, crops, bills and the event log survive a save round trip; caches are rebuilt', () => {
    const w = w2Base();
    const restored = deserializeSave(json(serializeWorld(w)), cfg);
    expect(restored).toEqual(w);
    expect(restored.powerGrid).toEqual(computePowerGrid(w.map, cfg.build, cfg.power));
    expect(restored.powerGrid.nets.length).toBeGreaterThan(0);
    expect(restored.map.buildingIdByTile).toBeInstanceOf(Int32Array);
    expect(restored.map.buildingIdByTile).toEqual(w.map.buildingIdByTile);
    expect(restored.nav.passable).toBeInstanceOf(Uint8Array);
  });

  /**
   * WLD-87 W2-3 worst case: the W2-2 base plus, for all 8 colonists, every skill at level 12 with long-float XP, mixed
   * talents, the longest bucket / occupation keys with a flaw slot, every skill in the worked list and a schedule entry.
   */
  const w3Base = (): WorldState => {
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

  it('WLD-81/87 160x120 W2-3 base (W2-2 worst + 8 colonists with talents, long-float XP, profiles, worked skills, schedules) stays within 200KB', () => {
    const w = w3Base();
    expect(w.colonistIds).toHaveLength(8);
    const text = JSON.stringify(serializeWorld(w));
    expect(/^[\x20-\x7e]*$/.test(text)).toBe(true);
    expect(text.length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
    expect(deserializeSave(JSON.parse(text), cfg)).toEqual(w);
  });

  const week15V3Save = (): { schemaVersion: number; world: JsonRecord & { map: JsonRecord } } =>
    jsonRecord<{ schemaVersion: number; world: JsonRecord & { map: JsonRecord } }>(WEEK1_5_V3_SAVE);

  it('WLD-85/86/87/88 a real 1.5-week v3 save (PR-D release, 160x120, mid-work) migrates to v8 exactly as the WLD-85/86/87/88 oracles say', () => {
    const raw = week15V3Save();
    // The fixture really is a PR-D v3 save.
    expect(raw.schemaVersion).toBe(3);
    expect([raw.world.map.width, raw.world.map.height]).toEqual([160, 120]);
    expect(raw.world.seed).toBe(20261202);
    expect(raw.world.map.gridDirty).toBe(false);
    expect('dirtyFlags' in raw.world.map || 'wire' in (raw.world.map.structures as JsonRecord)).toBe(false);
    expect(Object.keys(raw.world.map.blueprints as JsonRecord).length).toBeGreaterThan(0);
    expect(Object.keys(raw.world.map.designations as JsonRecord).length).toBeGreaterThan(0);

    const save = migrateSave(raw);
    expect(raw).toEqual(week15V3Save()); // input not mutated
    expect(save.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(json(save.world)).toEqual(v8WorldOracle(v7WorldOracle(v6WorldOracle(v5WorldOracle(v4WorldOracle(raw.world))))));
    expect(Object.values(save.world.map.blueprints).every((b) => b.rotation === 0)).toBe(true);
    expect(save.world.map.dirtyFlags).toEqual(CLEAN);
  });

  it('WLD-83/85 the loaded v3 save round-trips through v8 and keeps simulating identically (work completes)', () => {
    const w = deserializeSave(week15V3Save(), cfg);
    expect(w.nextEventSeq).toBe(1);
    expect(w.eventLog).toEqual([]);
    expect(w.map.structures.wire.every((c) => c === null)).toBe(true);
    expect(w.colonistIds.some((id) => w.jobById[id] !== null)).toBe(true);
    const again = deserializeSave(json(serializeWorld(w)), cfg);
    expect(again).toEqual(w);
    const a = run(w, 2500);
    const b = run(again, 2500);
    expect(b.world).toEqual(a.world);
    expect(b.events).toEqual(a.events);
    expect(eventsOf(a.events, 'harvestCompleted').length).toBeGreaterThan(0);
    expect(eventsOf(a.events, 'structureCompleted').length).toBeGreaterThan(0);
    // Event ids start at 1 on a migrated save and count up.
    expect(a.events[0]?.id).toBe(1);
    expectReservationInvariant(a.world);
  });

  it('WLD-85 v3 -> v4 keeps fields that are already present (fillSaveDefaults) and rejects unusable v3 worlds', () => {
    const raw = week15V3Save();
    const withPresent = {
      ...raw,
      world: { ...raw.world, nextEventSeq: 77, map: { ...raw.world.map, dirtyFlags: { nav: true, room: false, power: false } } },
    };
    const save = migrateSave(withPresent);
    expect(save.world.nextEventSeq).toBe(77);
    expect(save.world.map.dirtyFlags).toEqual({ nav: true, room: false, power: false });
    expect('gridDirty' in save.world.map).toBe(false);
    const v3WithMap = (patch: JsonRecord): unknown => ({ ...raw, world: { ...raw.world, map: { ...raw.world.map, ...patch } } });
    const v3WithWorld = (patch: JsonRecord): unknown => ({ ...raw, world: { ...raw.world, ...patch } });
    for (const bad of [
      v3WithMap({ structures: null }),
      v3WithMap({ blueprints: [] }),
      v3WithWorld({ items: null }),
      v3WithWorld({ carryById: 3 }),
      { ...raw, world: { ...raw.world, map: null } },
    ]) {
      expect(() => migrateSave(bad), JSON.stringify(bad).slice(0, 60)).toThrow('invalidSave');
    }
  });

  // --- Real W2-0 v4 save (W2-1 regression: v4 -> v5) -------------------------------------------------------------

  const week20V4Save = (): { schemaVersion: number; world: JsonRecord & { map: JsonRecord } } =>
    jsonRecord<{ schemaVersion: number; world: JsonRecord & { map: JsonRecord } }>(WEEK2_0_V4_SAVE);

  it('WLD-85/86/87/88 a real W2-0 v4 save (PR #16 release, 160x120, mid-work) migrates to v8: empty climate, log without excluded kinds, the rest kept', () => {
    const raw = week20V4Save();
    // The fixture really is a W2-0 v4 save.
    expect(raw.schemaVersion).toBe(4);
    expect([raw.world.map.width, raw.world.map.height]).toEqual([160, 120]);
    expect(raw.world.seed).toBe(20261203);
    expect(raw.world.tick).toBe(2000);
    expect('climate' in raw.world).toBe(false);
    const buildings = Object.values(raw.world.map.buildingsById as Record<string, JsonRecord>);
    expect(buildings.map((b) => b.kind)).toEqual(['powerPanel', 'woodGenerator', 'lamp', 'cooler']);
    expect(buildings.every((b) => JSON.stringify(b.state) === '{}')).toBe(true);
    const rawLog = raw.world.eventLog as JsonRecord[];
    expect(rawLog).toHaveLength(126);
    expect(new Set(rawLog.map((e) => e.kind))).toEqual(new Set(['blueprintPlaced', 'blueprintRejected', 'structureCompleted']));

    const save = migrateSave(raw);
    expect(raw).toEqual(week20V4Save()); // input not mutated
    expect(save.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(json(save.world)).toEqual(v8WorldOracle(v7WorldOracle(v6WorldOracle(v5WorldOracle(raw.world)))));
    // Every W2-0 entry is per-tile noise under the W2-1 policy: the migrated log is empty, the id counter is kept.
    expect(save.world.eventLog).toEqual([]);
    expect(save.world.nextEventSeq).toBe(raw.world.nextEventSeq);
    expect(save.world.climate).toEqual(createClimateState());
    expect(JSON.stringify(save).length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
  });

  it('WLD-83/85 the loaded v4 save rebuilds its power grid, round-trips through v8 and keeps simulating identically', () => {
    const w = deserializeSave(week20V4Save(), cfg);
    expect(w.powerGrid).toEqual(computePowerGrid(w.map, cfg.build, cfg.power));
    expect(w.powerGrid.nets.some((n) => n.hasHatch)).toBe(true);
    expect(w.colonistIds.some((id) => w.jobById[id] !== null)).toBe(true);
    const again = deserializeSave(json(serializeWorld(w)), cfg);
    expect(again).toEqual(w);
    const a = run(w, 2500);
    const b = run(again, 2500);
    expect(b.world).toEqual(a.world);
    expect(b.events).toEqual(a.events);
    expect(eventsOf(a.events, 'structureCompleted').length).toBeGreaterThan(0);
    // The hourly power bucket ran on the old buildings (missing slots read as defaults) and the log holds milestones only.
    const lamp = must(Object.values(a.world.map.buildingsById).find((bld) => bld.kind === 'lamp'));
    expect(typeof lamp.state.powered).toBe('boolean');
    for (const e of a.world.eventLog) expect(EVENT_LOG_EXCLUDED_KINDS).not.toContain(e.kind);
    expectReservationInvariant(a.world);
  });

  it('WLD-85 v4 -> v5 keeps a present climate (fillSaveDefaults); a non-array log or a malformed climate is invalidSave', () => {
    const raw = week20V4Save();
    const climate = { weather: { rain: { untilTick: 2450 }, anomaly: null }, roomTemps: { 0: 17.5 } };
    const kept = migrateSave({ ...raw, world: { ...raw.world, climate } });
    expect(kept.world.climate).toEqual(climate);
    const absentLog: JsonRecord = { ...raw.world };
    delete absentLog.eventLog;
    expect(migrateSave({ ...raw, world: absentLog }).world.eventLog).toEqual([]);
    const v4With = (patch: JsonRecord): unknown => ({ ...raw, world: { ...raw.world, ...patch } });
    for (const bad of [
      v4With({ eventLog: {} }),
      v4With({ eventLog: 'x' }),
      v4With({ climate: 3 }),
      v4With({ climate: { weather: null, roomTemps: {} } }),
      v4With({ climate: { weather: { rain: null, anomaly: null }, roomTemps: [] } }),
      { schemaVersion: 5, world: { ...json(serializeWorld(W0)).world, climate: null } },
    ]) {
      expect(() => migrateSave(bad), JSON.stringify(bad).slice(0, 80)).toThrow('invalidSave');
    }
  });
  // --- Real W2-1 v5 save (W2-2 regression: v5 -> v6, WLD-86) -------------------------------------------------------

  const week21V5Save = (): { schemaVersion: number; world: JsonRecord & { map: JsonRecord } } =>
    jsonRecord<{ schemaVersion: number; world: JsonRecord & { map: JsonRecord } }>(WEEK2_1_V5_SAVE);

  it('WLD-86/87/88 a real W2-1 v5 save (160x120, mid-work) migrates to v8: fresh needs, W2-2 / W2-3 defaults, food stream, no food top-up', () => {
    const raw = week21V5Save();
    // The fixture really is a W2-1 v5 save.
    expect(raw.schemaVersion).toBe(5);
    expect([raw.world.map.width, raw.world.map.height]).toEqual([160, 120]);
    expect(raw.world.seed).toBe(20261204);
    expect(raw.world.tick).toBe(6903);
    expect('needsById' in raw.world || 'cropsByTile' in raw.world).toBe(false);
    expect(Object.keys(raw.world.rng as JsonRecord)).not.toContain('food');
    expect(raw.world.storage).toEqual({ wood: 0, stone: 69, steel: 0, parts: 10 });
    expect(Object.values(raw.world.map.zonesById as Record<string, JsonRecord>).map((z) => z.kind)).toEqual(['stockpile', 'growing']);

    const save = migrateSave(raw);
    expect(raw).toEqual(week21V5Save()); // input not mutated
    expect(save.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(json(save.world)).toEqual(v8WorldOracle(v7WorldOracle(v6WorldOracle(raw.world))));
    expect(save.world.storage.preservedMeal).toBeUndefined();
    for (const id of save.world.colonistIds) expect(save.world.needsById[id]).toEqual(FRESH_NEEDS);
    expect(save.world.rng.food).toEqual(createRngStreams(20261204).food);
    expect(JSON.stringify(save).length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
  });

  it('WLD-83/86 the loaded v5 save round-trips through v8 and keeps simulating identically (work continues)', () => {
    const w = deserializeSave(week21V5Save(), cfg);
    expect(w.colonistIds.every((id) => w.jobById[id]?.kind === 'harvest')).toBe(true);
    const again = deserializeSave(json(serializeWorld(w)), cfg);
    expect(again).toEqual(w);
    const a = run(w, 2500);
    const b = run(again, 2500);
    expect(b.world).toEqual(a.world);
    expect(b.events).toEqual(a.events);
    expect(eventsOf(a.events, 'harvestCompleted').length).toBeGreaterThan(0);
    expectReservationInvariant(a.world);
  });

  it('WLD-86 v5 -> v6 fills job sources / haul destinations and keeps present W2-2 fields (fillSaveDefaults)', () => {
    const base = run(W0, 3, [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0), at(3, 0)] }]).world;
    const v5 = v5World(base);
    const jobs = v5.jobById as Record<string, JsonRecord | null>;
    const haul: JsonRecord = { kind: 'haul', reservedKey: 'item:i1', itemId: 'i1', stage: 'toItem' };
    const refuel: JsonRecord = { kind: 'refuel', reservedKey: 'refuel:1', buildingId: 1, amount: 5, stage: 'toStorage' };
    jobs.c2 = haul;
    jobs.c3 = refuel;
    const save = migrateSave({ schemaVersion: 5, world: v5 });
    expect(save.world.jobById.c2).toEqual({ ...haul, destination: { kind: 'storage' }, slotKey: null });
    expect(save.world.jobById.c3).toEqual({ ...refuel, source: { kind: 'storage' } });
    const deliver = Object.values(save.world.jobById).find((j) => j?.kind === 'deliver');
    expect(deliver).toMatchObject({ source: { kind: 'storage' } });
    expect(json(save.world)).toEqual(v8WorldOracle(v7WorldOracle(v6WorldOracle(v5))));

    const keptNeeds = { hunger: 42, rest: 7, recreation: 3, wellFedUntilTick: null, lastMealStartTick: 12 };
    const present = migrateSave({
      schemaVersion: 5,
      world: {
        ...v5,
        needsById: { c1: keptNeeds },
        nextBillSeq: 9,
        healthById: { ...(v5.healthById as JsonRecord), c1: { ...((v5.healthById as JsonRecord).c1 as JsonRecord), malnutrition: 0.5 } },
        jobById: { ...jobs, c2: { ...haul, destination: { kind: 'slot', tile: 5 }, slotKey: 'slot:5' } },
      },
    });
    expect(present.world.needsById).toEqual({ c1: keptNeeds, c2: FRESH_NEEDS, c3: FRESH_NEEDS });
    expect(present.world.nextBillSeq).toBe(9);
    expect(present.world.healthById.c1).toMatchObject({ malnutrition: 0.5, exhaustion: 0 });
    expect(present.world.jobById.c2).toMatchObject({ destination: { kind: 'slot', tile: 5 }, slotKey: 'slot:5' });
  });

  it('WLD-86 v5 -> v6 rejects worlds whose colonistIds / healthById / jobById are unusable', () => {
    const v5 = v5World(W0);
    for (const patch of [{ colonistIds: null }, { colonistIds: {} }, { healthById: null }, { healthById: [] }, { jobById: 3 }, { jobById: [] }]) {
      expect(() => migrateSave({ schemaVersion: 5, world: { ...v5, ...patch } }), JSON.stringify(patch)).toThrow('invalidSave');
    }
  });

  // --- Real W2-2 v6 save (W2-3 regression: v6 -> v7, WLD-87) -------------------------------------------------------

  const week22V6Save = (): { schemaVersion: number; world: JsonRecord & { map: JsonRecord } } =>
    jsonRecord<{ schemaVersion: number; world: JsonRecord & { map: JsonRecord } }>(WEEK2_2_V6_SAVE);

  it('WLD-87/88 a real W2-2 v6 save (160x120, eating / foraging / asleep) migrates to v8: standard schedules, talents none, XP 0, no profile, job flags false, levels kept', () => {
    const raw = week22V6Save();
    // The fixture really is the W2-2 v6 save described above.
    expect(raw.schemaVersion).toBe(6);
    expect([raw.world.map.width, raw.world.map.height]).toEqual([160, 120]);
    expect(raw.world.seed).toBe(20261205);
    expect(raw.world.tick).toBe(7899);
    expect(raw.world.colonistIds).toEqual(['c1', 'c2', 'c3']);
    for (const key of V7_KEYS) expect(key in raw.world, key).toBe(false);
    const rawJobs = raw.world.jobById as Record<string, JsonRecord>;
    expect([rawJobs.c1?.kind, rawJobs.c2?.kind, rawJobs.c3?.kind]).toEqual(['eat', 'harvest', 'sleep']);
    expect(rawJobs.c3?.stage).toBe('sleep');
    expect('emergency' in must(rawJobs.c3) || 'resumeSleepEmergency' in must(rawJobs.c1)).toBe(false);
    expect(raw.world.foodPolicyById).toEqual({ c1: 'feast', c2: 'ration' });
    expect(Object.values(raw.world.map.buildingsById as Record<string, JsonRecord>).map((b) => b.kind)).toEqual(['bed', 'bed', 'electricStove']);

    const save = migrateSave(raw);
    expect(raw).toEqual(week22V6Save()); // input not mutated
    expect(save.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(json(save.world)).toEqual(v8WorldOracle(v7WorldOracle(raw.world)));
    expect(save.world.schedulePresetById).toEqual({});
    for (const id of save.world.colonistIds) {
      expect(save.world.skillTalentsById[id]).toEqual(NONE_TALENTS);
      expect(save.world.skillXpById[id]).toEqual(ZERO_XP);
      expect(save.world.profileById[id]).toBeNull();
      expect(save.world.workedSkillsById[id]).toEqual([]);
    }
    expect(save.world.jobById.c3).toMatchObject({ kind: 'sleep', stage: 'sleep', emergency: false });
    expect(save.world.jobById.c1).toMatchObject({ kind: 'eat', resumeSleepEmergency: false });
    // Skill levels are never changed (old 3~6 levels fit the 'none' cap 6) and no PRNG stream is added.
    expect(save.world.skillsById).toEqual(raw.world.skillsById);
    expect(Object.keys(save.world.rng).sort()).toEqual(Object.keys(raw.world.rng as JsonRecord).sort());
    expect(JSON.stringify(save).length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
  });

  it('WLD-83/87 the loaded v6 save round-trips through v8 and keeps simulating identically (c1 finishes its meal)', () => {
    const w = deserializeSave(week22V6Save(), cfg);
    const again = deserializeSave(json(serializeWorld(w)), cfg);
    expect(again).toEqual(w);
    const a = run(w, 2500);
    const b = run(again, 2500);
    expect(b.world).toEqual(a.world);
    expect(b.events).toEqual(a.events);
    expect(eventsOf(a.events, 'mealEaten').some((e) => e.payload.colonistId === 'c1')).toBe(true);
    expectReservationInvariant(a.world);
  });

  it('WLD-87 v6 -> v7 fills sleep / eat job flags and keeps present W2-3 fields (fillSaveDefaults)', () => {
    const base = run(W0, 3, [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0), at(3, 0)] }]).world;
    const v6 = v6World(base);
    const jobs = v6.jobById as Record<string, JsonRecord | null>;
    const sleep: JsonRecord = { kind: 'sleep', reservedKey: null, bedId: null, target: 5, stage: 'sleep' };
    const eat: JsonRecord = {
      kind: 'eat',
      reservedKey: null,
      source: { kind: 'storage' },
      itemKind: 'preservedMeal',
      stage: 'travel',
      progress: 0,
      unitsEaten: 0,
      resumeSleep: true,
    };
    jobs.c2 = sleep;
    jobs.c3 = eat;
    const save = migrateSave({ schemaVersion: 6, world: v6 });
    expect(save.world.jobById.c2).toEqual({ ...sleep, emergency: false });
    expect(save.world.jobById.c3).toEqual({ ...eat, resumeSleepEmergency: false });
    expect(json(save.world)).toEqual(v8WorldOracle(v7WorldOracle(v6)));

    const passion = { ...NONE_TALENTS, plants: 'passion' };
    const profile: ColonistProfile = { bucketId: 'cookPlant', occupationKey: 'baker', age: 30, flawTraitId: null };
    const present = migrateSave({
      schemaVersion: 6,
      world: {
        ...v6,
        schedulePresetById: { c1: 'nightShift' },
        skillTalentsById: { c1: passion },
        skillXpById: { c1: { ...ZERO_XP, plants: 12.5 } },
        profileById: { c1: profile },
        workedSkillsById: { c1: ['plants'] },
        jobById: { ...jobs, c2: { ...sleep, emergency: true }, c3: { ...eat, resumeSleepEmergency: true } },
      },
    });
    expect(present.world.schedulePresetById).toEqual({ c1: 'nightShift' });
    expect(present.world.skillTalentsById).toEqual({ c1: passion, c2: NONE_TALENTS, c3: NONE_TALENTS });
    expect(present.world.skillXpById).toEqual({ c1: { ...ZERO_XP, plants: 12.5 }, c2: ZERO_XP, c3: ZERO_XP });
    expect(present.world.profileById).toEqual({ c1: profile, c2: null, c3: null });
    expect(present.world.workedSkillsById).toEqual({ c1: ['plants'], c2: [], c3: [] });
    expect(present.world.jobById.c2).toMatchObject({ emergency: true });
    expect(present.world.jobById.c3).toMatchObject({ resumeSleepEmergency: true });

    // A corrupted level above every talent cap is kept as is (AI-33 treats it as the cap).
    const corrupted = migrateSave({
      schemaVersion: 6,
      world: { ...v6, skillsById: { ...(v6.skillsById as JsonRecord), c1: { ...ZERO_XP, construction: 13 } } },
    });
    expect(corrupted.world.skillsById.c1?.construction).toBe(13);
  });

  it('WLD-87 v6 -> v7 rejects worlds whose colonistIds / skillsById / jobById are unusable', () => {
    const v6 = v6World(W0);
    for (const patch of [{ colonistIds: null }, { colonistIds: {} }, { skillsById: null }, { skillsById: [] }, { jobById: 3 }, { jobById: [] }]) {
      expect(() => migrateSave({ schemaVersion: 6, world: { ...v6, ...patch } }), JSON.stringify(patch)).toThrow('invalidSave');
    }
  });

  // --- W2-3 v7 save (setting-sync regression: v7 -> v8, WLD-88) ---------------------------------------------------

  const week23V7Save = (): { schemaVersion: number; world: JsonRecord & { map: JsonRecord } } =>
    jsonRecord<{ schemaVersion: number; world: JsonRecord & { map: JsonRecord } }>(WEEK2_3_V7_SAVE);
  const V7_TILES = 160 * 120;
  /** Tiles a 2x2 widening of `anchor` would add (east, south, south-east) on a 160-wide map. */
  const widened = (anchor: number): readonly number[] => [anchor + 1, anchor + 160, anchor + 161];

  it('WLD-88 a real W2-3 v7 save (160x120, walls next to the near node, mid-work) migrates to v8: anchors from the legacy list, only the stored legacy tiles renamed, nothing widened', () => {
    const raw = week23V7Save();
    // The fixture really is the W2-3 v7 save described above.
    expect(raw.schemaVersion).toBe(7);
    expect([raw.world.map.width, raw.world.map.height]).toEqual([160, 120]);
    expect(raw.world.seed).toBe(20261210);
    expect(raw.world.tick).toBe(1228);
    expect(raw.world.colonistIds).toEqual(['c1', 'c2', 'c3']);
    expect(raw.world.schedulePresetById).toEqual({ c2: 'nightShift' });
    expect('orbitalBeamNodeAnchors' in raw.world.map).toBe(false);
    const legacy = raw.world.map[LEGACY_V7_NODE_LIST_KEY] as number[];
    expect(legacy).toHaveLength(3);
    const near = legacy[0] as number;
    expect([near % 160, Math.floor(near / 160)]).toEqual([81, 76]);
    const rawObjects = decodeRle<unknown>(raw.world.map.objects, V7_TILES);
    expect(rawObjects.flatMap((o, i) => (o === LEGACY_V7_NODE_ID ? [i] : []))).toEqual([...legacy].sort((a, b) => a - b));
    expect(rawObjects.includes('orbitalBeamNode')).toBe(false);
    const rawStructures = raw.world.map.structures as Record<string, Record<string, string>>;
    const [east, south, southEast] = widened(near) as [number, number, number];
    expect([rawStructures.building?.[String(east)], rawStructures.building?.[String(south)], rawStructures.floor?.[String(southEast)]]).toEqual(['wall', 'wall', 'floor']);
    expect(Object.keys(raw.world.map.blueprints as JsonRecord)).toHaveLength(2);
    expect(Object.keys(raw.world.map.designations as JsonRecord)).toHaveLength(4);

    const save = migrateSave(raw);
    expect(raw).toEqual(week23V7Save()); // input not mutated
    expect(save.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(json(save.world)).toEqual(v8WorldOracle(raw.world));
    expect(save.world.map.orbitalBeamNodeAnchors).toEqual(legacy);
    expect(LEGACY_V7_NODE_LIST_KEY in save.world.map).toBe(false);
    // Only the stored tiles change: the RLE runs are kept and no neighbour becomes a node (nothing widened).
    expect(save.world.map.objects.runs).toEqual((raw.world.map.objects as JsonRecord).runs);
    const objects = decodeRle<unknown>(save.world.map.objects, V7_TILES);
    expect(objects.flatMap((o, i) => (o === 'orbitalBeamNode' ? [i] : []))).toEqual([...legacy].sort((a, b) => a - b));
    expect(objects.includes(LEGACY_V7_NODE_ID)).toBe(false);
    expect(save.world.map.structures).toEqual(raw.world.map.structures);
    expect(save.world.map.terrain).toEqual(raw.world.map.terrain);
    // No PRNG stream and no world field is added.
    expect(Object.keys(save.world.rng).sort()).toEqual(Object.keys(raw.world.rng as JsonRecord).sort());
    expect(Object.keys(save.world).sort()).toEqual(Object.keys(raw.world).sort());
    expect(JSON.stringify(save).length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
  });

  it('WLD-83/88 the loaded v7 save round-trips through v8 and keeps simulating identically (the walls and floor next to the near node stay, every node reported 1x1)', () => {
    const w = deserializeSave(week23V7Save(), cfg);
    const anchors = w.map.orbitalBeamNodeAnchors;
    const near = anchors[0] as number;
    const [east, south, southEast] = widened(near) as [number, number, number];
    expect(w.map.objects[near]).toBe('orbitalBeamNode');
    expect([w.map.objects[east], w.map.objects[south], w.map.objects[southEast]]).toEqual([null, null, null]);
    expect([w.map.structures.building[east], w.map.structures.building[south], w.map.structures.floor[southEast]]).toEqual(['wall', 'wall', 'floor']);
    // MAP-16: a legacy node is a single tile.
    expect(getOrbitalBeamNodeFootprints(w.map, cfg.map)).toEqual(anchors.map((anchor) => ({ anchor, w: 1, h: 1 })));

    const again = deserializeSave(json(serializeWorld(w)), cfg);
    expect(again).toEqual(w);
    const a = run(w, 1500);
    const b = run(again, 1500);
    expect(b.world).toEqual(a.world);
    expect(b.events).toEqual(a.events);
    // The work goes on as in the W2-3 code: both wall blueprints are built and the 4 trees are chopped.
    expect(Object.keys(a.world.map.blueprints)).toEqual([]);
    expect(Object.keys(a.world.map.designations)).toEqual([]);
    expect(eventsOf(a.events, 'structureCompleted')).toHaveLength(2);
    expect(eventsOf(a.events, 'harvestCompleted')).toHaveLength(4);
    expect([a.world.map.structures.building[east], a.world.map.structures.building[south], a.world.map.structures.floor[southEast]]).toEqual(['wall', 'wall', 'floor']);
    expect(a.world.map.orbitalBeamNodeAnchors).toEqual(anchors);
    expectReservationInvariant(a.world);
  });

  it('WLD-88 v7 -> v8 keeps RLE runs, and a current world downgraded to v7 migrates back to the identical 2x2 map', () => {
    const base = run(W0, 3, [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0), at(3, 0)] }]).world;
    const anchors = base.map.orbitalBeamNodeAnchors;
    const size = cfg.map.orbitalBeamNodes.size;
    expect(getOrbitalBeamNodeFootprints(base.map, cfg.map)).toEqual(anchors.map((anchor) => ({ anchor, w: size.w, h: size.h })));
    const v7 = v7World(base);
    const v7MapRecord = v7.map as JsonRecord;
    // The v7 form keeps all 4 footprint tiles of each node, under the legacy id.
    expect(v7MapRecord[LEGACY_V7_NODE_LIST_KEY]).toEqual(anchors);
    expect(decodeRle<unknown>(v7MapRecord.objects, base.map.width * base.map.height).filter((o) => o === LEGACY_V7_NODE_ID)).toHaveLength(
      anchors.length * size.w * size.h,
    );
    const save = migrateSave({ schemaVersion: 7, world: v7 });
    expect(json(save.world)).toEqual(v8WorldOracle(v7));
    expect(save.world.map.objects.runs).toEqual((v7MapRecord.objects as JsonRecord).runs);
    expect(json(save)).toEqual(json(serializeWorld(base)));
    const loaded = deserializeSave({ schemaVersion: 7, world: v7 }, cfg);
    expect(loaded).toEqual(base);
    expect(getOrbitalBeamNodeFootprints(loaded.map, cfg.map)).toEqual(anchors.map((anchor) => ({ anchor, w: size.w, h: size.h })));
  });

  it('WLD-88 v7 -> v8 rejects maps whose legacy index list or objects layer is unusable', () => {
    const v7 = v7World(W0);
    const map = v7.map as JsonRecord;
    const withoutList: JsonRecord = { ...map };
    delete withoutList[LEGACY_V7_NODE_LIST_KEY];
    const badMaps: readonly unknown[] = [
      null,
      [],
      withoutList,
      { ...map, [LEGACY_V7_NODE_LIST_KEY]: null },
      { ...map, [LEGACY_V7_NODE_LIST_KEY]: {} },
      { ...map, objects: null },
      { ...map, objects: [] },
      { ...map, objects: { values: 3, runs: [] } },
    ];
    for (const bad of badMaps) {
      expect(() => migrateSave({ schemaVersion: 7, world: { ...v7, map: bad } }), JSON.stringify(bad)?.slice(0, 80)).toThrow('invalidSave');
    }
  });
});
