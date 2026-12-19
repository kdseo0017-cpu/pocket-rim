/**
 * PTH-08 multi-goal flow field (PR-W3-0). SSOT: `docs/spec/map.md` §11 PTH-08.
 *
 * One multi-source Dijkstra over the reverse edges: entering tile `t` costs `moveCost[t]` (PTH-02), so settling `u`
 * offers its passable neighbours `distance(u) + moveCost[u]`. Distances and the next-tile comparison stay in double
 * precision; only the returned `distance` is widened/narrowed to `Float32Array` (PTH-08 4). Pure and deterministic:
 * the grid is only read and ties are broken by the fixed PTH-01 neighbour order (ARCH-09).
 */

import type { FlowField, PathGrid, TileIndex } from './types';

/** Fixed neighbour order (PTH-01): up, left, right, down. No diagonals. */
const NEIGHBOUR_DX = [0, -1, 1, 0] as const;
const NEIGHBOUR_DY = [-1, 0, 0, 1] as const;

/**
 * Deterministic binary min-heap: `distance` ascending, then tile index ascending. Stale entries are skipped lazily.
 * 개편 R8 WRP-42: preallocated typed arrays grown by doubling (no per-push JS array growth) — same ordering (heapLess).
 */
interface MinHeap {
  tiles: Int32Array;
  distances: Float64Array;
  size: number;
}

function createHeap(capacity: number): MinHeap {
  const cap = Math.max(16, capacity);
  return { tiles: new Int32Array(cap), distances: new Float64Array(cap), size: 0 };
}

function heapLess(distanceA: number, tileA: number, distanceB: number, tileB: number): boolean {
  if (distanceA !== distanceB) {
    return distanceA < distanceB;
  }
  return tileA < tileB;
}

function heapPush(heap: MinHeap, tile: number, distance: number): void {
  if (heap.size === heap.tiles.length) {
    const grownTiles = new Int32Array(heap.tiles.length * 2);
    grownTiles.set(heap.tiles);
    const grownDistances = new Float64Array(heap.distances.length * 2);
    grownDistances.set(heap.distances);
    heap.tiles = grownTiles;
    heap.distances = grownDistances;
  }
  const tiles = heap.tiles;
  const distances = heap.distances;
  let index = heap.size;
  heap.size++;
  while (index > 0) {
    const parentIndex = (index - 1) >> 1;
    const parentTile = tiles[parentIndex] as number;
    const parentDistance = distances[parentIndex] as number;
    if (!heapLess(distance, tile, parentDistance, parentTile)) {
      break;
    }
    tiles[index] = parentTile;
    distances[index] = parentDistance;
    index = parentIndex;
  }
  tiles[index] = tile;
  distances[index] = distance;
}

/** Removes and returns the smallest tile, or -1 when the heap is empty. */
function heapPop(heap: MinHeap): number {
  if (heap.size === 0) {
    return -1;
  }
  const tiles = heap.tiles;
  const distances = heap.distances;
  const topTile = tiles[0] as number;
  heap.size--;
  const size = heap.size;
  if (size === 0) {
    return topTile;
  }
  const lastTile = tiles[size] as number;
  const lastDistance = distances[size] as number;
  let index = 0;
  for (;;) {
    const leftIndex = index * 2 + 1;
    if (leftIndex >= size) {
      break;
    }
    let childIndex = leftIndex;
    const rightIndex = leftIndex + 1;
    if (
      rightIndex < size &&
      heapLess(
        distances[rightIndex] as number,
        tiles[rightIndex] as number,
        distances[leftIndex] as number,
        tiles[leftIndex] as number,
      )
    ) {
      childIndex = rightIndex;
    }
    const childTile = tiles[childIndex] as number;
    const childDistance = distances[childIndex] as number;
    if (!heapLess(childDistance, childTile, lastDistance, lastTile)) {
      break;
    }
    tiles[index] = childTile;
    distances[index] = childDistance;
    index = childIndex;
  }
  tiles[index] = lastTile;
  distances[index] = lastDistance;
  return topTile;
}

export function computeFlowField(grid: PathGrid, goals: readonly TileIndex[]): FlowField {
  const width = grid.width;
  const height = grid.height;
  const size = width * height;

  // PTH-08 1: valid goals are inside the grid and passable; duplicates collapse to one entry.
  const isGoal = new Uint8Array(size);
  const heap = createHeap(size);
  // PTH-08 4: the working distance field stays in double precision.
  const distance = new Float64Array(size).fill(Number.POSITIVE_INFINITY);

  for (const goal of goals) {
    if (!Number.isInteger(goal) || goal < 0 || goal >= size) {
      continue;
    }
    if (!grid.passable[goal] || isGoal[goal] === 1) {
      continue;
    }
    isGoal[goal] = 1;
    distance[goal] = 0;
    heapPush(heap, goal, 0);
  }

  // PTH-08 2: multi-source Dijkstra. Settling u (distance d) relaxes each passable neighbour v to d + moveCost[u].
  const closed = new Uint8Array(size);
  for (;;) {
    const tile = heapPop(heap);
    if (tile < 0) {
      break;
    }
    if (closed[tile] === 1) {
      continue;
    }
    closed[tile] = 1;
    const baseDistance = distance[tile] ?? Number.POSITIVE_INFINITY;
    const entryCost = grid.moveCost[tile] ?? Number.POSITIVE_INFINITY;
    const candidate = baseDistance + entryCost;
    const exitBlocked = grid.exitBlocked;
    const x = tile % width;
    const y = (tile - x) / width;
    for (let k = 0; k < NEIGHBOUR_DX.length; k++) {
      const nx = x + (NEIGHBOUR_DX[k] ?? 0);
      if (nx < 0 || nx >= width) {
        continue;
      }
      const ny = y + (NEIGHBOUR_DY[k] ?? 0);
      if (ny < 0 || ny >= height) {
        continue;
      }
      const neighbour = ny * width + nx;
      if (!grid.passable[neighbour]) {
        continue;
      }
      // PTH-09: the forward move neighbour -> tile (opposite direction 3 - k) must be allowed.
      if (exitBlocked !== undefined && (((exitBlocked[neighbour] ?? 0) >> (NEIGHBOUR_DX.length - 1 - k)) & 1) !== 0) {
        continue;
      }
      if (candidate < (distance[neighbour] ?? Number.POSITIVE_INFINITY)) {
        distance[neighbour] = candidate;
        heapPush(heap, neighbour, candidate);
      }
    }
  }

  // PTH-08 3: next tile = the neighbour minimising distance(u) + moveCost[u], first in PTH-01 order on exact ties.
  const nextTile = new Int32Array(size).fill(-1);
  const storedDistance = new Float32Array(size);
  for (let tile = 0; tile < size; tile++) {
    const d = distance[tile] ?? Number.POSITIVE_INFINITY;
    storedDistance[tile] = d;
    if (isGoal[tile] === 1 || !grid.passable[tile] || !Number.isFinite(d)) {
      continue;
    }
    const x = tile % width;
    const y = (tile - x) / width;
    const blocked = grid.exitBlocked?.[tile] ?? 0;
    let best = -1;
    let bestValue = Number.POSITIVE_INFINITY;
    for (let k = 0; k < NEIGHBOUR_DX.length; k++) {
      if (((blocked >> k) & 1) !== 0) {
        continue;
      }
      const nx = x + (NEIGHBOUR_DX[k] ?? 0);
      if (nx < 0 || nx >= width) {
        continue;
      }
      const ny = y + (NEIGHBOUR_DY[k] ?? 0);
      if (ny < 0 || ny >= height) {
        continue;
      }
      const neighbour = ny * width + nx;
      if (!grid.passable[neighbour]) {
        continue;
      }
      const neighbourDistance = distance[neighbour] ?? Number.POSITIVE_INFINITY;
      if (!Number.isFinite(neighbourDistance)) {
        continue;
      }
      const value = neighbourDistance + (grid.moveCost[neighbour] ?? Number.POSITIVE_INFINITY);
      if (value < bestValue) {
        best = neighbour;
        bestValue = value;
      }
    }
    nextTile[tile] = best;
  }

  return {
    width,
    height,
    distance: storedDistance,
    nextTile,
  };
}
