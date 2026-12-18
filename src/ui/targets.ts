/**
 * Field target model (UX-10): object slim sheet, its commands, and the default-view tap decision.
 * Pure functions: they read WorldState / config and return new models or SimCommands, never mutating.
 */

import { getRuinClusterTiles, isTileUnderBlueprint } from '../sim/map';
import type { GrowingCropId, TileIndex, TilePos } from '../sim/map/types';
import { STRUCTURE_KINDS } from '../sim/map/types';
import type { SimCommand, SimConfig, WorldState } from '../sim/world/types';
import type { BeamNodeSheetModel, ObjectSheetAction, ObjectSheetModel, TileSheetModel, ViewTapInput, ViewTapResult } from './types';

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

/**
 * 개편 R8 WRP-14 (R8 독립 검수 D2): the orbital beam node sheet model, or null when the tile holds no node. The node is
 * `harvest: null`, so objectSheetModel never opens it; this info-only model does (tap → sheet → act-1 tip line).
 */
export function beamNodeSheetModel(world: WorldState, tile: TileIndex): BeamNodeSheetModel | null {
  const { map } = world;
  if (tile < 0 || tile >= map.width * map.height) return null;
  if (map.objects[tile] !== 'orbitalBeamNode') return null;
  return { tile, act1: world.relay.completedTick === null };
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
 * Overhaul R3 field / rack tile sheet: the building-layer structure at `tile` has fieldSite / crop / tilePower / shelf
 * (ARCH-18 — properties, never ids); else null.
 */
export function tileSheetModel(world: WorldState, tile: TileIndex, config: SimConfig): TileSheetModel | null {
  const { map } = world;
  if (tile < 0 || tile >= map.width * map.height) return null;
  const kind = map.structures.building[tile] ?? null;
  if (kind === null) return null;
  const structures = config.build.structures;
  const spec = structures[kind];
  const isField = spec.fieldSite === true;
  if (!isField && spec.crop === undefined && spec.tilePower === undefined && spec.shelf === undefined) return null;

  const fieldCrops: GrowingCropId[] = [];
  if (isField) {
    for (const other of STRUCTURE_KINDS) {
      const crop = structures[other].crop;
      if (structures[other].fieldSite === true && crop !== undefined && !fieldCrops.includes(crop)) fieldCrops.push(crop);
    }
  }
  const crop = spec.crop ?? null;
  const planted = crop === null ? undefined : world.cropsByTile[String(tile)];
  const growthPct = planted === undefined ? null : Math.floor(100 * planted.growth);
  const tilePower = spec.tilePower;
  const power =
    tilePower === undefined
      ? null
      : {
          powered: world.tileModulePower[String(tile)]?.powered === true,
          enabled: map.disabledTileModules[String(tile)] !== true,
          manualToggle: tilePower.manualToggle,
        };
  const coolingPct = spec.shelf?.cooling === true ? Math.floor(100 * (world.coolingBuffer.values[tile] ?? 0)) : null;
  return { tile, kind, fieldCrops, crop, growthPct, power, coolingPct };
}

/** MAP-111 [벼] / [고구마]: [setFieldCrop] for a field tile growing another crop; else []. */
export function tileCropCommands(model: TileSheetModel, crop: GrowingCropId, mapWidth: number): SimCommand[] {
  if (!model.fieldCrops.includes(crop) || model.crop === crop) return [];
  return [{ type: 'setFieldCrop', tiles: [toPos(model.tile, mapWidth)], crop }];
}

/** PWR-60 [켜기] / [끄기]: [setTileModuleEnabled] for a manual-toggle tile in the other state; else []. */
export function tileModuleCommands(model: TileSheetModel, enabled: boolean, mapWidth: number): SimCommand[] {
  if (model.power === null || !model.power.manualToggle || model.power.enabled === enabled) return [];
  return [{ type: 'setTileModuleEnabled', tiles: [toPos(model.tile, mapWidth)], enabled }];
}

/**
 * Default-view tap (UX-10, OQ-124): a target tap switches the slim sheet, tapping the same target again
 * deselects, and an empty tap closes the current sheet.
 * T1 colonist (highest priority: select / toggle) -> T2 building -> T2b R3 field / rack tile -> T3 object -> T4 room ->
 * T5 empty (overhaul R0: no zones).
 */
export function viewTap(input: ViewTapInput): ViewTapResult {
  const { picked, objectTile, buildingId, roomId, structureTile, target } = input;

  if (picked !== null) {
    if (target !== null && target.kind === 'colonist' && target.id === picked) return { kind: 'deselect' };
    return { kind: 'selectColonist', id: picked };
  }

  if (buildingId !== null) {
    if (target !== null && target.kind === 'building' && target.id === buildingId) return { kind: 'deselect' };
    return { kind: 'openBuilding', id: buildingId };
  }

  if (structureTile !== null) {
    if (target !== null && target.kind === 'tile' && target.tile === structureTile) return { kind: 'deselect' };
    return { kind: 'openTile', tile: structureTile };
  }

  if (objectTile !== null) {
    if (target !== null && target.kind === 'object' && target.tile === objectTile) return { kind: 'deselect' };
    return { kind: 'openObject', tile: objectTile };
  }

  if (roomId !== null) {
    if (target !== null && target.kind === 'room' && target.roomId === roomId) return { kind: 'deselect' };
    return { kind: 'openRoom', roomId };
  }

  if (target !== null) return { kind: 'deselect' };
  return { kind: 'none' };
}
