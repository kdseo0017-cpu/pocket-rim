import type { BuildConfig, MapConfig, MapState, RoomInfo, RoomsResult } from './types';

/** MAP-40 room detection. Pure: never reads or changes dirtyFlags. */
export function computeRooms(map: MapState, mapConfig: MapConfig, buildConfig: BuildConfig): RoomsResult {
  const width = map.width;
  const height = map.height;
  const n = width * height;

  // Fixed order up, left, right, down. No per-tile arrays or queue growth.
  function neighbour(i: number, d: number) {
    switch (d) {
      case 0:
        return i - width;
      case 1:
        return i % width ? i - 1 : -1;
      case 2:
        return i % width === width - 1 ? -1 : i + 1;
      default:
        return i + width;
    }
  }
  const doors: number[] = [];
  const boundary = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const structure = map.structures.building[i] ?? null;
    if (structure === 'door') doors.push(i);
    if (structure !== null && buildConfig.structures[structure].roomBoundary) {
      boundary[i] = 1;
      continue;
    }
    const buildingId = map.buildingIdByTile[i] ?? -1;
    if (buildingId >= 0) {
      const building = map.buildingsById[buildingId];
      if (building !== undefined && buildConfig.buildings[building.kind].roomBoundary) {
        boundary[i] = 1;
        continue;
      }
    }
    const object = map.objects[i] ?? null;
    if (object !== null && mapConfig.objects[object].passable === false) {
      boundary[i] = 1;
    }
  }

  // 1) Outside: flood fill from every non-boundary border tile.
  const outside = new Uint8Array(n);
  const queue = new Int32Array(n);
  let tail = 0;
  for (let i = 0; i < n; i++) {
    const x = i % width;
    const y = (i - x) / width;
    const onBorder = x === 0 || y === 0 || x === width - 1 || y === height - 1;
    if (onBorder && !boundary[i] && !outside[i]) {
      outside[i] = 1;
      queue[tail++] = i;
    }
  }
  let outsideHead = 0;
  while (outsideHead < tail) {
    const i = queue[outsideHead] as number;
    outsideHead++;
    for (let d = 0; d < 4; d++) {
      const j = neighbour(i, d);
      if (j >= n) continue;
      if (j < 0 || boundary[j] || outside[j]) continue;
      outside[j] = 1;
      queue[tail++] = j;
    }
  }

  // 2) Interior rooms in row-major first-tile order.
  const roomIdByTile = new Int32Array(n).fill(-1);
  const rooms: RoomInfo[] = [];

  for (let start = 0; start < n; start++) {
    if (boundary[start] || outside[start] || roomIdByTile[start] !== -1) continue;

    const id = rooms.length;
    tail = 1;
    queue[0] = start;
    roomIdByTile[start] = id;
    let head = 0;
    let tileCount = 0;
    let roofedCount = 0;

    while (head < tail) {
      const i = queue[head] as number;
      head++;
      tileCount++;
      if ((map.structures.roof[i] ?? null) !== null) roofedCount++;

      for (let d = 0; d < 4; d++) {
        const j = neighbour(i, d);
        if (j >= n) continue;
        if (j < 0 || boundary[j] || outside[j] || roomIdByTile[j] !== -1) continue;
        roomIdByTile[j] = id;
        queue[tail++] = j;
      }
    }

    rooms.push({
      id,
      tileCount,
      roofedCount,
      indoor: roofedCount / tileCount >= mapConfig.rooms.indoorRoofRatio,
    });
  }

  const enclosedDoors = doors.filter((tile) => {
    for (let d = 0; d < 4; d++) {
      const t = neighbour(tile, d);
      if (t < 0 || t >= n || outside[t]) return false;
    }
    return true;
  });
  return { roomIdByTile, rooms, enclosedDoors };
}
