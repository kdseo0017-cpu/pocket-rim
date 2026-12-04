/**
 * Two-step selection geometry, preview and command builder (ARCH-01, ARCH-12, ARCH-18).
 *
 * Pure functions: they read the current map to mirror the simulation's own placement / designation
 * rules (by calling the map domain functions) and never mutate the world or the map.
 * The tool's action / shape is read from TOOL_SPECS instead of branching on tool ids.
 */

import { blueprintKey, createZone, designate, placeBlueprints, toIndex } from '../sim/map';
import { VIEW_CONFIG } from '../data/viewConfig';
import type { ZoneSettings } from '../sim/map/types';
import { STRUCTURE_LAYERS } from '../sim/map/types';
import type { TileIndex, TilePos } from '../sim/map/types';
import type { SimConfig, SimCommand, WorldState } from '../sim/world/types';
import { TOOL_SPECS } from './tools';
import type { PreviewTile, SelectionShape, ToolId } from './types';

const tileKey = (tile: TilePos): string => `${tile.x},${tile.y}`;

/** Normalised rectangle tiles, row-major (y outer, x inner). 'outline' keeps only the border. */
export function rectTiles(a: TilePos, b: TilePos, shape: SelectionShape): TilePos[] {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);

  const tiles: TilePos[] = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (shape === 'filled' || x === minX || x === maxX || y === minY || y === maxY) {
        tiles.push({ x, y });
      }
    }
  }
  return tiles;
}

/** Existing tiles (in order) followed by the tiles of `add` not already present. */
export function mergeTiles(existing: readonly TilePos[], add: readonly TilePos[]): TilePos[] {
  const seen = new Set(existing.map(tileKey));
  const merged = [...existing];

  for (const tile of add) {
    const key = tileKey(tile);
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(tile);
    }
  }
  return merged;
}

/** Remove the tile if present, otherwise append it. */
export function toggleTile(existing: readonly TilePos[], tile: TilePos): TilePos[] {
  const key = tileKey(tile);
  const index = existing.findIndex((t) => tileKey(t) === key);
  if (index < 0) return [...existing, tile];
  return [...existing.slice(0, index), ...existing.slice(index + 1)];
}

/** Keep only tiles inside the grid, order kept. */
export function clipToMap(tiles: readonly TilePos[], width: number, height: number): TilePos[] {
  return tiles.filter((t) => t.x >= 0 && t.y >= 0 && t.x < width && t.y < height);
}

function previewCancel(world: WorldState, tile: TilePos): PreviewTile {
  const { map } = world;
  if (tile.x < 0 || tile.y < 0 || tile.x >= map.width || tile.y >= map.height) {
    return { x: tile.x, y: tile.y, valid: false };
  }

  const index = toIndex(map.width, tile.x, tile.y);
  const hasBlueprint = STRUCTURE_LAYERS.some((layer) => map.blueprints[blueprintKey(layer, index)] !== undefined);
  const hasDesignation = map.designations[String(index)] !== undefined;
  return { x: tile.x, y: tile.y, valid: hasBlueprint || hasDesignation };
}

/**
 * One PreviewTile per input tile, in input order. Runs the pure map functions on the current map so the
 * preview always mirrors the simulation rules; the map itself is never modified.
 */
export function previewTiles(
  world: WorldState,
  tool: ToolId,
  tiles: readonly TilePos[],
  config: SimConfig,
): PreviewTile[] {
  const action = TOOL_SPECS[tool].action;

  if (action.kind === 'blueprint') {
    const layer = config.build.structures[action.structure].layer;
    const placed = new Set(placeBlueprints(world.map, action.structure, tiles, config.map, config.build).placed);
    return tiles.map((tile) => ({
      x: tile.x,
      y: tile.y,
      valid: placed.has(blueprintKey(layer, toIndex(world.map.width, tile.x, tile.y))),
    }));
  }

  if (action.kind === 'designate') {
    const added = new Set(designate(world.map, action.designation, tiles, config.map).added);
    return tiles.map((tile) => ({
      x: tile.x,
      y: tile.y,
      valid: added.has(toIndex(world.map.width, tile.x, tile.y)),
    }));
  }

  if (action.kind === 'zone') {
    const settings: ZoneSettings =
      action.zone === 'stockpile'
        ? {
            kind: 'stockpile',
            priority: 'normal',
            allowedCategories: [...VIEW_CONFIG.stockpilePresets.all.categories],
            deniedItems: [],
          }
        : { kind: 'growing', crop: 'rice' };
    const added = new Set(createZone(world.map, settings, tiles, config.map, config.build).added);
    return tiles.map((tile) => ({
      x: tile.x,
      y: tile.y,
      valid: added.has(toIndex(world.map.width, tile.x, tile.y)),
    }));
  }

  if (action.kind === 'zoneErase') {
    const zoned = new Set<TileIndex>();
    for (const zone of Object.values(world.map.zonesById)) {
      for (const tile of zone.tiles) zoned.add(tile);
    }
    return tiles.map((tile) => {
      if (tile.x < 0 || tile.y < 0 || tile.x >= world.map.width || tile.y >= world.map.height) {
        return { x: tile.x, y: tile.y, valid: false };
      }
      return { x: tile.x, y: tile.y, valid: zoned.has(toIndex(world.map.width, tile.x, tile.y)) };
    });
  }

  return tiles.map((tile) => previewCancel(world, tile));
}

/** SimCommands for the confirmed tiles; no tiles => no commands. */
export function toolCommands(tool: ToolId, tiles: readonly TilePos[]): SimCommand[] {
  if (tiles.length === 0) return [];

  const action = TOOL_SPECS[tool].action;
  switch (action.kind) {
    case 'blueprint':
      return [{ type: 'placeBlueprints', structure: action.structure, tiles }];
    case 'designate':
      return [{ type: 'designateHarvest', designation: action.designation, tiles }];
    case 'cancel':
      return [
        { type: 'cancelBlueprints', tiles },
        { type: 'cancelDesignations', tiles },
      ];
    // W2-2 phase-1 compile stub: zone tools go through needsFood.zoneToolCommands (phase 2).
    case 'zone':
    case 'zoneErase':
      return [];
  }
}
