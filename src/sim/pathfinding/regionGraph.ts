/**
 * PR-R PTH-11 region graph and one-way region reachability. SSOT: `docs/spec/map.md` §11-2.
 * Pure: inputs are only read, every call returns new arrays.
 */

import type { PathGrid, RegionGraph } from './types';

const NEIGHBOUR_DX = [0, -1, 1, 0] as const;
const NEIGHBOUR_DY = [-1, 0, 0, 1] as const;

export function computeRegionGraph(grid: PathGrid, regions: ArrayLike<number>): RegionGraph {
  let regionCount = 0;
  for (let i = 0; i < regions.length; i++) {
    const label = regions[i] ?? -1;
    if (label + 1 > regionCount) regionCount = label + 1;
  }

  const exitBlocked = grid.exitBlocked;
  const edges: Set<number>[] = [];
  for (let a = 0; a < regionCount; a++) {
    edges.push(new Set<number>());
  }

  if (exitBlocked !== undefined) {
    const width = grid.width;
    const height = grid.height;
    const size = width * height;
    for (let tile = 0; tile < size; tile++) {
      const from = regions[tile] ?? -1;
      const blocked = exitBlocked[tile] ?? 0;
      if (from < 0) {
        continue;
      }
      const x = tile % width;
      const y = (tile - x) / width;
      for (let k = 0; k < NEIGHBOUR_DX.length; k++) {
        if (((blocked >> k) & 1) !== 0) {
          continue;
        }
        const nx = x + (NEIGHBOUR_DX[k] ?? 0);
        const ny = y + (NEIGHBOUR_DY[k] ?? 0);
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) {
          continue;
        }
        const neighbour = ny * width + nx;
        if (!grid.passable[neighbour]) {
          continue;
        }
        const to = regions[neighbour] ?? -1;
        if (to >= 0 && to !== from) {
          edges[from]?.add(to);
        }
      }
    }
  }
  return buildCsr(regionCount, edges);
}

function buildCsr(regionCount: number, edges: readonly Set<number>[]): RegionGraph {
  const successorStart = new Int32Array(regionCount + 1);
  let total = 0;
  for (let a = 0; a < regionCount; a++) {
    successorStart[a] = total;
    total += edges[a]?.size ?? 0;
  }
  successorStart[regionCount] = total;
  const successors = new Int32Array(total);
  for (let a = 0; a < regionCount; a++) {
    const sorted = Array.from(edges[a] ?? []).sort((p, q) => p - q);
    successors.set(sorted, successorStart[a] ?? 0);
  }
  return { regionCount, successorStart, successors };
}

export function canReachRegion(graph: RegionGraph, from: number, to: number): boolean {
  if (from < 0 || to < 0) {
    return false;
  }
  if (from === to) {
    return true;
  }
  if (from >= graph.regionCount || to >= graph.regionCount) {
    return false;
  }
  const seen = new Uint8Array(graph.regionCount);
  const queue: number[] = [from];
  seen[from] = 1;
  for (let head = 0; head < queue.length; head++) {
    const region = queue[head] ?? 0;
    const end = graph.successorStart[region + 1] ?? 0;
    for (let s = graph.successorStart[region] ?? 0; s < end; s++) {
      const next = graph.successors[s] ?? -1;
      if (next === to) {
        return true;
      }
      if (next >= 0 && seen[next] !== 1) {
        seen[next] = 1;
        queue.push(next);
      }
    }
  }
  return false;
}
