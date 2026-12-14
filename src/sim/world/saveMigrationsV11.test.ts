/**
 * PR-W3-2A Save v11 (docs/spec/world.md WLD-96, WLD-130, WLD-80; storyteller.md STY-10).
 * Oracles: fixtures/testHelpers.ts (v11WorldOracle / v10World / withV11Defaults) — independent of the implementation.
 */
import { describe, expect, it } from 'vitest';
import { createHealthState } from '../health';
import { toIndex } from '../map';
import {
  buildCombatNav,
  createWorld,
  decodeRle,
  deserializeSave,
  migrateSave,
  serializeWorld,
} from './index';
import type { WorldEnemy, WorldState } from './types';
import { CURRENT_SCHEMA_VERSION } from './types';
import { at, cfg, expectReservationInvariant, idxOf, must, run, W0, withStockpile } from './testHelpers';
import {
  json,
  jsonRecord,
  SAVE_BUDGET_BYTES,
  v10World,
  v11DefaultCombat,
  v11WorldOracle,
  v12DefaultCombat,
  v12WorldOracle,
  V11_DEFAULT_COLONIST_COMBAT,
  V11_WORLD_KEYS,
  w4Base,
  withV11Defaults,
  withV12Defaults,
} from './fixtures/testHelpers';
import type { JsonRecord } from './fixtures/testHelpers';
/**
 * A real week-3-pre v10 save (PR-W3-2A regression, WLD-96): `JSON.stringify(serializeWorld(w))` written by the code of
 * main at merge commit 1474052 (schema v10, 160x120 `mountainEast` canyon map) for `createWorld(20261208)` driven
 * headlessly like a player: basicCrafting + woodFiredPower researched, a bed and a wood generator completed, one
 * stockpile on the old 'all' preset (the four pre-v11 categories), 32 blueprints and 6 designations; saved at tick 9,623
 * (day 2, 01:39 — after the first STY-10 storyteller bucket of day 2) with all three colonists harvesting and 3 ground
 * stacks. No storyteller / combat / orders keys, no storage.textile. Keep it byte-for-byte; never regenerate it.
 */
import WEEK3PRE_V10_SAVE from './fixtures/week3pre-v10-save.json';
import WEEK1_V1_SAVE from './fixtures/week1-v1-save.json';
import WEEK1_5_V2_SAVE from './fixtures/week1_5-v2-save.json';
import WEEK1_5_V3_SAVE from './fixtures/week1_5-v3-save.json';
import WEEK2_0_V4_SAVE from './fixtures/week2_0-v4-save.json';
import WEEK2_1_V5_SAVE from './fixtures/week2_1-v5-save.json';
import WEEK2_2_V6_SAVE from './fixtures/week2_2-v6-save.json';
import WEEK2_3_V7_SAVE from './fixtures/week2_3-v7-save.json';
import WEEK2_4PRE_V8_SAVE from './fixtures/week2_4pre-v8-save.json';
import WEEK3PRE_V9_SAVE from './fixtures/week3pre-v9-save.json';

type RawSave = { schemaVersion: number; world: JsonRecord & { map: JsonRecord; storage: JsonRecord } };
const week3preV10Save = (): RawSave => jsonRecord<RawSave>(WEEK3PRE_V10_SAVE);
const PRE_V11_ALL = ['material', 'rawFood', 'cookedMeal', 'preservedFood'];
const tph = cfg.world.ticksPerGameHour;
/** Tick of day `d` 00:00 (WLD-16: tick 0 = day 1, startHour:00). */
const dayStartTick = (d: number): number => ((d - 1) * cfg.world.hoursPerGameDay - cfg.world.startHour) * tph;

function sampleEnemy(id: string, tile: number, patch: Partial<WorldEnemy> = {}): WorldEnemy {
  return {
    id,
    kind: 'raiderShooter',
    raidId: 1,
    tile,
    health: createHealthState(cfg.health),
    aiState: 'skirmish',
    pressure: { noTargetTicks: 3 },
    advancePath: [tile],
    moveProgress: 0.25,
    nextShotTick: 40,
    disruptedUntilTick: 0,
    ...patch,
  };
}

describe('WLD-96 save v11 (PR-W3-2A combat world)', () => {
  it('a real v10 save migrates to v11 losslessly: combat-world defaults, textile 0 (no kit), the old all-stockpile widened', () => {
    const raw = week3preV10Save();
    // The fixture really is a v10 canyon save of main 1474052 without any v11 key.
    expect(raw.schemaVersion).toBe(10);
    expect([raw.world.map.width, raw.world.map.height, raw.world.map.layout]).toEqual([160, 120, 'mountainEast']);
    expect(raw.world.seed).toBe(20261208);
    expect(raw.world.tick).toBe(9623);
    for (const key of V11_WORLD_KEYS) expect(key in raw.world, key).toBe(false);
    expect('textile' in raw.world.storage || 'emergencySmoke' in raw.world.storage).toBe(false);
    const zones = Object.values(raw.world.map.zonesById as Record<string, JsonRecord>);
    expect(zones.map((z) => z.allowedCategories)).toEqual([PRE_V11_ALL]);
    expect(Object.values(raw.world.jobById as Record<string, JsonRecord | null>).map((j) => j?.kind)).toEqual(['harvest', 'harvest', 'harvest']);
    expect(JSON.stringify(raw).length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);

    const save = migrateSave(raw);
    expect(raw).toEqual(week3preV10Save()); // input not mutated
    expect(save.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(CURRENT_SCHEMA_VERSION).toBe(12); // PR-R WLD-97: the chain now ends at v12
    expect(json(save.world)).toEqual(v12WorldOracle(v11WorldOracle(raw.world)));
    expect(save.world.storage.textile).toBe(0);
    expect(save.world.storage.emergencySmoke ?? 0).toBe(0);
    const widened = Object.values(save.world.map.zonesById);
    expect(widened.map((z) => (z.kind === 'stockpile' ? z.allowedCategories : null))).toEqual([[...PRE_V11_ALL, 'equipment']]);
    for (const id of save.world.colonistIds) expect(json(save.world.combat.colonistById[id])).toEqual(json(V11_DEFAULT_COLONIST_COMBAT));
    expect(JSON.stringify(save).length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
  });

  it('WLD-83/96 round-trip and same progress after migration (the harvest continues; no raid inside the window)', () => {
    const w = deserializeSave(week3preV10Save(), cfg);
    expect(w.combatNav ?? null).toBeNull();
    const again = deserializeSave(json(serializeWorld(w)), cfg);
    expect(again).toEqual(w);
    const a = run(w, 600);
    const b = run(again, 600);
    expect(b.world).toEqual(a.world);
    expect(b.events).toEqual(a.events);
    expect(a.world.combat.raid).toBeNull();
    expectReservationInvariant(a.world);
  });

  it('STY-10 the first raid is scheduled at the first storyteller bucket after load (day 2 save → arrival before day 3 ends)', () => {
    const w = deserializeSave(week3preV10Save(), cfg);
    const offset = cfg.world.hourlyOffsets.storyteller;
    let bucket = w.tick;
    while (bucket % tph !== offset) bucket++;
    const before = run(w, bucket - w.tick).world; // every tick before the bucket simulated
    expect(before.tick).toBe(bucket);
    expect(before.storyteller.nextRaidTick).toBeNull();
    const after = run(before, 1).world;
    const next = must(after.storyteller.nextRaidTick);
    const end = Math.max(dayStartTick(cfg.storyteller.firstRaid.toDay + 1), bucket + cfg.world.hoursPerGameDay * tph);
    expect(next).toBeGreaterThanOrEqual(bucket);
    expect(next).toBeLessThan(end);
    expect(after.storyteller.raidsLaunched).toBe(0);
  });

  it('v10 → v11 fills only the WLD-96 defaults (fillSaveDefaults); present values are kept', () => {
    const base = run(W0, 3).world;
    const v10 = v10World(base);
    for (const key of V11_WORLD_KEYS) expect(key in v10, key).toBe(false);
    const save = migrateSave({ schemaVersion: 10, world: v10 });
    expect(json(save.world)).toEqual(v12WorldOracle(v11WorldOracle(v10)));
    expect(deserializeSave({ schemaVersion: 10, world: v10 }, cfg)).toEqual(withV12Defaults(withV11Defaults(base)));
    // A v10 world that already carries some v11 values keeps them (a present value is never overwritten).
    const present: JsonRecord = {
      ...v10,
      shelterLinkedToMuster: true,
      combat: { ...v11DefaultCombat(base.colonistIds), ammoKind: 'armorPiercing' },
      storage: { ...(v10.storage as JsonRecord), textile: 7 },
    };
    const kept = migrateSave({ schemaVersion: 10, world: present }).world;
    expect(kept.shelterLinkedToMuster).toBe(true);
    expect(kept.combat.ammoKind).toBe('armorPiercing');
    expect(kept.storage.textile).toBe(7);
    // A stockpile that did not allow all four old categories is left alone (④ widens only the old 'all' preset).
    const partial = withStockpile(base, [at(3, 3), at(4, 3)], { allowedCategories: ['material', 'rawFood'] }).world;
    const zones = migrateSave({ schemaVersion: 10, world: v10World(partial) }).world.map.zonesById;
    expect(Object.values(zones).map((z) => (z.kind === 'stockpile' ? z.allowedCategories : null))).toEqual([['material', 'rawFood']]);
  });

  it('post-chain checks: malformed storyteller / combat / formation / shelter fields or out-of-grid tiles → invalidSave', () => {
    const v11 = jsonRecord<JsonRecord & { map: JsonRecord }>(serializeWorld(W0).world);
    const n = (v11.map.width as number) * (v11.map.height as number);
    const combat = v11.combat as JsonRecord;
    const story = v11.storyteller as JsonRecord;
    const enemyOk = json(sampleEnemy('e1', idxOf(at(5, 0))));
    const raidOk = {
      raidId: 1,
      startedAtTick: 5,
      morale: { raidId: 1, initialPower: 95, commanderKillIds: [], retreatTriggered: false },
      mopUpTriggered: false,
    };
    const planned = {
      raidId: 1,
      arrivalTick: 900,
      detectorWarningTick: 800,
      radarWarningTick: 500,
      enemyKinds: ['raiderShooter'],
      budget: null,
    };
    const withCombat = (patch: JsonRecord): JsonRecord => ({ ...v11, combat: { ...combat, ...patch } });
    const withStory = (patch: JsonRecord): JsonRecord => ({ ...v11, storyteller: { ...story, ...patch } });
    // Valid present values load.
    const good: readonly JsonRecord[] = [
      v11,
      withCombat({ raid: raidOk, enemies: [enemyOk], nextEnemySeq: 2 }),
      withCombat({ smokeAreas: [{ center: idxOf(at(3, 0)), radius: 2, expiresAtTick: 99 }], lastHitTickByTile: { '9669': 4 } }),
      withStory({ plannedRaid: planned }),
      withStory({ nextRaidTick: 1234, supplySamples: [3, 4.5], lastRaidEndedTick: 77, raidsLaunched: 2 }),
    ];
    for (const world of good) {
      expect(() => migrateSave({ schemaVersion: CURRENT_SCHEMA_VERSION, world })).not.toThrow();
    }
    const bad: readonly [string, JsonRecord][] = [
      ['storyteller not an object', { ...v11, storyteller: [] }],
      ['nextRaidTick not an integer', withStory({ nextRaidTick: 1.5 })],
      ['nextRaidTick a string', withStory({ nextRaidTick: '10' })],
      ['raidsLaunched negative', withStory({ raidsLaunched: -1 })],
      ['supplySamples not an array', withStory({ supplySamples: {} })],
      ['planned raid unknown enemy kind', withStory({ plannedRaid: { ...planned, enemyKinds: ['dragon'] } })],
      ['planned raid enemyKinds not an array', withStory({ plannedRaid: { ...planned, enemyKinds: 'raiderShooter' } })],
      ['combat not an object', { ...v11, combat: null }],
      ['enemies not an array', withCombat({ enemies: {} })],
      ['enemy unknown kind', withCombat({ raid: raidOk, enemies: [{ ...enemyOk, kind: 'dragon' }] })],
      ['enemy tile outside the grid', withCombat({ raid: raidOk, enemies: [{ ...enemyOk, tile: n }] })],
      ['enemy tile not an integer', withCombat({ raid: raidOk, enemies: [{ ...enemyOk, tile: 2.5 }] })],
      ['nextEnemySeq not an integer', withCombat({ nextEnemySeq: 0.5 })],
      ['ammo kind unknown', withCombat({ ammoKind: 'plasma' })],
      ['pulse key missing', withCombat({ supportReadyAtTick: { weakPulse: 0 } })],
      ['pulse cooldown not an integer', withCombat({ supportReadyAtTick: { weakPulse: 0.5, strongPulse: 0 } })],
      ['battleFormation not an object', { ...v11, battleFormation: 3 }],
      ['formation preset not an array', { ...v11, battleFormation: { preset: {}, active: false, deployment: [], drafted: [] } }],
      ['shelter not an object', { ...v11, shelter: 'auto' }],
      ['shelter safe zone not an array', { ...v11, shelter: { active: false, mode: 'auto', safeZone: null } }],
    ];
    for (const [label, world] of bad) {
      expect(() => migrateSave({ schemaVersion: CURRENT_SCHEMA_VERSION, world }), label).toThrow('invalidSave');
      expect(() => deserializeSave({ schemaVersion: CURRENT_SCHEMA_VERSION, world }, cfg), label).toThrow('invalidSave');
    }
    // A v10 save carrying a present bad value keeps it through the fill and is rejected after the chain.
    const v10 = v10World(W0);
    expect(() => migrateSave({ schemaVersion: 10, world: { ...v10, combat: { ...combat, ammoKind: 'plasma' } } })).toThrow('invalidSave');
    // PR-R WLD-97 / WLD-96 revised: the gate.tile check is gone — a v11 gate (even out of the grid) is simply dropped.
    for (const gate of [{ tile: n, outward: 'right' }, { tile: -1, outward: 'right' }, { tile: idxOf(at(4, 0)), outward: 'right' }]) {
      const loaded = migrateSave({ schemaVersion: 11, world: { ...v11, combat: { ...combat, gate } } });
      expect('gate' in loaded.world.combat, JSON.stringify(gate)).toBe(false);
    }
  });

  it('WLD-80/130 the derived combatNav is never saved and is null after load', () => {
    const w: WorldState = { ...W0, combatNav: buildCombatNav(W0, cfg) };
    const saved = jsonRecord<JsonRecord>(serializeWorld(w).world);
    expect('combatNav' in saved).toBe(false);
    expect(serializeWorld(w)).toEqual(serializeWorld({ ...W0, combatNav: null }));
    expect(deserializeSave(json(serializeWorld(w)), cfg).combatNav ?? null).toBeNull();
  });

  it('WLD-81/96 a raid in progress on the worst base (12 wounded enemies, smoke, hit records, deployment, debris) <= 200KB and round-trips', () => {
    const base = w4Base();
    const width = base.map.width;
    const tiles = Array.from({ length: 12 }, (_, k) => toIndex(width, width - 3 - (k % 4), Math.floor(base.map.height / 2) - 6 + k));
    const wounded = (k: number) => {
      const h = createHealthState(cfg.health);
      return {
        ...h,
        partHp: { ...h.partHp, torso: h.partHp.torso - 7.123456789 - k, arm: h.partHp.arm - 3.987654321 },
        bloodLoss: 123.456789 + k,
      };
    };
    const enemies = tiles.map((t, k) =>
      sampleEnemy(`e${k + 1}`, t, {
        kind: k === 0 ? 'raiderCommander' : k % 3 === 0 ? 'raiderSupport' : k % 2 === 0 ? 'raiderAssault' : 'raiderShooter',
        health: wounded(k),
        advancePath: tiles.slice(0, 6),
        moveProgress: 0.123456789,
      }),
    );
    const hits = Object.fromEntries(Array.from({ length: 60 }, (_, k) => [String(toIndex(width, 40 + k, 50)), 1_000_000 + k]));
    const objects = [...base.map.objects];
    for (let k = 0; k < 20; k++) objects[toIndex(width, 60 + k, 40)] = 'debris';
    const w: WorldState = {
      ...base,
      map: { ...base.map, objects },
      combat: {
        ...base.combat,
        raid: {
          raidId: 3,
          startedAtTick: Math.max(0, base.tick - 500),
          morale: { raidId: 3, initialPower: 1234.5, commanderKillIds: ['e13'], retreatTriggered: false },
          mopUpTriggered: false,
        },
        enemies,
        nextEnemySeq: 14,
        smokeAreas: Array.from({ length: 6 }, (_, k) => ({ center: tiles[k] as number, radius: 2.5, expiresAtTick: base.tick + 50 + k })),
        supportReadyAtTick: { weakPulse: base.tick + 100, strongPulse: base.tick + 400 },
        lastHitTickByTile: hits,
        ammoKind: 'armorPiercing',
      },
      storyteller: { ...base.storyteller, raidsLaunched: 3, lastRaidEndedTick: Math.max(0, base.tick - 90_000), supplySamples: Array.from({ length: 72 }, (_, k) => 10.123456 + k) },
    };
    const text = JSON.stringify(serializeWorld(w));
    expect(/^[\x20-\x7e]*$/.test(text)).toBe(true);
    expect(text.length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
    const loaded = deserializeSave(JSON.parse(text), cfg);
    expect(loaded.combat).toEqual(w.combat);
    expect(loaded.storyteller).toEqual(w.storyteller);
    expect(decodeRle(serializeWorld(loaded).world.map.objects, width * base.map.height).filter((o) => o === 'debris')).toHaveLength(20);
  });

  it('WLD-96 size table: every historical save (v1 ~ v10 fixtures) migrates to v11 with the combat-world defaults and stays within 200KB', () => {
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
      ['week3pre-v10', WEEK3PRE_V10_SAVE],
    ];
    for (const [name, fixture] of fixtures) {
      const save = migrateSave(json(fixture));
      expect(save.schemaVersion, name).toBe(CURRENT_SCHEMA_VERSION);
      expect(json(save.world.combat), name).toEqual(v12DefaultCombat(save.world.colonistIds));
      expect(save.world.storyteller, name).toEqual({ nextRaidTick: null, plannedRaid: null, raidsLaunched: 0, lastRaidEndedTick: null, supplySamples: [] });
      expect(save.world.storage.textile, name).toBe(0);
      expect(JSON.stringify(save).length, name).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
    }
  });

  it('WLD-20/96 new canyon worlds carry the full shelter kit and every colonist combat state (fresh saves <= 200KB)', () => {
    const w = createWorld(20261208, cfg);
    const saved = serializeWorld(w);
    expect(saved.world.storage.textile).toBe(cfg.world.startingStorage.textile);
    expect(Object.keys(saved.world.combat.colonistById).sort()).toEqual([...w.colonistIds].sort());
    expect(JSON.stringify(saved).length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
  });
});
