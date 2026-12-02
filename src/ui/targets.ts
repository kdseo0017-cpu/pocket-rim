/**
 * Field target model (UX-10): object slim sheet, its commands, and the default-view tap decision.
 * Pure functions: they read WorldState / config and return new models or SimCommands, never mutating.
 */

import { getRuinClusterTiles } from '../sim/map';
import type { TileIndex, TilePos } from '../sim/map/types';
import type { SimCommand, SimConfig, WorldState } from '../sim/world/types';
import type { ObjectSheetAction, ObjectSheetModel, ViewTapInput, ViewTapResult } from './types';

const toPos = (tile: TileIndex, mapWidth: number): TilePos => ({
  x: tile % mapWidth,
  y: Math.floor(tile / mapWidth),
});

/**
 * Object sheet for the harvestable object at `tile`, or null for out-of-range / empty tiles and
 * objects whose `MapObjectSpec.harvest` is null.
 */
export function objectSheetModel(world: WorldState, tile: TileIndex, config: SimConfig): ObjectSheetModel | null {
  const { map } = world;
  if (tile < 0 || tile >= map.width * map.height) return null;

  const object = map.objects[tile];
  if (object === null || object === undefined) return null;

  const harvest = config.map.objects[object].harvest;
  if (harvest === null) return null;

  const clusterTiles: readonly TileIndex[] = object === 'ruin' ? getRuinClusterTiles(map, tile) : [];
  const clusterOpenTiles = clusterTiles.filter((i) => map.designations[String(i)] === undefined);

  return {
    tile,
    object,
    designation: harvest.designation,
    designated: map.designations[String(tile)] !== undefined,
    clusterTiles,
    clusterOpenTiles,
    yield: harvest.yield,
  };
}

/** SimCommands for one object sheet verb; no commands when there is nothing to designate. */
export function objectSheetCommands(
  model: ObjectSheetModel,
  action: ObjectSheetAction,
  mapWidth: number,
): SimCommand[] {
  switch (action) {
    case 'designate':
      return [{ type: 'designateHarvest', designation: model.designation, tiles: [toPos(model.tile, mapWidth)] }];
    case 'designateCluster':
      if (model.clusterOpenTiles.length === 0) return [];
      return [
        {
          type: 'designateHarvest',
          designation: model.designation,
          tiles: model.clusterOpenTiles.map((tile) => toPos(tile, mapWidth)),
        },
      ];
    case 'cancel':
      return [{ type: 'cancelDesignations', tiles: [toPos(model.tile, mapWidth)] }];
  }
}

/**
 * Default-view tap (UX-10 + 1.5-week transitional colonist controls):
 * T1 colonist tap selects / toggles, T2 selected colonist + tap moves, T3 object tap opens / toggles the
 * sheet, T4 any other tap closes the sheet, T5 otherwise nothing.
 */
export function viewTap(input: ViewTapInput): ViewTapResult {
  const { picked, tile, objectTile, target } = input;

  if (picked !== null) {
    if (target !== null && target.kind === 'colonist' && target.id === picked) return { kind: 'deselect' };
    return { kind: 'selectColonist', id: picked };
  }

  if (target !== null && target.kind === 'colonist' && tile !== null) {
    return { kind: 'move', id: target.id, tile };
  }

  if ((target === null || target.kind !== 'colonist') && objectTile !== null) {
    if (target !== null && target.kind === 'object' && target.tile === objectTile) return { kind: 'deselect' };
    return { kind: 'openObject', tile: objectTile };
  }

  if (target !== null) return { kind: 'deselect' };
  return { kind: 'none' };
}
