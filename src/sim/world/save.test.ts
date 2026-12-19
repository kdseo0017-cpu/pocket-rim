import { describe, expect, it } from 'vitest';
import { computeRooms } from '../map';
import { computePowerGrid } from '../power';
import {
  buildNav,
  checkSave,
  decodeRle,
  deserializeSave,
  encodeRle,
  serializeWorld,
} from './index';
import { CURRENT_SCHEMA_VERSION, SAVE_FORMAT } from './types';
import {
  ALL_DIRTY,
  CLEAN,
  SEED,
  W0,
  at,
  cfg,
  idxOf,
  withBuilt,
} from './testHelpers';
import {
  SAVE_BUDGET_BYTES,
  V7_KEYS,
  V9_KEYS,
  busy,
  compactMapOracle,
  json,
  jsonRecord,
  lateBase,
  rleOracle,
  w2Base,
  w3Base,
  w4Base,
} from './fixtures/testHelpers';
import type { JsonRecord } from './fixtures/testHelpers';

describe('WLD-80~98 / WLD-160 save schema v1', () => {
  it('WLD-81/87/88/89/96/97/98/160 serializeWorld v1: caches (powerGrid included) dropped, terrain / objects run-length encoded, structures (wire included) sparse, the combat world, the structure HP record and the ruin textile record as plain JSON, the rest unchanged', () => {
    // Overhaul R0 WLD-160: saveFormat 'pocketRim_v2' + schemaVersion 1 (the S2 v13 content minus the deleted features).
    expect(CURRENT_SCHEMA_VERSION).toBe(1);
    const built = withBuilt(
      withBuilt(withBuilt(withBuilt(W0, 'wall', [at(2, 0), at(3, 0)], false), 'floor', [at(2, 1)], false), 'roof', [at(2, 1), at(3, 1)], false),
      'wire',
      [at(3, 0), at(4, 0)],
      false,
    );
    const before = serializeWorld(built);
    const save = serializeWorld(built);
    expect(save.saveFormat).toBe(SAVE_FORMAT);
    expect(save.schemaVersion).toBe(1);
    // MAP-93: the ruin textile record travels as it is; no layout / canyon key (MAP-91).
    expect(save.world.map.ruinTextile).toEqual(built.map.ruinTextile);
    expect('layout' in save.world.map).toBe(false);
    expect('canyon' in save.world.map).toBe(false);
    // WLD-98: the facing record travels as it is (no fortification in this world).
    expect(save.world.map.facingByTile).toEqual({});
    // WLD-97: the sparse structure HP record travels as it is (a fresh world has no damaged feature), no gate key.
    expect(save.world.map.structureHp).toEqual({});
    expect('gate' in save.world.combat).toBe(false);
    // WLD-96: the PR-W3-2A combat world travels as plain JSON.
    for (const key of ['storyteller', 'battleFormation', 'shelter', 'shelterLinkedToMuster', 'combat'] as const) {
      expect(save.world[key]).toEqual(built[key]);
    }
    // WLD-88: the 2x2 node anchors and the 'orbitalBeamNode' object tiles are saved as they are.
    expect(save.world.map.orbitalBeamNodeAnchors).toEqual(built.map.orbitalBeamNodeAnchors);
    expect(save.world.map.objects.values).toContain('orbitalBeamNode');
    // W2-3 tables travel as plain JSON (WLD-87).
    for (const key of V7_KEYS) expect(save.world[key]).toEqual(built[key]);
    // W2-4 tables travel as plain JSON too (WLD-89): research state and one mood per colonist.
    for (const key of V9_KEYS) expect(save.world[key]).toEqual(built[key]);
    expect(Object.keys(save.world.moodById).sort()).toEqual([...built.colonistIds].sort());
    const expected = jsonRecord<JsonRecord & { map: JsonRecord }>(built);
    delete expected.nav;
    delete expected.powerGrid;
    delete expected.hvacCoverage;
    delete expected.functionalRooms;
    delete expected.roomLights;
    expected.thermalBuffer = {};
    // Overhaul R3 WLD-195: the cold hold is saved sparse like thermalBuffer; the shelf index is derived.
    expected.coolingBuffer = {};
    delete expected.shelfIndex;
    // 개편 R6 WLD-230: the derived fortification cache is never saved.
    delete expected.fortCache;
    expected.lightRestartByTile = {};
    // The TypedArray caches become plain objects through JSON; the oracle needs the plain-array layers only.
    expect(json(save.world)).toEqual({ ...expected, map: compactMapOracle({ ...expected.map, structures: json(built.map.structures) }) });
    expect(save.world.seed).toBe(SEED);
    expect('nav' in save.world).toBe(false);
    expect('powerGrid' in save.world).toBe(false);
    expect('fortCache' in save.world).toBe(false);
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

  it('WLD-81 120x90 save JSON stays within the 200KB budget (fresh map and a late-game base)', () => {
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

  it('WLD-80/82 JSON round trip restores an identical world', () => {
    const w = busy();
    const raw: unknown = json(serializeWorld(w));
    expect(checkSave(raw)).toEqual(serializeWorld(w));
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

  it('WLD-82/161 invalid seeds, rng tables and map layers throw invalidSave', () => {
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
    const checkFails: unknown[] = [
      noSeed, // a save never backfills the seed
      withWorld({ seed: -1 }),
      withWorld({ seed: 1.5 }),
      withWorld({ seed: 2 ** 32 }),
      withWorld({ seed: '1' }),
      withWorld({ rng: null }),
      withWorld({ rng: [] }),
    ];
    for (const raw of checkFails) {
      expect(() => checkSave(raw), JSON.stringify(raw).slice(0, 60)).toThrow('invalidSave');
      expect(() => deserializeSave(raw, cfg)).toThrow('invalidSave');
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
      // WLD-85: buildings must be a plain object; a building must fit the grid without overlaps (MAP-52).
      withMap({ buildingsById: null }),
      withMap({ buildingsById: { 1: { id: 1, kind: 'bed', anchorTile: n - 1, rotation: 0, enabled: true, state: {} } } }),
      withMap({ buildingsById: { 1: { id: 1, kind: 'sofa', anchorTile: 0, rotation: 0, enabled: true, state: {} } } }),
    ];
    for (const raw of decodeFails) {
      expect(() => deserializeSave(raw, cfg), JSON.stringify(raw).slice(0, 60)).toThrow('invalidSave');
    }
  });

  // --- v1 checks kept from v5 / v9 (WLD-85 / 89) — independent review 2026-12-15; WLD-95 layout dropped (MAP-91) ---
  // Rebuilt without the old fixtures: every case edits a current serializeWorld(W0) result.

  it('WLD-85/89 malformed climate / research / moodById → invalidSave; valid present values are kept', () => {
    const v1w = jsonRecord<JsonRecord & { research: JsonRecord }>(serializeWorld(W0).world);
    const research = v1w.research;
    const withWorld = (patch: JsonRecord): JsonRecord => ({ ...v1w, ...patch });
    const climate = { weather: { rain: { untilTick: 2450 }, anomaly: null } };
    const progress = { completed: ['componentCrafting'], progressById: { woodFiredPower: 12.5 }, activeId: 'woodFiredPower' };
    for (const world of [withWorld({ climate }), withWorld({ research: progress })]) {
      expect(json(checkSave({ saveFormat: SAVE_FORMAT, schemaVersion: CURRENT_SCHEMA_VERSION, world }).world)).toEqual(world);
    }
    const bad: readonly [string, JsonRecord][] = [
      ['climate a number', withWorld({ climate: 3 })],
      ['climate null', withWorld({ climate: null })],
      ['climate without weather', withWorld({ climate: {  } })],
      ['climate weather null', withWorld({ climate: { weather: null } })],
      ['climate malformed anomaly', withWorld({ climate: { weather: { rain: null, anomaly: [] } } })],
      ['research null', withWorld({ research: null })],
      ['research an array', withWorld({ research: [] })],
      ['research completed an object', withWorld({ research: { ...research, completed: {} } })],
      ['research progressById an array', withWorld({ research: { ...research, progressById: [] } })],
      ['research progressById null', withWorld({ research: { ...research, progressById: null } })],
      ['moodById an array', withWorld({ moodById: [] })],
      ['moodById a number', withWorld({ moodById: 3 })],
      ['moodById null', withWorld({ moodById: null })],
    ];
    for (const [label, world] of bad) {
      expect(() => checkSave({ saveFormat: SAVE_FORMAT, schemaVersion: CURRENT_SCHEMA_VERSION, world }), label).toThrow('invalidSave');
      expect(() => deserializeSave({ saveFormat: SAVE_FORMAT, schemaVersion: CURRENT_SCHEMA_VERSION, world }, cfg), label).toThrow('invalidSave');
    }
  });

  // --- W2-0 / W2-1 / W2-2 / W2-3 (WLD-85~87): 200KB budget & round trip with buildings / zones / events ------------

  it('WLD-81/85/86 120x90 W2-2 base (late base + 20 slotted buildings, 3 zones, wires, food, crops, bills, needs, room temperatures, a full 200-event log) stays within 200KB', () => {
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

  it('WLD-81/87 120x90 W2-3 base (W2-2 worst + 8 colonists with talents, long-float XP, profiles, worked skills, schedules) stays within 200KB', () => {
    const w = w3Base();
    expect(w.colonistIds).toHaveLength(8);
    const text = JSON.stringify(serializeWorld(w));
    expect(/^[\x20-\x7e]*$/.test(text)).toBe(true);
    expect(text.length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
    expect(deserializeSave(JSON.parse(text), cfg)).toEqual(w);
  });

  it('WLD-81/89 120x90 W2-4 base (W2-3 worst + 6 nodes done / 5 in progress, 8 moods with every memory, research and table jobs) stays within 200KB', () => {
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
      expect(Object.keys(mood.memoryUntilTick).sort()).toEqual(['ateFineMeal', 'ateLuxuryMeal', 'ateRawFood', 'privateBedroom', 'sleptOnFloor', 'wellRested']);
    }
    const text = JSON.stringify(save);
    for (const derived of ['moodFactors', 'moodTarget', 'moodBand', 'nodeStatus', 'unlockedBuildings', 'isLit', 'hygiene']) {
      expect(text.includes(`"${derived}"`), derived).toBe(false);
    }
  });
});
