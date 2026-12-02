import type {
  BuildConfig,
  MapConfig,
  MapState,
  RoomInfo,
  RoomsResult,
} from './types';

/** Four-neighbour indices in fixed order: up, left, right, down (ARCH-09). */
function neighbours(i: number, width: number, height: number): number[] {
  const x = i % width;
  const y = (i - x) / width;
  return [
    y > 0 ? i - width : -1,
    x > 0 ? i - 1 : -1,
    x < width - 1 ? i + 1 : -1,
    y < height - 1 ? i + width : -1,
  ];
}

/** MAP-40 room detection. Pure: never reads or changes dirtyFlags. */
export function computeRooms(
  map: MapState,
  mapConfig: MapConfig,
  buildConfig: BuildConfig,
): RoomsResult {
  const width = map.width;
  const height = map.height;
  const n = width * height;

  const boundary = new Array<boolean>(n).fill(false);
  for (let i = 0; i < n; i++) {
    const structure = map.structures.building[i] ?? null;
    if (structure !== null && buildConfig.structures[structure].roomBoundary) {
      boundary[i] = true;
      continue;
    }
    const buildingId = map.buildingIdByTile[i] ?? -1;
    if (buildingId >= 0) {
      const building = map.buildingsById[buildingId];
      if (building !== undefined && buildConfig.buildings[building.kind].roomBoundary) {
        boundary[i] = true;
        continue;
      }
    }
    const object = map.objects[i] ?? null;
    if (object !== null && mapConfig.objects[object].passable === false) {
      boundary[i] = true;
    }
  }

  // 1) Outside: flood fill from every non-boundary border tile.
  const outside = new Array<boolean>(n).fill(false);
  const outsideQueue: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = i % width;
    const y = (i - x) / width;
    const onBorder = x === 0 || y === 0 || x === width - 1 || y === height - 1;
    if (onBorder && !boundary[i] && !outside[i]) {
      outside[i] = true;
      outsideQueue.push(i);
    }
  }
  let outsideHead = 0;
  while (outsideHead < outsideQueue.length) {
    const i = outsideQueue[outsideHead] as number;
    outsideHead++;
    for (const j of neighbours(i, width, height)) {
      if (j < 0 || boundary[j] || outside[j]) continue;
      outside[j] = true;
      outsideQueue.push(j);
    }
  }

  // 2) Interior rooms in row-major first-tile order.
  const roomIdByTile = new Int32Array(n).fill(-1);
  const rooms: RoomInfo[] = [];

  for (let start = 0; start < n; start++) {
    if (boundary[start] || outside[start] || roomIdByTile[start] !== -1) continue;

    const id = rooms.length;
    const queue: number[] = [start];
    roomIdByTile[start] = id;
    let head = 0;
    let tileCount = 0;
    let roofedCount = 0;

    while (head < queue.length) {
      const i = queue[head] as number;
      head++;
      tileCount++;
      if ((map.structures.roof[i] ?? null) !== null) roofedCount++;

      for (const j of neighbours(i, width, height)) {
        if (j < 0 || boundary[j] || outside[j] || roomIdByTile[j] !== -1) continue;
        roomIdByTile[j] = id;
        queue.push(j);
      }
    }

    rooms.push({
      id,
      tileCount,
      roofedCount,
      indoor: roofedCount / tileCount >= mapConfig.rooms.indoorRoofRatio,
    });
  }

  return { roomIdByTile, rooms };
}
