/**
 * Field target model (UX-10): object slim sheet, its commands, and the default-view tap decision.
 * Pure functions: they read WorldState / config and return new models or SimCommands, never mutating.
 */

import { getRuinClusterTiles, isTileUnderBlueprint } from '../sim/map';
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
    // PR-AC MAP-82 ⑦ (review fix 2026-12-15): a blueprint waits for this plant (property read, ARCH-18).
    awaitedByBlueprint:
      config.map.objects[object].clearForBuild === true && isTileUnderBlueprint(map, tile, config.build),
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
    case 'cancel': {
      const tiles = [toPos(model.tile, mapWidth)];
      // PR-AC MAP-82 ⑦ (review fix 2026-12-15): like the tray [취소] tool — a plant under a blueprint takes its
      // blueprint(s) with it, so no blueprint is left waiting for a plant nobody will clear.
      if (model.awaitedByBlueprint) {
        return [
          { type: 'cancelBlueprints', tiles },
          { type: 'cancelDesignations', tiles },
        ];
      }
      return [{ type: 'cancelDesignations', tiles }];
    }
  }
}

/**
 * Default-view tap (UX-10, OQ-124): a target tap switches the slim sheet, tapping the same target again
 * deselects, and an empty tap closes the current sheet.
 * T1 colonist (highest priority: select / toggle) -> T2 building -> T3 object -> W2-2 zone -> T4 room -> T5 empty.
 */
export function viewTap(input: ViewTapInput): ViewTapResult {
  const { picked, objectTile, buildingId, roomId, target } = input;
  const zoneId = input.zoneId ?? null;

  if (picked !== null) {
    if (target !== null && target.kind === 'colonist' && target.id === picked) return { kind: 'deselect' };
    return { kind: 'selectColonist', id: picked };
  }

  if (buildingId !== null) {
    if (target !== null && target.kind === 'building' && target.id === buildingId) return { kind: 'deselect' };
    return { kind: 'openBuilding', id: buildingId };
  }

  if (objectTile !== null) {
    if (target !== null && target.kind === 'object' && target.tile === objectTile) return { kind: 'deselect' };
    return { kind: 'openObject', tile: objectTile };
  }

  if (zoneId !== null) {
    if (target !== null && target.kind === 'zone' && target.id === zoneId) return { kind: 'deselect' };
    return { kind: 'openZone', id: zoneId };
  }

  if (roomId !== null) {
    if (target !== null && target.kind === 'room' && target.roomId === roomId) return { kind: 'deselect' };
    return { kind: 'openRoom', roomId };
  }

  if (target !== null) return { kind: 'deselect' };
  return { kind: 'none' };
}
