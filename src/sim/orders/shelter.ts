/**
 * Shelter in place order (safety).
 *
 * The auto safe zone is the set of enclosed indoor tiles plus one-tile-wide shortest
 * corridors that connect separate buildings. Overhaul R0 ORD-61: always automatic (manual editing deleted).
 */

import type { CitadelStatus, FortGridTile, GridTileKind, OrdersGrid, ShelterState, TilePos } from './types';

/** Neighbour visit order fixed by the contract: up, left, right, down. */
const NEIGHBOUR_OFFSETS: readonly (readonly [number, number])[] = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
];

function tileKey(tile: TilePos): string {
  return `${tile.x},${tile.y}`;
}

/** Copy, deduplicate and sort row-major (by y, then x). */
function normalizeTiles(tiles: Iterable<TilePos>): TilePos[] {
  const seen = new Set<string>();
  const result: TilePos[] = [];

  for (const tile of tiles) {
    const key = tileKey(tile);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push({ x: tile.x, y: tile.y });
  }

  result.sort((a, b) => (a.y === b.y ? a.x - b.x : a.y - b.y));
  return result;
}

/** 개편 R6 ORD-80~82 citadel status (outside mask, sealed, sealedWithoutGate). Pure. */
export function computeCitadelStatus(grid: OrdersGrid): CitadelStatus {
  const { width, height } = grid;
  const total = Math.max(0, width) * Math.max(0, height);
  const outside = new Uint8Array(total);
  if (width <= 0 || height <= 0) {
    return { outsideCitadelMask: outside, sealed: false, sealedWithoutGate: false };
  }
  const fortAt = (i: number): FortGridTile => grid.fortifications?.[i] ?? 'none';
  const isFort = (i: number): boolean => fortAt(i) !== 'none';
  const indexOf = (x: number, y: number): number => y * width + x;
  const inBounds = (x: number, y: number): boolean => x >= 0 && x < width && y >= 0 && y < height;
  const queue: number[] = [];
  const seed = (x: number, y: number): void => {
    const i = indexOf(x, y);
    if (isFort(i) || outside[i] === 1) return;
    outside[i] = 1;
    queue.push(i);
  };
  for (let x = 0; x < width; x++) {
    seed(x, 0);
    seed(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    seed(0, y);
    seed(width - 1, y);
  }
  let head = 0;
  while (head < queue.length) {
    const current = queue[head] as number;
    head++;
    const x = current % width;
    const y = (current - x) / width;
    for (const [dx, dy] of NEIGHBOUR_OFFSETS) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(nx, ny)) continue;
      const n = indexOf(nx, ny);
      if (isFort(n) || outside[n] === 1) continue;
      outside[n] = 1;
      queue.push(n);
    }
  }
  let fortCount = 0;
  for (let i = 0; i < total; i++) if (isFort(i)) fortCount++;
  const hatch = grid.hatchIndex;
  const sealed =
    fortCount > 0 &&
    hatch !== undefined &&
    Number.isInteger(hatch) &&
    hatch >= 0 &&
    hatch < total &&
    outside[hatch] === 0;
  let sealedWithoutGate = false;
  if (sealed) {
    let gateTouchesOutside = false;
    for (let i = 0; i < total && !gateTouchesOutside; i++) {
      if (fortAt(i) !== 'gate') continue;
      const x = i % width;
      const y = (i - x) / width;
      for (const [dx, dy] of NEIGHBOUR_OFFSETS) {
        const nx = x + dx;
        const ny = y + dy;
        if (!inBounds(nx, ny) || outside[indexOf(nx, ny)] === 1) {
          gateTouchesOutside = true;
          break;
        }
      }
    }
    sealedWithoutGate = !gateTouchesOutside;
  }
  return { outsideCitadelMask: outside, sealed, sealedWithoutGate };
}

export function computeAutoSafeZone(grid: OrdersGrid): readonly TilePos[] {
  const status = computeCitadelStatus(grid);
  if (status.sealed) {
    const { width, height } = grid;
    const out: TilePos[] = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (status.outsideCitadelMask[i] === 1) continue;
        if ((grid.fortifications?.[i] ?? 'none') !== 'none') continue;
        // ORD-81 (review non-blocking 5): an impassable wall tile is never a place to shelter on.
        if (grid.tiles[i] === 'wall') continue;
        out.push({ x, y });
      }
    }
    return out;
  }
  return computeIndoorSafeZone(grid);
}

function computeIndoorSafeZone(grid: OrdersGrid): readonly TilePos[] {
  const { width, height, tiles } = grid;

  if (width <= 0 || height <= 0) {
    return [];
  }

  const total = width * height;
  const indexOf = (x: number, y: number): number => y * width + x;
  const kindAt = (index: number): GridTileKind | undefined => tiles[index];
  const inBounds = (x: number, y: number): boolean =>
    x >= 0 && x < width && y >= 0 && y < height;
  const coordsOf = (index: number): TilePos => {
    const x = index % width;
    return { x, y: (index - x) / width };
  };

  // 1. Outside = flood fill from border 'open' tiles through 'open' only.
  const outside = new Array<boolean>(total).fill(false);
  const outsideQueue: number[] = [];

  const seedOutside = (x: number, y: number): void => {
    const index = indexOf(x, y);
    if (kindAt(index) !== 'open' || outside[index]) {
      return;
    }
    outside[index] = true;
    outsideQueue.push(index);
  };

  for (let x = 0; x < width; x++) {
    seedOutside(x, 0);
    seedOutside(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    seedOutside(0, y);
    seedOutside(width - 1, y);
  }

  let outsideHead = 0;
  while (outsideHead < outsideQueue.length) {
    const current = outsideQueue[outsideHead];
    outsideHead++;
    if (current === undefined) {
      continue;
    }

    const { x, y } = coordsOf(current);
    for (const [dx, dy] of NEIGHBOUR_OFFSETS) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(nx, ny)) {
        continue;
      }
      const neighbour = indexOf(nx, ny);
      if (outside[neighbour] || kindAt(neighbour) !== 'open') {
        continue;
      }
      outside[neighbour] = true;
      outsideQueue.push(neighbour);
    }
  }

  // 2. Indoor = 'open' tiles not reachable from outside.
  const indoor = new Array<boolean>(total).fill(false);
  for (let index = 0; index < total; index++) {
    indoor[index] = kindAt(index) === 'open' && !outside[index];
  }

  // 3. Building tiles = indoor + doors 4-adjacent to an indoor tile.
  const buildingTile = indoor.slice();
  for (let index = 0; index < total; index++) {
    if (kindAt(index) !== 'door') {
      continue;
    }

    const { x, y } = coordsOf(index);
    for (const [dx, dy] of NEIGHBOUR_OFFSETS) {
      const nx = x + dx;
      const ny = y + dy;
      if (inBounds(nx, ny) && indoor[indexOf(nx, ny)]) {
        buildingTile[index] = true;
        break;
      }
    }
  }

  // 4. Buildings = 4-connected components of building tiles, ordered by smallest
  //    row-major index (the ascending scan below produces that order naturally).
  const componentOf = new Array<number>(total).fill(-1);
  const components: number[][] = [];

  for (let start = 0; start < total; start++) {
    if (!buildingTile[start] || componentOf[start] !== -1) {
      continue;
    }

    const componentIndex = components.length;
    const members: number[] = [];
    const stack: number[] = [start];
    componentOf[start] = componentIndex;

    while (stack.length > 0) {
      const current = stack.pop();
      if (current === undefined) {
        continue;
      }
      members.push(current);

      const { x, y } = coordsOf(current);
      for (const [dx, dy] of NEIGHBOUR_OFFSETS) {
        const nx = x + dx;
        const ny = y + dy;
        if (!inBounds(nx, ny)) {
          continue;
        }
        const neighbour = indexOf(nx, ny);
        if (!buildingTile[neighbour] || componentOf[neighbour] !== -1) {
          continue;
        }
        componentOf[neighbour] = componentIndex;
        stack.push(neighbour);
      }
    }

    components.push(members);
  }

  // 5. Every building tile is safe; start from the first building as connected.
  const safe = buildingTile.slice();

  const firstComponent = components[0];
  if (firstComponent === undefined) {
    return normalizeTiles(safeZoneTiles(safe, total, coordsOf));
  }

  const connectedTile = new Array<boolean>(total).fill(false);
  for (const member of firstComponent) {
    connectedTile[member] = true;
  }

  let connectedCount = 1;

  // 6. Greedily join the nearest not-yet-connected building with a BFS corridor.
  while (connectedCount < components.length) {
    const visited = new Array<boolean>(total).fill(false);
    const parent = new Array<number>(total).fill(-1);
    const queue: number[] = [];

    for (let index = 0; index < total; index++) {
      if (connectedTile[index]) {
        visited[index] = true;
        queue.push(index);
      }
    }

    let reachedComponent = -1;
    let reachedFrom = -1;

    let head = 0;
    while (head < queue.length && reachedComponent === -1) {
      const current = queue[head];
      head++;
      if (current === undefined) {
        continue;
      }

      const { x, y } = coordsOf(current);
      for (const [dx, dy] of NEIGHBOUR_OFFSETS) {
        const nx = x + dx;
        const ny = y + dy;
        if (!inBounds(nx, ny)) {
          continue;
        }
        const neighbour = indexOf(nx, ny);

        if (buildingTile[neighbour] && !connectedTile[neighbour]) {
          reachedComponent = componentOf[neighbour] ?? -1;
          reachedFrom = current;
          break;
        }

        if (visited[neighbour] || kindAt(neighbour) === 'wall' || buildingTile[neighbour]) {
          continue;
        }

        visited[neighbour] = true;
        parent[neighbour] = current;
        queue.push(neighbour);
      }
    }

    if (reachedComponent === -1) {
      break;
    }

    // Corridor = path from the seed (exclusive) to the expanded tile (inclusive).
    let cursor = reachedFrom;
    while (cursor !== -1) {
      const previous = parent[cursor];
      if (previous === undefined || previous === -1) {
        break;
      }
      connectedTile[cursor] = true;
      safe[cursor] = true;
      cursor = previous;
    }

    const component = components[reachedComponent];
    if (component !== undefined) {
      for (const member of component) {
        connectedTile[member] = true;
        safe[member] = true;
      }
    }
    connectedCount++;
  }

  return normalizeTiles(safeZoneTiles(safe, total, coordsOf));
}

/** Row-major positions of every flagged tile. */
function safeZoneTiles(
  flags: readonly boolean[],
  total: number,
  coordsOf: (index: number) => TilePos,
): TilePos[] {
  const result: TilePos[] = [];
  for (let index = 0; index < total; index++) {
    if (flags[index]) {
      result.push(coordsOf(index));
    }
  }
  return result;
}

export function refreshShelterZone(state: ShelterState, grid: OrdersGrid): ShelterState {
  return { ...state, safeZone: computeAutoSafeZone(grid) };
}

export function activateShelter(state: ShelterState, grid: OrdersGrid): ShelterState {
  if (state.active) {
    return state;
  }

  return { ...state, active: true, safeZone: computeAutoSafeZone(grid) };
}

export function deactivateShelter(state: ShelterState): ShelterState {
  if (!state.active) {
    return state;
  }

  return { ...state, active: false };
}

