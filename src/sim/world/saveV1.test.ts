/**
 * Overhaul R0 save v1 (docs/spec/world.md WLD-160/161; ARCH-13 new start): `saveFormat 'pocketRim_v2'` +
 * `schemaVersion 1`; a pre-overhaul save (v1~v13, no sentinel) is LegacySaveReset (no conversion, no crash). The S2
 * fortification fields (WLD-98) travel as plain JSON and deserializeSave validates them (MAP-76) with `invalidSave`.
 * Moved from saveV13.test.ts (R0): version 13 → 1, the deleted-feature cases dropped.
 *
 * Independent review 2026-12-15: the v13 load checks kept from the v11 / v12 era (WLD-96 combat world, WLD-97 structure
 * HP) are tested again here WITHOUT the old fixtures — every case edits a current `serializeWorld` result (W0, the S2
 * raid preset or a real raid in progress on it). The old conversions / fixtures are not revived.
 */
import { describe, expect, it } from 'vitest';
import { RAID_PRESET_CONFIG } from '../../data/raidPresetConfig';
import { createHealthState } from '../health';
import type { MapState, StructureKind, TilePos } from '../map';
import { toIndex } from '../map';
import { CARDINAL_BIT } from '../map/types';
import { buildCombatNav, checkSave, createRaidPresetWorld, decodeRle, deserializeSave, readSaveEnvelope, serializeWorld } from './index';
import { CURRENT_SCHEMA_VERSION, SAVE_FORMAT } from './types';
import type { WorldEnemy, WorldState } from './types';
import { at, cfg, idxOf, must, run, W0 } from './testHelpers';
import { json, jsonRecord, SAVE_BUDGET_BYTES, w4Base } from './fixtures/testHelpers';
import type { JsonRecord } from './fixtures/testHelpers';

const { north: N, east: E } = CARDINAL_BIT;
const C1 = must(W0.colonistIds[0]);

function withFortMap(w: WorldState, entries: readonly (readonly [StructureKind, TilePos, number])[]): WorldState {
  const building = [...w.map.structures.building];
  const facingByTile: Record<string, number> = { ...w.map.facingByTile };
  for (const [kind, p, facing] of entries) {
    building[idxOf(p)] = kind;
    facingByTile[String(idxOf(p))] = facing;
  }
  const map: MapState = { ...w.map, structures: { ...w.map.structures, building }, facingByTile };
  return { ...w, map };
}

/** A world with completed ramparts + a gate, a fortification blueprint with facing and a colonist edge wait. */
const FORT: WorldState = (() => {
  let w = withFortMap(W0, [
    ['rampartWood', at(3, 0), 0],
    ['rampartWood', at(4, 0), E],
    ['gateWood', at(3, 2), E],
  ]);
  const bpTile = idxOf(at(4, -1));
  w = {
    ...w,
    map: {
      ...w.map,
      blueprints: { ...w.map.blueprints, [`building:${bpTile}`]: { kind: 'rampartWood', tile: bpTile, rotation: 0, delivered: {}, workDone: 0, facing: N | E } },
    },
    movementById: {
      ...w.movementById,
      [C1]: { path: [idxOf(at(5, 0))], edgeWait: { from: idxOf(at(4, 0)), to: idxOf(at(5, 0)), kind: 'descend', readyAtTick: 77 } },
    },
  };
  return w;
})();

type Json = Record<string, unknown>;
const saved = (w: WorldState): Json & { world: Json & { map: Json; movementById: Json } } =>
  JSON.parse(JSON.stringify(serializeWorld(w))) as Json & { world: Json & { map: Json; movementById: Json } };

describe('WLD-160/161 save v1 (+ WLD-98 fortifications)', () => {
  it('CURRENT_SCHEMA_VERSION is 1, SAVE_FORMAT is pocketRim_v2 and serializeWorld writes both', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(1);
    expect(SAVE_FORMAT).toBe('pocketRim_v2');
    const save = serializeWorld(W0);
    expect(save.saveFormat).toBe('pocketRim_v2');
    expect(save.schemaVersion).toBe(1);
    expect(Object.keys(save).sort()).toEqual(['saveFormat', 'schemaVersion', 'world']);
  });

  it('facingByTile, blueprint facing and edgeWait survive the JSON round trip', () => {
    const raw = saved(FORT);
    expect(raw.world.map.facingByTile).toEqual(FORT.map.facingByTile);
    const back = deserializeSave(raw, cfg);
    expect(back.map.facingByTile).toEqual(FORT.map.facingByTile);
    expect(back.map.blueprints).toEqual(FORT.map.blueprints);
    expect(back.movementById[C1]).toEqual(FORT.movementById[C1]);
    expect(serializeWorld(back)).toEqual(serializeWorld(FORT));
  });

  it('WLD-161 an old save (no pocketRim_v2 sentinel, integer version >= 1) → LegacySaveReset before any content check', () => {
    const { saveFormat: _format, ...noFormat } = saved(FORT);
    for (const version of [1, 2, 10, 12, 13, 14]) {
      for (const raw of [
        { ...noFormat, schemaVersion: version },
        { schemaVersion: version, world: {} },
        { schemaVersion: version },
        { saveFormat: 'pocketRim', schemaVersion: version, world: {} },
      ]) {
        expect(readSaveEnvelope(raw), `v${version}`).toEqual({ kind: 'legacySaveReset' });
        expect(() => checkSave(raw), `v${version}`).toThrow('legacySaveReset');
        expect(() => deserializeSave(raw, cfg), `v${version}`).toThrow('legacySaveReset');
      }
    }
  });

  it('WLD-161 invalid envelopes → invalidSave (never LegacySaveReset); the current save → kind current', () => {
    const raw = saved(FORT);
    const { saveFormat: _format, ...noFormat } = raw;
    for (const bad of [
      null,
      7,
      'x',
      [],
      {},
      { ...noFormat, schemaVersion: 0 },
      { ...noFormat, schemaVersion: -3 },
      { ...noFormat, schemaVersion: 1.5 },
      { ...noFormat, schemaVersion: '13' },
      { ...raw, schemaVersion: 2 },
      { ...raw, schemaVersion: 13 },
      { ...raw, schemaVersion: '1' },
      { saveFormat: SAVE_FORMAT, schemaVersion: CURRENT_SCHEMA_VERSION },
      { ...raw, world: null },
      { ...raw, world: [] },
    ]) {
      expect(() => readSaveEnvelope(bad), JSON.stringify(bad)?.slice(0, 60)).toThrow('invalidSave');
      expect(() => checkSave(bad)).toThrow('invalidSave');
      expect(() => deserializeSave(bad, cfg)).toThrow('invalidSave');
    }
    expect(readSaveEnvelope(raw)).toEqual({ kind: 'current', save: raw });
    expect(checkSave(raw)).toEqual(raw);
  });

  it('WLD-161 every RNG stream is required (no derivation from the seed)', () => {
    for (const stream of Object.keys(saved(W0).world.rng as Json)) {
      const raw = saved(W0);
      const rng = { ...(raw.world.rng as Json) };
      delete rng[stream];
      expect(() => checkSave({ ...raw, world: { ...raw.world, rng } }), stream).toThrow('invalidSave');
    }
    const raw = saved(W0);
    expect(() => checkSave({ ...raw, world: { ...raw.world, rng: { ...(raw.world.rng as Json), mapGen: { s: -1 } } } })).toThrow('invalidSave');
    expect(() => checkSave({ ...raw, world: { ...raw.world, rng: { ...(raw.world.rng as Json), mapGen: 5 } } })).toThrow('invalidSave');
  });

  it('fortification checks → invalidSave', () => {
    const n = W0.map.width * W0.map.height;
    const rampart = String(idxOf(at(4, 0)));
    const gate = String(idxOf(at(3, 2)));
    const plain = String(idxOf(at(-3, -3)));
    const withFacing = (patch: unknown): unknown => {
      const raw = saved(FORT);
      return { ...raw, world: { ...raw.world, map: { ...raw.world.map, facingByTile: patch } } };
    };
    const facingCases: unknown[] = [
      null,
      [],
      { ...FORT.map.facingByTile, [rampart]: 16 },
      { ...FORT.map.facingByTile, [rampart]: -1 },
      { ...FORT.map.facingByTile, [rampart]: 1.5 },
      { ...FORT.map.facingByTile, [rampart]: '2' },
      { ...FORT.map.facingByTile, [gate]: N | E }, // a gate has exactly one bit
      { ...FORT.map.facingByTile, [gate]: 0 },
      { ...FORT.map.facingByTile, [plain]: 0 }, // no fortification on that tile
      { ...FORT.map.facingByTile, [String(n)]: 0 }, // off the grid
      { ...FORT.map.facingByTile, abc: 0 },
      { ...FORT.map.facingByTile, '01': 0 },
      (() => {
        const copy: Record<string, number> = { ...FORT.map.facingByTile };
        delete copy[rampart]; // a fortification tile without its entry
        return copy;
      })(),
    ];
    for (const facing of facingCases) {
      expect(() => deserializeSave(withFacing(facing), cfg), JSON.stringify(facing).slice(0, 60)).toThrow('invalidSave');
    }
    const bpKey = `building:${idxOf(at(4, -1))}`;
    for (const facing of [16, -1, 0.5, 'n', null]) {
      const raw = saved(FORT);
      const map = raw.world.map as Json & { blueprints: Json };
      const bp = { ...(map.blueprints[bpKey] as Json), facing };
      const bad = { ...raw, world: { ...raw.world, map: { ...map, blueprints: { ...map.blueprints, [bpKey]: bp } } } };
      expect(() => deserializeSave(bad, cfg), `bp facing ${String(facing)}`).toThrow('invalidSave');
    }
    const wait = must(FORT.movementById[C1]?.edgeWait);
    for (const edgeWait of [
      { ...wait, kind: 'jump' },
      { ...wait, from: n },
      { ...wait, to: -1 },
      { ...wait, readyAtTick: 1.5 },
      { ...wait, readyAtTick: null },
      null,
    ]) {
      const raw = saved(FORT);
      const bad = {
        ...raw,
        world: { ...raw.world, movementById: { ...raw.world.movementById, [C1]: { path: [idxOf(at(5, 0))], edgeWait } } },
      };
      expect(() => deserializeSave(bad, cfg), JSON.stringify(edgeWait)).toThrow('invalidSave');
    }
  });

  it('the S2 raid preset (a full 2-tile ring) stays within the 200KB budget', () => {
    const text = JSON.stringify(serializeWorld(P));
    expect(text.length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
  });

  it('WLD-98 structures / blueprints naming a removed or unknown kind (the old firingPlatform) → invalidSave', () => {
    const tile = String(idxOf(at(-3, -3)));
    const bpKey = `building:${tile}`;
    const raw = (): Json & { world: Json & { map: Json & { structures: Record<string, Json>; blueprints: Json } } } =>
      jsonRecord<Json & { world: Json & { map: Json & { structures: Record<string, Json>; blueprints: Json } } }>(serializeWorld(FORT));
    const withMap = (patch: (map: Json & { structures: Record<string, Json>; blueprints: Json }) => Json): unknown => {
      const r = raw();
      return { ...r, world: { ...r.world, map: patch(r.world.map) } };
    };
    const blueprint = { tile: Number(tile), rotation: 0, delivered: {}, workDone: 0 };
    const bad: readonly [string, unknown][] = [
      ['building layer firingPlatform', withMap((m) => ({ ...m, structures: { ...m.structures, building: { ...m.structures.building, [tile]: 'firingPlatform' } } }))],
      ['floor layer firingPlatform', withMap((m) => ({ ...m, structures: { ...m.structures, floor: { ...m.structures.floor, [tile]: 'firingPlatform' } } }))],
      ['building layer unknown kind', withMap((m) => ({ ...m, structures: { ...m.structures, building: { ...m.structures.building, [tile]: 'moat' } } }))],
      ['blueprint firingPlatform', withMap((m) => ({ ...m, blueprints: { ...m.blueprints, [bpKey]: { ...blueprint, kind: 'firingPlatform' } } }))],
      ['blueprint unknown kind', withMap((m) => ({ ...m, blueprints: { ...m.blueprints, [bpKey]: { ...blueprint, kind: 'moat' } } }))],
      ['blueprint not an object', withMap((m) => ({ ...m, blueprints: { ...m.blueprints, [bpKey]: 'rampartWood' } }))],
      ['building firingPlatform', withMap((m) => ({ ...m, buildingsById: { 99: { id: 99, kind: 'firingPlatform', anchorTile: Number(tile), rotation: 0, enabled: true, state: {} } } }))],
    ];
    for (const [label, save] of bad) expect(() => deserializeSave(save, cfg), label).toThrow('invalidSave');
    // The same edit with a known kind loads (the cases above fail on the kind alone).
    const ok = withMap((m) => ({ ...m, blueprints: { ...m.blueprints, [bpKey]: { ...blueprint, kind: 'rampartWood', facing: N } } }));
    expect(deserializeSave(ok, cfg).map.blueprints[bpKey]?.kind).toBe('rampartWood');
  });
});

// --- v1 load checks kept from v11 / v12 / v13 (WLD-96 · WLD-97 · WLD-80/130) — independent review 2026-12-15 ------------

/** The S2 raid preset world (seed-1 canyon, 4 colonists, a closed wooden rampart ring + an east gate). */
const P: WorldState = createRaidPresetWorld(cfg, RAID_PRESET_CONFIG);
/** [test scene] Ticks after the planned arrival: 6 enemies fighting, a damaged feature, a hit record, the combat nav built. */
const FIGHT_TICKS = 200;
/** A real raid in progress: the preset run by the normal stepWorld to arrival + FIGHT_TICKS. */
const RAID: WorldState = run(P, must(P.storyteller.plannedRaid).arrivalTick - P.tick + FIGHT_TICKS).world;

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

/** Every MAP-70 HP feature key of a world: building-layer structures with a maxHp and completed building anchors. */
function hpFeatures(w: WorldState): [string, number][] {
  const out: [string, number][] = [];
  w.map.structures.building.forEach((k, t) => {
    const maxHp = k === null ? undefined : cfg.build.structures[k].maxHp;
    if (maxHp !== undefined) out.push([String(t), maxHp]);
  });
  for (const b of Object.values(w.map.buildingsById)) {
    const spec = cfg.build.buildings[b.kind];
    if (spec.invulnerable === true) continue;
    out.push([String(b.anchorTile), spec.maxHp]);
  }
  return out;
}

const current = (world: JsonRecord): { saveFormat: string; schemaVersion: number; world: JsonRecord } => ({
  saveFormat: SAVE_FORMAT,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  world,
});

describe('v1 load checks — WLD-96 combat world · WLD-97 structure HP · WLD-80/130 combatNav (no old fixtures)', () => {
  it('the real raid scene is a raid in progress (guards the scene the tests below rely on)', () => {
    expect(RAID.combat.raid).not.toBeNull();
    expect(RAID.combat.enemies.length).toBeGreaterThan(0);
    expect(Object.keys(RAID.combat.lastHitTickByTile).length).toBeGreaterThan(0);
    expect(RAID.combatNav ?? null).not.toBeNull();
  });

  it('WLD-96 valid present combat-world values load; malformed storyteller / combat / formation / shelter or out-of-grid tiles → invalidSave', () => {
    const v1w = jsonRecord<JsonRecord & { map: JsonRecord }>(serializeWorld(W0).world);
    const n = (v1w.map.width as number) * (v1w.map.height as number);
    const combat = v1w.combat as JsonRecord;
    const story = v1w.storyteller as JsonRecord;
    const formation = v1w.battleFormation as JsonRecord;
    const shelter = v1w.shelter as JsonRecord;
    const enemyOk = json(sampleEnemy('e1', idxOf(at(5, 0))));
    const raidOk = {
      raidId: 1,
      startedAtTick: 5,
      morale: { raidId: 1, initialPower: 95, commanderKillIds: [], retreatTriggered: false },
      mopUpTriggered: false,
    };
    const planned = { raidId: 1, arrivalTick: 900, detectorWarningTick: 800, radarWarningTick: 500, enemyKinds: ['raiderShooter'], budget: null, directions: ['north'], relayWave: null };
    const slot = { colonistId: 'c1', tile: { x: 3, y: 4 } };
    const withCombat = (patch: JsonRecord): JsonRecord => ({ ...v1w, combat: { ...combat, ...patch } });
    const withStory = (patch: JsonRecord): JsonRecord => ({ ...v1w, storyteller: { ...story, ...patch } });
    const withFormation = (patch: JsonRecord): JsonRecord => ({ ...v1w, battleFormation: { ...formation, ...patch } });
    const withShelter = (patch: JsonRecord): JsonRecord => ({ ...v1w, shelter: { ...shelter, ...patch } });
    const good: readonly JsonRecord[] = [
      v1w,
      jsonRecord<JsonRecord>(serializeWorld(RAID).world), // a real raid in progress
      withCombat({ raid: raidOk, enemies: [enemyOk], nextEnemySeq: 2 }),
      withCombat({ smokeAreas: [{ center: idxOf(at(3, 0)), radius: 2, expiresAtTick: 99 }], lastHitTickByTile: { '9669': 4 } }),
      withStory({ plannedRaid: planned }),
      withStory({ nextRaidTick: 1234, supplySamples: [3, 4.5], lastRaidEndedTick: 77, raidsLaunched: 2 }),
      withFormation({ active: true, preset: [slot], deployment: [{ ...slot, needsGearSwap: true }], drafted: ['c1'] }),
      withShelter({ active: true, safeZone: [{ x: 1, y: 2 }] }), // ORD-61: no `mode` any more
      { ...v1w, shelterLinkedToMuster: true },
    ];
    for (const world of good) {
      expect(json(checkSave(current(world)).world)).toEqual(world);
    }
    const bad: readonly [string, JsonRecord][] = [
      ['storyteller not an object', { ...v1w, storyteller: [] }],
      ['nextRaidTick not an integer', withStory({ nextRaidTick: 1.5 })],
      ['nextRaidTick a string', withStory({ nextRaidTick: '10' })],
      ['raidsLaunched negative', withStory({ raidsLaunched: -1 })],
      ['supplySamples not an array', withStory({ supplySamples: {} })],
      ['supplySamples with a non-number', withStory({ supplySamples: [1, 'x'] })],
      ['planned raid unknown enemy kind', withStory({ plannedRaid: { ...planned, enemyKinds: ['dragon'] } })],
      ['planned raid enemyKinds not an array', withStory({ plannedRaid: { ...planned, enemyKinds: 'raiderShooter' } })],
      ['planned raid arrivalTick not an integer', withStory({ plannedRaid: { ...planned, arrivalTick: 9.5 } })],
      ['combat not an object', { ...v1w, combat: null }],
      ['raid not an object', withCombat({ raid: 3 })],
      ['raid morale not an object', withCombat({ raid: { ...raidOk, morale: null } })],
      ['enemies not an array', withCombat({ enemies: {} })],
      ['enemy unknown kind', withCombat({ raid: raidOk, enemies: [{ ...enemyOk, kind: 'dragon' }] })],
      ['enemy unknown AI state', withCombat({ raid: raidOk, enemies: [{ ...enemyOk, aiState: 'flee' }] })],
      ['enemy tile outside the grid', withCombat({ raid: raidOk, enemies: [{ ...enemyOk, tile: n }] })],
      ['enemy tile not an integer', withCombat({ raid: raidOk, enemies: [{ ...enemyOk, tile: 2.5 }] })],
      ['enemy advance path outside the grid', withCombat({ raid: raidOk, enemies: [{ ...enemyOk, advancePath: [-1] }] })],
      ['nextEnemySeq not an integer', withCombat({ nextEnemySeq: 0.5 })],
      ['nextEnemySeq zero', withCombat({ nextEnemySeq: 0 })],
      ['smoke centre outside the grid', withCombat({ smokeAreas: [{ center: n, radius: 2, expiresAtTick: 9 }] })],
      ['hit record tick not an integer', withCombat({ lastHitTickByTile: { '5': 1.5 } })],
      ['ammo kind unknown', withCombat({ ammoKind: 'plasma' })],
      ['pulse key missing', withCombat({ supportReadyAtTick: { weakPulse: 0 } })],
      ['pulse cooldown not an integer', withCombat({ supportReadyAtTick: { weakPulse: 0.5, strongPulse: 0 } })],
      ['colonist combat state not an object', withCombat({ colonistById: { c1: 3 } })],
      ['battleFormation not an object', { ...v1w, battleFormation: 3 }],
      ['formation active not a boolean', withFormation({ active: 'yes' })],
      ['formation preset not an array', withFormation({ preset: {} })],
      ['formation slot tile not integers', withFormation({ preset: [{ colonistId: 'c1', tile: { x: 1.5, y: 0 } }] })],
      ['deployment without needsGearSwap', withFormation({ deployment: [slot] })],
      ['drafted id not a string', withFormation({ drafted: [3] })],
      ['shelter not an object', { ...v1w, shelter: 'auto' }],
      ['shelter active not a boolean', withShelter({ active: 'yes' })],
      ['shelter safe zone not an array', withShelter({ safeZone: null })],
      ['shelterLinkedToMuster not a boolean', { ...v1w, shelterLinkedToMuster: 'yes' }],
    ];
    for (const [label, world] of bad) {
      expect(() => checkSave(current(world)), label).toThrow('invalidSave');
      expect(() => deserializeSave(current(world), cfg), label).toThrow('invalidSave');
    }
  });

  it('WLD-80/130 the derived combatNav is never saved and is absent after load (rebuilt in a raid)', () => {
    const built: WorldState = { ...W0, combatNav: buildCombatNav(W0, cfg) };
    for (const w of [built, RAID]) {
      expect(w.combatNav ?? null).not.toBeNull();
      const saved = jsonRecord<JsonRecord>(serializeWorld(w).world);
      expect('combatNav' in saved).toBe(false);
      expect(serializeWorld(w)).toEqual(serializeWorld({ ...w, combatNav: null }));
      expect(deserializeSave(json(serializeWorld(w)), cfg).combatNav ?? null).toBeNull();
    }
  });

  it('WLD-81/83/96 a real raid in progress round-trips within 200KB and keeps simulating identically after load', () => {
    const text = JSON.stringify(serializeWorld(RAID));
    expect(/^[\x20-\x7e]*$/.test(text)).toBe(true); // ASCII only -> string length = UTF-8 bytes
    expect(text.length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
    const loaded = deserializeSave(JSON.parse(text), cfg);
    expect(loaded.combat).toEqual(RAID.combat);
    expect(loaded.storyteller).toEqual(RAID.storyteller);
    expect(loaded.movementById).toEqual(RAID.movementById);
    expect(loaded.map.structureHp).toEqual(RAID.map.structureHp);
    expect(json(serializeWorld(loaded))).toEqual(json(serializeWorld(RAID)));
    // WLD-83: the same progress — the loaded raid goes on exactly like the one never saved.
    const after = 60;
    expect(json(serializeWorld(run(loaded, after).world))).toEqual(json(serializeWorld(run(RAID, after).world)));
  });

  it('WLD-81/96 a raid in progress on the worst base (12 wounded enemies, smoke, hit records, debris) <= 200KB and round-trips', () => {
    const base = w4Base();
    const width = base.map.width;
    const tiles = Array.from({ length: 12 }, (_, k) => toIndex(width, width - 3 - (k % 4), Math.floor(base.map.height / 2) - 6 + k));
    const wounded = (k: number) => {
      const h = createHealthState(cfg.health);
      // overhaul R1 single HP: odd fractional hp / bleed values so the JSON size is the worst case
      return { ...h, hp: h.hp - 7.123456789 - k, bleedRatePerHour: 12.3456789 + k };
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
        smokeAreas: Array.from({ length: 6 }, (_, k) => ({ center: must(tiles[k]), radius: 2.5, expiresAtTick: base.tick + 50 + k })),
        supportReadyAtTick: { weakPulse: base.tick + 100, strongPulse: base.tick + 400 },
        lastHitTickByTile: hits,
        ammoKind: 'armorPiercing',
      },
      storyteller: {
        ...base.storyteller,
        raidsLaunched: 3,
        lastRaidEndedTick: Math.max(0, base.tick - 90_000),
        supplySamples: Array.from({ length: 72 }, (_, k) => 10.123456 + k),
      },
    };
    const text = JSON.stringify(serializeWorld(w));
    expect(/^[\x20-\x7e]*$/.test(text)).toBe(true);
    expect(text.length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
    const loaded = deserializeSave(JSON.parse(text), cfg);
    expect(loaded.combat).toEqual(w.combat);
    expect(loaded.storyteller).toEqual(w.storyteller);
    expect(decodeRle(serializeWorld(loaded).world.map.objects, width * base.map.height).filter((o) => o === 'debris')).toHaveLength(20);
  });

  it('WLD-97 structureHp checks (checkSave): bad keys / missing features / bad values → invalidSave; fortification features are HP keys', () => {
    const v1w = jsonRecord<JsonRecord & { map: JsonRecord }>(serializeWorld(P).world);
    const n = P.map.width * P.map.height;
    const building = P.map.structures.building;
    const wall = building.indexOf('wall');
    const door = building.indexOf('door');
    const rampart = building.indexOf('rampartWood');
    const gate = building.indexOf('gateWood');
    const anchors = Object.values(P.map.buildingsById).map((b) => b.anchorTile);
    const anchor = must(anchors[0]);
    // A tile covered by a building that is not its anchor (MAP-70: a building's HP lives on its anchor only).
    const nonAnchor = P.map.buildingIdByTile.findIndex((id, t) => id >= 0 && must(P.map.buildingsById[id]).anchorTile !== t);
    // A floor tile with no HP feature (no building-layer structure, no building over it).
    const floorOnly = P.map.structures.floor.findIndex((k, t) => k !== null && building[t] === null && P.map.buildingIdByTile[t] === -1);
    expect([wall, door, rampart, gate, nonAnchor, floorOnly].every((t) => t >= 0)).toBe(true);
    expect(building[0] === null && !anchors.includes(0) && P.map.buildingIdByTile[0] === -1).toBe(true);
    const maxWall = must(cfg.build.structures.wall.maxHp);
    const withHp = (structureHp: unknown): JsonRecord => ({ ...v1w, map: { ...v1w.map, structureHp } });

    const good: readonly Record<string, number>[] = [
      {},
      { [String(wall)]: 1 },
      { [String(wall)]: maxWall - 0.5, [String(door)]: 12.25, [String(anchor)]: 3, [String(rampart)]: 7.5, [String(gate)]: 1 },
    ];
    for (const hp of good) {
      expect(json(checkSave(current(withHp(hp))).world.map.structureHp)).toEqual(hp);
    }
    const bad: readonly [string, unknown][] = [
      ['structureHp not an object (array)', []],
      ['structureHp null', null],
      ['structureHp a number', 3],
      ['key not an integer', { '1.5': 10 }],
      ['key with a leading zero', { [`0${wall}`]: 10 }],
      ['key negative', { '-1': 10 }],
      ['key not a number', { abc: 10 }],
      ['key empty', { '': 10 }],
      ['key with a space', { [` ${wall}`]: 10 }],
      ['key in exponent form', { '1e3': 10 }],
      ['key outside the grid', { [String(n)]: 10 }],
      ['no feature on the tile', { '0': 10 }],
      ['a floor tile (floor has no HP)', { [String(floorOnly)]: 10 }],
      ['a building tile that is not its anchor', { [String(nonAnchor)]: 10 }],
      ['value 0', { [String(wall)]: 0 }],
      ['value negative', { [String(wall)]: -3 }],
      ['value null (NaN / Infinity in JSON)', { [String(wall)]: null }],
      ['value a string', { [String(wall)]: '10' }],
      ['value a boolean', { [String(wall)]: true }],
    ];
    for (const [label, hp] of bad) {
      expect(() => checkSave(current(withHp(hp))), label).toThrow('invalidSave');
      expect(() => deserializeSave(current(withHp(hp)), cfg), label).toThrow('invalidSave');
    }
  });

  it('WLD-97 deserializeSave drops entries at or above maxHp (config normalisation); checkSave keeps them', () => {
    const v1w = jsonRecord<JsonRecord & { map: JsonRecord }>(serializeWorld(P).world);
    const building = P.map.structures.building;
    const wall = String(building.indexOf('wall'));
    const door = String(building.indexOf('door'));
    const rampart = String(building.indexOf('rampartWood'));
    const gate = String(building.indexOf('gateWood'));
    const anchor = String(must(Object.values(P.map.buildingsById)[0]).anchorTile);
    const structureHp = {
      [wall]: must(cfg.build.structures.wall.maxHp),
      [door]: must(cfg.build.structures.door.maxHp) + 7,
      [rampart]: must(cfg.build.structures.rampartWood.maxHp),
      [gate]: must(cfg.build.structures.gateWood.maxHp) - 1,
      [anchor]: 5,
    };
    const raw = current({ ...v1w, map: { ...v1w.map, structureHp } });
    expect(json(checkSave(raw).world.map.structureHp)).toEqual(structureHp);
    expect(deserializeSave(raw, cfg).map.structureHp).toEqual({ [gate]: structureHp[gate], [anchor]: 5 });
  });

  it('WLD-83/97 a damaged base (every HP feature, long decimals) and a repairStructure job round-trip within 200KB', () => {
    for (const base of [P, w4Base()]) {
      const features = hpFeatures(base);
      expect(features.length).toBeGreaterThan(0);
      const structureHp = Object.fromEntries(features.map(([key, maxHp], k) => [key, maxHp * 0.123456789 + k * 1e-7]));
      const c1 = must(base.colonistIds[0]);
      const [key] = must(features[0]);
      const w: WorldState = {
        ...base,
        map: { ...base.map, structureHp },
        jobById: { ...base.jobById, [c1]: { kind: 'repairStructure', reservedKey: `structureRepair:${key}`, key, stage: 'travel' } },
      };
      const text = JSON.stringify(serializeWorld(w));
      expect(/^[\x20-\x7e]*$/.test(text)).toBe(true);
      expect(text.length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
      const loaded = deserializeSave(JSON.parse(text), cfg);
      expect(loaded.map.structureHp).toEqual(structureHp);
      expect(loaded.jobById[c1]).toEqual(w.jobById[c1]);
      expect(json(serializeWorld(loaded))).toEqual(json(serializeWorld(w)));
    }
  });
});


describe('WLD-98 PR-AC autoClear designations (v1, MAP-82)', () => {
  const A = idxOf(at(3, 3));
  const B = idxOf(at(4, 3));
  const AUTO: WorldState = {
    ...W0,
    map: {
      ...W0.map,
      designations: {
        [String(A)]: { kind: 'chop', tile: A, workDone: 12, autoClear: true },
        [String(B)]: { kind: 'forage', tile: B, workDone: 0 },
      },
    },
  };

  it('autoClear survives the JSON round trip at v1; a designation without the key stays a player one', () => {
    const raw = saved(AUTO);
    expect(raw.schemaVersion).toBe(1);
    const back = deserializeSave(raw, cfg);
    expect(back.map.designations).toEqual(AUTO.map.designations);
    expect('autoClear' in must(back.map.designations[String(B)])).toBe(false);
    expect(serializeWorld(back)).toEqual(serializeWorld(AUTO));
  });

  it('an autoClear value other than true → invalidSave', () => {
    for (const autoClear of [false, 1, 'true', null, {}]) {
      const raw = saved(AUTO);
      const map = raw.world.map as Json & { designations: Json };
      const designation = { ...(map.designations[String(A)] as Json), autoClear };
      const bad = {
        ...raw,
        world: { ...raw.world, map: { ...map, designations: { ...map.designations, [String(A)]: designation } } },
      };
      expect(() => deserializeSave(bad, cfg), JSON.stringify(autoClear)).toThrow('invalidSave');
    }
  });
});
