/**
 * Deterministic 4-direction A* pathfinding (headless).
 *
 * SSOT: `docs/spec/map.md` §11 (PTH-01~07). Every function is pure: the input grid is only read,
 * the search state (g/parent/closed/open) is local to the call, and ties are broken explicitly
 * (never via object key order).
 */

import type { PathGrid, TileIndex } from './types';

/** Fixed neighbour order (PTH-01): up, left, right, down. No diagonals. */
const NEIGHBOUR_DX = [0, -1, 1, 0] as const;
const NEIGHBOUR_DY = [-1, 0, 0, 1] as const;

/** One open-list entry. `h` and `tile` are kept only for the deterministic tie-break. */
interface HeapNode {
  readonly f: number;
  readonly h: number;
  readonly tile: TileIndex;
}

function heapLess(a: HeapNode, b: HeapNode): boolean {
  if (a.f !== b.f) {
    return a.f < b.f;
  }
  if (a.h !== b.h) {
    return a.h < b.h;
  }
  return a.tile < b.tile;
}

function heapPush(heap: HeapNode[], node: HeapNode): void {
  let index = heap.length;
  heap.push(node);
  while (index > 0) {
    const parentIndex = (index - 1) >> 1;
    const parent = heap[parentIndex];
    if (parent === undefined || !heapLess(node, parent)) {
      break;
    }
    heap[index] = parent;
    index = parentIndex;
  }
  heap[index] = node;
}

function heapPop(heap: HeapNode[]): HeapNode | undefined {
  const top = heap[0];
  const last = heap.pop();
  if (last === undefined || heap.length === 0) {
    return top;
  }

  const size = heap.length;
  let index = 0;
  for (;;) {
    const leftIndex = index * 2 + 1;
    if (leftIndex >= size) {
      break;
    }
    let childIndex = leftIndex;
    const rightIndex = leftIndex + 1;
    if (rightIndex < size) {
      const left = heap[leftIndex];
      const right = heap[rightIndex];
      if (left !== undefined && right !== undefined && heapLess(right, left)) {
        childIndex = rightIndex;
      }
    }
    const child = heap[childIndex];
    if (child === undefined || !heapLess(child, last)) {
      break;
    }
    heap[index] = child;
    index = childIndex;
  }
  heap[index] = last;

  return top;
}

/**
 * Manhattan distance (in tiles) from every tile to the nearest tile marked in `isGoal`.
 * Two raster passes compute the exact city-block distance transform in O(width * height).
 */
function goalDistanceField(width: number, height: number, isGoal: Uint8Array): Int32Array {
  const size = width * height;
  const unreachable = width + height;
  const distance = new Int32Array(size);
  for (let i = 0; i < size; i++) {
    distance[i] = isGoal[i] === 1 ? 0 : unreachable;
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tile = y * width + x;
      let best = distance[tile] ?? unreachable;
      if (x > 0) {
        const candidate = (distance[tile - 1] ?? unreachable) + 1;
        if (candidate < best) {
          best = candidate;
        }
      }
      if (y > 0) {
        const candidate = (distance[tile - width] ?? unreachable) + 1;
        if (candidate < best) {
          best = candidate;
        }
      }
      distance[tile] = best;
    }
  }

  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const tile = y * width + x;
      let best = distance[tile] ?? unreachable;
      if (x < width - 1) {
        const candidate = (distance[tile + 1] ?? unreachable) + 1;
        if (candidate < best) {
          best = candidate;
        }
      }
      if (y < height - 1) {
        const candidate = (distance[tile + width] ?? unreachable) + 1;
        if (candidate < best) {
          best = candidate;
        }
      }
      distance[tile] = best;
    }
  }

  return distance;
}

/** Rebuilds the path (goal first while walking parents), then reverses and drops the start. */
function reconstructPath(
  parent: Int32Array,
  start: TileIndex,
  goal: TileIndex,
): readonly TileIndex[] {
  const reversed: TileIndex[] = [];
  let current = goal;
  while (current !== start) {
    reversed.push(current);
    const previous = parent[current];
    if (previous === undefined || previous < 0) {
      return [];
    }
    current = previous;
  }
  reversed.reverse();
  return reversed;
}

/**
 * Least-cost deterministic 4-direction A* to the cheapest of `goals` (PTH-01~05).
 * `findPath` delegates here so both entry points agree exactly.
 */
export function findPathToAny(
  grid: PathGrid,
  start: TileIndex,
  goals: readonly TileIndex[],
): readonly TileIndex[] {
  const width = grid.width;
  const height = grid.height;
  const size = width * height;
  if (start < 0 || start >= size) {
    return [];
  }
  // PTH-05: the start tile is never "walked to", even when it is listed as a goal.
  if (goals.includes(start)) {
    return [];
  }

  const isGoal = new Uint8Array(size);
  const validGoals: TileIndex[] = [];
  for (const goal of goals) {
    if (goal < 0 || goal >= size) {
      continue;
    }
    if (!grid.passable[goal]) {
      continue;
    }
    if (isGoal[goal] !== 1) {
      isGoal[goal] = 1;
      validGoals.push(goal);
    }
  }
  if (validGoals.length === 0) {
    return [];
  }

  // PTH-03 heuristic scale: the cheapest cost of entering any passable tile. `buildNav` (WLD-73) caches it on the
  // grid; when present it is used as-is and the full-grid rescan is skipped (identical value by contract).
  let minCost = grid.minMoveCost;
  if (minCost === undefined) {
    minCost = Number.POSITIVE_INFINITY;
    for (let tile = 0; tile < size; tile++) {
      if (grid.passable[tile]) {
        const cost = grid.moveCost[tile];
        if (cost !== undefined && cost < minCost) {
          minCost = cost;
        }
      }
    }
  }
  if (!Number.isFinite(minCost)) {
    return [];
  }
  const scale = minCost;

  // PTH-03 few-goal shortcut: with 1~4 valid goals the full-grid distance field is skipped and h is the minimum
  // Manhattan distance over those goals — the same integer distance, hence identical h, paths and ties.
  let heuristic: (tile: TileIndex) => number;
  if (validGoals.length <= 4) {
    const goalX = validGoals.map((goal) => goal % width);
    const goalY = validGoals.map((goal) => (goal - (goal % width)) / width);
    heuristic = (tile: TileIndex): number => {
      const x = tile % width;
      const y = (tile - x) / width;
      let best = Number.POSITIVE_INFINITY;
      for (let i = 0; i < goalX.length; i++) {
        const candidate = Math.abs((goalX[i] ?? 0) - x) + Math.abs((goalY[i] ?? 0) - y);
        if (candidate < best) {
          best = candidate;
        }
      }
      return best * scale;
    };
  } else {
    const distance = goalDistanceField(width, height, isGoal);
    heuristic = (tile: TileIndex): number => (distance[tile] ?? 0) * scale;
  }

  const g = new Float64Array(size).fill(Number.POSITIVE_INFINITY);
  const parent = new Int32Array(size).fill(-1);
  const closed = new Uint8Array(size);
  const heap: HeapNode[] = [];

  g[start] = 0;
  const startH = heuristic(start);
  heapPush(heap, { f: startH, h: startH, tile: start });

  while (heap.length > 0) {
    const node = heapPop(heap);
    if (node === undefined) {
      break;
    }
    const tile = node.tile;
    if (closed[tile] === 1) {
      continue;
    }
    closed[tile] = 1;
    // PTH-05: the first valid goal popped under the open-list order is the cheapest one.
    if (isGoal[tile] === 1) {
      return reconstructPath(parent, start, tile);
    }

    const x = tile % width;
    const y = (tile - x) / width;
    const baseG = g[tile] ?? Number.POSITIVE_INFINITY;

    for (let k = 0; k < NEIGHBOUR_DX.length; k++) {
      const nx = x + (NEIGHBOUR_DX[k] ?? 0);
      const ny = y + (NEIGHBOUR_DY[k] ?? 0);
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) {
        continue;
      }
      const neighbour = ny * width + nx;
      if (!grid.passable[neighbour] || closed[neighbour] === 1) {
        continue;
      }
      const stepCost = grid.moveCost[neighbour];
      if (stepCost === undefined) {
        continue;
      }
      const tentativeG = baseG + stepCost;
      // PTH-03: a parent changes only when g strictly decreases.
      if (tentativeG < (g[neighbour] ?? Number.POSITIVE_INFINITY)) {
        g[neighbour] = tentativeG;
        parent[neighbour] = tile;
        const h = heuristic(neighbour);
        heapPush(heap, { f: tentativeG + h, h, tile: neighbour });
      }
    }
  }

  return [];
}

/** Least-cost 4-direction path to a single goal (PTH-01~04). */
export function findPath(
  grid: PathGrid,
  start: TileIndex,
  goal: TileIndex,
): readonly TileIndex[] {
  return findPathToAny(grid, start, [goal]);
}

/**
 * 4-connected regions of passable tiles (PTH-06).
 * Labels are assigned in row-major order of each component's first tile; impassable tiles are -1.
 */
export function computeRegions(grid: PathGrid): Int32Array {
  const width = grid.width;
  const height = grid.height;
  const size = width * height;
  const labels = new Int32Array(size).fill(-1);
  const queue: TileIndex[] = [];
  let nextLabel = 0;

  for (let seed = 0; seed < size; seed++) {
    if (!grid.passable[seed] || labels[seed] !== -1) {
      continue;
    }
    labels[seed] = nextLabel;
    queue.length = 0;
    queue.push(seed);
    let head = 0;
    while (head < queue.length) {
      const tile = queue[head] ?? 0;
      head++;
      const x = tile % width;
      const y = (tile - x) / width;
      for (let k = 0; k < NEIGHBOUR_DX.length; k++) {
        const nx = x + (NEIGHBOUR_DX[k] ?? 0);
        const ny = y + (NEIGHBOUR_DY[k] ?? 0);
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) {
          continue;
        }
        const neighbour = ny * width + nx;
        if (!grid.passable[neighbour] || labels[neighbour] !== -1) {
          continue;
        }
        labels[neighbour] = nextLabel;
        queue.push(neighbour);
      }
    }
    nextLabel++;
  }

  return labels;
}
