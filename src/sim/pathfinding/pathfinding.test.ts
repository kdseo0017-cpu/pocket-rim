import { describe, expect, it } from 'vitest';
import { BUILD_CONFIG } from '../../data/buildConfig';
import { MAP_CONFIG } from '../../data/mapConfig';
import { MOVEMENT_CONFIG } from '../../data/movementConfig';
import { generateMap, getTileSpeed, isTilePassable } from '../map';
import { createRng } from '../rng';
import * as pathfinding from './index';
import { computeRegions, findPath, findPathToAny } from './index';
import type { PathfindingApi, PathGrid } from './types';

// ---------------------------------------------------------------------------
// Test helpers (no implementation logic)
// ---------------------------------------------------------------------------

/** '.' cost 1, '2' cost 2, 'c' cost 0.5, '#' impassable. Arrays are frozen to catch mutation. */
function gridFrom(rows: readonly string[]): PathGrid {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const passable: boolean[] = [];
  const moveCost: number[] = [];
  for (const row of rows) {
    for (const ch of row) {
      passable.push(ch !== '#');
      moveCost.push(ch === '2' ? 2 : ch === 'c' ? 0.5 : 1);
    }
  }
  return Object.freeze({
    width,
    height,
    passable: Object.freeze(passable),
    moveCost: Object.freeze(moveCost),
  });
}

function openGrid(width: number, height: number): PathGrid {
  return gridFrom(Array.from({ length: height }, () => '.'.repeat(width)));
}

/** MAP-01 map size from config (160x120). */
const W = MAP_CONFIG.width;
const H = MAP_CONFIG.height;

/** PathGrid of a freshly generated map (MAP-30 passability, MAP-31 speed -> cost 1 / speed). */
function generatedGrid(seed: number): { grid: PathGrid; hatch: number; nodeTiles: readonly number[] } {
  const { map } = generateMap(createRng(seed), MAP_CONFIG);
  const n = map.width * map.height;
  const passable: boolean[] = [];
  const moveCost: number[] = [];
  for (let i = 0; i < n; i++) {
    passable.push(isTilePassable(map, i, MAP_CONFIG, BUILD_CONFIG));
    moveCost.push(1 / getTileSpeed(map, i, MOVEMENT_CONFIG));
  }
  const grid = Object.freeze({
    width: map.width,
    height: map.height,
    passable: Object.freeze(passable),
    moveCost: Object.freeze(moveCost),
  });
  // Every footprint tile of the 2x2 orbital beam nodes (MAP-10), row-major.
  const nodeTiles = map.objects.flatMap((o, i) => (o === 'orbitalBeamNode' ? [i] : []));
  return { grid, hatch: map.hatchIndex, nodeTiles };
}

/** Reference BFS step count on a grid (test oracle when every passable tile costs 1). */
function bfsSteps(grid: PathGrid, start: number, goal: number): number {
  const n = grid.width * grid.height;
  const dist = new Array<number>(n).fill(-1);
  const queue = [start];
  dist[start] = 0;
  for (let head = 0; head < queue.length; head++) {
    const t = queue[head] as number;
    if (t === goal) return dist[t] as number;
    const x = t % grid.width;
    const y = (t - x) / grid.width;
    const nbrs = [
      y > 0 ? t - grid.width : -1,
      x > 0 ? t - 1 : -1,
      x < grid.width - 1 ? t + 1 : -1,
      y < grid.height - 1 ? t + grid.width : -1,
    ];
    for (const j of nbrs) {
      if (j >= 0 && dist[j] === -1 && grid.passable[j] === true) {
        dist[j] = (dist[t] as number) + 1;
        queue.push(j);
      }
    }
  }
  return -1;
}

function pathCost(grid: PathGrid, path: readonly number[]): number {
  return path.reduce((sum, t) => sum + (grid.moveCost[t] ?? Number.NaN), 0);
}

/** Every step is one of the 4 neighbours and every entered tile is passable. */
function expectValidPath(grid: PathGrid, start: number, path: readonly number[]): void {
  let prev = start;
  for (const t of path) {
    const px = prev % grid.width;
    const py = (prev - px) / grid.width;
    const x = t % grid.width;
    const y = (t - x) / grid.width;
    expect(Math.abs(px - x) + Math.abs(py - y)).toBe(1);
    expect(grid.passable[t]).toBe(true);
    prev = t;
  }
}

/** Reference Dijkstra (test oracle for optimal cost). */
function dijkstraCost(grid: PathGrid, start: number, goal: number): number {
  const n = grid.width * grid.height;
  const dist = new Array<number>(n).fill(Number.POSITIVE_INFINITY);
  const done = new Array<boolean>(n).fill(false);
  dist[start] = 0;
  for (;;) {
    let best = -1;
    for (let i = 0; i < n; i++) {
      if (!done[i] && (dist[i] ?? Infinity) < Infinity && (best < 0 || (dist[i] ?? 0) < (dist[best] ?? 0))) best = i;
    }
    if (best < 0) return Number.POSITIVE_INFINITY;
    if (best === goal) return dist[best] ?? Infinity;
    done[best] = true;
    const x = best % grid.width;
    const y = (best - x) / grid.width;
    for (const [dx, dy] of [
      [0, -1],
      [-1, 0],
      [1, 0],
      [0, 1],
    ] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= grid.width || ny >= grid.height) continue;
      const j = ny * grid.width + nx;
      if (!grid.passable[j]) continue;
      const nd = (dist[best] ?? 0) + (grid.moveCost[j] ?? 0);
      if (nd < (dist[j] ?? Infinity)) dist[j] = nd;
    }
  }
}

/** Small deterministic generator for random grids (xorshift32). */
function randomGrid(seed: number, width: number, height: number): PathGrid {
  let s = seed >>> 0 || 1;
  const next = (): number => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
  const rows: string[] = [];
  for (let y = 0; y < height; y++) {
    let row = '';
    for (let x = 0; x < width; x++) {
      const r = next();
      row += r < 0.2 ? '#' : r < 0.35 ? '2' : r < 0.5 ? 'c' : '.';
    }
    rows.push(row);
  }
  return gridFrom(rows);
}

// ---------------------------------------------------------------------------

describe('pathfinding module surface', () => {
  it('implements the PathfindingApi contract', () => {
    const api: PathfindingApi = pathfinding;
    expect(typeof api.findPath).toBe('function');
    expect(typeof api.findPathToAny).toBe('function');
    expect(typeof api.computeRegions).toBe('function');
  });
});

describe('PTH-01/03 deterministic 4-direction A*', () => {
  it('PTH-03 tie-break f -> h -> index on an open grid: (0,0) -> (2,2) goes right first', () => {
    expect(findPath(openGrid(5, 5), 0, 12)).toEqual([1, 2, 7, 12]);
  });

  it('PTH-01 equal-cost detours prefer the upper route (up before down)', () => {
    const grid = gridFrom(['.....', '.###.', '.....']);
    expect(findPath(grid, 5, 9)).toEqual([0, 1, 2, 3, 4, 9]);
  });

  it('PTH-03 same input twice gives the same path', () => {
    const grid = randomGrid(17, 20, 20);
    expect(findPath(grid, 0, 399)).toEqual(findPath(grid, 0, 399));
  });

  it('PTH-01 never moves diagonally and never enters impassable tiles', () => {
    const grid = gridFrom(['..#....', '..#.##.', '..#..#.', '.....#.']);
    const path = findPath(grid, 0, 6);
    expect(path.length).toBeGreaterThan(0);
    expectValidPath(grid, 0, path);
    expect(path[path.length - 1]).toBe(6);
  });
});

describe('PTH-02/03 least-cost paths', () => {
  it('PTH-02 prefers cheaper tiles over the shorter expensive route', () => {
    const grid = gridFrom(['..2..', 'cc.cc']);
    const path = findPath(grid, 0, 4);
    expect(path).toEqual([5, 6, 7, 8, 9, 4]);
    expect(pathCost(grid, path)).toBe(4);
  });

  it('PTH-02 the start tile is not charged and may be impassable', () => {
    const grid = gridFrom(['#..']);
    const path = findPath(grid, 0, 2);
    expect(path).toEqual([1, 2]);
    expect(pathCost(grid, path)).toBe(2);
  });

  it('PTH-03 returns an optimal path on random grids (matches Dijkstra)', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const grid = randomGrid(seed, 16, 12);
      const start = 0;
      const goal = 16 * 12 - 1;
      const path = findPath(grid, start, goal);
      const best = dijkstraCost(grid, start, goal);
      if (!grid.passable[goal] || best === Number.POSITIVE_INFINITY) {
        expect(path).toEqual([]);
      } else {
        expectValidPath(grid, start, path);
        expect(path[path.length - 1]).toBe(goal);
        expect(pathCost(grid, path)).toBeCloseTo(best, 9);
      }
    }
  });

  it('PTH-03 handles a full MAP-01 (160x120) map corner to corner', () => {
    const grid = openGrid(W, H);
    const path = findPath(grid, 0, W * H - 1);
    expect(path.length).toBe(W - 1 + H - 1);
    expectValidPath(grid, 0, path);
  });

  it('PTH-03 regression on generated 160x120 maps: hatch -> every orbital beam node tile is a valid shortest path (BFS oracle)', () => {
    for (const seed of [1, 42, 2024]) {
      const { grid, hatch, nodeTiles } = generatedGrid(seed);
      expect(nodeTiles.length).toBe(MAP_CONFIG.orbitalBeamNodes.count * MAP_CONFIG.orbitalBeamNodes.size.w * MAP_CONFIG.orbitalBeamNodes.size.h);
      // Freshly generated terrain (soil / rock floor) has unit cost everywhere, so BFS steps = optimal cost.
      expect(Array.from(grid.moveCost).every((c, i) => !grid.passable[i] || c === 1)).toBe(true);
      for (const g of nodeTiles) {
        const path = findPath(grid, hatch, g);
        expect(path.length).toBeGreaterThan(0);
        expect(path[path.length - 1]).toBe(g);
        expectValidPath(grid, hatch, path);
        expect(path.length).toBe(bfsSteps(grid, hatch, g));
      }
      const far = findPathToAny(grid, hatch, nodeTiles);
      expect(far.length).toBe(Math.min(...nodeTiles.map((g) => bfsSteps(grid, hatch, g))));
    }
  });
});

describe('PTH-04 path format and empty results', () => {
  const grid = gridFrom(['...#.', '...#.', '...#.']);

  it('PTH-04 start === goal returns []', () => {
    expect(findPath(grid, 1, 1)).toEqual([]);
  });

  it('PTH-04 unreachable goal returns []', () => {
    expect(findPath(grid, 0, 4)).toEqual([]);
  });

  it('PTH-04 impassable goal returns []', () => {
    expect(findPath(grid, 0, 3)).toEqual([]);
  });

  it('PTH-04 out-of-range goal returns []', () => {
    expect(findPath(grid, 0, 99)).toEqual([]);
    expect(findPath(grid, 0, -1)).toEqual([]);
  });

  it('PTH-04 excludes the start and includes the goal', () => {
    expect(findPath(grid, 0, 2)).toEqual([1, 2]);
  });
});

describe('PTH-05 multiple goals', () => {
  it('PTH-05 picks the cheapest goal', () => {
    const grid = openGrid(9, 2);
    expect(findPathToAny(grid, 4, [0, 8, 13])).toEqual([13]);
  });

  it('PTH-05 start inside the goal set returns []', () => {
    expect(findPathToAny(openGrid(4, 4), 5, [3, 5])).toEqual([]);
  });

  it('PTH-05 ignores impassable and out-of-range goals', () => {
    const grid = gridFrom(['..#..']);
    expect(findPathToAny(grid, 0, [2, 77, 1])).toEqual([1]);
    expect(findPathToAny(grid, 0, [2, 77])).toEqual([]);
    expect(findPathToAny(grid, 0, [])).toEqual([]);
  });

  it('PTH-05 skips unreachable goals and reaches a reachable one', () => {
    const grid = gridFrom(['..#..', '..#..']);
    expect(findPathToAny(grid, 0, [4, 6])).toEqual([1, 6]);
  });

  it('PTH-05 equals findPath for a single goal', () => {
    const grid = randomGrid(42, 12, 12);
    expect(findPathToAny(grid, 0, [143])).toEqual(findPath(grid, 0, 143));
  });
});

describe('PTH-06 connected regions', () => {
  it('PTH-06 labels components in row-major order of their first tile, impassable = -1', () => {
    const grid = gridFrom(['..#.', '###.', '.#..']);
    expect(computeRegions(grid)).toEqual(Int32Array.from([0, 0, -1, 1, -1, -1, -1, 1, 2, -1, 1, 1]));
  });

  it('PTH-06 uses 4-connectivity (diagonals do not connect)', () => {
    const grid = gridFrom(['.#', '#.']);
    expect(computeRegions(grid)).toEqual(Int32Array.from([0, -1, -1, 1]));
  });

  it('PTH-06 an open grid is a single region', () => {
    const regions = computeRegions(openGrid(W, H));
    expect(regions.length).toBe(W * H);
    expect(new Set(regions)).toEqual(new Set([0]));
  });
});

describe('PTH-01~06 typed-array grids (WLD-73 nav cache)', () => {
  it('a Uint8Array / Float32Array grid gives the same paths and regions as the boolean / number arrays', () => {
    for (const seed of [3, 7, 42]) {
      const grid = randomGrid(seed, 12, 12);
      const typed: PathGrid = {
        width: grid.width,
        height: grid.height,
        passable: Uint8Array.from(Array.from(grid.passable, (p) => (p ? 1 : 0))),
        moveCost: Float32Array.from(Array.from(grid.moveCost)),
      };
      // Every test cost is exactly representable in float32, so the results must be identical.
      expect(Array.from(typed.moveCost)).toEqual(Array.from(grid.moveCost));
      expect(findPath(typed, 0, 143)).toEqual(findPath(grid, 0, 143));
      expect(findPathToAny(typed, 5, [100, 143, 77])).toEqual(findPathToAny(grid, 5, [100, 143, 77]));
      expect(computeRegions(typed)).toEqual(computeRegions(grid));
    }
  });
});

describe('PTH-07 purity', () => {
  it('PTH-07 does not mutate the (frozen) grid', () => {
    const grid = randomGrid(9, 10, 10);
    expect(() => {
      findPath(grid, 0, 99);
      findPathToAny(grid, 0, [50, 99]);
      computeRegions(grid);
    }).not.toThrow();
  });
});
