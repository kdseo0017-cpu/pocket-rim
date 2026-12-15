/**
 * Two-step selection geometry, preview and command builder (ARCH-01, ARCH-12, ARCH-18).
 *
 * Pure functions: they read the current map to mirror the simulation's own placement / designation
 * rules (by calling the map domain functions) and never mutate the world or the map.
 * The tool's action / shape is read from TOOL_SPECS instead of branching on tool ids.
 */

import {
  blueprintKey,
  createZone,
  designate,
  getUpgradeTarget,
  placeBlueprints,
  placeUpgradeBlueprints,
  toIndex,
} from '../sim/map';
import { VIEW_CONFIG } from '../data/viewConfig';
import { isBuildingUnlocked } from '../sim/research';
import { CARDINAL_BIT, STRUCTURE_LAYERS } from '../sim/map/types';
import type { OutwardChoice, TileIndex, TilePos } from '../sim/map/types';
import type { SimConfig, SimCommand, WorldState } from '../sim/world/types';
import { defaultZoneSettings } from './needsFood';
import { TOOL_SPECS } from './tools';
import type { PreviewTile, SelectionShape, ToolId } from './types';

const tileKey = (tile: TilePos): string => `${tile.x},${tile.y}`;

/**
 * Normalised rectangle tiles, row-major (y outer, x inner). 'outline' keeps only the border, `thickness` tiles deep
 * (PR-S S2 rampart: 2); a side shorter than `thickness` grows on the +x / +y side first, so a one-row drag still
 * draws a full-thickness line. 'block2' (PR-S S2 gate stamp) = the 2×2 block whose top-left tile is `b` (the end
 * tile; `a` is ignored).
 */
export function rectTiles(a: TilePos, b: TilePos, shape: SelectionShape, thickness = 1): TilePos[] {
  if (shape === 'block2') {
    return [
      { x: b.x, y: b.y },
      { x: b.x + 1, y: b.y },
      { x: b.x, y: b.y + 1 },
      { x: b.x + 1, y: b.y + 1 },
    ];
  }
  const t = Math.max(1, Math.floor(thickness));
  const minX = Math.min(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxX = shape === 'outline' ? Math.max(a.x, b.x, minX + t - 1) : Math.max(a.x, b.x);
  const maxY = shape === 'outline' ? Math.max(a.y, b.y, minY + t - 1) : Math.max(a.y, b.y);

  const tiles: TilePos[] = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (shape === 'filled' || Math.min(x - minX, maxX - x, y - minY, maxY - y) < t) {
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
 * PR-S S2: a fortification blueprint passes `outward` (MAP-77) and reports each valid tile's computed outward mask
 * (the blueprint's `facing`, the value the command will store). The upgrade tool mirrors upgradeStructures: MAP-78
 * placeUpgradeBlueprints, and every tile invalid when some next tier is research-locked (the command rejects whole).
 */
export function previewTiles(
  world: WorldState,
  tool: ToolId,
  tiles: readonly TilePos[],
  config: SimConfig,
  outward: OutwardChoice = 'auto',
): PreviewTile[] {
  const action = TOOL_SPECS[tool].action;

  if (action.kind === 'blueprint') {
    const layer = config.build.structures[action.structure].layer;
    const result = placeBlueprints(world.map, action.structure, tiles, config.map, config.build, outward);
    const placed = new Set(result.placed);
    const keyOf = (x: number, y: number): string => blueprintKey(layer, toIndex(world.map.width, x, y));
    // Drawing only: the band marks the selection's outer edge, so a side shared with another placed preview tile
    // carries none (a 2×2 gate stores one shared bit on every tile, MAP-77; a rampart mask never has such a side).
    const shared = (x: number, y: number): number =>
      (y > 0 && placed.has(keyOf(x, y - 1)) ? CARDINAL_BIT.north : 0) |
      (x < world.map.width - 1 && placed.has(keyOf(x + 1, y)) ? CARDINAL_BIT.east : 0) |
      (y < world.map.height - 1 && placed.has(keyOf(x, y + 1)) ? CARDINAL_BIT.south : 0) |
      (x > 0 && placed.has(keyOf(x - 1, y)) ? CARDINAL_BIT.west : 0);
    return tiles.map((tile) => {
      const key = keyOf(tile.x, tile.y);
      const valid = placed.has(key);
      const facing = valid ? result.map.blueprints[key]?.facing : undefined;
      return facing === undefined
        ? { x: tile.x, y: tile.y, valid }
        : { x: tile.x, y: tile.y, valid, outward: facing & ~shared(tile.x, tile.y) };
    });
  }

  if (action.kind === 'upgrade') {
    if (upgradeResearchLocked(world, tiles, config)) return tiles.map((tile) => ({ x: tile.x, y: tile.y, valid: false }));
    const placed = new Set(placeUpgradeBlueprints(world.map, tiles, config.build).placed);
    return tiles.map((tile) => ({
      x: tile.x,
      y: tile.y,
      valid: placed.has(blueprintKey('building', toIndex(world.map.width, tile.x, tile.y))),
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
    const settings = defaultZoneSettings(action.zone, VIEW_CONFIG);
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

/**
 * PR-S S2 (WLD-157 / applyUpgradeCommand mirror): some in-grid tile's completed building-layer structure upgrades to a
 * tier whose requiredResearch is not completed (e.g. steel before baseDefense) — the command would reject them all.
 */
export function upgradeResearchLocked(world: WorldState, tiles: readonly TilePos[], config: SimConfig): boolean {
  const { map } = world;
  return tiles.some((tile) => {
    if (tile.x < 0 || tile.y < 0 || tile.x >= map.width || tile.y >= map.height) return false;
    const current = map.structures.building[toIndex(map.width, tile.x, tile.y)] ?? null;
    const target = current === null ? null : getUpgradeTarget(current, config.build);
    return target !== null && !isBuildingUnlocked(world.research, config.build.structures[target].requiredResearch ?? null);
  });
}

/**
 * SimCommands for the confirmed tiles; no tiles => no commands. PR-S S2: a blueprint carries `outward` when given (the
 * rampart / gate tools pass the choice the preview used, MAP-77); the upgrade tool sends upgradeStructures.
 */
export function toolCommands(tool: ToolId, tiles: readonly TilePos[], outward?: OutwardChoice): SimCommand[] {
  if (tiles.length === 0) return [];

  const action = TOOL_SPECS[tool].action;
  switch (action.kind) {
    case 'blueprint':
      return outward === undefined
        ? [{ type: 'placeBlueprints', structure: action.structure, tiles }]
        : [{ type: 'placeBlueprints', structure: action.structure, tiles, outward }];
    case 'upgrade':
      return [{ type: 'upgradeStructures', tiles }];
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
