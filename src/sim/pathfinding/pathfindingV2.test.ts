/**
 * PR-R path finding v2 (docs/spec/map.md §11-2 PTH-09~12): one-way moves (exitBlocked), regions = strongly connected
 * components, the region graph + one-way region reachability, and the per-faction grids (door fixture — the S2 gate
 * stand-in). Oracles below are plain BFS / Dijkstra transcriptions of the PTH-09 move rule — independent of the
 * implementation.
 */
import { describe, expect, it } from 'vitest';
import { buildCombatGrid, buildEnemyPathGrid } from '../combat';
import { at, cfg, idxOf, ringOf, W0, withBuilt } from '../world/testHelpers';
import * as pathfinding from './index';
import { canReachRegion, computeFlowField, computeRegionGraph, computeRegions, EXIT_BLOCK, findPath, findPathToAny } from './index';
import type { PathGrid, RegionGraph } from './types';

// ---------------------------------------------------------------------------
// Test helpers (no implementation logic)
// ---------------------------------------------------------------------------

/** PTH-01 neighbour order; bit k of exitBlocked = the k-th direction (PTH-09). */
const DIRS = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
] as const;

/**
 * '.' cost 1, '2' cost 2, 'c' cost 0.5, '#' impassable; `exits` = exitBlocked bits per tile (others 0). Arrays are frozen
 * to catch mutation. Without `exits` the grid has no exitBlocked field at all.
 */
function gridFrom(rows: readonly string[], exits?: Readonly<Record<number, number>>): PathGrid {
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
  const base = { width, height, passable: Object.freeze(passable), moveCost: Object.freeze(moveCost) };
  if (exits === undefined) return Object.freeze(base);
  const exitBlocked = new Array<number>(width * height).fill(0);
  for (const [i, bits] of Object.entries(exits)) exitBlocked[Number(i)] = bits;
  return Object.freeze({ ...base, exitBlocked: Object.freeze(exitBlocked) });
}

/** The PTH-09 move rule: the k-th neighbour of i when the move is allowed, else -1. */
function moveTo(grid: PathGrid, i: number, k: number): number {
  const x = i % grid.width;
  const y = (i - x) / grid.width;
  const [dx, dy] = DIRS[k] as readonly [number, number];
  const nx = x + dx;
  const ny = y + dy;
  if (nx < 0 || ny < 0 || nx >= grid.width || ny >= grid.height) return -1;
  const j = ny * grid.width + nx;
  if (!grid.passable[j]) return -1;
  if ((((grid.exitBlocked?.[i] ?? 0) >> k) & 1) === 1) return -1;
  return j;
}

/** Reachability oracle (BFS over allowed moves; the start itself counts as reached). */
function reachFrom(grid: PathGrid, start: number): boolean[] {
  const seen = new Array<boolean>(grid.width * grid.height).fill(false);
  seen[start] = true;
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    const t = queue[head] as number;
    for (let k = 0; k < 4; k++) {
      const j = moveTo(grid, t, k);
      if (j >= 0 && !seen[j]) {
        seen[j] = true;
        queue.push(j);
      }
    }
  }
  return seen;
}

/** Least entry-cost oracle from `start` to every tile (O(n²) Dijkstra over allowed moves). */
function costsFrom(grid: PathGrid, start: number): number[] {
  const n = grid.width * grid.height;
  const dist = new Array<number>(n).fill(Number.POSITIVE_INFINITY);
  const done = new Array<boolean>(n).fill(false);
  dist[start] = 0;
  for (;;) {
    let best = -1;
    for (let i = 0; i < n; i++) {
      if (!done[i] && (dist[i] as number) < Infinity && (best < 0 || (dist[i] as number) < (dist[best] as number))) best = i;
    }
    if (best < 0) return dist;
    done[best] = true;
    for (let k = 0; k < 4; k++) {
      const j = moveTo(grid, best, k);
      if (j < 0) continue;
      const nd = (dist[best] as number) + (grid.moveCost[j] as number);
      if (nd < (dist[j] as number)) dist[j] = nd;
    }
  }
}

/** Strongly connected labels oracle: mutual reachability, labelled by ascending smallest tile index; impassable -1. */
function sccOracle(grid: PathGrid): number[] {
  const n = grid.width * grid.height;
  const reach = Array.from({ length: n }, (_, i) => (grid.passable[i] ? reachFrom(grid, i) : []));
  const labels = new Array<number>(n).fill(-1);
  let next = 0;
  for (let i = 0; i < n; i++) {
    if (!grid.passable[i] || (labels[i] as number) >= 0) continue;
    for (let j = i; j < n; j++) {
      if (grid.passable[j] && reach[i]?.[j] === true && reach[j]?.[i] === true) labels[j] = next;
    }
    next++;
  }
  return labels;
}

/** Small deterministic generator (xorshift32). */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

/** Random rows ('#' 20%, '2' 15%, 'c' 15%) and, unless `exitRate` is 0, random exit bits (each bit with that rate). */
function randomExitGrid(seed: number, width: number, height: number, exitRate: number): PathGrid {
  const next = rng(seed);
  const rows: string[] = [];
  for (let y = 0; y < height; y++) {
    let row = '';
    for (let x = 0; x < width; x++) {
      const r = next();
      row += r < 0.2 ? '#' : r < 0.35 ? '2' : r < 0.5 ? 'c' : '.';
    }
    rows.push(row);
  }
  if (exitRate === 0) return gridFrom(rows);
  const exits: Record<number, number> = {};
  for (let i = 0; i < width * height; i++) {
    let bits = 0;
    for (let k = 0; k < 4; k++) if (next() < exitRate) bits |= 1 << k;
    exits[i] = bits;
  }
  return gridFrom(rows, exits);
}

/** Every step is an allowed PTH-09 move. */
function expectAllowedPath(grid: PathGrid, start: number, path: readonly number[]): void {
  let prev = start;
  for (const t of path) {
    const allowed = [0, 1, 2, 3].map((k) => moveTo(grid, prev, k));
    expect(allowed, `${prev} -> ${t}`).toContain(t);
    prev = t;
  }
}

const pathCost = (grid: PathGrid, path: readonly number[]): number => path.reduce((s, t) => s + (grid.moveCost[t] as number), 0);

/** CSR successors of region `a`. */
const successorsOf = (g: RegionGraph, a: number): number[] =>
  Array.from(g.successors.subarray(g.successorStart[a] as number, g.successorStart[a + 1] as number));

const SEEDS = [3, 7, 42, 99, 2026] as const;

// ---------------------------------------------------------------------------

describe('PR-R path finding v2 module surface', () => {
  it('index re-exports computeRegionGraph / canReachRegion and the EXIT_BLOCK bits in the PTH-01 order', () => {
    expect(typeof pathfinding.computeRegionGraph).toBe('function');
    expect(typeof pathfinding.canReachRegion).toBe('function');
    // PTH-09: bit 0 up (y-1), bit 1 left (x-1), bit 2 right (x+1), bit 3 down (y+1).
    expect(EXIT_BLOCK).toEqual({ up: 1, left: 2, right: 4, down: 8 });
  });
});

describe('PTH-09 one-way moves (exitBlocked)', () => {
  it('A → B is allowed and B → A is not: the A side bit is 0, the B side bit is set (findPath / findPathToAny)', () => {
    // Tile 0 = A, tile 1 = B. B cannot be left toward A (left bit).
    const g = gridFrom(['..'], { 1: EXIT_BLOCK.left });
    expect(findPath(g, 0, 1)).toEqual([1]);
    expect(findPath(g, 1, 0)).toEqual([]);
    expect(findPathToAny(g, 0, [1])).toEqual([1]);
    expect(findPathToAny(g, 1, [0])).toEqual([]);
    // The same bit on A blocks the other direction instead.
    const h = gridFrom(['..'], { 0: EXIT_BLOCK.right });
    expect(findPath(h, 0, 1)).toEqual([]);
    expect(findPath(h, 1, 0)).toEqual([0]);
    // Up / down bits too (2 rows).
    const v = gridFrom(['.', '.'], { 0: EXIT_BLOCK.down });
    expect(findPath(v, 0, 1)).toEqual([]);
    expect(findPath(v, 1, 0)).toEqual([0]);
  });

  it('a blocked exit forces the detour; the reverse trip keeps the short way (entry cost unchanged — PTH-02)', () => {
    //  .....
    //  .###.
    //  .....   (1,0) cannot be left toward (2,0).
    const g = gridFrom(['.....', '.###.', '.....'], { 1: EXIT_BLOCK.right });
    const forward = findPath(g, 0, 4);
    expectAllowedPath(g, 0, forward);
    expect(forward).toEqual([5, 10, 11, 12, 13, 14, 9, 4]);
    expect(pathCost(g, forward)).toBe(8);
    // Back from (4,0) to (0,0) along the top row: entering (1,0) from the right is allowed.
    expect(findPath(g, 4, 0)).toEqual([3, 2, 1, 0]);
  });

  it('the start tile may be impassable (PTH-02) and its own exitBlocked still applies', () => {
    expect(findPath(gridFrom(['#.']), 0, 1)).toEqual([1]);
    expect(findPath(gridFrom(['#.'], { 0: EXIT_BLOCK.right }), 0, 1)).toEqual([]);
    expect(findPathToAny(gridFrom(['#.'], { 0: EXIT_BLOCK.right }), 0, [1])).toEqual([]);
  });

  it('exitBlocked absent ≡ every bit 0: paths, regions, region graph and flow fields are identical', () => {
    for (const seed of SEEDS) {
      const plain = randomExitGrid(seed, 12, 12, 0);
      const zero: PathGrid = { ...plain, exitBlocked: new Array<number>(144).fill(0) };
      expect(findPath(zero, 0, 143)).toEqual(findPath(plain, 0, 143));
      expect(findPathToAny(zero, 5, [100, 143, 77])).toEqual(findPathToAny(plain, 5, [100, 143, 77]));
      expect(computeRegions(zero)).toEqual(computeRegions(plain));
      expect(computeRegionGraph(zero, computeRegions(zero))).toEqual(computeRegionGraph(plain, computeRegions(plain)));
      expect(computeFlowField(zero, [143, 77])).toEqual(computeFlowField(plain, [143, 77]));
    }
  });

  it('A* = Dijkstra oracle over the PTH-09 move rule, every step allowed, [] exactly when unreachable (random grids)', () => {
    for (const seed of SEEDS) {
      const g = randomExitGrid(seed, 9, 9, 0.3);
      const n = g.width * g.height;
      for (const start of [0, 13, 40, 80]) {
        const oracle = costsFrom(g, start);
        for (let goal = 0; goal < n; goal++) {
          if (goal === start) continue;
          const path = findPath(g, start, goal);
          const expected = g.passable[goal] ? (oracle[goal] as number) : Infinity;
          if (expected === Infinity) {
            expect(path, `${seed}: ${start} -> ${goal}`).toEqual([]);
          } else {
            expectAllowedPath(g, start, path);
            expect(path[path.length - 1]).toBe(goal);
            expect(pathCost(g, path), `${seed}: ${start} -> ${goal}`).toBe(expected);
          }
        }
        // PTH-05 several goals: the cheapest one under the same move rule.
        const goals = [n - 1, 31, 57].filter((t) => t !== start);
        const best = Math.min(...goals.map((t) => (g.passable[t] ? (oracle[t] as number) : Infinity)));
        const any = findPathToAny(g, start, goals);
        if (best === Infinity) expect(any).toEqual([]);
        else {
          expectAllowedPath(g, start, any);
          expect(pathCost(g, any)).toBe(best);
        }
      }
    }
  });

  it('flow field: distance[v] = least cost FROM v to a goal; nextTile[v] = the allowed neighbour minimising distance + cost (PTH-01 ties); following it reaches a goal at that cost', () => {
    // Hand case: a one-way corridor. (1,0) cannot be left toward (2,0).
    const line = gridFrom(['...'], { 1: EXIT_BLOCK.right });
    const towardEnd = computeFlowField(line, [2]);
    expect(Array.from(towardEnd.distance)).toEqual([Infinity, Infinity, 0]);
    expect(Array.from(towardEnd.nextTile)).toEqual([-1, -1, -1]);
    const towardStart = computeFlowField(line, [0]);
    expect(Array.from(towardStart.distance)).toEqual([0, 1, 2]);
    expect(Array.from(towardStart.nextTile)).toEqual([-1, 0, 1]);

    for (const seed of SEEDS) {
      const g = randomExitGrid(seed, 8, 8, 0.3);
      const n = g.width * g.height;
      const goals = [0, 27, 63].filter((t) => g.passable[t]);
      const field = computeFlowField(g, goals);
      const oracle = Array.from({ length: n }, (_, v) => {
        if (!g.passable[v]) return Infinity;
        const c = costsFrom(g, v);
        return Math.min(...goals.map((t) => c[t] as number));
      });
      for (let v = 0; v < n; v++) {
        expect(field.distance[v], `${seed}: distance ${v}`).toBe(oracle[v]);
        const isGoal = goals.includes(v);
        if (isGoal || oracle[v] === Infinity) {
          expect(field.nextTile[v], `${seed}: next ${v}`).toBe(-1);
          continue;
        }
        // Oracle next tile: allowed moves only, first in the PTH-01 order among the minimisers.
        let bestU = -1;
        let bestVal = Infinity;
        for (let k = 0; k < 4; k++) {
          const u = moveTo(g, v, k);
          if (u < 0 || oracle[u] === Infinity) continue;
          const val = (oracle[u] as number) + (g.moveCost[u] as number);
          if (val < bestVal) {
            bestVal = val;
            bestU = u;
          }
        }
        expect(field.nextTile[v], `${seed}: next ${v}`).toBe(bestU);
        // Following nextTile: allowed moves, no cycle, total entry cost = distance.
        let t = v;
        let cost = 0;
        const path: number[] = [];
        while (!goals.includes(t)) {
          const nx = field.nextTile[t] as number;
          expect(nx).toBeGreaterThanOrEqual(0);
          path.push(nx);
          cost += g.moveCost[nx] as number;
          t = nx;
          expect(path.length).toBeLessThanOrEqual(n);
        }
        expectAllowedPath(g, v, path);
        expect(cost).toBe(oracle[v]);
      }
    }
  });

  it('a Uint8Array exitBlocked gives the same results as a number array; frozen inputs are never mutated (PTH-07)', () => {
    for (const seed of SEEDS) {
      const g = randomExitGrid(seed, 10, 10, 0.25);
      const typed: PathGrid = {
        width: g.width,
        height: g.height,
        passable: Uint8Array.from(Array.from(g.passable, (p) => (p ? 1 : 0))),
        moveCost: Float32Array.from(Array.from(g.moveCost)),
        exitBlocked: Uint8Array.from(Array.from(g.exitBlocked ?? [])),
      };
      const before = Array.from(typed.exitBlocked ?? []);
      expect(findPath(typed, 0, 99)).toEqual(findPath(g, 0, 99));
      expect(findPathToAny(typed, 3, [50, 99, 72])).toEqual(findPathToAny(g, 3, [50, 99, 72]));
      expect(computeRegions(typed)).toEqual(computeRegions(g));
      expect(computeRegionGraph(typed, computeRegions(typed))).toEqual(computeRegionGraph(g, computeRegions(g)));
      expect(computeFlowField(typed, [99, 50])).toEqual(computeFlowField(g, [99, 50]));
      expect(Array.from(typed.exitBlocked ?? [])).toEqual(before);
      // The frozen number-array grid throws on any write.
      expect(() => {
        findPath(g, 0, 99);
        findPathToAny(g, 0, [50, 99]);
        computeRegionGraph(g, computeRegions(g));
        computeFlowField(g, [99]);
      }).not.toThrow();
    }
  });
});

describe('PTH-10 regions = strongly connected components (PTH-06 revised)', () => {
  it('without exitBlocked the labels are exactly the old 4-connected components (regression)', () => {
    expect(computeRegions(gridFrom(['..#.', '###.', '.#..']))).toEqual(Int32Array.from([0, 0, -1, 1, -1, -1, -1, 1, 2, -1, 1, 1]));
    expect(computeRegions(gridFrom(['.#', '#.']))).toEqual(Int32Array.from([0, -1, -1, 1]));
    for (const seed of SEEDS) {
      const g = randomExitGrid(seed, 16, 12, 0);
      expect(Array.from(computeRegions(g)), String(seed)).toEqual(sccOracle(g));
    }
  });

  it('two tiles joined only by a one-way move are different regions (no false "can reach"); clearing the bit joins them', () => {
    expect(computeRegions(gridFrom(['..'], { 1: EXIT_BLOCK.left }))).toEqual(Int32Array.from([0, 1]));
    expect(computeRegions(gridFrom(['..'], { 0: EXIT_BLOCK.right }))).toEqual(Int32Array.from([0, 1]));
    expect(computeRegions(gridFrom(['..'], { 1: 0 }))).toEqual(Int32Array.from([0, 0]));
  });

  it('a one-way edge inside a cycle keeps the whole ring one region (the long way round comes back)', () => {
    // 3x3 ring around a rock; (1,0) cannot be left toward (0,0) — (0,0) is still reached through the ring.
    const g = gridFrom(['...', '.#.', '...'], { 1: EXIT_BLOCK.left });
    expect(computeRegions(g)).toEqual(Int32Array.from([0, 0, 0, 0, -1, 0, 0, 0, 0]));
  });

  it('labels follow the smallest tile index of each region, whatever the direction of a one-way chain', () => {
    const left = EXIT_BLOCK.left;
    const right = EXIT_BLOCK.right;
    // 0 → 1 → 2 → 3 (no way back) and 3 → 2 → 1 → 0: both are four regions labelled 0, 1, 2, 3.
    expect(computeRegions(gridFrom(['....'], { 1: left, 2: left, 3: left }))).toEqual(Int32Array.from([0, 1, 2, 3]));
    expect(computeRegions(gridFrom(['....'], { 0: right, 1: right, 2: right }))).toEqual(Int32Array.from([0, 1, 2, 3]));
    // A two-tile region later in the row still gets the label of its first tile's order.
    expect(computeRegions(gridFrom(['#...'], { 2: left }))).toEqual(Int32Array.from([-1, 0, 1, 1]));
  });

  it('same label ⟺ mutual reachability; labels 0..k-1 by ascending smallest tile; impassable -1 (random oracle)', () => {
    for (const seed of SEEDS) {
      for (const rate of [0.15, 0.35]) {
        const g = randomExitGrid(seed, 7, 7, rate);
        expect(Array.from(computeRegions(g)), `${seed}/${rate}`).toEqual(sccOracle(g));
      }
    }
  });

  it('iterative (no recursion): a 20,000-tile one-way chain in either direction is labelled 0..19,999', () => {
    const n = 20_000;
    const row = '.'.repeat(n);
    const rightOnly: Record<number, number> = {};
    const leftOnly: Record<number, number> = {};
    for (let i = 0; i < n; i++) {
      rightOnly[i] = EXIT_BLOCK.left;
      leftOnly[i] = EXIT_BLOCK.right;
    }
    const expected = Int32Array.from({ length: n }, (_, i) => i);
    expect(computeRegions(gridFrom([row], rightOnly))).toEqual(expected);
    expect(computeRegions(gridFrom([row], leftOnly))).toEqual(expected);
  });
});

describe('PTH-11 region graph and one-way reachability', () => {
  it('without exitBlocked there are no edges: regionCount = the number of components, every CSR range empty', () => {
    const g = gridFrom(['..#.', '###.', '.#..']);
    const graph = computeRegionGraph(g, computeRegions(g));
    expect(graph.regionCount).toBe(3);
    expect(graph.successorStart).toEqual(Int32Array.from([0, 0, 0, 0]));
    expect(graph.successors).toEqual(new Int32Array(0));
    expect(canReachRegion(graph, 0, 1)).toBe(false);
    expect(canReachRegion(graph, 2, 2)).toBe(true);
  });

  it('a one-way chain 0 → 1 → 2 → 3: CSR successors, forward reach only', () => {
    const left = EXIT_BLOCK.left;
    const g = gridFrom(['....'], { 1: left, 2: left, 3: left });
    const graph = computeRegionGraph(g, computeRegions(g));
    expect(graph.regionCount).toBe(4);
    expect(graph.successorStart).toEqual(Int32Array.from([0, 1, 2, 3, 3]));
    expect(graph.successors).toEqual(Int32Array.from([1, 2, 3]));
    expect(canReachRegion(graph, 0, 3)).toBe(true);
    expect(canReachRegion(graph, 1, 2)).toBe(true);
    expect(canReachRegion(graph, 3, 0)).toBe(false);
    expect(canReachRegion(graph, 2, 1)).toBe(false);
    expect(canReachRegion(graph, 2, 2)).toBe(true);
    expect(canReachRegion(graph, -1, 0)).toBe(false);
    expect(canReachRegion(graph, 0, -1)).toBe(false);
    expect(canReachRegion(graph, -1, -1)).toBe(false);
  });

  it('successors are ascending, without duplicates (two parallel edges) and without the region itself', () => {
    // 3 columns x 2 rows: the middle column (region 1) reaches both sides through two moves each; the sides never
    // come back (column 0 cannot go right, column 2 cannot go left).
    const r = EXIT_BLOCK.right;
    const l = EXIT_BLOCK.left;
    const g = gridFrom(['...', '...'], { 0: r, 3: r, 2: l, 5: l });
    const regions = computeRegions(g);
    expect(regions).toEqual(Int32Array.from([0, 1, 2, 0, 1, 2]));
    const graph = computeRegionGraph(g, regions);
    expect(graph.regionCount).toBe(3);
    expect(successorsOf(graph, 0)).toEqual([]);
    expect(successorsOf(graph, 1)).toEqual([0, 2]);
    expect(successorsOf(graph, 2)).toEqual([]);
    expect(graph.successorStart).toEqual(Int32Array.from([0, 0, 2, 2]));
  });

  it('random oracle: edges = the region pairs joined by an allowed move; acyclic; canReachRegion ⟺ tile reachability', () => {
    for (const seed of SEEDS) {
      const g = randomExitGrid(seed, 7, 7, 0.3);
      const n = g.width * g.height;
      const regions = computeRegions(g);
      const graph = computeRegionGraph(g, regions);
      const k = Math.max(-1, ...Array.from(regions)) + 1;
      expect(graph.regionCount).toBe(k);
      expect(graph.successorStart.length).toBe(k + 1);
      // Expected edge sets from the tiles.
      const edges = Array.from({ length: k }, () => new Set<number>());
      for (let i = 0; i < n; i++) {
        if (!g.passable[i]) continue;
        for (let d = 0; d < 4; d++) {
          const j = moveTo(g, i, d);
          const a = regions[i] as number;
          const b = j >= 0 ? (regions[j] as number) : -1;
          if (b >= 0 && b !== a) edges[a]?.add(b);
        }
      }
      for (let a = 0; a < k; a++) {
        expect(successorsOf(graph, a), `${seed}: region ${a}`).toEqual([...(edges[a] ?? [])].sort((x, y) => x - y));
        for (const b of successorsOf(graph, a)) expect(canReachRegion(graph, b, a), `${seed}: cycle ${a}<->${b}`).toBe(false);
      }
      for (let i = 0; i < n; i++) {
        if (!g.passable[i]) continue;
        const reach = reachFrom(g, i);
        for (let j = 0; j < n; j++) {
          if (!g.passable[j]) continue;
          expect(canReachRegion(graph, regions[i] as number, regions[j] as number), `${seed}: ${i} -> ${j}`).toBe(reach[j]);
        }
      }
    }
  });

  it('pure: new arrays on every call, the (frozen) grid and the regions are not mutated', () => {
    const g = randomExitGrid(11, 8, 8, 0.3);
    const regions = computeRegions(g);
    const copy = Int32Array.from(regions);
    const a = computeRegionGraph(g, regions);
    const b = computeRegionGraph(g, regions);
    expect(b).toEqual(a);
    expect(b.successors).not.toBe(a.successors);
    expect(b.successorStart).not.toBe(a.successorStart);
    expect(regions).toEqual(copy);
    expect(computeRegions(g)).not.toBe(computeRegions(g));
  });
});

describe('PTH-12 faction grids — same functions, different grids (door fixture: the S2 gate stand-in)', () => {
  // A wall ring around the hatch with one door in its north side (built directly — completed, caches rebuilt).
  const ring = ringOf(-3, -3, 3, 3);
  const door = at(0, -3);
  const walled = withBuilt(
    W0,
    'wall',
    ring.filter((p) => p.x !== door.x || p.y !== door.y),
    false,
  );
  const world = withBuilt(walled, 'door', [door], false);
  const outside = idxOf(at(0, -5));
  const inside = idxOf(at(0, -1));
  const doorTile = idxOf(door);
  const wallTile = idxOf(at(-3, 0));
  const costPerHp = cfg.combat.breach.costPerHp;
  const enemyGrid = buildEnemyPathGrid(buildCombatGrid(world.map, cfg.map, cfg.build, cfg.combat), world.nav.moveCost, cfg.combat);

  it('colonist grid (world nav, WLD-73): the door is walked through at its tile cost, walls are blocked', () => {
    expect(world.nav.passable[doorTile]).toBe(1);
    expect(world.nav.passable[wallTile]).toBe(0);
    const path = findPath(world.nav, outside, inside);
    expect(path).toContain(doorTile);
    expect(path.some((t) => ring.some((p) => idxOf(p) === t && t !== doorTile))).toBe(false);
    expect(world.nav.regionByTile[outside]).toBe(world.nav.regionByTile[inside]);
  });

  it('enemy grid (CMB-46): door and walls are passable at the break cost 1 + maxHp × costPerHp; open tiles keep the nav cost', () => {
    expect(enemyGrid.passable[doorTile]).toBeTruthy();
    expect(enemyGrid.passable[wallTile]).toBeTruthy();
    expect(enemyGrid.moveCost[doorTile]).toBeCloseTo(1 + (cfg.build.structures.door.maxHp ?? Number.NaN) * costPerHp, 5);
    expect(enemyGrid.moveCost[wallTile]).toBeCloseTo(1 + (cfg.build.structures.wall.maxHp ?? Number.NaN) * costPerHp, 5);
    expect(enemyGrid.moveCost[outside]).toBe(world.nav.moveCost[outside]);
    expect(enemyGrid.exitBlocked ?? null).toBeNull();
  });

  it('the enemy path into the ring goes through the weaker door and pays its break cost; the colonist path pays none', () => {
    const enemyPath = findPath(enemyGrid, outside, inside);
    expect(enemyPath).toContain(doorTile);
    const colonistPath = findPath(world.nav, outside, inside);
    const breakCost = (enemyGrid.moveCost[doorTile] as number) - (world.nav.moveCost[doorTile] as number);
    expect(breakCost).toBeGreaterThan(0);
    expect(pathCost(enemyGrid, enemyPath)).toBeCloseTo(pathCost(world.nav, colonistPath) + breakCost, 4);
  });
});
