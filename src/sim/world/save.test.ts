import { describe, expect, it } from 'vitest';
import { computeRooms } from '../map';
import { computePowerGrid } from '../power';
import { createRngStreams } from '../rng';
import {
  buildNav,
  decodeRle,
  deserializeSave,
  encodeRle,
  fillSaveDefaults,
  migrateSave,
  serializeWorld,
} from './index';
import { CURRENT_SCHEMA_VERSION } from './types';
import {
  ALL_DIRTY,
  CLEAN,
  SEED,
  W0,
  at,
  cfg,
  idxOf,
  run,
  withBuilt,
} from './testHelpers';
import {
  LEGACY_V7_NODE_ID,
  LEGACY_V7_NODE_LIST_KEY,
  SAVE_BUDGET_BYTES,
  V7_KEYS,
  V9_KEYS,
  busy,
  compactMapOracle,
  json,
  jsonRecord,
  lateBase,
  legacyWorld,
  rleOracle,
  w2Base,
  w3Base,
  w4Base,
  withoutEventLog,
  withV12Defaults,
} from './fixtures/testHelpers';
import type { JsonRecord } from './fixtures/testHelpers';

describe('WLD-80~95 save schema v10', () => {
  it('WLD-81/87/88/89/95/96/97 serializeWorld v12: caches (powerGrid included) dropped, terrain / objects run-length encoded, structures (wire included) sparse, map layout / canyon meta, the combat world and the structure HP record as plain JSON, the rest unchanged', () => {
    // PR-W3-0 WLD-95: v9 -> v10 (map layout meta). PR-W3-2A WLD-96: v10 -> v11 (combat world).
    // PR-R WLD-97: v11 -> v12 (map.structureHp, combat.gate removed).
    expect(CURRENT_SCHEMA_VERSION).toBe(12);
    const built = withBuilt(
      withBuilt(withBuilt(withBuilt(W0, 'wall', [at(2, 0), at(3, 0)], false), 'floor', [at(2, 1)], false), 'roof', [at(2, 1), at(3, 1)], false),
      'wire',
      [at(3, 0), at(4, 0)],
      false,
    );
    const before = serializeWorld(built);
    const save = serializeWorld(built);
    expect(save.schemaVersion).toBe(12);
    // WLD-97: the sparse structure HP record travels as it is (a fresh world has no damaged feature), no gate key.
    expect(save.world.map.structureHp).toEqual({});
    expect('gate' in save.world.combat).toBe(false);
    // WLD-96: the PR-W3-2A combat world travels as plain JSON.
    for (const key of ['storyteller', 'battleFormation', 'shelter', 'shelterLinkedToMuster', 'combat'] as const) {
      expect(save.world[key]).toEqual(built[key]);
    }
    // WLD-95: the map layout meta travels as it is (a new world is the canyon map, MAP-19 F / WLD-20).
    expect(save.world.map.layout).toBe('mountainEast');
    expect(save.world.map.canyon).toEqual(built.map.canyon);
    expect(save.world.map.canyon).not.toBeNull();
    // WLD-88: the 2x2 node anchors and the 'orbitalBeamNode' object tiles are saved as they are.
    expect(save.world.map.orbitalBeamNodeAnchors).toEqual(built.map.orbitalBeamNodeAnchors);
    expect(save.world.map.objects.values).toContain('orbitalBeamNode');
    expect(LEGACY_V7_NODE_LIST_KEY in save.world.map).toBe(false);
    expect((save.world.map.objects.values as unknown[]).includes(LEGACY_V7_NODE_ID)).toBe(false);
    // W2-3 tables travel as plain JSON (WLD-87).
    for (const key of V7_KEYS) expect(save.world[key]).toEqual(built[key]);
    // W2-4 tables travel as plain JSON too (WLD-89): research state and one mood per colonist.
    for (const key of V9_KEYS) expect(save.world[key]).toEqual(built[key]);
    expect(Object.keys(save.world.moodById).sort()).toEqual([...built.colonistIds].sort());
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

  it('WLD-82/85/86/87/88/89/95 v1, v2 and v3 saves migrate along v1 -> ... -> v10, recover the seed and load identically', () => {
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
      // PR-R WLD-97 ④: every pre-v12 save comes back with the room flag on (no gate key, structureHp kept / {}).
      expect(save, `v${version}`).toEqual(json(serializeWorld(withV12Defaults(withoutEventLog(w)))));
      expect(save.world.seed).toBe(SEED);
      expect(deserializeSave(raw, cfg), `v${version}`).toEqual(withV12Defaults(withoutEventLog(w)));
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

  // --- W2-0 / W2-1 / W2-2 / W2-3 (WLD-85~87): 200KB budget & round trip with buildings / zones / events ------------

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

  it('WLD-81/87 160x120 W2-3 base (W2-2 worst + 8 colonists with talents, long-float XP, profiles, worked skills, schedules) stays within 200KB', () => {
    const w = w3Base();
    expect(w.colonistIds).toHaveLength(8);
    const text = JSON.stringify(serializeWorld(w));
    expect(/^[\x20-\x7e]*$/.test(text)).toBe(true);
    expect(text.length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
    expect(deserializeSave(JSON.parse(text), cfg)).toEqual(w);
  });

  it('WLD-81/89 160x120 W2-4 base (W2-3 worst + 6 nodes done / 5 in progress, 8 moods with every memory, research and table jobs) stays within 200KB', () => {
    const w = w4Base();
    expect(w.research.completed).toHaveLength(6);
    expect(Object.keys(w.research.progressById)).toHaveLength(5);
    const text = JSON.stringify(serializeWorld(w));
    expect(/^[\x20-\x7e]*$/.test(text)).toBe(true);
    expect(text.length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
    expect(deserializeSave(JSON.parse(text), cfg)).toEqual(w);
  });

  it('WLD-89 derived values are never saved: research = 3 fields, mood = 3 fields, no factors / target / band / statuses', () => {
    const save = serializeWorld(w4Base());
    expect(Object.keys(save.world.research).sort()).toEqual(['activeId', 'completed', 'progressById']);
    for (const mood of Object.values(save.world.moodById)) {
      expect(Object.keys(mood).sort()).toEqual(['criticalLatched', 'memoryUntilTick', 'mood']);
      expect(Object.keys(mood.memoryUntilTick).sort()).toEqual(['ateFineMeal', 'ateRawFood', 'ateWithoutTable', 'sleptOnFloor', 'wellRested']);
    }
    const text = JSON.stringify(save);
    for (const derived of ['moodFactors', 'moodTarget', 'moodBand', 'nodeStatus', 'unlockedBuildings', 'isLit', 'hygiene']) {
      expect(text.includes(`"${derived}"`), derived).toBe(false);
    }
  });
});
