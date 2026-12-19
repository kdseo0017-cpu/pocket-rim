/**
 * PR-R structure health (docs/spec/map.md MAP-20 / 50 / 56 / 70 / 71 / 74): the registry values, the sparse damaged-HP
 * record, damage and destruction into debris, repair, demolition and the per-faction tile traversal.
 * Numbers are derived from the configs; the [T] values are pinned only in the 'config spec' block below.
 */
import { describe, expect, it } from 'vitest';
import {
  completeBlueprint,
  completeHarvest,
  damageStructureAt,
  designate,
  getStructureHealthAt,
  getTileTraversal,
  placeBlueprints,
  repairStructureAt,
} from './index';
import { ALL_DIRTY, bcfg, blankRows, CLEAN, deepFreeze, makeMap, mcfg, withBuilding, withStructures } from './testHelpers';
import { BUILDING_KIND_IDS, STRUCTURE_KINDS } from './types';
import type { MapState, StructureKind } from './types';

// ---------------------------------------------------------------------------
// Fixtures (state construction only)
// ---------------------------------------------------------------------------

const W = 12;
const ix = (x: number, y: number): number => y * W + x;
/** 12x8 open soil map; rock hill (8,6), steel vein (9,6), bedrock (10,6), tree (11,6). */
const ROWS = [...blankRows(W, 6), '........RVXT', '............'];
const BASE = makeMap(ROWS);
const maxHpOf = (kind: StructureKind): number => bcfg.structures[kind].maxHp ?? Number.NaN;
const withHp = (map: MapState, hp: Record<string, number>): MapState => deepFreeze({ ...map, structureHp: hp });

/** Wall (2,2), door (3,2), barricade (5,2), wooden rampart (6,2), wooden gate (7,2), floor + roof + wire on (2,2). */
const STRUCT = withStructures(BASE, [
  ['wall', 2, 2],
  ['door', 3, 2],
  ['barricade', 5, 2],
  ['rampartWood', 6, 2],
  ['gateWood', 7, 2],
  ['floor', 2, 2],
  ['roof', 2, 2],
  ['wire', 2, 2],
]);
/** + a battery (1x2, impassable) anchored at (1,4) and a bed (1x2, walkable) anchored at (4,4). */
const WITH_BATTERY = withBuilding(STRUCT, 'battery', 1, 4);
const BATTERY_ID = WITH_BATTERY.nextBuildingSeq - 1;
const FULL = withBuilding(WITH_BATTERY, 'bed', 4, 4);
const BED_ID = FULL.nextBuildingSeq - 1;
const batteryTiles = (m: MapState): number[] => Array.from(m.buildingIdByTile).flatMap((id, i) => (id === BATTERY_ID ? [i] : []));

// ---------------------------------------------------------------------------

describe('PR-R config spec — structure HP registry (MAP-20 / 50 / 56 / 70 / 72, WLD-151)', () => {
  it('every building-layer structure (fields excepted, R3 MAP-110) and every building has an integer maxHp ≥ 1; floor / roof / wire / fields have none', () => {
    for (const kind of STRUCTURE_KINDS) {
      const spec = bcfg.structures[kind];
      if (spec.fieldSite === true) {
        expect('maxHp' in spec, kind).toBe(false);
        continue;
      }
      if (spec.layer === 'building') {
        expect(Number.isInteger(spec.maxHp), kind).toBe(true);
        expect(spec.maxHp ?? 0, kind).toBeGreaterThanOrEqual(1);
      } else {
        expect('maxHp' in spec, kind).toBe(false);
        expect(spec.enemyPassable, kind).toBeUndefined();
      }
    }
    for (const kind of BUILDING_KIND_IDS) {
      expect(Number.isInteger(bcfg.buildings[kind].maxHp), kind).toBe(true);
      expect(bcfg.buildings[kind].maxHp, kind).toBeGreaterThanOrEqual(1);
    }
  });

  it('enemyPassable: only the door and the ramparts / gates are set (false, while colonists pass); never true on an impassable feature (CMB-05, PR-S S2 MAP-74 / 75)', () => {
    const structuresWith = STRUCTURE_KINDS.filter((k) => bcfg.structures[k].enemyPassable !== undefined);
    expect(structuresWith).toEqual(['door', 'rampartWood', 'rampartStone', 'rampartSteel', 'gateWood', 'gateStone', 'gateSteel']);
    for (const kind of structuresWith) {
      expect(bcfg.structures[kind].passable, kind).toBe(true);
      expect(bcfg.structures[kind].enemyPassable, kind).toBe(false);
    }
    expect(bcfg.structures.door.passable).toBe(true);
    expect(bcfg.structures.door.enemyPassable).toBe(false);
    for (const kind of BUILDING_KIND_IDS) {
      const spec = bcfg.buildings[kind];
      if (!spec.passable) expect(spec.enemyPassable ?? false, kind).toBe(false);
    }
  });

  it('roof supports: wall · door · ramparts · gates · rockHill · steelVein · bedrock — nothing else', () => {
    expect(STRUCTURE_KINDS.filter((k) => bcfg.structures[k].roofSupport === true)).toEqual(['wall', 'door', 'rampartWood', 'rampartStone', 'rampartSteel', 'gateWood', 'gateStone', 'gateSteel']);
    expect(BUILDING_KIND_IDS.filter((k) => bcfg.buildings[k].roofSupport === true)).toEqual([]);
    const objects = Object.entries(mcfg.objects)
      .filter(([, o]) => (o as { roofSupport?: boolean }).roofSupport === true)
      .map(([id]) => id)
      .sort();
    expect(objects).toEqual(['bedrock', 'rockHill', 'steelVein']);
    for (const [id, o] of Object.entries(mcfg.objects)) {
      if ((o as { roofSupport?: boolean }).roofSupport === true) expect(o.passable, id).toBe(false);
    }
  });

  it('[T] initial values (PR-R 1A table — OQ-336 added decision A-5, no director confirmation needed)', () => {
    expect(bcfg.structures.wall.maxHp).toBe(300);
    expect(bcfg.structures.door.maxHp).toBe(180);
    expect(STRUCTURE_KINDS).not.toContain('sandbag'); // overhaul R0 MAP-92: sandbag removed
    expect(bcfg.structures.barricade.maxHp).toBe(600);
    expect(STRUCTURE_KINDS).not.toContain('firingPlatform'); // PR-S S2 MAP-56: firing platform removed
    // 개편 R7 MAP-127 [T 400]: the relay is the one sturdier building (a siege target worth defending).
    for (const kind of BUILDING_KIND_IDS) expect(bcfg.buildings[kind].maxHp, kind).toBe(kind === 'oldWorldRelay' ? 400 : 150);
    expect(bcfg.roofSupport.rangeTiles).toBe(6);
    expect(bcfg.structureRepair.speedRatio).toBe(2);
  });
});

describe('MAP-70 getStructureHealthAt — the HP feature of a tile', () => {
  it('a building-layer structure: key = its tile, full HP when there is no entry, the entry otherwise', () => {
    for (const [kind, x] of [['wall', 2], ['door', 3], ['barricade', 5], ['rampartWood', 6], ['gateWood', 7]] as const) {
      expect(getStructureHealthAt(STRUCT, ix(x, 2), bcfg), kind).toEqual({ key: String(ix(x, 2)), hp: maxHpOf(kind), maxHp: maxHpOf(kind) });
    }
    const damaged = withHp(STRUCT, { [String(ix(2, 2))]: 12.5 });
    expect(getStructureHealthAt(damaged, ix(2, 2), bcfg)).toEqual({ key: String(ix(2, 2)), hp: 12.5, maxHp: maxHpOf('wall') });
  });

  it('a building: every footprint tile answers with the anchor key and the whole-building maxHp (one pool)', () => {
    const tiles = batteryTiles(FULL);
    expect(tiles.length).toBe(bcfg.buildings.battery.size.w * bcfg.buildings.battery.size.h);
    const anchor = FULL.buildingsById[BATTERY_ID]?.anchorTile ?? -1;
    const damaged = withHp(FULL, { [String(anchor)]: 40 });
    for (const t of tiles) {
      expect(getStructureHealthAt(FULL, t, bcfg)).toEqual({ key: String(anchor), hp: bcfg.buildings.battery.maxHp, maxHp: bcfg.buildings.battery.maxHp });
      expect(getStructureHealthAt(damaged, t, bcfg)?.hp).toBe(40);
    }
  });

  it('no HP feature → null: empty soil, floor / roof / wire only, natural objects, blueprints, out of range', () => {
    const floorOnly = withStructures(BASE, [['floor', 1, 1], ['roof', 1, 1], ['wire', 1, 1]]);
    expect(getStructureHealthAt(floorOnly, ix(1, 1), bcfg)).toBeNull();
    expect(getStructureHealthAt(BASE, ix(0, 0), bcfg)).toBeNull();
    for (const x of [8, 9, 10, 11]) expect(getStructureHealthAt(BASE, ix(x, 6), bcfg)).toBeNull();
    const bp = placeBlueprints(BASE, 'wall', [{ x: 1, y: 1 }], mcfg, bcfg).map;
    expect(getStructureHealthAt(bp, ix(1, 1), bcfg)).toBeNull();
    expect(getStructureHealthAt(BASE, -1, bcfg)).toBeNull();
    expect(getStructureHealthAt(BASE, W * 8, bcfg)).toBeNull();
  });
});

describe('MAP-71 damageStructureAt — damage, sparse record, destruction into debris', () => {
  it('a survived hit: structureHp[key] = hp − amount, applied = amount, no dirty flag, input untouched, layers shared', () => {
    const hit = damageStructureAt(STRUCT, ix(2, 2), 40, mcfg, bcfg);
    expect(hit.applied).toBe(40);
    expect(hit.destroyed).toBeNull();
    expect(hit.map.structureHp).toEqual({ [String(ix(2, 2))]: maxHpOf('wall') - 40 });
    expect(hit.map.dirtyFlags).toEqual(CLEAN);
    expect(hit.map.structures).toBe(STRUCT.structures);
    expect(hit.map.objects).toBe(STRUCT.objects);
    expect(STRUCT.structureHp).toEqual({});
    // A second hit continues from the recorded HP (fractions allowed).
    const again = damageStructureAt(hit.map, ix(2, 2), 0.5, mcfg, bcfg);
    expect(again.map.structureHp).toEqual({ [String(ix(2, 2))]: maxHpOf('wall') - 40.5 });
    expect(again.applied).toBe(0.5);
  });

  it('nothing to hit or a bad amount → the same map object, applied 0, destroyed null', () => {
    for (const amount of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const r = damageStructureAt(STRUCT, ix(2, 2), amount, mcfg, bcfg);
      expect(r, String(amount)).toEqual({ map: STRUCT, applied: 0, destroyed: null, cancelledBlueprints: [] });
      expect(r.map).toBe(STRUCT);
    }
    for (const tile of [ix(0, 0), ix(8, 6), ix(10, 6), -1, W * 8]) {
      const r = damageStructureAt(STRUCT, tile, 10, mcfg, bcfg);
      expect(r.map, String(tile)).toBe(STRUCT);
      expect([r.applied, r.destroyed]).toEqual([0, null]);
    }
    // Floor / roof / wire alone have no HP.
    const floorOnly = withStructures(BASE, [['floor', 1, 1], ['roof', 1, 1], ['wire', 1, 1]]);
    expect(damageStructureAt(floorOnly, ix(1, 1), 10, mcfg, bcfg).map).toBe(floorOnly);
  });

  it('a destroying hit on a wall: applied = remaining HP; debris; designation + HP entry gone; floor / roof / wire and other blueprints stay; nav + room + power', () => {
    const wall = ix(2, 2);
    const designated = designate(STRUCT, 'demolish', [{ x: 2, y: 2 }], mcfg).map;
    expect(designated.designations[String(wall)]).toBeDefined();
    const start = withHp(designated, { [String(wall)]: 7 });
    const r = damageStructureAt(start, wall, 50, mcfg, bcfg);
    expect(r.applied).toBe(7);
    expect(r.destroyed).toEqual({ key: String(wall), kind: 'wall', tiles: [wall] });
    expect(r.map.structures.building[wall]).toBeNull();
    expect(r.map.objects[wall]).toBe('debris');
    expect(r.map.designations[String(wall)]).toBeUndefined();
    expect(r.map.structureHp).toEqual({});
    expect([r.map.structures.floor[wall], r.map.structures.roof[wall], r.map.structures.wire[wall]]).toEqual(['floor', 'roof', 'wire']);
    expect(r.map.dirtyFlags).toEqual(ALL_DIRTY);
    // Neighbouring features untouched.
    expect(r.map.structures.building[ix(3, 2)]).toBe('door');
    expect(start.objects[wall]).toBeNull();
  });

  it('a full-HP wall hit by exactly maxHp is destroyed (≤ 0); a blueprint of another layer on the tile survives', () => {
    const wall = ix(2, 2);
    const noRoof = withStructures(BASE, [['wall', 2, 2]]);
    const withRoofBp = placeBlueprints(noRoof, 'roof', [{ x: 2, y: 2 }], mcfg, bcfg).map;
    const roofKey = Object.keys(withRoofBp.blueprints);
    expect(roofKey.length).toBe(1);
    const r = damageStructureAt(withRoofBp, wall, maxHpOf('wall'), mcfg, bcfg);
    expect(r.applied).toBe(maxHpOf('wall'));
    expect(r.destroyed?.kind).toBe('wall');
    expect(Object.keys(r.map.blueprints)).toEqual(roofKey);
  });

  it('a door and a barricade are destroyed the same way (kind = the structure kind)', () => {
    for (const [kind, x] of [['door', 3], ['barricade', 5]] as const) {
      const r = damageStructureAt(STRUCT, ix(x, 2), maxHpOf(kind) + 1, mcfg, bcfg);
      expect(r.destroyed, kind).toEqual({ key: String(ix(x, 2)), kind, tiles: [ix(x, 2)] });
      expect(r.map.objects[ix(x, 2)], kind).toBe('debris');
      expect(r.applied, kind).toBe(maxHpOf(kind));
    }
  });

  it('a building: a hit on any footprint tile uses the anchor pool; destruction turns the WHOLE footprint into debris (row-major) and removes the building', () => {
    const tiles = batteryTiles(FULL);
    const anchor = FULL.buildingsById[BATTERY_ID]?.anchorTile ?? -1;
    const last = tiles[tiles.length - 1] as number;
    const hit = damageStructureAt(FULL, last, 10, mcfg, bcfg);
    expect(hit.map.structureHp).toEqual({ [String(anchor)]: bcfg.buildings.battery.maxHp - 10 });
    const designated = designate(hit.map, 'demolish', [{ x: 1, y: 4 }], mcfg).map;
    const r = damageStructureAt(designated, tiles[0] as number, 1e6, mcfg, bcfg);
    expect(r.applied).toBe(bcfg.buildings.battery.maxHp - 10);
    expect(r.destroyed).toEqual({ key: String(anchor), kind: 'battery', tiles: [...tiles].sort((a, b) => a - b) });
    expect(r.map.buildingsById[BATTERY_ID]).toBeUndefined();
    for (const t of tiles) {
      expect(r.map.buildingIdByTile[t], String(t)).toBe(-1);
      expect(r.map.objects[t], String(t)).toBe('debris');
    }
    expect(r.map.designations[String(anchor)]).toBeUndefined();
    expect(r.map.structureHp).toEqual({});
    expect(r.map.dirtyFlags).toEqual(ALL_DIRTY);
    // The other building is untouched.
    expect(r.map.buildingsById[BED_ID]).toEqual(FULL.buildingsById[BED_ID]);
  });
});

describe('MAP-70 lifecycle — completion, demolition and repair', () => {
  it('completing a blueprint never adds an entry (a new feature starts at full HP)', () => {
    const placed = placeBlueprints(BASE, 'wall', [{ x: 1, y: 1 }], mcfg, bcfg);
    const done = completeBlueprint(placed.map, placed.placed[0] ?? '', bcfg);
    expect(done.structures.building[ix(1, 1)]).toBe('wall');
    expect(done.structureHp).toEqual({});
  });

  it('a finished demolition of a damaged structure / building deletes its entry (refund never scaled by HP)', () => {
    const wall = ix(2, 2);
    const damagedWall = withHp(designate(STRUCT, 'demolish', [{ x: 2, y: 2 }], mcfg).map, { [String(wall)]: 3 });
    const fullWall = designate(STRUCT, 'demolish', [{ x: 2, y: 2 }], mcfg).map;
    const a = completeHarvest(damagedWall, wall, mcfg, bcfg);
    const b = completeHarvest(fullWall, wall, mcfg, bcfg);
    expect(a.map.structureHp).toEqual({});
    expect(a.yields).toEqual(b.yields);
    const anchor = FULL.buildingsById[BATTERY_ID]?.anchorTile ?? -1;
    const damagedBattery = withHp(designate(FULL, 'demolish', [{ x: 1, y: 4 }], mcfg).map, { [String(anchor)]: 9 });
    expect(completeHarvest(damagedBattery, anchor, mcfg, bcfg).map.structureHp).toEqual({});
  });

  it('repairStructureAt: hp + amount; reaching maxHp deletes the entry; no dirty flag; nothing to do → the same map object', () => {
    const key = String(ix(2, 2));
    const damaged = withHp(STRUCT, { [key]: 100 });
    const part = repairStructureAt(damaged, key, 50.5, bcfg);
    expect(part.structureHp).toEqual({ [key]: 150.5 });
    expect(part.dirtyFlags).toEqual(CLEAN);
    expect(damaged.structureHp).toEqual({ [key]: 100 });
    expect(repairStructureAt(damaged, key, maxHpOf('wall') - 100, bcfg).structureHp).toEqual({});
    expect(repairStructureAt(damaged, key, 1e6, bcfg).structureHp).toEqual({});
    // Undamaged, unknown key, no feature, amount ≤ 0 → the same object.
    expect(repairStructureAt(STRUCT, key, 10, bcfg)).toBe(STRUCT);
    expect(repairStructureAt(damaged, String(ix(0, 0)), 10, bcfg)).toBe(damaged);
    expect(repairStructureAt(damaged, 'x', 10, bcfg)).toBe(damaged);
    expect(repairStructureAt(damaged, key, 0, bcfg)).toBe(damaged);
    expect(repairStructureAt(damaged, key, -3, bcfg)).toBe(damaged);
    // A building is repaired through its anchor key.
    const anchor = String(FULL.buildingsById[BATTERY_ID]?.anchorTile ?? -1);
    const hurt = withHp(FULL, { [anchor]: 10 });
    expect(repairStructureAt(hurt, anchor, 5, bcfg).structureHp).toEqual({ [anchor]: 15 });
  });
});

describe('MAP-74 getTileTraversal — per-faction tile classes', () => {
  const at = (x: number, y: number): number => ix(x, y);

  it('colonist: MAP-30 passable → open, else blocked (colonists never break their own features)', () => {
    const t = (i: number): string => getTileTraversal(FULL, i, 'colonist', mcfg, bcfg);
    expect([t(at(0, 0)), t(at(3, 2)), t(at(4, 2)), t(at(6, 2)), t(at(7, 2))]).toEqual(['open', 'open', 'open', 'open', 'open']);
    expect([t(at(2, 2)), t(at(5, 2)), t(at(8, 6)), t(at(10, 6))]).toEqual(['blocked', 'blocked', 'blocked', 'blocked']);
    for (const tile of batteryTiles(FULL)) expect(t(tile)).toBe('blocked');
  });

  it('enemy: wall / barricade / impassable building / DOOR / rampart / gate = breakable; empty (4,2) / bed = open; rock = blocked', () => {
    const t = (i: number): string => getTileTraversal(FULL, i, 'enemy', mcfg, bcfg);
    expect(t(at(0, 0))).toBe('open');
    expect(t(at(2, 2))).toBe('breakable');
    expect(t(at(3, 2))).toBe('breakable');
    expect(t(at(5, 2))).toBe('breakable');
    expect(t(at(4, 2))).toBe('open');
    // PR-S S2 MAP-74/75: rampart and gate = colonist open, enemy breakable (firing platform removed).
    expect(t(at(6, 2))).toBe('breakable');
    expect(t(at(7, 2))).toBe('breakable');
    for (const tile of batteryTiles(FULL)) expect(t(tile)).toBe('breakable');
    const bedTiles = Array.from(FULL.buildingIdByTile).flatMap((id, i) => (id === BED_ID ? [i] : []));
    for (const tile of bedTiles) expect(t(tile)).toBe('open');
    for (const x of [8, 9, 10]) expect(t(at(x, 6))).toBe('blocked');
    // A walkable natural object (tree) is open; debris left by a destruction is open.
    expect(t(at(11, 6))).toBe('open');
    const broken = damageStructureAt(FULL, at(2, 2), 1e6, mcfg, bcfg).map;
    expect(getTileTraversal(broken, at(2, 2), 'enemy', mcfg, bcfg)).toBe('open');
  });

  it('out of range → blocked for both factions; a damaged feature keeps its class', () => {
    for (const faction of ['colonist', 'enemy'] as const) {
      expect(getTileTraversal(FULL, -1, faction, mcfg, bcfg)).toBe('blocked');
      expect(getTileTraversal(FULL, W * 8, faction, mcfg, bcfg)).toBe('blocked');
    }
    const damaged = withHp(FULL, { [String(at(3, 2))]: 1 });
    expect(getTileTraversal(damaged, at(3, 2), 'enemy', mcfg, bcfg)).toBe('breakable');
    expect(getTileTraversal(damaged, at(3, 2), 'colonist', mcfg, bcfg)).toBe('open');
  });
});
