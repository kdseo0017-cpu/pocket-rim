import { describe, expect, it } from 'vitest';
import {
  blueprintKey,
  cancelBlueprints,
  completeBlueprint,
  completeHarvest,
  computeBuildingIdByTile,
  designate,
  getAccessTiles,
  getBlueprintFootprint,
  getBlueprintSkillHurdle,
  getBlueprintWork,
  getBuildingAt,
  getBuildingFootprint,
  getDesignationWork,
  getEmbedSides,
  getMissingCost,
  getTargetFootprint,
  isBuildingKind,
  isTilePassable,
  placeBlueprints,
  placeBuildingBlueprint,
  undoLastPlacement,
} from './index';
import { BUILDING_KIND_IDS, STRUCTURE_KINDS } from './types';
import type { BuildingKindId, MapState } from './types';
import {
  ALL_DIRTY,
  CLEAN,
  W2,
  bcfg,
  deepFreeze,
  ix,
  mcfg,
  withBuilding,
  withSpec,
  withStructures,
} from './testHelpers';

describe('MAP-50/51 building footprint & rotation', () => {
  it('MAP-50 isBuildingKind follows the registry ids', () => {
    for (const id of BUILDING_KIND_IDS) expect(isBuildingKind(id)).toBe(true);
    for (const kind of STRUCTURE_KINDS) expect(isBuildingKind(kind)).toBe(false);
  });

  it('MAP-51 footprint = rotated size from the top-left anchor, row-major ascending; odd rotations swap w / h', () => {
    expect(getBuildingFootprint(W2, 'bed', { x: 2, y: 3 }, 0, bcfg)).toEqual([ix(2, 3), ix(2, 4)]);
    expect(getBuildingFootprint(W2, 'bed', { x: 2, y: 3 }, 2, bcfg)).toEqual([ix(2, 3), ix(2, 4)]);
    expect(getBuildingFootprint(W2, 'bed', { x: 2, y: 3 }, 1, bcfg)).toEqual([ix(2, 3), ix(3, 3)]);
    expect(getBuildingFootprint(W2, 'bed', { x: 2, y: 3 }, 3, bcfg)).toEqual([ix(2, 3), ix(3, 3)]);
    expect(getBuildingFootprint(W2, 'woodGenerator', { x: 4, y: 4 }, 0, bcfg)).toEqual([ix(4, 4), ix(5, 4), ix(4, 5), ix(5, 5)]);
    expect(getBuildingFootprint(W2, 'woodGenerator', { x: 11, y: 4 }, 0, bcfg)).toBeNull();
    expect(getBuildingFootprint(W2, 'bed', { x: 0, y: 9 }, 0, bcfg)).toBeNull();
    expect(getBuildingFootprint(W2, 'heater', { x: -1, y: 0 }, 0, bcfg)).toBeNull();
  });

  it('MAP-51 embed sides: front = facing neighbour (0 up, 1 right, 2 down, 3 left), back = opposite, -1 off the grid', () => {
    expect(getEmbedSides(W2, ix(3, 3), 0)).toEqual({ front: ix(3, 2), back: ix(3, 4) });
    expect(getEmbedSides(W2, ix(3, 3), 1)).toEqual({ front: ix(4, 3), back: ix(2, 3) });
    expect(getEmbedSides(W2, ix(3, 3), 2)).toEqual({ front: ix(3, 4), back: ix(3, 2) });
    expect(getEmbedSides(W2, ix(3, 3), 3)).toEqual({ front: ix(2, 3), back: ix(4, 3) });
    expect(getEmbedSides(W2, ix(3, 0), 0)).toEqual({ front: -1, back: ix(3, 1) });
    expect(getEmbedSides(W2, ix(11, 5), 1)).toEqual({ front: -1, back: ix(10, 5) });
  });
});

describe('MAP-53 building blueprint placement', () => {
  // wall (5,2), completed generator (5,4)-(6,5), wall blueprint (8,2), battery blueprint (8,4)-(8,5), panel blueprint (0,9)
  const M = (() => {
    let m = withBuilding(withStructures(W2, [['wall', 5, 2]]), 'woodGenerator', 5, 4);
    m = placeBlueprints(m, 'wall', [{ x: 8, y: 2 }], mcfg, bcfg).map;
    m = placeBuildingBlueprint(m, 'battery', { x: 8, y: 4 }, 0, mcfg, bcfg).map;
    m = placeBuildingBlueprint(m, 'powerPanel', { x: 0, y: 9 }, 0, mcfg, bcfg).map;
    return deepFreeze(m);
  })();

  it('MAP-53 an accepted building: key building:<anchor>, rotation kept, lastPlacement, no grid copy, flags kept', () => {
    const r = placeBuildingBlueprint(W2, 'bed', { x: 2, y: 2 }, 1, mcfg, bcfg);
    expect(r.placed).toBe('building:26');
    expect(r.rejected).toBeNull();
    expect(r.map.blueprints['building:26']).toEqual({ kind: 'bed', tile: 26, rotation: 1, delivered: {}, workDone: 0 });
    expect(r.map.lastPlacement).toEqual(['building:26']);
    expect(r.map.dirtyFlags).toBe(W2.dirtyFlags);
    expect(r.map.structures).toBe(W2.structures);
    expect(r.map.buildingIdByTile).toBe(W2.buildingIdByTile);
    expect(r.map.buildingsById).toBe(W2.buildingsById);
  });

  it('MAP-53 rejection reasons (first failing check): invalidRotation, outOfBounds, naturalObject, layerOccupied, blueprintExists, maxPerBase, embedSideBlocked', () => {
    const cases: Array<[BuildingKindId, number, number, number, string]> = [
      ['woodGenerator', 2, 2, 1, 'invalidRotation'], // not rotatable
      ['bed', 2, 2, 4, 'invalidRotation'],
      ['bed', 2, 2, 0.5, 'invalidRotation'],
      ['bed', 2, 2, -1, 'invalidRotation'],
      ['woodGenerator', 11, 9, 1, 'invalidRotation'], // also out of bounds: rotation is checked first
      ['woodGenerator', 11, 0, 0, 'outOfBounds'],
      ['bed', 3, 9, 0, 'outOfBounds'],
      ['woodGenerator', 8, 6, 0, 'naturalObject'], // covers the rock hill at (9,7) (PR-AC MAP-82: a tree is accepted)
      ['bed', 5, 1, 0, 'layerOccupied'], // covers the wall at (5,2)
      ['bed', 6, 3, 0, 'layerOccupied'], // covers the completed generator at (6,4)
      ['bed', 8, 1, 0, 'blueprintExists'], // covers the wall blueprint at (8,2)
      ['heater', 8, 5, 0, 'blueprintExists'], // a non-anchor tile of the battery blueprint
      ['powerPanel', 2, 8, 0, 'maxPerBase'], // one panel blueprint already exists
      ['cooler', 3, 0, 0, 'embedSideBlocked'], // front (3,-1) off the grid
      ['cooler', 5, 3, 0, 'embedSideBlocked'], // front (5,2) is a wall
      ['vent', 9, 6, 0, 'embedSideBlocked'], // back (9,7) is a rock hill
    ];
    for (const [kind, x, y, rotation, reason] of cases) {
      const r = placeBuildingBlueprint(M, kind, { x, y }, rotation, mcfg, bcfg);
      expect(r.rejected, `${kind} (${x},${y}) r${rotation}`).toBe(reason);
      expect(r.placed).toBeNull();
      expect(r.map).toBe(M);
    }
    // Accepted counterparts.
    expect(placeBuildingBlueprint(M, 'cooler', { x: 5, y: 3 }, 1, mcfg, bcfg).placed).toBe(`building:${ix(5, 3)}`);
    expect(placeBuildingBlueprint(M, 'vent', { x: 9, y: 6 }, 1, mcfg, bcfg).placed).toBe(`building:${ix(9, 6)}`);
    expect(placeBuildingBlueprint(M, 'bed', { x: 2, y: 2 }, 3, mcfg, bcfg).placed).toBe(`building:${ix(2, 2)}`);
  });

  it('MAP-53 maxPerBase counts completed buildings too', () => {
    const built = withBuilding(W2, 'powerPanel', 0, 9);
    expect(placeBuildingBlueprint(built, 'powerPanel', { x: 3, y: 3 }, 0, mcfg, bcfg).rejected).toBe('maxPerBase');
    const unlimited = withSpec('powerPanel', { maxPerBase: null });
    expect(placeBuildingBlueprint(built, 'powerPanel', { x: 3, y: 3 }, 0, mcfg, unlimited).rejected).toBeNull();
  });

  it('MAP-21/53 building-layer exclusivity: walls / doors cannot go on buildings or building blueprints; floor, roof, wire can', () => {
    const r = placeBlueprints(M, 'door', [{ x: 5, y: 4 }, { x: 8, y: 5 }, { x: 8, y: 4 }], mcfg, bcfg);
    expect(r.rejected).toEqual([
      { tile: { x: 5, y: 4 }, reason: 'layerOccupied' },
      { tile: { x: 8, y: 5 }, reason: 'blueprintExists' },
      { tile: { x: 8, y: 4 }, reason: 'blueprintExists' },
    ]);
    for (const kind of ['floor', 'roof', 'wire'] as const) {
      expect(placeBlueprints(M, kind, [{ x: 5, y: 4 }, { x: 8, y: 5 }], mcfg, bcfg).placed, kind).toEqual([
        blueprintKey(bcfg.structures[kind].layer, ix(5, 4)),
        blueprintKey(bcfg.structures[kind].layer, ix(8, 5)),
      ]);
    }
  });

  it('MAP-55 wires use their own layer: allowed under walls and buildings, not on natural objects, one per tile', () => {
    // PR-AC MAP-82: the natural object is the rock hill at (9,7) — a tree now takes a wire (auto-cleared).
    const r = placeBlueprints(M, 'wire', [{ x: 5, y: 2 }, { x: 9, y: 7 }, { x: 5, y: 2 }, { x: 0, y: 3 }], mcfg, bcfg);
    expect(r.placed).toEqual(['wire:29', 'wire:36']);
    expect(r.rejected).toEqual([
      { tile: { x: 9, y: 7 }, reason: 'naturalObject' },
      { tile: { x: 5, y: 2 }, reason: 'blueprintExists' },
    ]);
    const built = completeBlueprint(r.map, 'wire:29', bcfg);
    expect(built.structures.wire[29]).toBe('wire');
    expect(built.structures.building[29]).toBe('wall');
    expect(placeBlueprints(built, 'wire', [{ x: 5, y: 2 }], mcfg, bcfg).rejected[0]?.reason).toBe('layerOccupied');
    expect(isTilePassable(withStructures(W2, [['wire', 3, 3]]), ix(3, 3), mcfg, bcfg)).toBe(true);
  });
});

describe('MAP-22/23/27/52 building blueprint cancel, undo and completion', () => {
  it('MAP-22 a building blueprint is cancelled from any footprint tile, once, in the building slot of the first covering tile', () => {
    let m = placeBuildingBlueprint(W2, 'bed', { x: 2, y: 2 }, 0, mcfg, bcfg).map; // (2,2)-(2,3)
    m = placeBlueprints(m, 'floor', [{ x: 2, y: 3 }], mcfg, bcfg).map;
    // PR-R MAP-73: a roof needs a completed support within rangeTiles — a wall at (0,4) (distance √8) holds it.
    expect(placeBlueprints(m, 'roof', [{ x: 2, y: 2 }], mcfg, bcfg).rejected[0]?.reason).toBe('roofUnsupported');
    m = placeBlueprints(withStructures(m, [['wall', 0, 4]]), 'roof', [{ x: 2, y: 2 }], mcfg, bcfg).map;
    const r = cancelBlueprints(m, [{ x: 2, y: 3 }, { x: 2, y: 2 }], bcfg);
    expect(r.cancelled.map((b) => [b.kind, b.tile])).toEqual([
      ['bed', ix(2, 2)],
      ['floor', ix(2, 3)],
      ['roof', ix(2, 2)],
    ]);
    expect(r.map.blueprints).toEqual({});
  });

  it('MAP-23 undo cancels the last building blueprint', () => {
    const m = placeBuildingBlueprint(W2, 'woodGenerator', { x: 3, y: 3 }, 0, mcfg, bcfg).map;
    const r = undoLastPlacement(m, bcfg);
    expect(r.cancelled.map((b) => b.kind)).toEqual(['woodGenerator']);
    expect(r.map.blueprints).toEqual({});
  });

  it('MAP-25 building blueprints read cost / work / skill hurdle from the building registry', () => {
    const m = placeBuildingBlueprint(W2, 'woodGenerator', { x: 3, y: 3 }, 0, mcfg, bcfg).map;
    const bp = m.blueprints[`building:${ix(3, 3)}`];
    if (bp === undefined) throw new Error('setup');
    expect(getMissingCost(bp, bcfg)).toEqual(bcfg.buildings.woodGenerator.cost);
    expect(getBlueprintWork(bp, bcfg)).toBe(bcfg.buildings.woodGenerator.workTicks);
    expect(getBlueprintSkillHurdle(bp, bcfg)).toBe(bcfg.buildings.woodGenerator.skillHurdle);
    const wallBp = placeBlueprints(W2, 'wall', [{ x: 0, y: 0 }], mcfg, bcfg).map.blueprints['building:0'];
    if (wallBp === undefined) throw new Error('setup');
    expect(getBlueprintSkillHurdle(wallBp, bcfg)).toBe(bcfg.structures.wall.skillHurdle);
  });

  it('MAP-27/52 completion adds a building instance and a new occupancy cache; ids count up', () => {
    const p1 = placeBuildingBlueprint(W2, 'woodGenerator', { x: 4, y: 4 }, 0, mcfg, bcfg);
    const done1 = completeBlueprint(p1.map, p1.placed ?? '', bcfg);
    expect(done1.blueprints).toEqual({});
    expect(done1.buildingsById).toEqual({
      1: { id: 1, kind: 'woodGenerator', anchorTile: ix(4, 4), rotation: 0, enabled: true, state: {} },
    });
    expect(done1.nextBuildingSeq).toBe(2);
    expect(done1.buildingIdByTile).not.toBe(p1.map.buildingIdByTile);
    expect(W2.buildingIdByTile.every((v) => v === -1)).toBe(true); // input untouched
    const covered = [ix(4, 4), ix(5, 4), ix(4, 5), ix(5, 5)];
    done1.buildingIdByTile.forEach((v, i) => expect(v).toBe(covered.includes(i) ? 1 : -1));
    expect(done1.structures).toBe(W2.structures);
    expect(done1.terrain).toBe(W2.terrain);

    const p2 = placeBuildingBlueprint(done1, 'bed', { x: 7, y: 4 }, 1, mcfg, bcfg);
    const done2 = completeBlueprint(p2.map, p2.placed ?? '', bcfg);
    expect(done2.buildingsById[2]).toEqual({ id: 2, kind: 'bed', anchorTile: ix(7, 4), rotation: 1, enabled: true, state: {} });
    expect(done2.buildingIdByTile[ix(8, 4)]).toBe(2);
    expect(getBuildingAt(done2, ix(5, 5))).toEqual(done2.buildingsById[1]);
    expect(getBuildingAt(done2, ix(8, 4))?.id).toBe(2);
    expect(getBuildingAt(done2, ix(0, 0))).toBeNull();
    expect(getBuildingAt(done2, -1)).toBeNull();
    // MAP-52: the load-time rebuild equals the incrementally kept cache.
    expect(computeBuildingIdByTile(done2, bcfg)).toEqual(done2.buildingIdByTile);
  });

  it('MAP-52 computeBuildingIdByTile rejects unknown kinds, footprints off the grid and overlaps with invalidSave', () => {
    const bad = (buildingsById: MapState['buildingsById']): MapState => ({ ...W2, buildingsById });
    const inst = { enabled: true, state: {} } as const;
    expect(() =>
      computeBuildingIdByTile(bad({ 1: { ...inst, id: 1, kind: 'nope' as BuildingKindId, anchorTile: 0, rotation: 0 } }), bcfg),
    ).toThrow('invalidSave');
    expect(() =>
      computeBuildingIdByTile(bad({ 1: { ...inst, id: 1, kind: 'woodGenerator', anchorTile: ix(11, 9), rotation: 0 } }), bcfg),
    ).toThrow('invalidSave');
    expect(() =>
      computeBuildingIdByTile(
        bad({
          1: { ...inst, id: 1, kind: 'woodGenerator', anchorTile: ix(2, 2), rotation: 0 },
          2: { ...inst, id: 2, kind: 'heater', anchorTile: ix(3, 3), rotation: 0 },
        }),
        bcfg,
      ),
    ).toThrow('invalidSave');
  });
});

describe('MAP-30/54 buildings: passability, footprints and access tiles', () => {
  const m = withBuilding(withBuilding(W2, 'woodGenerator', 4, 4), 'bed', 8, 1, 0);

  it('MAP-30 an impassable building blocks every footprint tile; a passable one (bed) and blueprints do not', () => {
    for (const t of [ix(4, 4), ix(5, 4), ix(4, 5), ix(5, 5)]) expect(isTilePassable(m, t, mcfg, bcfg)).toBe(false);
    expect(isTilePassable(m, ix(8, 1), mcfg, bcfg)).toBe(true);
    expect(isTilePassable(m, ix(8, 2), mcfg, bcfg)).toBe(true);
    const bp = placeBuildingBlueprint(W2, 'woodGenerator', { x: 4, y: 4 }, 0, mcfg, bcfg).map;
    expect(isTilePassable(bp, ix(4, 4), mcfg, bcfg)).toBe(true);
  });

  it('MAP-54 access tiles of one tile = its passable 4-neighbours in the order up, left, right, down', () => {
    expect(getAccessTiles(W2, [ix(3, 3)], mcfg, bcfg)).toEqual([ix(3, 2), ix(2, 3), ix(4, 3), ix(3, 4)]);
    expect(getAccessTiles(W2, [ix(1, 2)], mcfg, bcfg)).toEqual([ix(1, 1), ix(0, 2), ix(2, 2), ix(1, 3)]); // trees are passable
    expect(getAccessTiles(W2, [ix(9, 6)], mcfg, bcfg)).toEqual([ix(9, 5), ix(8, 6), ix(10, 6)]); // rock hill below
    expect(getAccessTiles(W2, [0], mcfg, bcfg)).toEqual([1, 12]);
  });

  it('MAP-54 access tiles of a footprint: passable tiles around it, outside it, ascending, no duplicates', () => {
    const blocked = withStructures(m, [['wall', 6, 4]]);
    expect(getAccessTiles(blocked, getTargetFootprint(blocked, ix(5, 5), bcfg), mcfg, bcfg)).toEqual([
      ix(4, 3),
      ix(5, 3),
      ix(3, 4),
      ix(3, 5),
      ix(6, 5),
      ix(4, 6),
      ix(5, 6),
    ]);
  });

  it('MAP-54 target / blueprint footprints', () => {
    expect(getTargetFootprint(m, ix(5, 5), bcfg)).toEqual([ix(4, 4), ix(5, 4), ix(4, 5), ix(5, 5)]);
    expect(getTargetFootprint(m, ix(0, 0), bcfg)).toEqual([0]);
    const bp = placeBuildingBlueprint(W2, 'bed', { x: 2, y: 2 }, 1, mcfg, bcfg).map.blueprints[`building:${ix(2, 2)}`];
    const wall = placeBlueprints(W2, 'wall', [{ x: 0, y: 0 }], mcfg, bcfg).map.blueprints['building:0'];
    if (bp === undefined || wall === undefined) throw new Error('setup');
    expect(getBlueprintFootprint(W2, bp, bcfg)).toEqual([ix(2, 2), ix(3, 2)]);
    expect(getBlueprintFootprint(W2, wall, bcfg)).toEqual([0]);
  });
});

describe('MAP-24/25/26 demolishing buildings', () => {
  // bed (2,2)-(2,3) over a floor at (2,3); wood generator (5,5)-(6,6)
  const m = withBuilding(withBuilding(withStructures(W2, [['floor', 2, 3]]), 'bed', 2, 2, 0), 'woodGenerator', 5, 5);

  it('MAP-24 demolish on any footprint tile is stored on the anchor; a second tile of the same building is alreadyDesignated', () => {
    const d = designate(m, 'demolish', [{ x: 2, y: 3 }, { x: 2, y: 2 }, { x: 6, y: 6 }], mcfg);
    expect(d.added).toEqual([ix(2, 2), ix(5, 5)]);
    expect(d.rejected).toEqual([{ tile: { x: 2, y: 2 }, reason: 'alreadyDesignated' }]);
    expect(d.map.designations[String(ix(2, 2))]).toEqual({ kind: 'demolish', tile: ix(2, 2), workDone: 0 });
    expect(d.map.designations[String(ix(2, 3))]).toBeUndefined();
  });

  it('MAP-25 demolish work of a building = workTicks x workRatio (structures under it are not counted)', () => {
    const d = designate(m, 'demolish', [{ x: 2, y: 3 }], mcfg).map;
    expect(getDesignationWork(d, ix(2, 2), mcfg, bcfg)).toBeCloseTo(bcfg.buildings.bed.workTicks * bcfg.demolish.workRatio, 9);
  });

  it('MAP-26/28 demolishing a building removes only it, refunds floor(cost x refundRatio) and raises its flags', () => {
    const d = designate(m, 'demolish', [{ x: 2, y: 3 }, { x: 6, y: 5 }], mcfg).map;
    const bed = completeHarvest(d, ix(2, 2), mcfg, bcfg);
    expect(bed.yields).toEqual({ wood: Math.floor((bcfg.buildings.bed.cost.wood ?? 0) * bcfg.demolish.refundRatio) });
    expect(bed.map.structures.floor[ix(2, 3)]).toBe('floor'); // the floor under the bed stays
    expect(getBuildingAt(bed.map, ix(2, 3))).toBeNull();
    expect(Object.values(bed.map.buildingsById).map((b) => b.kind)).toEqual(['woodGenerator']);
    expect(bed.map.dirtyFlags).toEqual(CLEAN); // passable furniture
    expect(bed.map.nextBuildingSeq).toBe(m.nextBuildingSeq);
    const table = completeHarvest(bed.map, ix(5, 5), mcfg, bcfg);
    expect(table.map.dirtyFlags).toEqual(ALL_DIRTY);
    expect(table.map.buildingIdByTile.every((v) => v === -1)).toBe(true);
    expect(table.map.buildingsById).toEqual({});
  });
});

