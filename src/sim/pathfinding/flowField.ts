/**
 * PTH-08 multi-goal flow field (PR-W3-0). SSOT: `docs/spec/map.md` §11 PTH-08.
 *
 * PR-W3-0 1B compile stub: returns a field with every tile unreachable (distance Infinity, nextTile -1) so the contract
 * compiles; the Dijkstra implementation is stage 2 (flowField.test.ts is RED until then).
 */

import type { FlowField, PathGrid, TileIndex } from './types';

export function computeFlowField(grid: PathGrid, _goals: readonly TileIndex[]): FlowField {
  const n = grid.width * grid.height;
  return {
    width: grid.width,
    height: grid.height,
    distance: new Float32Array(n).fill(Number.POSITIVE_INFINITY),
    nextTile: new Int32Array(n).fill(-1),
  };
}
