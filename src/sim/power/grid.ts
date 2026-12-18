import type { BuildConfig, BuildingId, MapState, TileIndex } from '../map/types';
import type { FortPowerApi, PoweredFortCache, PowerConfig, PowerGrid, PowerNet } from './types';

/**
 * PWR-01. A tile conducts power when a building / floor / wire layer structure on it has
 * `conductsPower`, or a completed building covering it has `conductsPower`, or it is the shelter hatch.
 * Roofs are never checked (a roof never conducts).
 */
export function conductsAt(map: MapState, index: TileIndex, buildConfig: BuildConfig): boolean {
  const size = map.width * map.height;
  if (!Number.isInteger(index) || index < 0 || index >= size) return false;

  const buildingStructure = map.structures.building[index] ?? null;
  if (buildingStructure !== null && buildConfig.structures[buildingStructure].conductsPower) return true;

  const floorStructure = map.structures.floor[index] ?? null;
  if (floorStructure !== null && buildConfig.structures[floorStructure].conductsPower) return true;

  const wireStructure = map.structures.wire[index] ?? null;
  if (wireStructure !== null && buildConfig.structures[wireStructure].conductsPower) return true;

  const buildingId = map.buildingIdByTile[index] ?? -1;
  if (buildingId >= 0) {
    const instance = map.buildingsById[buildingId];
    if (instance !== undefined && buildConfig.buildings[instance.kind].conductsPower) return true;
  }

  return index === map.hatchIndex;
}

/**
 * PWR-02. 4-direction connected components of conducting tiles. Nets are numbered by their smallest tile
 * (row-major scan); each component is explored breadth-first in the fixed neighbour order up, left, right, down.
 * Pure: `netByTile` is a fresh Int32Array.
 */
export function computePowerGrid(map: MapState, buildConfig: BuildConfig, config: PowerConfig): PowerGrid {
  const width = map.width;
  const height = map.height;
  const size = width * height;

  const netByTile = new Int32Array(size).fill(-1);
  const conducts = new Uint8Array(size);
  for (let index = 0; index < size; index++) {
    conducts[index] = conductsAt(map, index, buildConfig) ? 1 : 0;
  }

  // Buildings whose footprint conducts, ascending id (anchors decide which net they belong to).
  const conductingBuildings = Object.values(map.buildingsById)
    .filter((building) => buildConfig.buildings[building.kind].conductsPower)
    .sort((a, b) => a.id - b.id);

  const nets: PowerNet[] = [];
  const queue: TileIndex[] = [];

  for (let start = 0; start < size; start++) {
    if (conducts[start] === 0 || netByTile[start] !== -1) continue;

    const id = nets.length;
    let head = 0;
    queue.length = 0;
    queue.push(start);
    netByTile[start] = id;

    while (head < queue.length) {
      const tile = queue[head] as TileIndex;
      head++;
      const x = tile % width;
      const y = (tile - x) / width;

      const visit = (neighbour: TileIndex): void => {
        if (neighbour < 0 || neighbour >= size) return;
        if (conducts[neighbour] === 0) return;
        if (netByTile[neighbour] !== -1) return;
        netByTile[neighbour] = id;
        queue.push(neighbour);
      };

      if (y > 0) visit(tile - width);
      if (x > 0) visit(tile - 1);
      if (x < width - 1) visit(tile + 1);
      if (y < height - 1) visit(tile + width);
    }

    const buildingIds: BuildingId[] = [];
    for (const building of conductingBuildings) {
      const anchor = building.anchorTile;
      if (anchor >= 0 && anchor < size && netByTile[anchor] === id) {
        buildingIds.push(building.id);
      }
    }

    const hasHatch =
      map.hatchIndex >= 0 && map.hatchIndex < size && netByTile[map.hatchIndex] === id;

    let referenceTile = start;
    if (hasHatch) referenceTile = map.hatchIndex;
    for (const building of conductingBuildings) {
      if (!config.loadShed.referenceKinds.includes(building.kind)) continue;
      const anchor = building.anchorTile;
      if (anchor >= 0 && anchor < size && netByTile[anchor] === id) {
        referenceTile = anchor;
        break;
      }
    }

    // Overhaul R3 PWR-60: the net's tilePower structure tiles, ascending.
    const tileModuleTiles = queue
      .filter((tile) => {
        const kind = map.structures.building[tile] ?? null;
        return kind !== null && buildConfig.structures[kind].tilePower !== undefined;
      })
      .sort((a, b) => a - b);

    nets.push({
      id,
      tileCount: queue.length,
      firstTile: start,
      buildingIds,
      tileModuleTiles,
      hasHatch,
      referenceTile,
    });
  }

  return { netByTile, nets };
}

/**
 * 개편 R6 PWR-80~82 powered fortification helpers. Stub in 1A — implemented in stage 2.
 */

function emptyCache(size: number): PoweredFortCache {
  return {
    poweredTiles: [],
    nearestTileByTile: new Int32Array(size).fill(-1),
    distanceByTile: new Int32Array(size).fill(-1),
  };
}

export const computePoweredFortCache: FortPowerApi['computePoweredFortCache'] = (map) =>
  emptyCache(map.width * map.height);

export const nearestPoweredRampartByTile: FortPowerApi['nearestPoweredRampartByTile'] = (map) =>
  new Int32Array(map.width * map.height).fill(-1);

export const getConnectedFortSegment: FortPowerApi['getConnectedFortSegment'] = () => [];
