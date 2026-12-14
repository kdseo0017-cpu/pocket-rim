import { describe, expect, it } from 'vitest';
import { BENCH_CONFIG } from '../../data/benchConfig';
import type { ColonistProfile } from '../ai/types';
import { getOrbitalBeamNodeFootprints } from '../map';
import { createRngStreams } from '../rng';
import {
  createWorld,
  decodeRle,
  deserializeSave,
  migrateSave,
  serializeWorld,
} from './index';
import { CURRENT_SCHEMA_VERSION } from './types';
import {
  W0,
  at,
  cfg,
  eventsOf,
  expectReservationInvariant,
  must,
  run,
} from './testHelpers';
import {
  FRESH_MOOD,
  FRESH_NEEDS,
  FRESH_RESEARCH,
  LEGACY_V7_NODE_ID,
  LEGACY_V7_NODE_LIST_KEY,
  NONE_TALENTS,
  NO_MOOD_MEMORIES,
  SAVE_BUDGET_BYTES,
  V7_KEYS,
  V9_KEYS,
  ZERO_XP,
  json,
  jsonRecord,
  v5World,
  v6World,
  v6WorldOracle,
  v7World,
  v7WorldOracle,
  v8World,
  v8WorldOracle,
  v10WorldOracle,
  v11WorldOracle,
  v12WorldOracle,
  withV12Defaults,
  V11_WORLD_KEYS,
  v9World,
  v9WorldOracle,
  w4Base,
  withV10Defaults,
} from './fixtures/testHelpers';
import type { JsonRecord } from './fixtures/testHelpers';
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
/**
 * A real W2-4-pre v8 save (W2-4 regression, WLD-89): `JSON.stringify(serializeWorld(w))` written by the code of main at
 * merge commit 722e5f4 (schema v8, 160x120) for `createWorld(20261215)` driven headlessly like a player: +150 wood,
 * +80 steel, +4 parts, a wire east of the hatch, then an electric stove (built with no research — a research-locked kind
 * from W2-4 on), a lamp, a research bench and a 2x2 table placed at tick 0 and completed by tick 1,516; one stove bill
 * (simple meal until 4, no rice in the shelter). Saved at tick 5,198 (day 1, 19:51) with c2 walking to eat a preserved
 * meal from the shelter (eat / travel, path >= 3) and 14 preserved meals left. No research / mood tables, no eat-job
 * table / plannedUnits. Keep it byte-for-byte; never regenerate it with current code.
 */
import WEEK2_4PRE_V8_SAVE from './fixtures/week2_4pre-v8-save.json';
/**
 * A real week-3-pre v9 save (PR-W3-0 regression, WLD-95): `JSON.stringify(serializeWorld(w))` written by the code of main
 * at merge commit 3e3fc97 (schema v9, 160x120 flat map) for `createWorld(20261207)` driven headlessly like a player:
 * +300 wood +300 stone +60 steel; a 5x5 wall ring with a door east of the hatch (77, 56), floor + roof inside, a bed
 * and a lamp, a 6-tile stockpile and a 9-tile rice field; completed walls near the west edge (3~5, 56) and near the east
 * edge (152~154, 53) and a floor at (156~157, 57) — tiles a canyon map covers with the bedrock band / the canyon; then 8
 * trees designated for chopping and 4 more walls. Saved at tick 9,377 with c1 / c3 delivering and c2 sowing (4
 * blueprints, 8 designations, 6 ground stacks). No map.layout / map.canyon. Keep it byte-for-byte; never regenerate it.
 */
import WEEK3PRE_V9_SAVE from './fixtures/week3pre-v9-save.json';
import WEEK1_V1_SAVE from './fixtures/week1-v1-save.json';
import WEEK1_5_V2_SAVE from './fixtures/week1_5-v2-save.json';
import WEEK1_5_V3_SAVE from './fixtures/week1_5-v3-save.json';
import WEEK2_0_V4_SAVE from './fixtures/week2_0-v4-save.json';

describe('WLD-86~89 save migrations recent (v5 ~ v9)', () => {
  // --- Real W2-1 v5 save (W2-2 regression: v5 -> v6, WLD-86) -------------------------------------------------------

  const week21V5Save = (): { schemaVersion: number; world: JsonRecord & { map: JsonRecord } } =>
    jsonRecord<{ schemaVersion: number; world: JsonRecord & { map: JsonRecord } }>(WEEK2_1_V5_SAVE);

  it('WLD-86/87/88 a real W2-1 v5 save (160x120, mid-work) migrates to v9: fresh needs, W2-2 / W2-3 defaults, food stream, no food top-up', () => {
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
    expect(json(save.world)).toEqual(v12WorldOracle(v11WorldOracle(v10WorldOracle(v9WorldOracle(v8WorldOracle(v7WorldOracle(v6WorldOracle(raw.world))))))));
    expect(save.world.storage.preservedMeal).toBeUndefined();
    for (const id of save.world.colonistIds) expect(save.world.needsById[id]).toEqual(FRESH_NEEDS);
    expect(save.world.rng.food).toEqual(createRngStreams(20261204).food);
    expect(JSON.stringify(save).length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
  });

  it('WLD-83/86 the loaded v5 save round-trips through v9 and keeps simulating identically (work continues)', () => {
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
    expect(json(save.world)).toEqual(v12WorldOracle(v11WorldOracle(v10WorldOracle(v9WorldOracle(v8WorldOracle(v7WorldOracle(v6WorldOracle(v5))))))));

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

  it('WLD-87/88 a real W2-2 v6 save (160x120, eating / foraging / asleep) migrates to v9: standard schedules, talents none, XP 0, no profile, job flags false, levels kept', () => {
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
    expect(json(save.world)).toEqual(v12WorldOracle(v11WorldOracle(v10WorldOracle(v9WorldOracle(v8WorldOracle(v7WorldOracle(raw.world)))))));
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

  it('WLD-83/87 the loaded v6 save round-trips through v9 and keeps simulating identically (c1 finishes its meal)', () => {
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
    // 2단계 보정: the chain continues to v9, which adds the WLD-113 eat-job fields (table null, 1 planned unit — WLD-89).
    expect(save.world.jobById.c3).toEqual({ ...eat, resumeSleepEmergency: false, table: null, plannedUnits: 1 });
    expect(json(save.world)).toEqual(v12WorldOracle(v11WorldOracle(v10WorldOracle(v9WorldOracle(v8WorldOracle(v7WorldOracle(v6)))))));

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

  it('WLD-88 a real W2-3 v7 save (160x120, walls next to the near node, mid-work) migrates to v9: anchors from the legacy list, only the stored legacy tiles renamed, nothing widened', () => {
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
    expect(json(save.world)).toEqual(v12WorldOracle(v11WorldOracle(v10WorldOracle(v9WorldOracle(v8WorldOracle(raw.world))))));
    expect(save.world.map.orbitalBeamNodeAnchors).toEqual(legacy);
    expect(LEGACY_V7_NODE_LIST_KEY in save.world.map).toBe(false);
    // Only the stored tiles change: the RLE runs are kept and no neighbour becomes a node (nothing widened).
    expect(save.world.map.objects.runs).toEqual((raw.world.map.objects as JsonRecord).runs);
    const objects = decodeRle<unknown>(save.world.map.objects, V7_TILES);
    expect(objects.flatMap((o, i) => (o === 'orbitalBeamNode' ? [i] : []))).toEqual([...legacy].sort((a, b) => a - b));
    expect(objects.includes(LEGACY_V7_NODE_ID)).toBe(false);
    expect(save.world.map.structures).toEqual(raw.world.map.structures);
    expect(save.world.map.terrain).toEqual(raw.world.map.terrain);
    // No PRNG stream is added; the only new world fields are the W2-4 v9 tables (2단계 보정: WLD-89 adds V9_KEYS).
    expect(Object.keys(save.world.rng).sort()).toEqual(Object.keys(raw.world.rng as JsonRecord).sort());
    expect(Object.keys(save.world).sort()).toEqual([...Object.keys(raw.world), ...V9_KEYS, ...V11_WORLD_KEYS].sort());
    expect(JSON.stringify(save).length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
  });

  it('WLD-83/88 the loaded v7 save round-trips through v9 and keeps simulating identically (the walls and floor next to the near node stay, every node reported 1x1)', () => {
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
    expect(json(save.world)).toEqual(v12WorldOracle(v11WorldOracle(v10WorldOracle(v9WorldOracle(v8WorldOracle(v7))))));
    expect(save.world.map.objects.runs).toEqual((v7MapRecord.objects as JsonRecord).runs);
    expect(json(save)).toEqual(json(serializeWorld(withV12Defaults(base))));
    const loaded = deserializeSave({ schemaVersion: 7, world: v7 }, cfg);
    expect(loaded).toEqual(withV12Defaults(base));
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

  // --- Real W2-4-pre v8 save (W2-4 regression: v8 -> v9, WLD-89) ----------------------------------------------------

  const week24V8Save = (): { schemaVersion: number; world: JsonRecord & { map: JsonRecord } } =>
    jsonRecord<{ schemaVersion: number; world: JsonRecord & { map: JsonRecord } }>(WEEK2_4PRE_V8_SAVE);

  it('WLD-89 a real W2-4-pre v8 save (160x120, c2 walking to eat) migrates to v9: no research, fresh moods, eat job table null / 1 unit, locked kind kept', () => {
    const raw = week24V8Save();
    // The fixture really is a v8 save of main 722e5f4.
    expect(raw.schemaVersion).toBe(8);
    expect([raw.world.map.width, raw.world.map.height]).toEqual([160, 120]);
    expect(raw.world.seed).toBe(20261215);
    expect(raw.world.tick).toBe(5198);
    expect('research' in raw.world || 'moodById' in raw.world).toBe(false);
    const kinds = Object.values(raw.world.map.buildingsById as Record<string, JsonRecord>).map((b) => b.kind);
    expect([...kinds].sort()).toEqual(['electricStove', 'lamp', 'researchBench', 'table']);
    const rawJobs = raw.world.jobById as Record<string, JsonRecord | null>;
    expect(rawJobs.c2).toMatchObject({ kind: 'eat', stage: 'travel', itemKind: 'preservedMeal' });
    expect('table' in must(rawJobs.c2) || 'plannedUnits' in must(rawJobs.c2)).toBe(false);

    const save = migrateSave(raw);
    expect(raw).toEqual(week24V8Save()); // input not mutated
    expect(save.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(json(save.world)).toEqual(v12WorldOracle(v11WorldOracle(v10WorldOracle(v9WorldOracle(raw.world)))));
    expect(save.world.research).toEqual(FRESH_RESEARCH);
    for (const id of save.world.colonistIds) expect(save.world.moodById[id]).toEqual(FRESH_MOOD);
    expect(save.world.jobById.c2).toMatchObject({ kind: 'eat', stage: 'travel', table: null, plannedUnits: 1 });
    // RES-14: no completion is inferred and the locked kind built before W2-4 stays.
    expect(Object.values(save.world.map.buildingsById).map((b) => b.kind)).toContain('electricStove');
    expect(JSON.stringify(save).length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
  });

  it('WLD-83/89 the loaded v8 save round-trips through v9 and keeps simulating identically (c2 eats at the source: ateWithoutTable)', () => {
    const w = deserializeSave(week24V8Save(), cfg);
    const again = deserializeSave(json(serializeWorld(w)), cfg);
    expect(again).toEqual(w);
    const a = run(w, 600);
    const b = run(again, 600);
    expect(b.world).toEqual(a.world);
    expect(b.events).toEqual(a.events);
    expect(eventsOf(a.events, 'mealEaten').some((e) => e.payload.colonistId === 'c2')).toBe(true);
    // the migrated job had no table: the meal is recorded as eaten without one (MOOD-17)
    expect(must(a.world.moodById.c2).memoryUntilTick.ateWithoutTable).not.toBeNull();
    expect(Object.values(a.world.map.buildingsById).map((x) => x.kind)).toContain('electricStove');
    expectReservationInvariant(a.world);
  });

  it('WLD-89 v8 -> v9 fills research / moodById / eat-job fields and keeps present values (fillSaveDefaults)', () => {
    const base = run(W0, 3, [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0), at(3, 0)] }]).world;
    const v8 = v8World(base);
    const jobs = v8.jobById as Record<string, JsonRecord | null>;
    const eat: JsonRecord = {
      kind: 'eat',
      reservedKey: null,
      source: { kind: 'storage' },
      itemKind: 'preservedMeal',
      stage: 'travel',
      progress: 0,
      unitsEaten: 0,
      resumeSleep: false,
      resumeSleepEmergency: false,
    };
    jobs.c2 = eat;
    jobs.c3 = { ...eat, plannedUnits: 4 };
    const kept = { mood: 12.5, criticalLatched: true, memoryUntilTick: { ...NO_MOOD_MEMORIES, ateRawFood: 999 } };
    const research = { completed: ['electricCooking'], progressById: { woodFiredPower: 3.5 }, activeId: 'woodFiredPower' };
    const save = migrateSave({ schemaVersion: 8, world: { ...v8, moodById: { c3: kept }, research } });
    expect(save.world.jobById.c2).toEqual({ ...eat, table: null, plannedUnits: 1 });
    expect(save.world.jobById.c3).toEqual({ ...eat, table: null, plannedUnits: 4 });
    expect(save.world.moodById).toEqual({ c1: FRESH_MOOD, c2: FRESH_MOOD, c3: kept });
    expect(save.world.research).toEqual(research);
    // a current world downgraded to v8 (no eat job) migrates back to the identical save
    expect(json(migrateSave({ schemaVersion: 8, world: v8World(base) }))).toEqual(json(serializeWorld(withV12Defaults(base))));
    expect(deserializeSave({ schemaVersion: 8, world: v8World(base) }, cfg)).toEqual(withV12Defaults(base));
  });

  it('WLD-89 v8 -> v9 rejects worlds whose colonistIds / jobById / research / moodById are unusable (also at v9)', () => {
    const v8 = v8World(W0);
    const research = v8.research ?? FRESH_RESEARCH;
    const bad: readonly JsonRecord[] = [
      { ...v8, colonistIds: null },
      { ...v8, colonistIds: {} },
      { ...v8, jobById: null },
      { ...v8, jobById: [] },
      { ...v8, research: null },
      { ...v8, research: [] },
      { ...v8, research: { ...research, completed: {} } },
      { ...v8, research: { ...research, progressById: [] } },
      { ...v8, research: { ...research, progressById: null } },
      { ...v8, moodById: [] },
      { ...v8, moodById: 3 },
    ];
    for (const world of bad) {
      expect(() => migrateSave({ schemaVersion: 8, world }), JSON.stringify(world).slice(0, 60)).toThrow('invalidSave');
    }
    const v9 = jsonRecord<JsonRecord>(serializeWorld(W0).world);
    for (const world of [{ ...v9, research: [] }, { ...v9, moodById: null }]) {
      expect(() => migrateSave({ schemaVersion: 9, world })).toThrow('invalidSave');
    }
  });

  it('WLD-89 size table: every historical save (v1 ~ v8 fixtures) migrates to v9 with W2-4 defaults and stays within 200KB', () => {
    const fixtures: readonly [string, unknown][] = [
      ['week1-v1', WEEK1_V1_SAVE],
      ['week1_5-v2', WEEK1_5_V2_SAVE],
      ['week1_5-v3', WEEK1_5_V3_SAVE],
      ['week2_0-v4', WEEK2_0_V4_SAVE],
      ['week2_1-v5', WEEK2_1_V5_SAVE],
      ['week2_2-v6', WEEK2_2_V6_SAVE],
      ['week2_3-v7', WEEK2_3_V7_SAVE],
      ['week2_4pre-v8', WEEK2_4PRE_V8_SAVE],
    ];
    for (const [name, fixture] of fixtures) {
      const save = migrateSave(json(fixture));
      expect(save.schemaVersion, name).toBe(CURRENT_SCHEMA_VERSION);
      expect(save.world.research, name).toEqual(FRESH_RESEARCH);
      for (const id of save.world.colonistIds) expect(save.world.moodById[id], `${name} ${id}`).toEqual(FRESH_MOOD);
      for (const job of Object.values(save.world.jobById)) {
        if (job?.kind === 'eat') expect([job.table, job.plannedUnits], name).toEqual([null, 1]);
      }
      expect(JSON.stringify(save).length, name).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
    }
  });
});


describe('WLD-95 save v10 (PR-W3-0 canyon map layout meta)', () => {
  type RawSave = { schemaVersion: number; world: JsonRecord & { map: JsonRecord } };
  const week3preV9Save = (): RawSave => jsonRecord<RawSave>(WEEK3PRE_V9_SAVE);
  /** Saved map fields a v9 -> v10 migration must keep byte-for-byte (no canyon / bedrock is generated). */
  const KEPT_MAP_KEYS = [
    'width',
    'height',
    'terrain',
    'objects',
    'structures',
    'buildingsById',
    'nextBuildingSeq',
    'zonesById',
    'blueprints',
    'designations',
    'ruinParts',
    'ruinClusterByTile',
    'hatchIndex',
    'orbitalBeamNodeAnchors',
  ] as const;
  const tileKey = (width: number, x: number, y: number): string => String(y * width + x);

  it('WLD-95 a real v9 save migrates to v10 losslessly (layout legacy, canyon null; terrain / objects / structures / buildings / hatch / nodes unchanged)', () => {
    const raw = week3preV9Save();
    // The fixture really is a v9 save of main 3e3fc97 with structures where a canyon map has bedrock / the canyon.
    expect(raw.schemaVersion).toBe(9);
    expect([raw.world.map.width, raw.world.map.height]).toEqual([160, 120]);
    expect(raw.world.seed).toBe(20261207);
    expect(raw.world.tick).toBe(9377);
    expect('layout' in raw.world.map || 'canyon' in raw.world.map).toBe(false);
    const building = (raw.world.map.structures as { building: Record<string, string> }).building;
    const width = raw.world.map.width as number;
    for (const [x, y] of [[3, 56], [5, 56], [152, 53], [154, 53]] as const) expect(building[tileKey(width, x, y)]).toBe('wall');
    const rawJobs = raw.world.jobById as Record<string, JsonRecord | null>;
    expect(Object.values(rawJobs).map((j) => j?.kind)).toEqual(['deliver', 'sow', 'deliver']);
    expect(JSON.stringify(raw).length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);

    const save = migrateSave(raw);
    expect(raw).toEqual(week3preV9Save()); // input not mutated
    expect(save.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(json(save.world)).toEqual(v12WorldOracle(v11WorldOracle(v10WorldOracle(raw.world))));
    expect(save.world.map.layout).toBe('legacy');
    expect(save.world.map.canyon).toBeNull();
    const map = json(save.world.map) as unknown as JsonRecord;
    for (const key of KEPT_MAP_KEYS) expect(map[key], key).toEqual(raw.world.map[key]);
    const n = (raw.world.map.width as number) * (raw.world.map.height as number);
    expect(decodeRle(save.world.map.objects, n)).not.toContain('bedrock');
    expect(JSON.stringify(save).length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
  });

  it('WLD-83/95 round-trip and same progress after migration (the near-edge walls stay, work continues)', () => {
    const w = deserializeSave(week3preV9Save(), cfg);
    expect([w.map.layout, w.map.canyon]).toEqual(['legacy', null]);
    expect(w.colonistIds.every((id) => w.jobById[id] !== null)).toBe(true);
    const again = deserializeSave(json(serializeWorld(w)), cfg);
    expect(again).toEqual(w);
    const commands = [{ type: 'debugAddResource', resource: 'stone', amount: 50 }] as const;
    const a = run(w, 600, commands);
    const b = run(again, 600, commands);
    expect(b.world).toEqual(a.world);
    expect(b.events).toEqual(a.events);
    for (const [x, y] of [[3, 56], [4, 56], [5, 56], [152, 53], [153, 53], [154, 53]] as const) {
      expect(a.world.map.structures.building[y * a.world.map.width + x], `${x},${y}`).toBe('wall');
    }
    expect([a.world.map.layout, a.world.map.canyon]).toEqual(['legacy', null]);
    expect(a.world.map.objects).not.toContain('bedrock');
    expectReservationInvariant(a.world);
  });

  it('WLD-95 v9 -> v10 fills only layout / canyon (fillSaveDefaults); present values are kept; map functions never read the layout', () => {
    const base = run(W0, 3, [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0), at(3, 0)] }]).world;
    const v9 = v9World(base);
    expect('layout' in v9.map || 'canyon' in v9.map).toBe(false);
    const save = migrateSave({ schemaVersion: 9, world: v9 });
    expect(json(save.world)).toEqual(v12WorldOracle(v11WorldOracle(v10WorldOracle(v9))));
    expect(deserializeSave({ schemaVersion: 9, world: v9 }, cfg)).toEqual(withV12Defaults(withV10Defaults(base)));
    // A v9 world that already carries the meta keeps it (a present value, null included, is never overwritten).
    const present = { ...v9, map: { ...v9.map, layout: base.map.layout, canyon: json(base.map.canyon) } };
    expect(json(migrateSave({ schemaVersion: 9, world: present }))).toEqual(json(serializeWorld(withV12Defaults(base))));
    // MAP-01 / WLD-95: the same commands give the same progress on the canyon world and on its legacy-labelled copy.
    const commands = [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(4, 0), at(5, 0)] }] as const;
    const a = run(base, 300, commands);
    const b = run(withV10Defaults(base), 300, commands);
    expect(b.world).toEqual(withV10Defaults(a.world));
    expect(b.events).toEqual(a.events);
  });

  it('WLD-95 rejects a bad layout / canyon pair or out-of-grid canyon meta', () => {
    const v10 = jsonRecord<JsonRecord & { map: JsonRecord }>(serializeWorld(W0).world);
    const width = v10.map.width as number;
    const height = v10.map.height as number;
    const n = width * height;
    const x0 = width - cfg.map.canyon.length;
    const y0 = Math.floor(height / 2) - 5;
    const y1 = y0 + cfg.map.canyon.width - 1;
    const meta = {
      entry: 'east',
      x0,
      x1: width - 1,
      y0,
      y1,
      mouthTile: (y0 + 5) * width + x0,
      entranceTiles: Array.from({ length: y1 - y0 + 1 }, (_, k) => (y0 + k) * width + width - 1),
    };
    const withMeta = (layout: unknown, canyon: unknown): JsonRecord => ({ ...v10, map: { ...v10.map, layout, canyon } });
    // Both valid pairs load and keep their values.
    for (const [layout, canyon] of [['legacy', null], ['mountainEast', meta]] as const) {
      const loaded = migrateSave({ schemaVersion: CURRENT_SCHEMA_VERSION, world: withMeta(layout, canyon) }).world.map;
      expect([loaded.layout, json(loaded.canyon)]).toEqual([layout, canyon]);
    }
    const { layout: _l, ...noLayout } = v10.map;
    const bad: readonly JsonRecord[] = [
      { ...v10, map: noLayout },
      withMeta('plain', null),
      withMeta(null, null),
      withMeta(3, null),
      withMeta('legacy', meta),
      withMeta('mountainEast', null),
      withMeta('mountainEast', []),
      withMeta('mountainEast', 'east'),
      withMeta('mountainEast', { ...meta, entry: 'west' }),
      withMeta('mountainEast', { ...meta, x0: -1 }),
      withMeta('mountainEast', { ...meta, x1: width }),
      withMeta('mountainEast', { ...meta, x0: 10, x1: 5 }),
      withMeta('mountainEast', { ...meta, y0: 1.5 }),
      withMeta('mountainEast', { ...meta, y1: height }),
      withMeta('mountainEast', { ...meta, y0: y1, y1: y0 }),
      withMeta('mountainEast', { ...meta, mouthTile: n }),
      withMeta('mountainEast', { ...meta, mouthTile: -1 }),
      withMeta('mountainEast', { ...meta, mouthTile: '5' }),
      withMeta('mountainEast', { ...meta, entranceTiles: null }),
      withMeta('mountainEast', { ...meta, entranceTiles: {} }),
      withMeta('mountainEast', { ...meta, entranceTiles: [n] }),
      withMeta('mountainEast', { ...meta, entranceTiles: [0.5] }),
    ];
    for (const world of bad) {
      const label = JSON.stringify({ layout: (world.map as JsonRecord).layout, canyon: (world.map as JsonRecord).canyon }).slice(0, 120);
      expect(() => migrateSave({ schemaVersion: CURRENT_SCHEMA_VERSION, world }), label).toThrow('invalidSave');
      expect(() => deserializeSave({ schemaVersion: CURRENT_SCHEMA_VERSION, world }, cfg), label).toThrow('invalidSave');
    }
    // A v9 save carrying a present bad value keeps it through the fill and is rejected after the chain.
    const { layout: _l9, canyon: _c9, ...v9Map } = v10.map;
    expect(() => migrateSave({ schemaVersion: 9, world: { ...v10, map: { ...v9Map, layout: 'legacy', canyon: meta } } })).toThrow('invalidSave');
    expect(() => migrateSave({ schemaVersion: 9, world: { ...v10, map: { ...v9Map, layout: 'mountainEast' } } })).toThrow('invalidSave');
  });

  it('WLD-81/95 PR-W3-0 worst base on the canyon map <= 200KB (W2-4 worst rebuilt on the canyon map, new canyon maps of the 7 bench seeds)', () => {
    const w = w4Base();
    expect(w.map.layout).toBe('mountainEast');
    expect(w.map.canyon).not.toBeNull();
    const text = JSON.stringify(serializeWorld(w));
    expect(/^[\x20-\x7e]*$/.test(text)).toBe(true);
    expect(text.length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
    expect(deserializeSave(JSON.parse(text), cfg)).toEqual(w);
    for (const seed of BENCH_CONFIG.seeds) {
      const fresh = createWorld(seed, cfg);
      expect(fresh.map.layout, `seed ${seed}`).toBe('mountainEast');
      expect(JSON.stringify(serializeWorld(fresh)).length, `seed ${seed}`).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
    }
  });

  it('WLD-95 size table: every historical save (v1 ~ v9 fixtures) migrates to v10 as a legacy map without bedrock and stays within 200KB', () => {
    const fixtures: readonly [string, unknown][] = [
      ['week1-v1', WEEK1_V1_SAVE],
      ['week1_5-v2', WEEK1_5_V2_SAVE],
      ['week1_5-v3', WEEK1_5_V3_SAVE],
      ['week2_0-v4', WEEK2_0_V4_SAVE],
      ['week2_1-v5', WEEK2_1_V5_SAVE],
      ['week2_2-v6', WEEK2_2_V6_SAVE],
      ['week2_3-v7', WEEK2_3_V7_SAVE],
      ['week2_4pre-v8', WEEK2_4PRE_V8_SAVE],
      ['week3pre-v9', WEEK3PRE_V9_SAVE],
    ];
    for (const [name, fixture] of fixtures) {
      const save = migrateSave(json(fixture));
      expect(save.schemaVersion, name).toBe(CURRENT_SCHEMA_VERSION);
      expect([save.world.map.layout, save.world.map.canyon], name).toEqual(['legacy', null]);
      expect(decodeRle(save.world.map.objects, save.world.map.width * save.world.map.height), name).not.toContain('bedrock');
      expect(JSON.stringify(save).length, name).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
    }
  });
});
