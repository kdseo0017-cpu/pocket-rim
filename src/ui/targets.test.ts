import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../data/worldConfig';
import { designate, getRuinClusterTiles } from '../sim/map';
import type { MapObjectId, TileIndex, TilePos } from '../sim/map/types';
import { createWorld } from '../sim/world';
import type { WorldState } from '../sim/world/types';
import { objectSheetCommands, objectSheetModel, viewTap } from './targets';
import type { ObjectSheetModel, TargetRef } from './types';

const cfg = SIM_CONFIG;
const W0 = createWorld(77, cfg);
const WIDTH = W0.map.width;
const pos = (i: TileIndex): TilePos => ({ x: i % WIDTH, y: Math.floor(i / WIDTH) });

function firstTileOf(world: WorldState, id: MapObjectId, accept: (i: TileIndex) => boolean = () => true): TileIndex {
  const i = world.map.objects.findIndex((o, index) => o === id && accept(index));
  if (i < 0) throw new Error(`no ${id} on the fixture map`);
  return i;
}

const TREE = firstTileOf(W0, 'tree');
const ROCK = firstTileOf(W0, 'rockHill');
const VEIN = firstTileOf(W0, 'steelVein');
const RUIN = firstTileOf(W0, 'ruin', (i) => getRuinClusterTiles(W0.map, i).length >= 2);
const CLUSTER = getRuinClusterTiles(W0.map, RUIN);

describe('P0-08 object sheet model (UX-10: tree / rock / ruin -> 1-tap designation)', () => {
  it('objects with a harvest spec get a sheet with the designation kind and yield from config', () => {
    for (const tile of [TREE, ROCK, VEIN, RUIN]) {
      const object = W0.map.objects[tile] as MapObjectId;
      const harvest = cfg.map.objects[object].harvest;
      const m = objectSheetModel(W0, tile, cfg);
      expect(m).not.toBeNull();
      expect(m?.tile).toBe(tile);
      expect(m?.object).toBe(object);
      expect(m?.designation).toBe(harvest?.designation);
      expect(m?.yield).toEqual(harvest?.yield);
      expect(m?.designated).toBe(false);
    }
  });

  it('no sheet for empty tiles, objects without a harvest spec and out-of-range indices', () => {
    const empty = W0.map.objects.findIndex((o) => o === null);
    expect(objectSheetModel(W0, empty, cfg)).toBeNull();
    // W2-2: a berry bush now has a 1-tap [채집] (forage) sheet; its yield is FoodConfig.forage (map yield {}).
    const bush = W0.map.objects.findIndex((o) => o === 'berryBush');
    expect(bush).toBeGreaterThanOrEqual(0);
    expect(objectSheetModel(W0, bush, cfg)).toMatchObject({ object: 'berryBush', designation: 'forage', yield: {} });
    for (const id of ['orbitalBeamNode', 'shelterHatch'] as const) {
      // Every tile of the object (all 4 footprint tiles of each 2x2 orbital beam node, MAP-10).
      const tiles = W0.map.objects.flatMap((o, i) => (o === id ? [i] : []));
      expect(tiles.length, id).toBeGreaterThan(0);
      for (const i of tiles) expect(objectSheetModel(W0, i, cfg)).toBeNull();
    }
    expect(objectSheetModel(W0, -1, cfg)).toBeNull();
    expect(objectSheetModel(W0, WIDTH * W0.map.height, cfg)).toBeNull();
  });

  it('PR-W3-0 bedrock (MAP-03: harvest null) opens no object sheet — read from config, no id check', () => {
    expect(cfg.map.objects.bedrock.harvest).toBeNull();
    const tile = W0.map.objects.findIndex((o) => o === null);
    const objects = [...W0.map.objects];
    objects[tile] = 'bedrock';
    const world: WorldState = { ...W0, map: { ...W0.map, objects } };
    expect(objectSheetModel(world, tile, cfg)).toBeNull();
  });

  it('ruins carry their whole cluster and its undesignated tiles (ascending); other objects empty lists', () => {
    const m = objectSheetModel(W0, RUIN, cfg) as ObjectSheetModel;
    expect(m.clusterTiles).toEqual(CLUSTER);
    expect(m.clusterOpenTiles).toEqual(CLUSTER);
    const tree = objectSheetModel(W0, TREE, cfg) as ObjectSheetModel;
    expect(tree.clusterTiles).toEqual([]);
    expect(tree.clusterOpenTiles).toEqual([]);
  });

  it('reflects existing designations (tile + cluster count)', () => {
    const other = CLUSTER.find((i) => i !== RUIN) as TileIndex;
    const map = designate(W0.map, 'deconstruct', [pos(RUIN), pos(other)], cfg.map).map;
    const world: WorldState = { ...W0, map };
    const m = objectSheetModel(world, RUIN, cfg) as ObjectSheetModel;
    expect(m.designated).toBe(true);
    expect(m.clusterOpenTiles).toEqual(CLUSTER.filter((i) => i !== RUIN && i !== other));
  });

  it('never mutates the world', () => {
    const frozen = JSON.stringify(W0.map.designations);
    objectSheetModel(W0, RUIN, cfg);
    expect(JSON.stringify(W0.map.designations)).toBe(frozen);
  });
});

describe('P0-08 object sheet commands', () => {
  it('designate: one designateHarvest for the tapped tile', () => {
    const m = objectSheetModel(W0, TREE, cfg) as ObjectSheetModel;
    expect(objectSheetCommands(m, 'designate', WIDTH)).toEqual([
      { type: 'designateHarvest', designation: 'chop', tiles: [pos(TREE)] },
    ]);
  });

  it('designateCluster: the undesignated cluster tiles in ascending order; [] when all are designated or not a ruin', () => {
    const m = objectSheetModel(W0, RUIN, cfg) as ObjectSheetModel;
    expect(objectSheetCommands(m, 'designateCluster', WIDTH)).toEqual([
      { type: 'designateHarvest', designation: 'deconstruct', tiles: CLUSTER.map(pos) },
    ]);
    const first = CLUSTER[0] as TileIndex;
    const partial = designate(W0.map, 'deconstruct', [pos(first)], cfg.map).map;
    const mp = objectSheetModel({ ...W0, map: partial }, RUIN, cfg) as ObjectSheetModel;
    expect(objectSheetCommands(mp, 'designateCluster', WIDTH)).toEqual([
      { type: 'designateHarvest', designation: 'deconstruct', tiles: CLUSTER.filter((i) => i !== first).map(pos) },
    ]);
    const all = designate(W0.map, 'deconstruct', CLUSTER.map(pos), cfg.map).map;
    const ma = objectSheetModel({ ...W0, map: all }, RUIN, cfg) as ObjectSheetModel;
    expect(objectSheetCommands(ma, 'designateCluster', WIDTH)).toEqual([]);
    const tree = objectSheetModel(W0, TREE, cfg) as ObjectSheetModel;
    expect(objectSheetCommands(tree, 'designateCluster', WIDTH)).toEqual([]);
  });

  it('cancel: cancelDesignations for the tapped tile', () => {
    const m = objectSheetModel(W0, ROCK, cfg) as ObjectSheetModel;
    expect(objectSheetCommands(m, 'cancel', WIDTH)).toEqual([{ type: 'cancelDesignations', tiles: [pos(ROCK)] }]);
  });
});

describe('view-state tap (UX-10 + OQ-124: a target tap switches the sheet, an empty tap closes it)', () => {
  const C1: TargetRef = { kind: 'colonist', id: 'c1' };
  const OBJ: TargetRef = { kind: 'object', tile: TREE };
  const B7: TargetRef = { kind: 'building', id: 7 };
  const R3: TargetRef = { kind: 'room', roomId: 3 };
  const tile = pos(TREE);
  const none = { picked: null, tile, objectTile: null, buildingId: null, roomId: null } as const;

  it('T1 tapping a colonist selects it from any sheet; tapping the selected colonist again deselects it', () => {
    for (const target of [null, C1, OBJ, B7, R3]) {
      expect(viewTap({ ...none, picked: 'c2', objectTile: TREE, buildingId: 7, roomId: 3, target })).toEqual({ kind: 'selectColonist', id: 'c2' });
    }
    expect(viewTap({ ...none, picked: 'c1', target: C1 })).toEqual({ kind: 'deselect' });
  });

  it('OQ-124: with a colonist selected, a ground tap never moves it (the transitional move rule is gone)', () => {
    expect(viewTap({ ...none, target: C1 })).toEqual({ kind: 'deselect' });
    expect(viewTap({ ...none, objectTile: TREE, target: C1 })).toEqual({ kind: 'openObject', tile: TREE });
    expect(viewTap({ ...none, buildingId: 7, target: C1 })).toEqual({ kind: 'openBuilding', id: 7 });
    expect(viewTap({ ...none, roomId: 3, target: C1 })).toEqual({ kind: 'openRoom', roomId: 3 });
  });

  it('W2-2 a zone tile opens its zone sheet: after colonist / building / object, before room; the same zone closes it', () => {
    const Z4: TargetRef = { kind: 'zone', id: 4 };
    expect(viewTap({ ...none, zoneId: 4, roomId: 3, target: null })).toEqual({ kind: 'openZone', id: 4 });
    expect(viewTap({ ...none, buildingId: 7, zoneId: 4, target: null })).toEqual({ kind: 'openBuilding', id: 7 });
    expect(viewTap({ ...none, objectTile: TREE, zoneId: 4, target: null })).toEqual({ kind: 'openObject', tile: TREE });
    expect(viewTap({ ...none, picked: 'c2', zoneId: 4, target: null })).toEqual({ kind: 'selectColonist', id: 'c2' });
    expect(viewTap({ ...none, zoneId: 4, target: Z4 })).toEqual({ kind: 'deselect' });
    expect(viewTap({ ...none, zoneId: 5, target: Z4 })).toEqual({ kind: 'openZone', id: 5 });
    expect(viewTap({ ...none, zoneId: 4, target: C1 })).toEqual({ kind: 'openZone', id: 4 });
    // Absent / null zoneId (callers before W2-2) behaves as before.
    expect(viewTap({ ...none, zoneId: null, target: Z4 })).toEqual({ kind: 'deselect' });
    expect(viewTap({ ...none, target: null })).toEqual({ kind: 'none' });
  });

  it('T2 a completed building opens its sheet (before the object and room underneath); the same building closes it', () => {
    expect(viewTap({ ...none, buildingId: 7, roomId: 3, target: null })).toEqual({ kind: 'openBuilding', id: 7 });
    expect(viewTap({ ...none, buildingId: 7, target: OBJ })).toEqual({ kind: 'openBuilding', id: 7 });
    expect(viewTap({ ...none, buildingId: 8, target: B7 })).toEqual({ kind: 'openBuilding', id: 8 });
    expect(viewTap({ ...none, buildingId: 7, roomId: 3, target: B7 })).toEqual({ kind: 'deselect' });
  });

  it('T3 an object opens its sheet from any sheet; the same object again closes it', () => {
    expect(viewTap({ ...none, objectTile: TREE, target: null })).toEqual({ kind: 'openObject', tile: TREE });
    expect(viewTap({ ...none, tile: pos(ROCK), objectTile: ROCK, target: OBJ })).toEqual({ kind: 'openObject', tile: ROCK });
    expect(viewTap({ ...none, objectTile: TREE, target: B7 })).toEqual({ kind: 'openObject', tile: TREE });
    expect(viewTap({ ...none, objectTile: TREE, target: OBJ })).toEqual({ kind: 'deselect' });
  });

  it('T4 an indoor room floor opens the room sheet; the same room again closes it', () => {
    expect(viewTap({ ...none, roomId: 3, target: null })).toEqual({ kind: 'openRoom', roomId: 3 });
    expect(viewTap({ ...none, roomId: 3, target: OBJ })).toEqual({ kind: 'openRoom', roomId: 3 });
    expect(viewTap({ ...none, roomId: 4, target: R3 })).toEqual({ kind: 'openRoom', roomId: 4 });
    expect(viewTap({ ...none, roomId: 3, target: R3 })).toEqual({ kind: 'deselect' });
  });

  it('T5 an empty ground tap closes the current sheet, otherwise does nothing', () => {
    for (const target of [C1, OBJ, B7, R3]) expect(viewTap({ ...none, target })).toEqual({ kind: 'deselect' });
    expect(viewTap({ ...none, tile: null, target: C1 })).toEqual({ kind: 'deselect' });
    expect(viewTap({ ...none, target: null })).toEqual({ kind: 'none' });
    expect(viewTap({ ...none, tile: null, target: null })).toEqual({ kind: 'none' });
  });
});
