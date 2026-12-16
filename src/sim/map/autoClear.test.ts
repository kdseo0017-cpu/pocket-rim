/**
 * PR-AC MAP-82 (docs/spec/map.md §4-11, director 2026-12-15 message AA): a blueprint over a `clearForBuild` object
 * (tree / berry bush) is accepted and the object's own harvest designation is issued with `autoClear: true`; an
 * autoClear forage removes the bush; cancel / undo withdraw only autoClear designations on tiles no remaining
 * blueprint covers; `isBlueprintAwaitingClear` tells the world to hold construction until the plant is gone.
 */
import { describe, expect, it } from 'vitest';
import {
  addDesignationWork,
  blueprintKey,
  cancelBlueprints,
  cancelDesignations,
  collapseUnsupportedRoofs,
  completeHarvest,
  designate,
  isBlueprintAwaitingClear,
  isTileUnderBlueprint,
  placeBlueprints,
  placeBuildingBlueprint,
  undoLastPlacement,
} from './index';
import { MAP_OBJECT_IDS, STRUCTURE_KINDS } from './types';
import type { Designation, DesignationKind, MapObjectId, TileIndex, TilePos } from './types';
import { ALL_DIRTY, bcfg, deepFreeze, makeMap, mcfg, withStructures } from './testHelpers';

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('setup: missing value');
  return value;
}

/** The object's own harvest designation kind (MAP-82 ②: tree -> chop, bush -> forage — read from the config). */
const harvestKind = (id: MapObjectId): DesignationKind => must(mcfg.objects[id].harvest).designation;
const CHOP = harvestKind('tree');
const FORAGE = harvestKind('berryBush');

// 12x8. Trees: 2x2 block (1,1)-(2,2) and (8,1). Bushes: (5,1), (5,2). Row 4: rock hill (1,4), steel vein (3,4),
// ruin (5,4), bedrock (7,4), hatch (9,4). 2x2 orbital beam node at (0,6). Debris at (11,0) (set below).
//                0123456789AB
const ROWS = [
  '............', // 0
  '.TT..B..T...', // 1
  '.TT..B......', // 2
  '............', // 3
  '.R.V.U.X.H..', // 4
  '............', // 5
  'OO..........', // 6
  'OO..........', // 7
];
const W = 12;
const ix = (x: number, y: number): TileIndex => y * W + x;
const p = (x: number, y: number): TilePos => ({ x, y });
const PLANTS = (() => {
  const m = makeMap(ROWS);
  return deepFreeze({ ...m, objects: m.objects.map((o, i) => (i === ix(11, 0) ? ('debris' as const) : o)) });
})();

const auto = (kind: DesignationKind, tile: TileIndex): Designation => ({ kind, tile, workDone: 0, autoClear: true });
const wallKey = (x: number, y: number): string => blueprintKey('building', ix(x, y));
const TREE_BLOCK = [ix(1, 1), ix(2, 1), ix(1, 2), ix(2, 2)];

describe('MAP-82 config (clearForBuild)', () => {
  it('MAP-82 [director 2026-12-15] + MAP-112 [R3 Q9-4] clearForBuild = tree, berryBush and debris only', () => {
    expect(MAP_OBJECT_IDS.filter((id) => mcfg.objects[id].clearForBuild === true)).toEqual(['tree', 'berryBush', 'debris']);
  });

  it('MAP-82 every clearForBuild object is passable and has a harvest; trees chop, bushes forage', () => {
    for (const id of MAP_OBJECT_IDS) {
      if (mcfg.objects[id].clearForBuild !== true) continue;
      expect(mcfg.objects[id].passable, id).toBe(true);
      expect(mcfg.objects[id].harvest, id).not.toBeNull();
    }
    expect(CHOP).toBe('chop');
    expect(FORAGE).toBe('forage');
  });
});

describe('MAP-21 / MAP-82 structure blueprints over plants', () => {
  it('MAP-82 a wall over a tree and a bush is placed; each plant tile gets its own autoClear harvest designation', () => {
    const r = placeBlueprints(PLANTS, 'wall', [p(8, 1), p(3, 1), p(5, 1)], mcfg, bcfg);
    expect(r.placed).toEqual([wallKey(8, 1), wallKey(3, 1), wallKey(5, 1)]);
    expect(r.rejected).toEqual([]);
    expect(r.map.designations).toEqual({
      [String(ix(8, 1))]: auto(CHOP, ix(8, 1)),
      [String(ix(5, 1))]: auto(FORAGE, ix(5, 1)),
    });
    expect(r.map.lastPlacement).toEqual(r.placed);
    // The plants stay until the harvest; designations raise no flag (MAP-28 / 29).
    expect(r.map.objects).toBe(PLANTS.objects);
    expect(r.map.dirtyFlags).toBe(PLANTS.dirtyFlags);
  });

  it('MAP-82 every first-tier structure kind is accepted over a tree (wall, door, floor, wire, barricade, rampart, gate)', () => {
    // Overhaul R3 MAP-111: fields have no blueprint and refuse any object (their own test in world/foodLogistics).
    const kinds = STRUCTURE_KINDS.filter(
      (k) => bcfg.structures[k].upgradeOf === undefined && k !== 'roof' && bcfg.structures[k].fieldSite !== true,
    );
    expect(kinds.length).toBeGreaterThan(0);
    for (const kind of kinds) {
      const r = placeBlueprints(PLANTS, kind, [p(8, 1)], mcfg, bcfg);
      expect(r.rejected, kind).toEqual([]);
      expect(r.placed, kind).toEqual([blueprintKey(bcfg.structures[kind].layer, ix(8, 1))]);
      expect(r.map.designations, kind).toEqual({ [String(ix(8, 1))]: auto(CHOP, ix(8, 1)) });
    }
  });

  it('MAP-21 / 82 an upgrade tier over a tree is still notUpgradable — no designation', () => {
    const upgrades = STRUCTURE_KINDS.filter((k) => bcfg.structures[k].upgradeOf !== undefined);
    expect(upgrades.length).toBeGreaterThan(0);
    for (const kind of upgrades) {
      const r = placeBlueprints(PLANTS, kind, [p(8, 1)], mcfg, bcfg);
      expect(r.rejected, kind).toEqual([{ tile: p(8, 1), reason: 'notUpgradable' }]);
      expect(r.map, kind).toBe(PLANTS);
    }
  });

  it('MAP-73 / 82 a roof over a supported tree is placed with a designation; over an unsupported tree it is roofUnsupported with none', () => {
    // 20x3: trees at (1,1) and (19,2); a completed wall at (0,0) supports only the near one (rangeTiles < distance).
    const RW = 20;
    const roofMap = withStructures(makeMap(['....................', '.T..................', '...................T']), [
      ['wall', 0, 0],
    ]);
    expect(Math.hypot(19, 2)).toBeGreaterThan(bcfg.roofSupport.rangeTiles);
    expect(Math.hypot(1, 1)).toBeLessThanOrEqual(bcfg.roofSupport.rangeTiles);
    const r = placeBlueprints(roofMap, 'roof', [p(1, 1), p(19, 2)], mcfg, bcfg);
    expect(r.placed).toEqual([blueprintKey('roof', RW + 1)]);
    expect(r.rejected).toEqual([{ tile: p(19, 2), reason: 'roofUnsupported' }]);
    expect(r.map.designations).toEqual({ [String(RW + 1)]: auto(CHOP, RW + 1) });
  });

  it('MAP-21 / 82 rock hill, steel vein, ruin, bedrock, hatch and beam node stay naturalObject — no designation', () => {
    const tiles = [p(1, 4), p(3, 4), p(5, 4), p(7, 4), p(9, 4), p(0, 6), p(1, 7)];
    const r = placeBlueprints(PLANTS, 'wall', tiles, mcfg, bcfg);
    expect(r.placed).toEqual([]);
    expect(r.rejected).toEqual(tiles.map((tile) => ({ tile, reason: 'naturalObject' })));
    expect(r.map).toBe(PLANTS);
  });

  it('MAP-29 / 82 a placement touching no plant keeps the designations reference', () => {
    const withChop = designate(PLANTS, 'chop', [p(8, 1)], mcfg).map;
    const r = placeBlueprints(withChop, 'wall', [p(3, 3), p(4, 3)], mcfg, bcfg);
    expect(r.placed).toHaveLength(2);
    expect(r.map.designations).toBe(withChop.designations);
  });

  it('MAP-82 ② a player chop on the tree is kept as is (no autoClear, progress kept, same designations reference)', () => {
    let m = designate(PLANTS, 'chop', [p(8, 1)], mcfg).map;
    m = addDesignationWork(m, ix(8, 1), 40);
    const r = placeBlueprints(m, 'wall', [p(8, 1)], mcfg, bcfg);
    expect(r.placed).toEqual([wallKey(8, 1)]);
    expect(r.map.designations[String(ix(8, 1))]).toEqual({ kind: 'chop', tile: ix(8, 1), workDone: 40 });
    expect(r.map.designations).toBe(m.designations);
  });

  it('MAP-82 ② a player forage on the bush gains autoClear (kind and workDone kept)', () => {
    let m = designate(PLANTS, 'forage', [p(5, 1)], mcfg).map;
    m = addDesignationWork(m, ix(5, 1), 30);
    const r = placeBlueprints(m, 'floor', [p(5, 1)], mcfg, bcfg);
    expect(r.map.designations[String(ix(5, 1))]).toEqual({ kind: 'forage', tile: ix(5, 1), workDone: 30, autoClear: true });
    expect(m.designations[String(ix(5, 1))]).toEqual({ kind: 'forage', tile: ix(5, 1), workDone: 30 }); // input untouched
  });

  it('MAP-82 ② an existing autoClear designation (another layer) is kept with its progress; nothing changes -> same reference', () => {
    const floor = placeBlueprints(PLANTS, 'floor', [p(8, 1)], mcfg, bcfg).map;
    const progressed = addDesignationWork(floor, ix(8, 1), 10);
    const wall = placeBlueprints(progressed, 'wall', [p(8, 1)], mcfg, bcfg);
    expect(wall.placed).toEqual([wallKey(8, 1)]);
    expect(wall.map.designations).toBe(progressed.designations);
    expect(wall.map.designations[String(ix(8, 1))]).toEqual({ ...auto(CHOP, ix(8, 1)), workDone: 10 });
  });

  it('MAP-82 ①⑦ a rejected plant tile gets no designation (blueprintExists after the auto designation was cancelled by hand)', () => {
    const placed = placeBlueprints(PLANTS, 'wall', [p(8, 1)], mcfg, bcfg).map;
    const bare = cancelDesignations(placed, [p(8, 1)]).map; // no special case for autoClear (MAP-82 ⑦)
    expect(bare.designations).toEqual({});
    const again = placeBlueprints(bare, 'wall', [p(8, 1)], mcfg, bcfg);
    expect(again.rejected).toEqual([{ tile: p(8, 1), reason: 'blueprintExists' }]);
    expect(again.map).toBe(bare);
  });

  it('MAP-24 / 82 a player designation on an auto-cleared plant is alreadyDesignated; designate never writes autoClear', () => {
    const placed = placeBlueprints(PLANTS, 'wall', [p(8, 1)], mcfg, bcfg).map;
    expect(designate(placed, 'chop', [p(8, 1)], mcfg).rejected).toEqual([{ tile: p(8, 1), reason: 'alreadyDesignated' }]);
    const manual = designate(PLANTS, 'chop', [p(1, 1)], mcfg).map;
    expect(manual.designations[String(ix(1, 1))]).toEqual({ kind: 'chop', tile: ix(1, 1), workDone: 0 });
    expect('autoClear' in must(manual.designations[String(ix(1, 1))])).toBe(false);
  });
});

describe('MAP-53 / MAP-82 building blueprints over plants', () => {
  it('MAP-82 ③ a 2x2 wood generator over four trees: one autoClear designation per footprint tile', () => {
    expect(bcfg.buildings.woodGenerator.size).toEqual({ w: 2, h: 2 }); // setup guard
    const r = placeBuildingBlueprint(PLANTS, 'woodGenerator', p(1, 1), 0, mcfg, bcfg);
    expect(r.rejected).toBeNull();
    expect(r.placed).toBe(wallKey(1, 1));
    expect(r.map.designations).toEqual(Object.fromEntries(TREE_BLOCK.map((t) => [String(t), auto(CHOP, t)])));
    expect(r.map.objects).toBe(PLANTS.objects);
  });

  it('MAP-82 ③ a footprint over two bushes and two bare tiles: designations only on the bush tiles', () => {
    const r = placeBuildingBlueprint(PLANTS, 'woodGenerator', p(4, 1), 0, mcfg, bcfg);
    expect(r.rejected).toBeNull();
    expect(r.map.designations).toEqual({
      [String(ix(5, 1))]: auto(FORAGE, ix(5, 1)),
      [String(ix(5, 2))]: auto(FORAGE, ix(5, 2)),
    });
  });

  it('MAP-53 / 82 a footprint touching a rock hill is still naturalObject (same map, no designation)', () => {
    const r = placeBuildingBlueprint(PLANTS, 'woodGenerator', p(0, 3), 0, mcfg, bcfg);
    expect(r.rejected).toBe('naturalObject');
    expect(r.map).toBe(PLANTS);
  });
});

describe('MAP-26 / MAP-82 ④ harvest completion', () => {
  it('MAP-82 ④ an autoClear forage removes the bush: object null, yields = harvest.yield, all three flags', () => {
    const m = placeBlueprints(PLANTS, 'wall', [p(5, 1)], mcfg, bcfg).map;
    const r = completeHarvest(m, ix(5, 1), mcfg, bcfg);
    expect(r.map.objects[ix(5, 1)]).toBeNull();
    expect(r.map.objects[ix(5, 2)]).toBe('berryBush');
    expect(r.yields).toEqual(must(mcfg.objects.berryBush.harvest).yield);
    expect(r.map.designations).toEqual({});
    expect(r.map.dirtyFlags).toEqual(ALL_DIRTY);
    expect(r.map.blueprints).toBe(m.blueprints); // the blueprint stays (it is built afterwards)
  });

  it('MAP-26 (FOOD-20 regression) a player forage still keeps the bush, no yield, no flag', () => {
    const m = designate(PLANTS, 'forage', [p(5, 1)], mcfg).map;
    const r = completeHarvest(m, ix(5, 1), mcfg, bcfg);
    expect(r.map.objects[ix(5, 1)]).toBe('berryBush');
    expect(r.map.objects).toBe(m.objects);
    expect(r.yields).toEqual({});
    expect(r.map.dirtyFlags).toBe(m.dirtyFlags);
  });

  it('MAP-82 ④ an autoClear chop yields the tree harvest like a player chop', () => {
    const m = placeBlueprints(PLANTS, 'wall', [p(8, 1)], mcfg, bcfg).map;
    const r = completeHarvest(m, ix(8, 1), mcfg, bcfg);
    expect(r.yields).toEqual(must(mcfg.objects.tree.harvest).yield);
    expect(r.map.objects[ix(8, 1)]).toBeNull();
    expect(r.map.designations).toEqual({});
  });
});

describe('MAP-22 / MAP-23 / MAP-82 ⑤ withdrawal on cancel and undo', () => {
  it('MAP-82 ⑤ cancel withdraws only autoClear designations (absorbed player forage included); a player chop stays', () => {
    let m = designate(PLANTS, 'chop', [p(1, 1)], mcfg).map; // player chop — kept
    m = designate(m, 'forage', [p(5, 2)], mcfg).map; // player forage — absorbed (autoClear) at placement
    m = placeBlueprints(m, 'wall', [p(8, 1), p(1, 1), p(5, 2), p(5, 1), p(3, 1)], mcfg, bcfg).map;
    const r = cancelBlueprints(m, [p(5, 1), p(3, 1), p(8, 1), p(1, 1), p(5, 2), p(99, 0)], bcfg);
    expect(r.cancelled).toHaveLength(5);
    expect(r.map.blueprints).toEqual({});
    expect(r.withdrawn).toEqual([ix(5, 1), ix(8, 1), ix(5, 2)].sort((a, b) => a - b));
    expect(r.map.designations).toEqual({ [String(ix(1, 1))]: { kind: 'chop', tile: ix(1, 1), workDone: 0 } });
  });

  it('MAP-82 ⑤ a tile still covered by another blueprint keeps its designation (building cancelled from another tile)', () => {
    let m = placeBuildingBlueprint(PLANTS, 'woodGenerator', p(1, 1), 0, mcfg, bcfg).map;
    m = placeBlueprints(m, 'wire', [p(1, 1)], mcfg, bcfg).map; // the wire stays on (1,1)
    const r = cancelBlueprints(m, [p(2, 2)], bcfg);
    expect(r.cancelled.map((b) => b.kind)).toEqual(['woodGenerator']);
    expect(r.withdrawn).toEqual([ix(2, 1), ix(1, 2), ix(2, 2)]);
    expect(r.map.designations).toEqual({ [String(ix(1, 1))]: auto(CHOP, ix(1, 1)) });
    expect(Object.keys(r.map.blueprints)).toEqual([blueprintKey('wire', ix(1, 1))]);
  });

  it('MAP-82 ⑤ cancel with no autoClear designation: withdrawn [] and the same designations reference', () => {
    let m = designate(PLANTS, 'chop', [p(8, 1)], mcfg).map;
    m = placeBlueprints(m, 'wall', [p(8, 1), p(3, 3)], mcfg, bcfg).map;
    const r = cancelBlueprints(m, [p(8, 1), p(3, 3)], bcfg);
    expect(r.cancelled).toHaveLength(2);
    expect(r.withdrawn).toEqual([]);
    expect(r.map.designations).toBe(m.designations);
  });

  it('MAP-23 / 82 ⑤ undo withdraws like cancel; a second undo withdraws nothing and keeps the designations reference', () => {
    const first = placeBlueprints(PLANTS, 'wall', [p(3, 3)], mcfg, bcfg).map;
    const second = placeBlueprints(first, 'floor', [p(2, 1), p(1, 1)], mcfg, bcfg).map;
    const r = undoLastPlacement(second, bcfg);
    expect(r.cancelled.map((b) => b.tile)).toEqual([ix(2, 1), ix(1, 1)]);
    expect(r.withdrawn).toEqual([ix(1, 1), ix(2, 1)]);
    expect(r.map.designations).toEqual({});
    expect(Object.keys(r.map.blueprints)).toEqual([wallKey(3, 3)]);
    const again = undoLastPlacement(r.map, bcfg);
    expect(again.cancelled).toEqual([]);
    expect(again.withdrawn).toEqual([]);
    expect(again.map.designations).toBe(r.map.designations);
  });

  it('MAP-23 / 82 ⑤ undo of a building blueprint withdraws every footprint autoClear designation', () => {
    const m = placeBuildingBlueprint(PLANTS, 'woodGenerator', p(1, 1), 0, mcfg, bcfg).map;
    const r = undoLastPlacement(m, bcfg);
    expect(r.cancelled.map((b) => b.kind)).toEqual(['woodGenerator']);
    expect(r.withdrawn).toEqual(TREE_BLOCK);
    expect(r.map.designations).toEqual({});
  });
});

describe('MAP-82 ⑥ isBlueprintAwaitingClear', () => {
  it('MAP-82 ⑥ true while a footprint tile holds a tree / bush; false on bare tiles and once the plant is gone', () => {
    const m = placeBlueprints(PLANTS, 'wall', [p(8, 1), p(3, 3)], mcfg, bcfg).map;
    const onTree = must(m.blueprints[wallKey(8, 1)]);
    const onBare = must(m.blueprints[wallKey(3, 3)]);
    expect(isBlueprintAwaitingClear(m, onTree, mcfg, bcfg)).toBe(true);
    expect(isBlueprintAwaitingClear(m, onBare, mcfg, bcfg)).toBe(false);
    const cleared = completeHarvest(m, ix(8, 1), mcfg, bcfg).map;
    expect(isBlueprintAwaitingClear(cleared, onTree, mcfg, bcfg)).toBe(false);
  });

  it('MAP-82 ⑥ a building blueprint waits while any footprint tile holds a plant', () => {
    const m = placeBuildingBlueprint(PLANTS, 'woodGenerator', p(2, 2), 0, mcfg, bcfg).map; // covers the tree at (2,2) only
    const bp = must(m.blueprints[wallKey(2, 2)]);
    expect(m.designations).toEqual({ [String(ix(2, 2))]: auto(CHOP, ix(2, 2)) });
    expect(isBlueprintAwaitingClear(m, bp, mcfg, bcfg)).toBe(true);
    expect(isBlueprintAwaitingClear(completeHarvest(m, ix(2, 2), mcfg, bcfg).map, bp, mcfg, bcfg)).toBe(false);
  });

  it('MAP-112 ⑥ debris (clearForBuild since R3) under a floor blueprint left by a destruction holds construction until cleared', () => {
    const key = blueprintKey('floor', ix(11, 0));
    const m = deepFreeze({
      ...PLANTS,
      blueprints: { [key]: { kind: 'floor' as const, tile: ix(11, 0), rotation: 0 as const, delivered: {}, workDone: 0 } },
    });
    expect(isBlueprintAwaitingClear(m, must(m.blueprints[key]), mcfg, bcfg)).toBe(true);
    const cleared = deepFreeze({ ...m, objects: m.objects.map((o, i) => (i === ix(11, 0) ? null : o)) });
    expect(isBlueprintAwaitingClear(cleared, must(m.blueprints[key]), mcfg, bcfg)).toBe(false);
  });

  it('MAP-112 a wall blueprint on debris is placed with an autoClear deconstruct (work = debris harvest work)', () => {
    const r = placeBlueprints(PLANTS, 'wall', [p(11, 0)], mcfg, bcfg);
    expect(r.placed).toEqual([wallKey(11, 0)]);
    expect(r.map.designations[String(ix(11, 0))]).toEqual({ kind: 'deconstruct', tile: ix(11, 0), workDone: 0, autoClear: true });
    expect(must(mcfg.objects.debris.harvest).workTicks).toBe(100);
  });
});

describe('MAP-73 / MAP-82 ⑤ roof collapse withdraws the autoClear designation (review fix 2026-12-15)', () => {
  // 20x3: a tree at (1,1); the only roof support is a completed wall at (0,0) — the roof over the tree is supported.
  const RW = 20;
  const TREE_T = RW + 1;
  const SUPPORTED = withStructures(makeMap(['....................', '.T..................', '....................']), [
    ['wall', 0, 0],
  ]);
  const withoutWall = (m: typeof SUPPORTED): typeof SUPPORTED => {
    const building = [...m.structures.building];
    building[0] = null;
    return deepFreeze({ ...m, structures: { ...m.structures, building } });
  };

  it('MAP-73 / 82 ⑤ the roof blueprint over the tree loses its support: blueprint cancelled, autoClear chop withdrawn', () => {
    expect(Math.hypot(1, 1)).toBeLessThanOrEqual(bcfg.roofSupport.rangeTiles); // setup guard
    const placed = placeBlueprints(SUPPORTED, 'roof', [p(1, 1)], mcfg, bcfg).map;
    expect(placed.designations).toEqual({ [String(TREE_T)]: auto(CHOP, TREE_T) });
    const r = collapseUnsupportedRoofs(withoutWall(placed), mcfg, bcfg);
    expect(r.cancelledRoofBlueprints.map((b) => b.tile)).toEqual([TREE_T]);
    expect(r.withdrawn).toEqual([TREE_T]);
    expect(r.map.designations).toEqual({});
    expect(r.map.blueprints).toEqual({});
    expect(r.map.objects[TREE_T]).toBe('tree'); // the tree stays — nobody clears it any more
  });

  it('MAP-82 ⑤ another blueprint still covering the tile keeps the designation (withdrawn [], same reference)', () => {
    let m = placeBlueprints(SUPPORTED, 'roof', [p(1, 1)], mcfg, bcfg).map;
    m = placeBlueprints(m, 'wire', [p(1, 1)], mcfg, bcfg).map;
    const broken = withoutWall(m);
    const r = collapseUnsupportedRoofs(broken, mcfg, bcfg);
    expect(r.cancelledRoofBlueprints.map((b) => b.kind)).toEqual(['roof']);
    expect(r.withdrawn).toEqual([]);
    expect(r.map.designations).toBe(broken.designations);
    expect(Object.keys(r.map.blueprints)).toEqual([blueprintKey('wire', TREE_T)]);
  });

  it('MAP-82 ⑤ a player chop under the cancelled roof blueprint stays (withdrawn [], same reference)', () => {
    let m = designate(SUPPORTED, 'chop', [p(1, 1)], mcfg).map;
    m = placeBlueprints(m, 'roof', [p(1, 1)], mcfg, bcfg).map;
    const broken = withoutWall(m);
    const r = collapseUnsupportedRoofs(broken, mcfg, bcfg);
    expect(r.cancelledRoofBlueprints).toHaveLength(1);
    expect(r.withdrawn).toEqual([]);
    expect(r.map.designations).toBe(broken.designations);
  });

  it('MAP-73 nothing unsupported -> withdrawn [] (same map)', () => {
    const placed = placeBlueprints(SUPPORTED, 'roof', [p(1, 1)], mcfg, bcfg).map;
    const r = collapseUnsupportedRoofs(placed, mcfg, bcfg);
    expect(r.map).toBe(placed);
    expect(r.withdrawn).toEqual([]);
  });
});

describe('MAP-82 ⑤ / ⑦ isTileUnderBlueprint (review fix 2026-12-15)', () => {
  it('true under a layer blueprint of any layer or inside a building blueprint footprint; false elsewhere / out of range', () => {
    let m = placeBlueprints(PLANTS, 'wall', [p(8, 1)], mcfg, bcfg).map;
    m = placeBlueprints(m, 'wire', [p(3, 3)], mcfg, bcfg).map;
    m = placeBuildingBlueprint(m, 'woodGenerator', p(1, 1), 0, mcfg, bcfg).map;
    for (const t of [ix(8, 1), ix(3, 3), ...TREE_BLOCK]) expect(isTileUnderBlueprint(m, t, bcfg), String(t)).toBe(true);
    for (const t of [ix(3, 1), ix(5, 1), ix(0, 0)]) expect(isTileUnderBlueprint(m, t, bcfg), String(t)).toBe(false);
    expect(isTileUnderBlueprint(m, -1, bcfg)).toBe(false);
    expect(isTileUnderBlueprint(m, W * PLANTS.height, bcfg)).toBe(false);
    expect(isTileUnderBlueprint(PLANTS, ix(8, 1), bcfg)).toBe(false);
  });
});
