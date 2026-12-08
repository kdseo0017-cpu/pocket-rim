/**
 * CMB-60 gate 9-tile half-disc (PR-W3-1). Full gate validation (40% / 45 tiles / 3-wide) is the gate 1B (PR-W3-2).
 */

import { tileDistance } from './sight';
import type { CombatConfig, GateOutward, TileIndex } from './types';

/** Outward unit vectors per side (y grows downward). */
const OUTWARD_VECTORS: Readonly<Record<GateOutward, readonly [number, number]>> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

/** CMB-60: distance(gate, tile) <= halfDiscRadius and strictly on the outward side of the gate. */
export function isInGateHalfDisc(
  width: number,
  gate: TileIndex,
  outward: GateOutward,
  tile: TileIndex,
  config: CombatConfig,
): boolean {
  const [ox, oy] = OUTWARD_VECTORS[outward];
  const gx = gate % width;
  const gy = Math.floor(gate / width);
  const tx = tile % width;
  const ty = Math.floor(tile / width);

  if ((tx - gx) * ox + (ty - gy) * oy <= 0) return false;
  return tileDistance(width, gate, tile) <= config.gate.halfDiscRadius;
}

/** CMB-60: every in-grid half-disc tile, row-major ascending. */
export function listGateHalfDiscTiles(
  width: number,
  height: number,
  gate: TileIndex,
  outward: GateOutward,
  config: CombatConfig,
): readonly TileIndex[] {
  const tiles: TileIndex[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tile = y * width + x;
      if (isInGateHalfDisc(width, gate, outward, tile, config)) tiles.push(tile);
    }
  }
  return tiles;
}
