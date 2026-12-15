import type { MapConfig, MapState, MapZoneId, TileIndex } from './types';

// Distance bands (MAP-14) and ruin clusters (MAP-15). The player zones (MAP-60~62) that shared the old zones.ts are
// deleted by overhaul R0.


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
