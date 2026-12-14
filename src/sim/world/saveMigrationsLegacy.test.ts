import { describe, expect, it } from 'vitest';
import {
  completeHarvest,
  computeRooms,
  getOrbitalBeamNodeFootprints,
  getRuinClusterTiles,
  toTilePos,
} from '../map';
import type { MapState, TileIndex } from '../map';
import { computePowerGrid } from '../power';
import { createRngStreams } from '../rng';
import { createClimateState } from '../temp';
import {
  buildNav,
  deserializeSave,
  migrateSave,
  serializeWorld,
} from './index';
import { CURRENT_SCHEMA_VERSION, EVENT_LOG_EXCLUDED_KINDS } from './types';
import {
  CLEAN,
  W0,
  cfg,
  eventsOf,
  expectReservationInvariant,
  must,
  run,
  runUntil,
} from './testHelpers';
import {
  LEGACY_V7_NODE_LIST_KEY,
  SAVE_BUDGET_BYTES,
  compactMapOracle,
  json,
  jsonRecord,
  legacyWorld,
  v4WorldOracle,
  v5WorldOracle,
  v6WorldOracle,
  v7WorldOracle,
  v8Objects,
  v8WorldOracle,
  v10WorldOracle,
  v11WorldOracle,
  v12WorldOracle,
  v9WorldOracle,
} from './fixtures/testHelpers';
import type { JsonRecord } from './fixtures/testHelpers';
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

describe('WLD-82~89 save migrations legacy (v1 ~ v4)', () => {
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
      v12WorldOracle(v11WorldOracle(v10WorldOracle(v9WorldOracle(v8WorldOracle(v7WorldOracle(v6WorldOracle(v5WorldOracle(v4WorldOracle({ ...expectedWorld, map: expectedMap }))))))))),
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
      v12WorldOracle(v11WorldOracle(v10WorldOracle(v9WorldOracle(v8WorldOracle(v7WorldOracle(v6WorldOracle(v5WorldOracle(v4WorldOracle({ ...raw.world, seed: 1, map: compactMapOracle(raw.world.map) }))))))))),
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

  // --- Real week-1.5 v3 save (W2-0 regression: v3 -> v4) -------------------------------------------------------

  const week15V3Save = (): { schemaVersion: number; world: JsonRecord & { map: JsonRecord } } =>
    jsonRecord<{ schemaVersion: number; world: JsonRecord & { map: JsonRecord } }>(WEEK1_5_V3_SAVE);

  it('WLD-85/86/87/88 a real 1.5-week v3 save (PR-D release, 160x120, mid-work) migrates to v9 exactly as the WLD-85/86/87/88 oracles say', () => {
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
    expect(json(save.world)).toEqual(v12WorldOracle(v11WorldOracle(v10WorldOracle(v9WorldOracle(v8WorldOracle(v7WorldOracle(v6WorldOracle(v5WorldOracle(v4WorldOracle(raw.world))))))))));
    expect(Object.values(save.world.map.blueprints).every((b) => b.rotation === 0)).toBe(true);
    // PR-R WLD-97 ④: the v11 -> v12 step turns the room flag on (out-of-range roofs collapse on the first tick).
    expect(save.world.map.dirtyFlags).toEqual({ ...CLEAN, room: true });
  });

  it('WLD-83/85 the loaded v3 save round-trips through v9 and keeps simulating identically (work completes)', () => {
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
    // The present v3 flags are kept by v3 -> v4; PR-R WLD-97 ④ then turns the room flag on.
    expect(save.world.map.dirtyFlags).toEqual({ nav: true, room: true, power: false });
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

  it('WLD-85/86/87/88 a real W2-0 v4 save (PR #16 release, 160x120, mid-work) migrates to v9: empty climate, log without excluded kinds, the rest kept', () => {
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
    expect(json(save.world)).toEqual(v12WorldOracle(v11WorldOracle(v10WorldOracle(v9WorldOracle(v8WorldOracle(v7WorldOracle(v6WorldOracle(v5WorldOracle(raw.world)))))))));
    // Every W2-0 entry is per-tile noise under the W2-1 policy: the migrated log is empty, the id counter is kept.
    expect(save.world.eventLog).toEqual([]);
    expect(save.world.nextEventSeq).toBe(raw.world.nextEventSeq);
    expect(save.world.climate).toEqual(createClimateState());
    expect(JSON.stringify(save).length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
  });

  it('WLD-83/85 the loaded v4 save rebuilds its power grid, round-trips through v9 and keeps simulating identically', () => {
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
});
