import { describe, expect, it } from 'vitest';
import { BUILD_CONFIG } from '../../data/buildConfig';
import { MAP_CONFIG } from '../../data/mapConfig';
import { MOVEMENT_CONFIG } from '../../data/movementConfig';
import { generateMap, getTileSpeed, isTilePassable } from '../map';
import { createRng } from '../rng';
import { computeFlowField, findPathToAny } from './index';
import type { FlowField, PathGrid } from './types';

// ---------------------------------------------------------------------------
// PTH-08 flow field (PR-W3-0, map.md §11). Test helpers and oracles only — no implementation logic.
// ---------------------------------------------------------------------------

/** '.' cost 1, '2' cost 2, 'c' cost 0.5, '#' impassable (dyadic costs: every sum is exact in double precision). */
function gridFrom(rows: readonly string[]): PathGrid {
  const passable: boolean[] = [];
  const moveCost: number[] = [];
  for (const row of rows) {
    for (const ch of row) {
      passable.push(ch !== '#');
      moveCost.push(ch === '2' ? 2 : ch === 'c' ? 0.5 : 1);
    }
  }
  return Object.freeze({
    width: rows[0]?.length ?? 0,
    height: rows.length,
    passable: Object.freeze(passable),
    moveCost: Object.freeze(moveCost),
  });
}

/** Small deterministic LCG for random test grids (test-only; the sim never uses it). */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function randomGrid(seed: number, width: number, height: number): PathGrid {
  const next = lcg(seed);
  const rows: string[] = [];
  for (let y = 0; y < height; y++) {
    let row = '';
    for (let x = 0; x < width; x++) {
      const f = next();
      row += f < 0.25 ? '#' : f < 0.4 ? '2' : f < 0.5 ? 'c' : '.';
    }
    rows.push(row);
  }
  return gridFrom(rows);
}

function randomGoals(seed: number, n: number): number[] {
  const next = lcg(seed ^ 0x9e3779b9);
  const count = 1 + Math.floor(next() * 3);
  return Array.from({ length: count }, () => Math.floor(next() * n));
}

/** PTH-01 neighbour order: up, left, right, down (-1 outside the grid). */
function neighbours(width: number, height: number, t: number): number[] {
  const x = t % width;
  const y = (t - x) / width;
  return [y > 0 ? t - width : -1, x > 0 ? t - 1 : -1, x < width - 1 ? t + 1 : -1, y < height - 1 ? t + width : -1];
}

const passableAt = (grid: PathGrid, i: number): boolean => Boolean(grid.passable[i]);

/** Reference multi-source Dijkstra in double precision (O(n²) — small grids only). Infinity = impassable / unreachable. */
function oracleDistance(grid: PathGrid, goals: readonly number[]): number[] {
  const n = grid.width * grid.height;
  const dist = new Array<number>(n).fill(Number.POSITIVE_INFINITY);
  const done = new Array<boolean>(n).fill(false);
  for (const g of goals) if (Number.isInteger(g) && g >= 0 && g < n && passableAt(grid, g)) dist[g] = 0;
  for (;;) {
    let best = -1;
    for (let i = 0; i < n; i++) {
      if (!done[i] && Number.isFinite(dist[i]) && (best < 0 || (dist[i] as number) < (dist[best] as number))) best = i;
    }
    if (best < 0) return dist;
    done[best] = true;
    // Reverse edges: from u = best, a passable neighbour v enters u at cost moveCost[u].
    for (const v of neighbours(grid.width, grid.height, best)) {
      if (v < 0 || !passableAt(grid, v)) continue;
      const d = (dist[best] as number) + (grid.moveCost[best] as number);
      if (d < (dist[v] as number)) dist[v] = d;
    }
  }
}

/** PTH-08 3 oracle: neighbour minimising dist(u) + moveCost[u] (double), first in PTH-01 order on exact ties. */
function oracleNext(grid: PathGrid, dist: readonly number[], goals: ReadonlySet<number>, v: number): number {
  if (!passableAt(grid, v) || goals.has(v) || !Number.isFinite(dist[v])) return -1;
  let best = -1;
  let bestValue = Number.POSITIVE_INFINITY;
  for (const u of neighbours(grid.width, grid.height, v)) {
    if (u < 0 || !passableAt(grid, u) || !Number.isFinite(dist[u])) continue;
    const value = (dist[u] as number) + (grid.moveCost[u] as number);
    if (value < bestValue) {
      best = u;
      bestValue = value;
    }
  }
  return best;
}

const validGoalSet = (grid: PathGrid, goals: readonly number[]): Set<number> =>
  new Set(goals.filter((g) => Number.isInteger(g) && g >= 0 && g < grid.width * grid.height && passableAt(grid, g)));

/** Follows nextTile from v; returns the double-precision entry-cost sum and the tile it stops on. */
function follow(grid: PathGrid, field: FlowField, v: number): { cost: number; end: number; steps: number } {
  let t = v;
  let cost = 0;
  let steps = 0;
  const n = grid.width * grid.height;
  while ((field.nextTile[t] as number) !== -1 && steps <= n) {
    t = field.nextTile[t] as number;
    cost += grid.moveCost[t] as number;
    steps++;
  }
  return { cost, end: t, steps };
}

const pathCost = (grid: PathGrid, path: readonly number[]): number => path.reduce((s, t) => s + (grid.moveCost[t] as number), 0);

describe('PTH-08 flow field', () => {
  it('PTH-08 distance = least entry cost to the nearest goal (Dijkstra / findPathToAny oracle on random grids)', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const grid = randomGrid(seed, 12, 9);
      const n = grid.width * grid.height;
      const goals = randomGoals(seed, n);
      const valid = validGoalSet(grid, goals);
      const expected = oracleDistance(grid, goals);
      const field = computeFlowField(grid, goals);
      expect([field.width, field.height], `seed ${seed}`).toEqual([grid.width, grid.height]);
      expect(field.distance.length).toBe(n);
      for (let v = 0; v < n; v++) {
        // Stored as Float32 (PTH-08 4).
        expect(field.distance[v], `seed ${seed} tile ${v}`).toBe(Math.fround(expected[v] as number));
        // The oracle agrees with the PTH-05 multi-goal A* cost (same cost model, PTH-02).
        if (!passableAt(grid, v) || valid.has(v)) continue;
        const path = findPathToAny(grid, v, goals);
        if (Number.isFinite(expected[v])) expect(pathCost(grid, path), `seed ${seed} tile ${v}`).toBe(expected[v]);
        else expect(path, `seed ${seed} tile ${v}`).toEqual([]);
      }
    }
  });

  it('PTH-08 nextTile ties follow up -> left -> right -> down; goals, impassable and unreachable tiles are -1 (distance Infinity off the field)', () => {
    // 3x3 open grid, goal in the centre: every corner has two equal neighbours.
    const open = computeFlowField(gridFrom(['...', '...', '...']), [4]);
    expect([...open.distance]).toEqual([2, 1, 2, 1, 0, 1, 2, 1, 2]);
    // (0,0): right before down; (2,0): left before down; (0,2) / (2,2): up first.
    expect([...open.nextTile]).toEqual([1, 4, 1, 4, -1, 4, 3, 4, 5]);

    // A cheaper total wins over the neighbour order: (0,0) steps down (1 + 1) instead of right (2 + 1).
    const weighted = computeFlowField(gridFrom(['.2', '..']), [3]);
    expect([...weighted.distance]).toEqual([2, 1, 1, 0]);
    expect([...weighted.nextTile]).toEqual([2, 3, 3, -1]);

    // Impassable tiles and a sealed pocket: Infinity / -1.
    //                      0123
    const walled = gridFrom(['..#.', //  (3,0) is cut off by the wall column
      '..#.']);
    const f = computeFlowField(walled, [0]);
    for (const t of [2, 6, 3, 7]) {
      expect(f.distance[t], `tile ${t}`).toBe(Number.POSITIVE_INFINITY);
      expect(f.nextTile[t], `tile ${t}`).toBe(-1);
    }
    expect(f.distance[0]).toBe(0);
    expect(f.nextTile[0]).toBe(-1);
  });

  it('PTH-08 next-tile comparisons use double precision (distances that differ below Float32 resolution are not ties)', () => {
    // # u1 G1      G1 costs 1 + 1e-12 to enter, everything else 1.
    // u2 v #       v: up u1 = (1 + 1e-12) + 1, left u2 = 1 + 1 -> left wins, although both distances round to the same
    // G2 # #       Float32 value (a Float32 comparison would tie and pick up).
    const passable = [false, true, true, true, true, false, true, false, false];
    const moveCost = [1, 1, 1 + 1e-12, 1, 1, 1, 1, 1, 1];
    const grid: PathGrid = Object.freeze({ width: 3, height: 3, passable: Object.freeze(passable), moveCost: Object.freeze(moveCost) });
    const field = computeFlowField(grid, [2, 6]);
    expect(Math.fround(1 + 1e-12)).toBe(1);
    expect(field.distance[1]).toBe(Math.fround(1 + 1e-12));
    expect(field.distance[3]).toBe(1);
    expect(field.nextTile[4]).toBe(3);
    expect(field.distance[4]).toBe(2);
  });

  it('PTH-08 following nextTile from every reachable tile reaches a goal with total cost = distance (no cycles); nextTile matches the oracle rule on random grids', () => {
    for (let seed = 101; seed <= 125; seed++) {
      const grid = randomGrid(seed, 14, 10);
      const n = grid.width * grid.height;
      const goals = randomGoals(seed, n);
      const valid = validGoalSet(grid, goals);
      const expected = oracleDistance(grid, goals);
      const field = computeFlowField(grid, goals);
      expect(field.nextTile.length).toBe(n);
      for (let v = 0; v < n; v++) {
        expect(field.nextTile[v], `seed ${seed} tile ${v}`).toBe(oracleNext(grid, expected, valid, v));
        if (!Number.isFinite(expected[v])) continue;
        const walk = follow(grid, field, v);
        expect(walk.steps, `seed ${seed} tile ${v} cycles`).toBeLessThan(n);
        expect(valid.has(walk.end), `seed ${seed} tile ${v} ends on a goal`).toBe(true);
        expect(walk.cost, `seed ${seed} tile ${v}`).toBe(expected[v]);
      }
    }
  });

  it('PTH-08 multiple goals; impassable / out-of-range / duplicate goals ignored; no valid goal => nothing reachable', () => {
    //                      0123456
    const grid = gridFrom(['.......', '...#...']);
    const n = grid.width * grid.height;
    // Two goals at the ends of the top row: every tile walks to the nearer one.
    const two = computeFlowField(grid, [0, 6]);
    expect([...two.distance.slice(0, 7)]).toEqual([0, 1, 2, 3, 2, 1, 0]);
    expect(two.nextTile[1]).toBe(0);
    expect(two.nextTile[5]).toBe(6);
    // (3,0): left (2,0) and right (4,0) tie at 2 + 1 -> left first.
    expect(two.nextTile[3]).toBe(2);

    // Out-of-range, impassable (the '#' at index 10) and duplicate goals change nothing.
    const clean = computeFlowField(grid, [0]);
    const noisy = computeFlowField(grid, [-1, n, 10, 0, 0]);
    expect([...noisy.distance]).toEqual([...clean.distance]);
    expect([...noisy.nextTile]).toEqual([...clean.nextTile]);

    for (const goals of [[], [10], [-1, n]]) {
      const none = computeFlowField(grid, goals);
      expect([...none.distance], JSON.stringify(goals)).toEqual(new Array<number>(n).fill(Number.POSITIVE_INFINITY));
      expect([...none.nextTile], JSON.stringify(goals)).toEqual(new Array<number>(n).fill(-1));
    }
  });

  it('PTH-08 typed-array grids give the same field; the (frozen) grid is not mutated; new arrays every call', () => {
    const plain = randomGrid(7, 12, 9);
    const n = plain.width * plain.height;
    const typed: PathGrid = {
      width: plain.width,
      height: plain.height,
      passable: Uint8Array.from(Array.from({ length: n }, (_, i) => (plain.passable[i] ? 1 : 0))),
      moveCost: Float32Array.from(Array.from({ length: n }, (_, i) => plain.moveCost[i] as number)),
      // PTH-08 uses no heuristic: even a wrong cached minimum must not change the field.
      minMoveCost: 1000,
    };
    const goals = [5, 60, 100];
    const before = JSON.stringify(plain);
    const a = computeFlowField(plain, goals);
    const b = computeFlowField(plain, goals);
    const c = computeFlowField(typed, goals);
    expect(JSON.stringify(plain)).toBe(before);
    expect(a.distance).toBeInstanceOf(Float32Array);
    expect(a.nextTile).toBeInstanceOf(Int32Array);
    expect(a.distance).not.toBe(b.distance);
    expect(a.nextTile).not.toBe(b.nextTile);
    expect([...a.distance]).toEqual([...b.distance]);
    expect([...a.nextTile]).toEqual([...b.nextTile]);
    expect([...c.distance]).toEqual([...a.distance]);
    expect([...c.nextTile]).toEqual([...a.nextTile]);
  });

  it('PTH-08 generated open map (overhaul R0 MAP-91): every passable edge tile reaches the hatch', () => {
    const { map } = generateMap(createRng(1), MAP_CONFIG);
    const n = map.width * map.height;
    const passable: boolean[] = [];
    const moveCost: number[] = [];
    for (let i = 0; i < n; i++) {
      passable.push(isTilePassable(map, i, MAP_CONFIG, BUILD_CONFIG));
      moveCost.push(1 / getTileSpeed(map, i, MOVEMENT_CONFIG));
    }
    const grid: PathGrid = Object.freeze({ width: map.width, height: map.height, passable, moveCost });
    const entrance: number[] = [];
    for (let i = 0; i < n; i++) {
      const x = i % map.width;
      const y = (i - x) / map.width;
      if ((x === 0 || y === 0 || x === map.width - 1 || y === map.height - 1) && passable[i]) entrance.push(i);
    }
    expect(entrance.length).toBe(2 * (map.width + map.height) - 4);
    const field = computeFlowField(grid, [map.hatchIndex]);
    for (const t of entrance) {
      expect(Number.isFinite(field.distance[t]), `entrance ${t}`).toBe(true);
      const walk = follow(grid, field, t);
      expect(walk.end, `entrance ${t}`).toBe(map.hatchIndex);
      expect(Math.fround(walk.cost), `entrance ${t}`).toBe(field.distance[t]);
    }
    // MAP-13: the whole plain is one region, so every passable tile has a finite distance to the hatch.
    for (let i = 0; i < n; i++) if (passable[i]) expect(Number.isFinite(field.distance[i]), `tile ${i}`).toBe(true);
  });
});
