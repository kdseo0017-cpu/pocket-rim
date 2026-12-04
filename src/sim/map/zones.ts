import type { MapConfig, MapState, MapZoneId, TileIndex, TilePos } from './types';
import {
  GROWING_CROP_IDS,
  STOCKPILE_PRIORITIES,
} from './types';
import type {
  AddZoneTilesResult,
  BuildConfig,
  CreateZoneResult,
  RemoveZoneTilesResult,
  Zone,
  ZoneId,
  ZoneSettings,
  ZoneTileRejectReason,
} from './types';
import { ITEM_CATEGORIES, ITEM_KIND_IDS } from '../items/types';
import { isTilePassable } from './tiles';

/**
 * MAP-14. Zone of tile `index` by its squared Euclidean distance to `map.hatchIndex`:
 * inner `d² <= innerRadius²`, middle `d² <= middleRadius²`, else outer.
 */
export function getMapZone(map: MapState, index: TileIndex, config: MapConfig): MapZoneId {
  const width = map.width;
  const x = index % width;
  const y = (index - x) / width;
  const hatchX = map.hatchIndex % width;
  const hatchY = (map.hatchIndex - hatchX) / width;
  const dx = x - hatchX;
  const dy = y - hatchY;
  const d2 = dx * dx + dy * dy;

  if (d2 <= config.zones.innerRadius ** 2) return 'inner';
  if (d2 <= config.zones.middleRadius ** 2) return 'middle';
  return 'outer';
}

/**
 * MAP-15. Every ruin tile of the cluster that tile `index` belongs to, ascending (includes `index`).
 * `index` without a `ruinClusterByTile` entry (not a ruin, out of range) => [].
 */
export function getRuinClusterTiles(map: MapState, index: TileIndex): readonly TileIndex[] {
  const id = map.ruinClusterByTile[String(index)];
  if (id === undefined) return [];

  const tiles: TileIndex[] = [];
  for (const [key, clusterId] of Object.entries(map.ruinClusterByTile)) {
    if (clusterId === id) tiles.push(Number(key));
  }
  tiles.sort((a, b) => a - b);
  return tiles;
}

function tileIndex(map: MapState, tile: TilePos): number | null {
  if (tile.x < 0 || tile.y < 0 || tile.x >= map.width || tile.y >= map.height) return null;
  return tile.y * map.width + tile.x;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** MAP-60. Settings validation (stockpile filter / growing crop). */
export function isValidZoneSettings(settings: unknown): settings is ZoneSettings {
  if (!isPlainObject(settings)) return false;

  if (settings.kind === 'stockpile') {
    return (
      typeof settings.priority === 'string' &&
      (STOCKPILE_PRIORITIES as readonly string[]).includes(settings.priority) &&
      Array.isArray(settings.allowedCategories) &&
      settings.allowedCategories.every((category) => (ITEM_CATEGORIES as readonly unknown[]).includes(category)) &&
      Array.isArray(settings.deniedItems) &&
      settings.deniedItems.every((kind) => (ITEM_KIND_IDS as readonly unknown[]).includes(kind))
    );
  }

  if (settings.kind === 'growing') {
    if (!('crop' in settings)) return false;
    return settings.crop === null || (GROWING_CROP_IDS as readonly unknown[]).includes(settings.crop);
  }

  return false;
}

/** MAP-60. Stockpile arrays deduplicated and sorted in registry order. */
function normalizeSettings(settings: ZoneSettings): ZoneSettings {
  if (settings.kind === 'stockpile') {
    return {
      kind: 'stockpile',
      priority: settings.priority,
      allowedCategories: ITEM_CATEGORIES.filter((category) => settings.allowedCategories.includes(category)),
      deniedItems: ITEM_KIND_IDS.filter((kind) => settings.deniedItems.includes(kind)),
    };
  }
  return { kind: 'growing', crop: settings.crop };
}

function inAnyZone(zones: Readonly<Record<ZoneId, Zone>>, index: TileIndex): boolean {
  for (const zone of Object.values(zones)) {
    if (zone.tiles.includes(index)) return true;
  }
  return false;
}

/** MAP-61 tile checks in contract order: outOfBounds -> impassable -> notSoil -> zoneOccupied. */
function rejectZoneTile(
  map: MapState,
  index: number,
  kind: ZoneSettings['kind'],
  accepted: ReadonlySet<TileIndex>,
  mapConfig: MapConfig,
  buildConfig: BuildConfig,
): ZoneTileRejectReason | null {
  if (!isTilePassable(map, index, mapConfig, buildConfig)) return 'impassable';
  if (kind === 'growing' && map.terrain[index] !== 'soil') return 'notSoil';
  if (accepted.has(index) || inAnyZone(map.zonesById, index)) return 'zoneOccupied';
  return null;
}

/** MAP-61. Creates a zone from the accepted tiles; no accepted tile => no zone (the same map). */
export function createZone(
  map: MapState,
  settings: ZoneSettings,
  tiles: readonly TilePos[],
  mapConfig: MapConfig,
  buildConfig: BuildConfig,
): CreateZoneResult {
  const added: number[] = [];
  const accepted = new Set<TileIndex>();
  const rejected: { tile: TilePos; reason: ZoneTileRejectReason }[] = [];

  for (const tile of tiles) {
    const index = tileIndex(map, tile);
    const reason =
      index === null ? 'outOfBounds' : rejectZoneTile(map, index, settings.kind, accepted, mapConfig, buildConfig);
    if (index === null || reason !== null) {
      rejected.push({ tile, reason: reason ?? 'outOfBounds' });
      continue;
    }
    added.push(index);
    accepted.add(index);
  }

  if (added.length === 0) {
    return { map, zoneId: null, added: [], rejected };
  }

  const id = map.nextZoneSeq;
  const zone: Zone = { ...normalizeSettings(settings), id, tiles: [...added].sort((a, b) => a - b) };
  return {
    map: { ...map, zonesById: { ...map.zonesById, [id]: zone }, nextZoneSeq: id + 1 },
    zoneId: id,
    added,
    rejected,
  };
}

/** MAP-61. Adds tiles to an existing zone; unknown zone => the same map, nothing added or rejected. */
export function addZoneTiles(
  map: MapState,
  zoneId: ZoneId,
  tiles: readonly TilePos[],
  mapConfig: MapConfig,
  buildConfig: BuildConfig,
): AddZoneTilesResult {
  const zone = map.zonesById[zoneId];
  if (zone === undefined) return { map, added: [], rejected: [] };

  const added: number[] = [];
  const accepted = new Set<TileIndex>();
  const rejected: { tile: TilePos; reason: ZoneTileRejectReason }[] = [];

  for (const tile of tiles) {
    const index = tileIndex(map, tile);
    const reason =
      index === null ? 'outOfBounds' : rejectZoneTile(map, index, zone.kind, accepted, mapConfig, buildConfig);
    if (index === null || reason !== null) {
      rejected.push({ tile, reason: reason ?? 'outOfBounds' });
      continue;
    }
    added.push(index);
    accepted.add(index);
  }

  if (added.length === 0) return { map, added: [], rejected };

  const tileSet = new Set<TileIndex>(zone.tiles);
  for (const index of added) tileSet.add(index);
  const updated: Zone = { ...zone, tiles: [...tileSet].sort((a, b) => a - b) };

  return {
    map: { ...map, zonesById: { ...map.zonesById, [zoneId]: updated } },
    added,
    rejected,
  };
}

/** MAP-61. Removes listed tiles that belong to the zone; the last tile removed deletes the zone. */
export function removeZoneTiles(
  map: MapState,
  zoneId: ZoneId,
  tiles: readonly TilePos[],
): RemoveZoneTilesResult {
  const zone = map.zonesById[zoneId];
  if (zone === undefined) return { map, removed: [], deleted: false };

  const existing = new Set<TileIndex>(zone.tiles);
  const removed: TileIndex[] = [];
  const removedSet = new Set<TileIndex>();
  for (const tile of tiles) {
    const index = tileIndex(map, tile);
    if (index === null || removedSet.has(index) || !existing.has(index)) continue;
    removedSet.add(index);
    removed.push(index);
  }

  if (removed.length === 0) return { map, removed: [], deleted: false };

  const remaining = zone.tiles.filter((index) => !removedSet.has(index));
  const zonesById: Record<ZoneId, Zone> = { ...map.zonesById };
  if (remaining.length === 0) {
    delete zonesById[zoneId];
    return { map: { ...map, zonesById }, removed, deleted: true };
  }
  zonesById[zoneId] = { ...zone, tiles: remaining };
  return { map: { ...map, zonesById }, removed, deleted: false };
}

/** MAP-62 (W2-2). Replaces a zone's settings with the same normalization as createZone. */
export function setZoneSettings(map: MapState, zoneId: ZoneId, settings: ZoneSettings): MapState {
  const zone = map.zonesById[zoneId];
  if (zone === undefined) return map;
  if (!isValidZoneSettings(settings)) return map;
  if (settings.kind !== zone.kind) return map;

  const updated: Zone = { ...normalizeSettings(settings), id: zone.id, tiles: zone.tiles };
  return { ...map, zonesById: { ...map.zonesById, [zoneId]: updated } };
}

/** MAP-61. Unknown zone => the same map object. */
export function deleteZone(map: MapState, zoneId: ZoneId): MapState {
  if (map.zonesById[zoneId] === undefined) return map;
  const zonesById: Record<ZoneId, Zone> = { ...map.zonesById };
  delete zonesById[zoneId];
  return { ...map, zonesById };
}
