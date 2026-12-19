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
    // 개편 R6 PWR-80: a battery-role building in the net (the spell platform rule, Q8-1 "전력망(축전기)에 연결된").
    const hasBattery = buildingIds.some((buildingId) => {
      const building = map.buildingsById[buildingId];
      return building !== undefined && config.batteries[building.kind] !== undefined;
    });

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
      hasBattery,
      referenceTile,
    });
  }

  return { netByTile, nets };
}

/**
 * 개편 R6 PWR-80~82 powered fortification helpers. Completed ramparts / gates whose tile is on a power net that holds
 * a battery (`grid.nets[net].hasBattery`, revised 2026-12-18 — every fortification conducts, so a lone rampart is its
 * own battery-less net and never counts). Pure, deterministic 4-dir BFS (up, left, right, down).
 */
function batteryNetAt(grid: PowerGrid, tile: TileIndex): number {
  const net = grid.netByTile[tile] ?? -1;
  if (net < 0) return -1;
  return grid.nets[net]?.hasBattery === true ? net : -1;
}

function fortRoleAt(map: MapState, tile: TileIndex, buildConfig: BuildConfig): 'rampart' | 'gate' | null {
  const kind = map.structures.building[tile] ?? null;
  if (kind === null) return null;
  return buildConfig.structures[kind].fortification ?? null;
}

export const computePoweredFortCache: FortPowerApi['computePoweredFortCache'] = (
  map,
  grid,
  buildConfig,
  maxRangeTiles,
): PoweredFortCache => {
  const { width, height } = map;
  const size = width * height;
  const nearestTileByTile = new Int32Array(size).fill(-1);
  const distanceByTile = new Int32Array(size).fill(-1);
  const poweredTiles: TileIndex[] = [];
  for (let tile = 0; tile < size; tile++) {
    if (fortRoleAt(map, tile, buildConfig) === null) continue;
    if (batteryNetAt(grid, tile) < 0) continue;
    poweredTiles.push(tile);
    nearestTileByTile[tile] = tile;
    distanceByTile[tile] = 0;
  }
  if (poweredTiles.length === 0 || maxRangeTiles <= 0) {
    return { poweredTiles, nearestTileByTile, distanceByTile };
  }
  let head = 0;
  const queue = [...poweredTiles];
  while (head < queue.length) {
    const tile = queue[head] as TileIndex;
    head++;
    const d = distanceByTile[tile] ?? 0;
    if (d >= maxRangeTiles) continue;
    const x = tile % width;
    const y = (tile - x) / width;
    const visit = (nx: number, ny: number): void => {
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) return;
      const n = ny * width + nx;
      if (distanceByTile[n] !== -1) return;
      distanceByTile[n] = d + 1;
      nearestTileByTile[n] = nearestTileByTile[tile] ?? -1;
      queue.push(n);
    };
    visit(x, y - 1);
    visit(x - 1, y);
    visit(x + 1, y);
    visit(x, y + 1);
  }
  return { poweredTiles, nearestTileByTile, distanceByTile };
};

export const nearestPoweredRampartByTile: FortPowerApi['nearestPoweredRampartByTile'] = (
  map,
  grid,
  buildConfig,
  maxRangeTiles,
): Int32Array => new Int32Array(computePoweredFortCache(map, grid, buildConfig, maxRangeTiles).nearestTileByTile);

export const getConnectedFortSegment: FortPowerApi['getConnectedFortSegment'] = (
  map,
  grid,
  buildConfig,
  startTile,
  maxLength,
  includeGates,
): readonly TileIndex[] => {
  const size = map.width * map.height;
  if (!Number.isInteger(startTile) || startTile < 0 || startTile >= size || maxLength <= 0) return [];
  const startRole = fortRoleAt(map, startTile, buildConfig);
  const netId = batteryNetAt(grid, startTile);
  if (startRole === null || netId < 0 || (!includeGates && startRole === 'gate')) return [];
  const { width, height } = map;
  const visited = new Set<TileIndex>();
  const out: TileIndex[] = [];
  const queue: TileIndex[] = [startTile];
  visited.add(startTile);
  let head = 0;
  while (head < queue.length && out.length < maxLength) {
    const tile = queue[head] as TileIndex;
    head++;
    out.push(tile);
    if (out.length >= maxLength) break;
    const x = tile % width;
    const y = (tile - x) / width;
    const visit = (nx: number, ny: number): void => {
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) return;
      const n = ny * width + nx;
      if (visited.has(n)) return;
      if ((grid.netByTile[n] ?? -1) !== netId) return;
      const role = fortRoleAt(map, n, buildConfig);
      if (role === null || (!includeGates && role === 'gate')) return;
      visited.add(n);
      queue.push(n);
    };
    visit(x, y - 1);
    visit(x - 1, y);
    visit(x + 1, y);
    visit(x, y + 1);
  }
  return out.sort((a, b) => a - b);
};
