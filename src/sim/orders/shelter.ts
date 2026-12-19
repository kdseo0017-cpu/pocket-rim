/**
 * Shelter in place order (safety).
 *
 * The auto safe zone is the set of enclosed indoor tiles plus one-tile-wide shortest
 * corridors that connect separate buildings. Overhaul R0 ORD-61: always automatic (manual editing deleted).
 */

import type { CitadelStatus, FortGridTile, OrdersGrid, ShelterState, TilePos } from './types';

/** Neighbour visit order fixed by the contract: up, left, right, down. */
const NEIGHBOUR_OFFSETS: readonly (readonly [number, number])[] = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
];

const NEIGHBOUR_DX = [0, -1, 1, 0] as const;
const NEIGHBOUR_DY = [-1, 0, 0, 1] as const;

/** 개편 R6 ORD-80~82 citadel status (outside mask, sealed, sealedWithoutGate). Pure. */
export function computeCitadelStatus(grid: OrdersGrid): CitadelStatus {
  const { width, height } = grid;
  const total = Math.max(0, width) * Math.max(0, height);
  const outside = new Uint8Array(total);
  if (width <= 0 || height <= 0) {
    return { outsideCitadelMask: outside, sealed: false, sealedWithoutGate: false };
  }
  const fortAt = (i: number): FortGridTile => grid.fortifications?.[i] ?? 'none';
  // 개편 R8 WRP-42: one fortification bitmap + a typed BFS queue (same flood fill, no per-visit closure lookups).
  const fortBits = new Uint8Array(total);
  const fortifications = grid.fortifications;
  if (fortifications !== undefined) {
    for (let i = 0; i < total; i++) if ((fortifications[i] ?? 'none') !== 'none') fortBits[i] = 1;
  }
  const isFort = (i: number): boolean => fortBits[i] === 1;
  const indexOf = (x: number, y: number): number => y * width + x;
  const inBounds = (x: number, y: number): boolean => x >= 0 && x < width && y >= 0 && y < height;
  const queue = new Int32Array(total);
  let queueTail = 0;
  const seed = (x: number, y: number): void => {
    const i = indexOf(x, y);
    if (fortBits[i] === 1 || outside[i] === 1) return;
    outside[i] = 1;
    queue[queueTail++] = i;
  };
  for (let x = 0; x < width; x++) {
    seed(x, 0);
    seed(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    seed(0, y);
    seed(width - 1, y);
  }
  for (let head = 0; head < queueTail; head++) {
    const current = queue[head] as number;
    const x = current % width;
    const y = (current - x) / width;
    for (let k = 0; k < 4; k++) {
      const nx = x + (NEIGHBOUR_DX[k] as number);
      const ny = y + (NEIGHBOUR_DY[k] as number);
      if (!inBounds(nx, ny)) continue;
      const n = indexOf(nx, ny);
      if (fortBits[n] === 1 || outside[n] === 1) continue;
      outside[n] = 1;
      queue[queueTail++] = n;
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

/** `status` = a precomputed computeCitadelStatus(grid) (개편 R8 WRP-42 — the world shares one per rebuild). */
export function computeAutoSafeZone(grid: OrdersGrid, status: CitadelStatus = computeCitadelStatus(grid)): readonly TilePos[] {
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

  // 개편 R8 WRP-42: typed arrays and index loops (no per-neighbour TilePos allocation) — same result as before.
  const total = width * height;
  const OPEN = 1;
  const DOOR = 2;
  const WALL = 3;
  const kind = new Uint8Array(total);
  for (let index = 0; index < total; index++) {
    const k = tiles[index];
    kind[index] = k === 'open' ? OPEN : k === 'door' ? DOOR : k === 'wall' ? WALL : 0;
  }
  // Visit order fixed by the contract: up, left, right, down (NEIGHBOUR_OFFSETS).
  const neighbourOf = (index: number, k: number): number => {
    const x = index % width;
    const y = (index - x) / width;
    const nx = x + (NEIGHBOUR_DX[k] as number);
    const ny = y + (NEIGHBOUR_DY[k] as number);
    return nx < 0 || nx >= width || ny < 0 || ny >= height ? -1 : ny * width + nx;
  };

  // 1. Outside = flood fill from border 'open' tiles through 'open' only.
  const outside = new Uint8Array(total);
  const outsideQueue = new Int32Array(total);
  let outsideTail = 0;
  const seedOutside = (x: number, y: number): void => {
    const index = y * width + x;
    if (kind[index] !== OPEN || outside[index] === 1) {
      return;
    }
    outside[index] = 1;
    outsideQueue[outsideTail++] = index;
  };

  for (let x = 0; x < width; x++) {
    seedOutside(x, 0);
    seedOutside(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    seedOutside(0, y);
    seedOutside(width - 1, y);
  }

  for (let head = 0; head < outsideTail; head++) {
    const current = outsideQueue[head] as number;
    for (let k = 0; k < 4; k++) {
      const neighbour = neighbourOf(current, k);
      if (neighbour < 0 || outside[neighbour] === 1 || kind[neighbour] !== OPEN) {
        continue;
      }
      outside[neighbour] = 1;
      outsideQueue[outsideTail++] = neighbour;
    }
  }

  // 2. Indoor = 'open' tiles not reachable from outside.
  const indoor = new Uint8Array(total);
  for (let index = 0; index < total; index++) {
    indoor[index] = kind[index] === OPEN && outside[index] === 0 ? 1 : 0;
  }

  // 3. Building tiles = indoor + doors 4-adjacent to an indoor tile.
  const buildingTile = indoor.slice();
  for (let index = 0; index < total; index++) {
    if (kind[index] !== DOOR) {
      continue;
    }
    for (let k = 0; k < 4; k++) {
      const neighbour = neighbourOf(index, k);
      if (neighbour >= 0 && indoor[neighbour] === 1) {
        buildingTile[index] = 1;
        break;
      }
    }
  }

  // 4. Buildings = 4-connected components of building tiles, ordered by smallest
  //    row-major index (the ascending scan below produces that order naturally).
  const componentOf = new Int32Array(total).fill(-1);
  const components: number[][] = [];

  for (let start = 0; start < total; start++) {
    if (buildingTile[start] !== 1 || componentOf[start] !== -1) {
      continue;
    }

    const componentIndex = components.length;
    const members: number[] = [];
    const stack: number[] = [start];
    componentOf[start] = componentIndex;

    while (stack.length > 0) {
      const current = stack.pop() as number;
      members.push(current);
      for (let k = 0; k < 4; k++) {
        const neighbour = neighbourOf(current, k);
        if (neighbour < 0 || buildingTile[neighbour] !== 1 || componentOf[neighbour] !== -1) {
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
    return safeZoneTiles(safe, total, width);
  }

  const connectedTile = new Uint8Array(total);
  for (const member of firstComponent) {
    connectedTile[member] = 1;
  }

  let connectedCount = 1;

  // 6. Greedily join the nearest not-yet-connected building with a BFS corridor.
  const visited = new Uint8Array(total);
  const parent = new Int32Array(total);
  const queue = new Int32Array(total);
  while (connectedCount < components.length) {
    visited.fill(0);
    parent.fill(-1);
    let tail = 0;

    for (let index = 0; index < total; index++) {
      if (connectedTile[index] === 1) {
        visited[index] = 1;
        queue[tail++] = index;
      }
    }

    let reachedComponent = -1;
    let reachedFrom = -1;

    for (let head = 0; head < tail && reachedComponent === -1; head++) {
      const current = queue[head] as number;
      for (let k = 0; k < 4; k++) {
        const neighbour = neighbourOf(current, k);
        if (neighbour < 0) {
          continue;
        }

        if (buildingTile[neighbour] === 1 && connectedTile[neighbour] !== 1) {
          reachedComponent = componentOf[neighbour] ?? -1;
          reachedFrom = current;
          break;
        }

        if (visited[neighbour] === 1 || kind[neighbour] === WALL || buildingTile[neighbour] === 1) {
          continue;
        }

        visited[neighbour] = 1;
        parent[neighbour] = current;
        queue[tail++] = neighbour;
      }
    }

    if (reachedComponent === -1) {
      break;
    }

    // Corridor = path from the seed (exclusive) to the expanded tile (inclusive).
    let cursor = reachedFrom;
    while (cursor !== -1) {
      const previous = parent[cursor] as number;
      if (previous === -1) {
        break;
      }
      connectedTile[cursor] = 1;
      safe[cursor] = 1;
      cursor = previous;
    }

    const component = components[reachedComponent];
    if (component !== undefined) {
      for (const member of component) {
        connectedTile[member] = 1;
        safe[member] = 1;
      }
    }
    connectedCount++;
  }

  return safeZoneTiles(safe, total, width);
}

/** Row-major positions of every flagged tile (already unique and sorted row-major by y, then x). */
function safeZoneTiles(flags: Uint8Array, total: number, width: number): TilePos[] {
  const result: TilePos[] = [];
  for (let index = 0; index < total; index++) {
    if (flags[index] === 1) {
      const x = index % width;
      result.push({ x, y: (index - x) / width });
    }
  }
  return result;
}

export function refreshShelterZone(state: ShelterState, grid: OrdersGrid, status?: CitadelStatus): ShelterState {
  return { ...state, safeZone: computeAutoSafeZone(grid, status) };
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

