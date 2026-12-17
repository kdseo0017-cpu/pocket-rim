import { describe, expect, it } from 'vitest';
import { MOVEMENT_CONFIG } from '../../data/movementConfig';
import {
  addBlueprintWork,
  addDelivery,
  addDesignationWork,
  blueprintKey,
  cancelBlueprints,
  cancelDesignations,
  completeBlueprint,
  completeHarvest,
  designate,
  getBlueprintWork,
  getDesignationWork,
  getMissingCost,
  getTileSpeed,
  isTilePassable,
  mergeDirtyFlags,
  placeBlueprints,
  placeBuildingBlueprint,
  undoLastPlacement,
} from './index';
import { STRUCTURE_KINDS, STRUCTURE_LAYER_DIRTY } from './types';
import type { BuildingKindId, DirtyFlags } from './types';
import {
  ALL_DIRTY,
  CLEAN,
  W2,
  base,
  bcfg,
  deepFreeze,
  idx,
  ix,
  mcfg,
  withSpec,
  withStructures,
} from './testHelpers';

describe('MAP-21 blueprint placement', () => {
  it('MAP-21 places blueprints in input order and records lastPlacement', () => {
    const r = placeBlueprints(base, 'wall', [{ x: 3, y: 4 }, { x: 4, y: 4 }], mcfg, bcfg);
    expect(r.placed).toEqual(['building:43', 'building:44']);
    expect(r.rejected).toEqual([]);
    expect(r.map.blueprints['building:43']).toEqual({ kind: 'wall', tile: 43, rotation: 0, delivered: {}, workDone: 0 });
    expect(r.map.lastPlacement).toEqual(['building:43', 'building:44']);
  });

  it('MAP-21 rejection reasons in order: outOfBounds, naturalObject, layerOccupied, blueprintExists', () => {
    const built = withStructures(base, [['wall', 5, 6]]);
    const first = placeBlueprints(built, 'wall', [{ x: 0, y: 0 }], mcfg, bcfg).map;
    const r = placeBlueprints(
      first,
      'door',
      [
        { x: -1, y: 0 },
        { x: 10, y: 2 },
        { x: 6, y: 1 },
        { x: 9, y: 5 },
        { x: 0, y: 7 },
        { x: 1, y: 6 },
        { x: 5, y: 6 },
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 0 },
      ],
      mcfg,
      bcfg,
    );
    expect(r.placed).toEqual(['building:4']);
    expect(r.rejected).toEqual([
      { tile: { x: -1, y: 0 }, reason: 'outOfBounds' },
      { tile: { x: 10, y: 2 }, reason: 'outOfBounds' },
      { tile: { x: 6, y: 1 }, reason: 'naturalObject' }, // PR-AC MAP-82: a rock hill (a tree is now accepted)
      { tile: { x: 9, y: 5 }, reason: 'naturalObject' },
      { tile: { x: 0, y: 7 }, reason: 'naturalObject' },
      { tile: { x: 1, y: 6 }, reason: 'naturalObject' }, // every tile of the 2x2 orbital beam node blocks (MAP-10/21)
      { tile: { x: 5, y: 6 }, reason: 'layerOccupied' },
      { tile: { x: 0, y: 0 }, reason: 'blueprintExists' },
      { tile: { x: 4, y: 0 }, reason: 'blueprintExists' },
    ]);
  });

  it('MAP-21 different layers coexist on one tile', () => {
    let m = base;
    for (const kind of ['wall', 'floor', 'roof'] as const) {
      m = placeBlueprints(m, kind, [{ x: 4, y: 4 }], mcfg, bcfg).map;
    }
    expect(Object.keys(m.blueprints).sort()).toEqual(['building:44', 'floor:44', 'roof:44']);
  });

  it('MAP-21 a placement with zero placed keeps lastPlacement', () => {
    const m = placeBlueprints(base, 'wall', [{ x: 3, y: 4 }], mcfg, bcfg).map;
    const r = placeBlueprints(m, 'wall', [{ x: 6, y: 1 }], mcfg, bcfg); // rock hill (PR-AC: trees are accepted)
    expect(r.placed).toEqual([]);
    expect(r.map.lastPlacement).toEqual(['building:43']);
  });

  it('MAP-29 placement copies no grid array and keeps dirtyFlags', () => {
    const r = placeBlueprints(base, 'floor', [{ x: 3, y: 4 }], mcfg, bcfg);
    expect(r.map.terrain).toBe(base.terrain);
    expect(r.map.objects).toBe(base.objects);
    expect(r.map.structures.building).toBe(base.structures.building);
    expect(r.map.structures.floor).toBe(base.structures.floor);
    expect(r.map.roomIdByTile).toBe(base.roomIdByTile);
    expect(r.map.buildingIdByTile).toBe(base.buildingIdByTile);
    expect(r.map.dirtyFlags).toBe(base.dirtyFlags);
  });
});

describe('MAP-22/23 cancel & undo', () => {
  it('MAP-22 cancels every layer on the tiles, tile order then layer order, delivered kept', () => {
    let m = placeBlueprints(base, 'roof', [{ x: 4, y: 4 }, { x: 5, y: 4 }], mcfg, bcfg).map;
    m = placeBlueprints(m, 'wall', [{ x: 4, y: 4 }], mcfg, bcfg).map;
    m = addDelivery(m, 'building:44', 'stone', 3);
    const r = cancelBlueprints(m, [{ x: 5, y: 4 }, { x: 4, y: 4 }, { x: 99, y: 0 }], bcfg);
    expect(r.cancelled).toEqual([
      { kind: 'roof', tile: 45, rotation: 0, delivered: {}, workDone: 0 },
      { kind: 'wall', tile: 44, rotation: 0, delivered: { stone: 3 }, workDone: 0 },
      { kind: 'roof', tile: 44, rotation: 0, delivered: {}, workDone: 0 },
    ]);
    expect(r.map.blueprints).toEqual({});
  });

  it('MAP-23 undo cancels only the last placement, then clears it', () => {
    let m = placeBlueprints(base, 'wall', [{ x: 3, y: 4 }], mcfg, bcfg).map;
    m = placeBlueprints(m, 'wall', [{ x: 4, y: 4 }, { x: 5, y: 4 }], mcfg, bcfg).map;
    const r = undoLastPlacement(m, bcfg);
    expect(r.cancelled.map((b) => b.tile)).toEqual([44, 45]);
    expect(Object.keys(r.map.blueprints)).toEqual(['building:43']);
    expect(r.map.lastPlacement).toEqual([]);
    const again = undoLastPlacement(r.map, bcfg);
    expect(again.cancelled).toEqual([]);
    expect(again.map.blueprints).toEqual(r.map.blueprints);
  });

  it('MAP-23/29 undo with nothing left to cancel keeps the blueprints reference and only clears lastPlacement', () => {
    let m = placeBlueprints(base, 'wall', [{ x: 3, y: 4 }], mcfg, bcfg).map;
    m = placeBlueprints(m, 'wall', [{ x: 4, y: 4 }], mcfg, bcfg).map;
    m = cancelBlueprints(m, [{ x: 4, y: 4 }], bcfg).map;
    expect(m.lastPlacement).toEqual(['building:44']);
    const r = undoLastPlacement(m, bcfg);
    expect(r.cancelled).toEqual([]);
    expect(r.map.blueprints).toBe(m.blueprints);
    expect(r.map.lastPlacement).toEqual([]);
  });

  it('MAP-23 undo skips blueprints that were already completed', () => {
    let m = placeBlueprints(base, 'wall', [{ x: 3, y: 4 }, { x: 4, y: 4 }], mcfg, bcfg).map;
    m = completeBlueprint(m, 'building:43', bcfg);
    const r = undoLastPlacement(m, bcfg);
    expect(r.cancelled.map((b) => b.tile)).toEqual([44]);
    expect(r.map.structures.building[43]).toBe('wall');
  });
});

describe('MAP-24 designations', () => {
  it('MAP-24 valid targets per kind (data-driven harvest.designation, demolish on structures)', () => {
    const built = withStructures(base, [['floor', 0, 0]]);
    expect(designate(built, 'mine', [{ x: 6, y: 1 }, { x: 8, y: 3 }], mcfg).added).toEqual([16, 38]);
    expect(designate(built, 'chop', [{ x: 1, y: 1 }], mcfg).added).toEqual([11]);
    expect(designate(built, 'deconstruct', [{ x: 2, y: 3 }], mcfg).added).toEqual([32]);
    const d = designate(built, 'demolish', [{ x: 0, y: 0 }], mcfg);
    expect(d.added).toEqual([0]);
    expect(d.map.designations['0']).toEqual({ kind: 'demolish', tile: 0, workDone: 0 });
  });

  it('MAP-24 rejection reasons: outOfBounds, invalidTarget, alreadyDesignated', () => {
    const m = designate(base, 'chop', [{ x: 1, y: 1 }], mcfg).map;
    const r = designate(
      m,
      'chop',
      [
        { x: 0, y: -1 },
        { x: 6, y: 2 },
        { x: 1, y: 5 },
        { x: 3, y: 3 },
        { x: 1, y: 1 },
      ],
      mcfg,
    );
    expect(r.added).toEqual([]);
    expect(r.rejected.map((x) => x.reason)).toEqual([
      'outOfBounds',
      'invalidTarget',
      'invalidTarget',
      'invalidTarget',
      'alreadyDesignated',
    ]);
    expect(designate(base, 'demolish', [{ x: 3, y: 3 }], mcfg).rejected[0]?.reason).toBe('invalidTarget');
    expect(designate(base, 'deconstruct', [{ x: 6, y: 1 }], mcfg).rejected[0]?.reason).toBe('invalidTarget');
  });

  it('MAP-24 cancelDesignations removes only existing designations', () => {
    const m = designate(base, 'mine', [{ x: 6, y: 1 }, { x: 7, y: 1 }], mcfg).map;
    const r = cancelDesignations(m, [{ x: 7, y: 1 }, { x: 0, y: 0 }]);
    expect(r.removed).toEqual([17]);
    expect(Object.keys(r.map.designations)).toEqual(['16']);
  });
});

describe('MAP-25 required work & progress', () => {
  it('MAP-25 object designation work = harvest.workTicks', () => {
    const m = designate(base, 'mine', [{ x: 6, y: 1 }], mcfg).map;
    expect(getDesignationWork(m, 16, mcfg, bcfg)).toBe(mcfg.objects.rockHill.harvest?.workTicks);
    expect(getDesignationWork(m, 0, mcfg, bcfg)).toBe(0);
  });

  it('MAP-25 demolish work = sum of structure work x workRatio', () => {
    const built = withStructures(base, [
      ['wall', 4, 4],
      ['floor', 4, 4],
      ['roof', 4, 4],
    ]);
    const m = designate(built, 'demolish', [{ x: 4, y: 4 }], mcfg).map;
    const s = bcfg.structures;
    expect(getDesignationWork(m, 44, mcfg, bcfg)).toBeCloseTo(
      (s.wall.workTicks + s.floor.workTicks + s.roof.workTicks) * bcfg.demolish.workRatio,
      9,
    );
  });

  it('MAP-25 blueprint work, missing cost, delivery and work progress', () => {
    let m = placeBlueprints(base, 'wall', [{ x: 3, y: 4 }], mcfg, bcfg).map;
    const wallCost = bcfg.structures.wall.cost.stone ?? 0;
    const bp = m.blueprints['building:43'];
    expect(bp && getBlueprintWork(bp, bcfg)).toBe(bcfg.structures.wall.workTicks);
    expect(bp && getMissingCost(bp, bcfg)).toEqual({ stone: wallCost });
    m = addDelivery(m, 'building:43', 'stone', 2);
    expect(getMissingCost(m.blueprints['building:43'] ?? bp!, bcfg)).toEqual({ stone: wallCost - 2 });
    m = addDelivery(m, 'building:43', 'stone', wallCost - 2);
    expect(getMissingCost(m.blueprints['building:43'] ?? bp!, bcfg)).toEqual({});
    m = addBlueprintWork(m, 'building:43', 1.5);
    m = addBlueprintWork(m, 'building:43', 1.5);
    expect(m.blueprints['building:43']?.workDone).toBe(3);
    expect(addBlueprintWork(m, 'building:0', 1)).toBe(m);
    expect(addDelivery(m, 'floor:43', 'stone', 1)).toBe(m);
    const roofBp = placeBlueprints(base, 'roof', [{ x: 3, y: 4 }], mcfg, bcfg).map.blueprints['roof:43'];
    expect(roofBp && getMissingCost(roofBp, bcfg)).toEqual({});
  });

  it('MAP-25 designation work progress', () => {
    let m = designate(base, 'chop', [{ x: 1, y: 1 }], mcfg).map;
    m = addDesignationWork(m, 11, 0.84);
    expect(m.designations['11']?.workDone).toBeCloseTo(0.84, 12);
    expect(addDesignationWork(m, 0, 1)).toBe(m);
  });
});

describe('MAP-26 harvest completion', () => {
  it('MAP-26/28 mining a rock hill removes it, keeps rock floor, yields stone, raises every change flag', () => {
    const m = designate(base, 'mine', [{ x: 6, y: 1 }], mcfg).map;
    const r = completeHarvest(m, 16, mcfg, bcfg);
    expect(r.yields).toEqual(mcfg.objects.rockHill.harvest?.yield);
    expect(r.map.objects[16]).toBeNull();
    expect(r.map.terrain[16]).toBe('rockFloor');
    expect(r.map.designations).toEqual({});
    expect(r.map.dirtyFlags).toEqual(ALL_DIRTY);
    expect(r.map.terrain).toBe(m.terrain);
    expect(r.map.structures.building).toBe(m.structures.building);
  });

  it('MAP-26 ruins pay the pre-rolled parts once (parts and cluster entries removed)', () => {
    const m = designate(base, 'deconstruct', [{ x: 2, y: 3 }], mcfg).map;
    const r = completeHarvest(m, 32, mcfg, bcfg);
    expect(r.yields).toEqual({ ...mcfg.objects.ruin.harvest?.yield, parts: 2 });
    expect(r.map.ruinParts).toEqual({});
    expect(r.map.ruinClusterByTile).toEqual({});
    expect(m.ruinClusterByTile).toEqual({ '32': 0 });
  });

  it('MAP-26 chopping a tree yields wood', () => {
    const m = designate(base, 'chop', [{ x: 1, y: 1 }], mcfg).map;
    const r = completeHarvest(m, 11, mcfg, bcfg);
    expect(r.yields).toEqual(mcfg.objects.tree.harvest?.yield);
    // MAP-29: ruin records untouched by a non-ruin harvest keep their reference.
    expect(r.map.ruinParts).toBe(m.ruinParts);
    expect(r.map.ruinClusterByTile).toBe(m.ruinClusterByTile);
  });

  it('MAP-26 demolish removes every structure and refunds floor(sum cost x refundRatio)', () => {
    const built = withStructures(base, [
      ['wall', 4, 4],
      ['floor', 4, 4],
      ['roof', 4, 4],
    ]);
    const m = designate(built, 'demolish', [{ x: 4, y: 4 }], mcfg).map;
    const r = completeHarvest(m, 44, mcfg, bcfg);
    const s = bcfg.structures;
    const stone = (s.wall.cost.stone ?? 0) + (s.floor.cost.stone ?? 0) + (s.roof.cost.stone ?? 0);
    expect(r.yields).toEqual({ stone: Math.floor(stone * bcfg.demolish.refundRatio) });
    expect(r.map.structures.building[44]).toBeNull();
    expect(r.map.structures.floor[44]).toBeNull();
    expect(r.map.structures.roof[44]).toBeNull();
    expect(r.map.dirtyFlags).toEqual(ALL_DIRTY);
  });

  it('MAP-26 no designation -> same map, no yield', () => {
    const r = completeHarvest(base, 16, mcfg, bcfg);
    expect(r.map).toBe(base);
    expect(r.yields).toEqual({});
  });
});

describe('MAP-27/29 blueprint completion & structural sharing', () => {
  it('MAP-27/28 completion writes the structure, removes the blueprint, raises the layer flags; other arrays shared', () => {
    const m = placeBlueprints(base, 'wall', [{ x: 3, y: 4 }], mcfg, bcfg).map;
    const done = completeBlueprint(m, 'building:43', bcfg);
    expect(done.structures.building[43]).toBe('wall');
    expect(done.blueprints).toEqual({});
    expect(done.dirtyFlags).toEqual(STRUCTURE_LAYER_DIRTY.building);
    expect(done.buildingIdByTile).toBe(m.buildingIdByTile);
    expect(done.structures.wire).toBe(m.structures.wire);
    expect(done.structures.building).not.toBe(m.structures.building);
    expect(done.structures.floor).toBe(m.structures.floor);
    expect(done.structures.roof).toBe(m.structures.roof);
    expect(done.terrain).toBe(m.terrain);
    expect(done.objects).toBe(m.objects);
    expect(m.structures.building[43]).toBeNull();
    expect(completeBlueprint(m, 'building:0', bcfg)).toBe(m);
  });
});

describe('MAP-30/31 passability & tile speed', () => {
  const m = withStructures(base, [
    ['wall', 0, 4],
    ['door', 1, 4],
    ['floor', 2, 4],
    ['door', 3, 4],
    ['floor', 3, 4],
    ['roof', 4, 4],
  ]);
  const withBp = placeBlueprints(m, 'wall', [{ x: 5, y: 4 }], mcfg, bcfg).map;

  it('MAP-30 objects and building-layer structures decide passability', () => {
    expect(isTilePassable(withBp, idx(6, 4), mcfg, bcfg)).toBe(true);
    expect(isTilePassable(withBp, idx(1, 1), mcfg, bcfg)).toBe(true); // tree
    expect(isTilePassable(withBp, idx(6, 1), mcfg, bcfg)).toBe(false); // rock hill
    expect(isTilePassable(withBp, idx(8, 3), mcfg, bcfg)).toBe(false); // vein
    expect(isTilePassable(withBp, idx(2, 3), mcfg, bcfg)).toBe(false); // ruin
    expect(isTilePassable(withBp, idx(0, 4), mcfg, bcfg)).toBe(false); // wall
    expect(isTilePassable(withBp, idx(1, 4), mcfg, bcfg)).toBe(true); // door
    expect(isTilePassable(withBp, idx(5, 4), mcfg, bcfg)).toBe(true); // wall blueprint only
    expect(isTilePassable(withBp, -1, mcfg, bcfg)).toBe(false);
    expect(isTilePassable(withBp, 80, mcfg, bcfg)).toBe(false);
  });

  it('MAP-31 floor replaces terrain speed, building multiplies, roof ignored', () => {
    const sp = MOVEMENT_CONFIG;
    expect(getTileSpeed(m, idx(6, 4), sp)).toBe(sp.terrainSpeed.soil);
    expect(getTileSpeed(m, idx(2, 4), sp)).toBe(sp.structureSpeed.floor);
    expect(getTileSpeed(m, idx(1, 4), sp)).toBeCloseTo(sp.terrainSpeed.soil * (sp.structureSpeed.door ?? 1), 12);
    expect(getTileSpeed(m, idx(3, 4), sp)).toBeCloseTo((sp.structureSpeed.floor ?? 1) * (sp.structureSpeed.door ?? 1), 12);
    expect(getTileSpeed(m, idx(4, 4), sp)).toBe(sp.terrainSpeed.soil);
  });
});


describe('MAP-28 change flags', () => {
  it('MAP-28 mergeDirtyFlags is a field-wise OR and returns the first object when nothing is added', () => {
    const a: DirtyFlags = { nav: false, room: true, power: false, hvac: true, safeZone: false };
    expect(mergeDirtyFlags(a, { nav: true, room: false, power: false, hvac: false, safeZone: false })).toEqual({ nav: true, room: true, power: false, hvac: true, safeZone: false });
    expect(mergeDirtyFlags(a, CLEAN)).toBe(a);
    expect(mergeDirtyFlags(a, { nav: false, room: true, power: false, hvac: true, safeZone: false })).toBe(a);
  });

  it('MAP-28 completing a structure raises only its layer flags: floor nav + power, roof room, wire power', () => {
    const expected: Record<string, DirtyFlags> = {
      floor: { nav: true, room: false, power: true, hvac: true, safeZone: false },
      roof: { nav: false, room: true, power: false, hvac: true, safeZone: false },
      wire: { nav: false, room: false, power: true, hvac: true, safeZone: false },
      wall: ALL_DIRTY,
      door: ALL_DIRTY,
      // PR-W3-2A MAP-56 defence structures live on the building layer (same flags as wall / door).
      barricade: ALL_DIRTY,
      // PR-S S2 MAP-75 ramparts / gates: building layer (same flags as wall / door).
      rampartWood: ALL_DIRTY,
      gateWood: ALL_DIRTY,
      // Overhaul R3 MAP-110 racks: building layer. (Fields are placed instantly — MAP-111, foodLogistics.test.ts.)
      storageRack: ALL_DIRTY,
      freezerRack: ALL_DIRTY,
      mushroomRack: ALL_DIRTY,
    };
    // PR-R MAP-73: a completed wall at (0,3) (distance 3) supports the roof blueprint; its flags are not touched.
    const supported = withStructures(W2, [['wall', 0, 3]]);
    expect(placeBlueprints(W2, 'roof', [{ x: 3, y: 3 }], mcfg, bcfg).rejected[0]?.reason).toBe('roofUnsupported');
    // PR-S S2: upgrade tiers (upgradeOf) are never placed on bare ground (MAP-21 notUpgradable — fortification.test.ts).
    for (const kind of STRUCTURE_KINDS.filter(
      (k) => bcfg.structures[k].upgradeOf === undefined && bcfg.structures[k].fieldSite !== true,
    )) {
      const m = placeBlueprints(supported, kind, [{ x: 3, y: 3 }], mcfg, bcfg).map;
      const layer = bcfg.structures[kind].layer;
      const done = completeBlueprint(m, blueprintKey(layer, ix(3, 3)), bcfg);
      expect(done.dirtyFlags, kind).toEqual(expected[kind]);
      expect(done.dirtyFlags, kind).toEqual(STRUCTURE_LAYER_DIRTY[layer]);
    }
  });

  it('MAP-28 flags accumulate (never cleared by map functions)', () => {
    const roomDirty = deepFreeze({ ...W2, dirtyFlags: { nav: false, room: true, power: false, hvac: true, safeZone: false } });
    const m = placeBlueprints(roomDirty, 'wire', [{ x: 3, y: 3 }], mcfg, bcfg).map;
    expect(completeBlueprint(m, blueprintKey('wire', ix(3, 3)), bcfg).dirtyFlags).toEqual({
      nav: false,
      room: true,
      power: true, hvac: true, safeZone: false,
    });
  });

  it('MAP-28 completing a building raises nav = !passable, room = !passable || roomBoundary, power = !passable || conductsPower', () => {
    const complete = (cfg: typeof bcfg, kind: BuildingKindId): DirtyFlags => {
      const placed = placeBuildingBlueprint(W2, kind, { x: 3, y: 3 }, 0, mcfg, cfg);
      return completeBlueprint(placed.map, placed.placed ?? '', cfg).dirtyFlags;
    };
    expect(complete(bcfg, 'woodGenerator')).toEqual(ALL_DIRTY); // impassable
    expect(complete(bcfg, 'bed')).toEqual({ ...CLEAN, hvac: true }); // refresh room role
    expect(complete(withSpec('alarmRadar', { passable: true }), 'alarmRadar')).toEqual({ nav: false, room: false, power: true, hvac: true, safeZone: false });
    expect(complete(withSpec('bed', { roomBoundary: true }), 'bed')).toEqual({ nav: false, room: true, power: false, hvac: true, safeZone: false });
  });

  it('MAP-28 demolish raises the OR of the removed layers; a lone roof only room, a lone wire only power', () => {
    const roofOnly = withStructures(W2, [['roof', 3, 3]]);
    const wireOnly = withStructures(W2, [['wire', 4, 3]]);
    const r1 = completeHarvest(designate(roofOnly, 'demolish', [{ x: 3, y: 3 }], mcfg).map, ix(3, 3), mcfg, bcfg);
    const r2 = completeHarvest(designate(wireOnly, 'demolish', [{ x: 4, y: 3 }], mcfg).map, ix(4, 3), mcfg, bcfg);
    expect(r1.map.dirtyFlags).toEqual(STRUCTURE_LAYER_DIRTY.roof);
    expect(r2.map.dirtyFlags).toEqual(STRUCTURE_LAYER_DIRTY.wire);
    expect(r2.map.structures.wire[ix(4, 3)]).toBeNull();
    expect(r2.yields).toEqual({}); // floor(1 x 0.5) = 0
  });
});

