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
    for (const id of ['berryBush', 'geyser', 'shelterHatch'] as const) {
      const i = W0.map.objects.findIndex((o) => o === id);
      if (i >= 0) expect(objectSheetModel(W0, i, cfg)).toBeNull();
    }
    expect(objectSheetModel(W0, -1, cfg)).toBeNull();
    expect(objectSheetModel(W0, WIDTH * W0.map.height, cfg)).toBeNull();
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

describe('view-state tap (UX-10 + 1.5-week transitional colonist controls)', () => {
  const C1: TargetRef = { kind: 'colonist', id: 'c1' };
  const OBJ: TargetRef = { kind: 'object', tile: TREE };
  const tile = pos(TREE);

  it('T1 tapping a colonist selects it; tapping the selected colonist again deselects it (toggle)', () => {
    expect(viewTap({ picked: 'c2', tile, objectTile: null, target: null })).toEqual({ kind: 'selectColonist', id: 'c2' });
    expect(viewTap({ picked: 'c2', tile, objectTile: null, target: C1 })).toEqual({ kind: 'selectColonist', id: 'c2' });
    expect(viewTap({ picked: 'c2', tile, objectTile: TREE, target: OBJ })).toEqual({ kind: 'selectColonist', id: 'c2' });
    expect(viewTap({ picked: 'c1', tile, objectTile: null, target: C1 })).toEqual({ kind: 'deselect' });
  });

  it('T2 with a colonist selected, any other in-map tap moves it (empty ground move kept until ORD-38)', () => {
    expect(viewTap({ picked: null, tile, objectTile: TREE, target: C1 })).toEqual({ kind: 'move', id: 'c1', tile });
    expect(viewTap({ picked: null, tile, objectTile: null, target: C1 })).toEqual({ kind: 'move', id: 'c1', tile });
  });

  it('T3 without a selected colonist, tapping an object opens its sheet; the same object again closes it', () => {
    expect(viewTap({ picked: null, tile, objectTile: TREE, target: null })).toEqual({ kind: 'openObject', tile: TREE });
    expect(viewTap({ picked: null, tile: pos(ROCK), objectTile: ROCK, target: OBJ })).toEqual({ kind: 'openObject', tile: ROCK });
    expect(viewTap({ picked: null, tile, objectTile: TREE, target: OBJ })).toEqual({ kind: 'deselect' });
  });

  it('T4/T5 an empty tap closes the current sheet, otherwise does nothing', () => {
    expect(viewTap({ picked: null, tile, objectTile: null, target: OBJ })).toEqual({ kind: 'deselect' });
    expect(viewTap({ picked: null, tile: null, objectTile: null, target: C1 })).toEqual({ kind: 'deselect' });
    expect(viewTap({ picked: null, tile, objectTile: null, target: null })).toEqual({ kind: 'none' });
    expect(viewTap({ picked: null, tile: null, objectTile: null, target: null })).toEqual({ kind: 'none' });
  });
});
