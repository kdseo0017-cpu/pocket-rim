/**
 * PR-R Save v12 (docs/spec/world.md WLD-97, WLD-152, WLD-83; map.md MAP-70 · 72 · 73).
 * Oracles: fixtures/testHelpers.ts (v12WorldOracle / withV12Defaults) and the Euclidean roof-support mask below —
 * independent of the implementation.
 */
import { describe, expect, it } from 'vitest';
import { deserializeSave, migrateSave, serializeWorld } from './index';
import type { WorldState } from './types';
import { CURRENT_SCHEMA_VERSION } from './types';
import { cfg, eventsOf, expectReservationInvariant, run, step } from './testHelpers';
import { json, jsonRecord, SAVE_BUDGET_BYTES, v12WorldOracle, w4Base } from './fixtures/testHelpers';
import type { JsonRecord } from './fixtures/testHelpers';
/**
 * A real week-3 raid v11 save (PR-R regression, WLD-97): `JSON.stringify(serializeWorld(w))` written by the code of
 * main at merge commit bfcfa18 (schema v11, before any PR-R code change) for
 * `createRaidPresetWorld(SIM_CONFIG, RAID_PRESET_CONFIG)` (seed 1 canyon, 4 colonists) with setGate {(114, 57), right}
 * and the battle formation mustered at the detector warning, saved mid-raid at tick 37,826: 4 enemies fighting, one
 * smoke charge used, 3 hit records, 95 roof tiles, no structureHp. Keep it byte-for-byte; never regenerate it.
 */
import WEEK3RAID_V11_SAVE from './fixtures/week3raid-v11-save.json';

type RawSave = {
  schemaVersion: number;
  world: JsonRecord & {
    map: JsonRecord & { structures: { building: Record<string, string>; floor: Record<string, string>; roof: Record<string, string> } };
    combat: JsonRecord;
  };
};
const week3raidV11Save = (): RawSave => jsonRecord<RawSave>(WEEK3RAID_V11_SAVE);
const R = cfg.build.roofSupport.rangeTiles;

/** Oracle (MAP-72): 1 where a completed support (wall-type structure, support building, support rock) lies within R. */
function supportMask(w: WorldState): Uint8Array {
  const { map } = w;
  const { width, height } = map;
  const mask = new Uint8Array(width * height);
  for (let t = 0; t < width * height; t++) {
    const s = map.structures.building[t];
    const o = map.objects[t];
    const b = map.buildingIdByTile[t] ?? -1;
    const supports =
      (s !== null && s !== undefined && cfg.build.structures[s].roofSupport === true) ||
      (o !== null && o !== undefined && cfg.map.objects[o].roofSupport === true) ||
      (b >= 0 && cfg.build.buildings[map.buildingsById[b]!.kind].roofSupport === true);
    if (!supports) continue;
    const sx = t % width;
    const sy = (t - sx) / width;
    for (let y = Math.max(0, sy - R); y <= Math.min(height - 1, sy + R); y++) {
      for (let x = Math.max(0, sx - R); x <= Math.min(width - 1, sx + R); x++) {
        if ((x - sx) ** 2 + (y - sy) ** 2 <= R * R) mask[y * width + x] = 1;
      }
    }
  }
  return mask;
}
const roofTiles = (w: WorldState): number[] => w.map.structures.roof.flatMap((k, t) => (k === 'roof' ? [t] : []));

/** Every MAP-70 HP feature key of a world: building-layer structures with a maxHp and completed building anchors. */
function hpFeatures(w: WorldState): [string, number][] {
  const out: [string, number][] = [];
  w.map.structures.building.forEach((k, t) => {
    const maxHp = k === null ? undefined : cfg.build.structures[k].maxHp;
    if (maxHp !== undefined) out.push([String(t), maxHp]);
  });
  for (const b of Object.values(w.map.buildingsById)) out.push([String(b.anchorTile), cfg.build.buildings[b.kind].maxHp]);
  return out;
}

describe('WLD-97 save v12 (PR-R structure HP)', () => {
  it('a real v11 raid save migrates to v12: structureHp {}, the gate key gone, the room flag on — nothing else', () => {
    const raw = week3raidV11Save();
    // The fixture really is a v11 mid-raid canyon save of main bfcfa18 without any v12 key.
    expect(raw.schemaVersion).toBe(11);
    expect([raw.world.map.width, raw.world.map.height, raw.world.map.layout]).toEqual([160, 120, 'mountainEast']);
    expect(raw.world.tick).toBe(37826);
    expect(raw.world.combat.raid).not.toBeNull();
    expect(raw.world.combat.enemies as unknown[]).toHaveLength(4);
    expect(raw.world.combat.gate).toEqual({ tile: 9234, outward: 'right' });
    expect(Object.keys(raw.world.combat.lastHitTickByTile as JsonRecord)).toHaveLength(3);
    expect(Object.keys(raw.world.map.structures.roof)).toHaveLength(95);
    expect('structureHp' in raw.world.map).toBe(false);
    expect((raw.world.map.dirtyFlags as JsonRecord).room).toBe(false);
    expect(JSON.stringify(raw).length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);

    const save = migrateSave(raw);
    expect(raw).toEqual(week3raidV11Save()); // input not mutated
    expect(save.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(CURRENT_SCHEMA_VERSION).toBe(12);
    expect(json(save.world)).toEqual(v12WorldOracle(raw.world));
    expect(save.world.map.structureHp).toEqual({});
    expect('gate' in save.world.combat).toBe(false);
    expect(save.world.map.dirtyFlags.room).toBe(true);
    expect(JSON.stringify(save).length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
  });

  it('WLD-83/97 re-save round-trip and same progress after migration (the raid goes on)', () => {
    const w = deserializeSave(week3raidV11Save(), cfg);
    expect(w.map.structureHp).toEqual({});
    expect(w.combatNav ?? null).toBeNull();
    const resaved = serializeWorld(w);
    expect(resaved.schemaVersion).toBe(12);
    const again = deserializeSave(json(resaved), cfg);
    expect(again).toEqual(w);
    const a = run(w, 300);
    const b = run(again, 300);
    expect(b.world).toEqual(a.world);
    expect(b.events).toEqual(a.events);
    expectReservationInvariant(a.world);
  });

  it('WLD-97 ④ / WLD-152: an out-of-range roof survives the load and is cleaned on the first tick (roofCollapsed, labor)', () => {
    const plain = deserializeSave(week3raidV11Save(), cfg);
    const mask = supportMask(plain);
    const { width } = plain.map;
    // The fixture's own roofs: the oracle says which are out of range (the base was built without the MAP-72 rule).
    const ownUnsupported = roofTiles(plain).filter((t) => mask[t] === 0);
    // A far roof (no support within R) and a near one (next to a wall), both on tiles without a roof yet.
    const far = mask.findIndex((m, t) => m === 0 && plain.map.structures.roof[t] === null && t >= width);
    const firstWall = plain.map.structures.building.indexOf('wall');
    const near = [firstWall - width, firstWall - 1, firstWall + 1, firstWall + width].find(
      (t) => plain.map.structures.roof[t] === null && plain.map.structures.building[t] === null,
    )!;
    expect(far).toBeGreaterThan(0);
    expect(mask[near]).toBe(1);

    const raw = week3raidV11Save();
    raw.world.map.structures.roof[String(far)] = 'roof';
    raw.world.map.structures.roof[String(near)] = 'roof';
    const w = deserializeSave(raw, cfg);
    // a paused load still shows it — the migration only turns the room flag on
    expect(w.map.structures.roof[far]).toBe('roof');
    expect(w.map.dirtyFlags.room).toBe(true);

    const r = step(w);
    const expected = [...ownUnsupported, far].sort((x, y) => x - y);
    expect(eventsOf(r.events, 'roofCollapsed').map((e) => [e.causeKey, e.payload])).toEqual([['labor', { tiles: expected }]]);
    expect(r.world.map.structures.roof[far]).toBeNull();
    expect(r.world.map.structures.roof[near]).toBe('roof');
    for (const t of roofTiles(plain)) expect(r.world.map.structures.roof[t], `roof ${t}`).toBe(expected.includes(t) ? null : 'roof');
    // MAP-73 invariant after a tick: every roof is supported
    const after = supportMask(r.world);
    for (const t of roofTiles(r.world)) expect(after[t], `roof ${t}`).toBe(1);
    // the plain fixture collapses exactly its own out-of-range roofs (none → no event)
    const p = step(plain);
    expect(eventsOf(p.events, 'roofCollapsed').map((e) => e.payload.tiles)).toEqual(ownUnsupported.length > 0 ? [ownUnsupported] : []);
  });

  it('post-chain structureHp checks (migrateSave): bad keys / missing features / bad values → invalidSave', () => {
    const plain = deserializeSave(week3raidV11Save(), cfg);
    const v12 = jsonRecord<JsonRecord & { map: JsonRecord }>(serializeWorld(plain).world);
    const n = plain.map.width * plain.map.height;
    const building = plain.map.structures.building;
    const wall = building.indexOf('wall');
    const door = building.indexOf('door');
    const anchors = Object.values(plain.map.buildingsById).map((b) => b.anchorTile);
    const anchor = anchors[0]!;
    // A tile covered by a building that is not its anchor (MAP-70: a building's HP lives on its anchor only).
    const nonAnchor = plain.map.buildingIdByTile.findIndex((id, t) => id >= 0 && plain.map.buildingsById[id]!.anchorTile !== t);
    // A floor tile with no HP feature (no building-layer structure, no building over it).
    const floorOnly = plain.map.structures.floor.findIndex((k, t) => k !== null && building[t] === null && plain.map.buildingIdByTile[t] === -1);
    expect([wall, door, nonAnchor, floorOnly].every((t) => t >= 0)).toBe(true);
    expect(building[0] === null && !anchors.includes(0) && plain.map.buildingIdByTile[0] === -1).toBe(true);
    const maxWall = cfg.build.structures.wall.maxHp!;
    const withHp = (structureHp: unknown): JsonRecord => ({ ...v12, map: { ...v12.map, structureHp } });

    const good: readonly Record<string, number>[] = [
      {},
      { [String(wall)]: 1 },
      { [String(wall)]: maxWall - 0.5, [String(door)]: 12.25, [String(anchor)]: 3 },
    ];
    for (const hp of good) {
      const save = migrateSave({ schemaVersion: CURRENT_SCHEMA_VERSION, world: withHp(hp) });
      expect(json(save.world.map.structureHp)).toEqual(hp);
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
      expect(() => migrateSave({ schemaVersion: CURRENT_SCHEMA_VERSION, world: withHp(hp) }), label).toThrow('invalidSave');
      expect(() => deserializeSave({ schemaVersion: CURRENT_SCHEMA_VERSION, world: withHp(hp) }, cfg), label).toThrow('invalidSave');
    }
    // A v11 save carrying a present bad structureHp keeps it through the fill (WLD-84) and is rejected after the chain.
    const raw = week3raidV11Save();
    expect(() => migrateSave({ ...raw, world: { ...raw.world, map: { ...raw.world.map, structureHp: { abc: 5 } } } })).toThrow('invalidSave');
  });

  it('deserializeSave drops entries at or above maxHp (config normalisation); migrateSave keeps them', () => {
    const plain = deserializeSave(week3raidV11Save(), cfg);
    const v12 = jsonRecord<JsonRecord & { map: JsonRecord }>(serializeWorld(plain).world);
    const building = plain.map.structures.building;
    const wall = String(building.indexOf('wall'));
    const door = String(building.indexOf('door'));
    const anchor = String(Object.values(plain.map.buildingsById)[0]!.anchorTile);
    const structureHp = { [wall]: cfg.build.structures.wall.maxHp!, [door]: cfg.build.structures.door.maxHp! + 7, [anchor]: 5 };
    const raw = { schemaVersion: CURRENT_SCHEMA_VERSION, world: { ...v12, map: { ...v12.map, structureHp } } };
    expect(json(migrateSave(raw).world.map.structureHp)).toEqual(structureHp);
    expect(deserializeSave(raw, cfg).map.structureHp).toEqual({ [anchor]: 5 });
  });

  it('WLD-83 a damaged base (every HP feature, long decimals) and a repairStructure job round-trip within 200KB', () => {
    for (const base of [deserializeSave(week3raidV11Save(), cfg), w4Base()]) {
      const features = hpFeatures(base);
      expect(features.length).toBeGreaterThan(0);
      const structureHp = Object.fromEntries(features.map(([key, maxHp], k) => [key, maxHp * 0.123456789 + k * 1e-7]));
      const c1 = base.colonistIds[0]!;
      const [key] = features[0]!;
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

  it('WLD-80/97 the derived regionGraph / combatNav are never saved', () => {
    const w = deserializeSave(week3raidV11Save(), cfg);
    const saved = jsonRecord<JsonRecord>(serializeWorld(w).world);
    expect('nav' in saved).toBe(false);
    expect('combatNav' in saved).toBe(false);
    expect('regionGraph' in (saved.map as JsonRecord)).toBe(false);
  });
});
