/**
 * PR-R PTH-11 region graph · one-way region reachability. SSOT: `docs/spec/map.md` §11-2.
 *
 * 1B compile stub (phase 2 implements the spec): no edges (exact for grids without `exitBlocked`, where every region
 * is a 4-connected component), reachability = same region only.
 */

import type { PathGrid, RegionGraph } from './types';

export function computeRegionGraph(_grid: PathGrid, regions: ArrayLike<number>): RegionGraph {
  let regionCount = 0;
  for (let i = 0; i < regions.length; i++) {
    const label = regions[i] ?? -1;
    if (label + 1 > regionCount) regionCount = label + 1;
  }
  return { regionCount, successorStart: new Int32Array(regionCount + 1), successors: new Int32Array(0) };
}

export function canReachRegion(_graph: RegionGraph, from: number, to: number): boolean {
  return from >= 0 && to >= 0 && from === to;
}
