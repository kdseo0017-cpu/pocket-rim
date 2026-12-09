/**
 * CMB-60 gate 9-tile half-disc (PR-W3-1). Full gate validation (40% / 45 tiles / 3-wide) is the gate 1B (PR-W3-2).
 */

import { computeWideTiles } from './breach';
import { tileDistance } from './sight';
import type { CombatConfig, CombatGrid, GateEvaluation, GateOutward, GateSpec, TileIndex } from './types';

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

/**
 * CMB-61 gate open-ratio validation: gate passable → open tiles = passable tiles within the `minPassageWidth` dilation of
 * the wide tiles connected (4-neighbour) to the passable wide tiles on the map edge → ratio over the half-disc tiles
 * that are not (impassable and not breachable).
 */
export function evaluateGate(grid: CombatGrid, gate: GateSpec, config: CombatConfig): GateEvaluation {
  const { width, height } = grid;
  const size = width * height;
  const blocked: GateEvaluation = { valid: false, openTiles: 0, eligibleTiles: 0, openRatio: 0, reason: 'gateBlocked' };
  if (!Number.isInteger(gate.tile) || gate.tile < 0 || gate.tile >= size) return blocked;
  if (!Boolean(grid.passable[gate.tile])) return blocked;

  const wide = computeWideTiles(grid, config);

  // Wide tiles connected to the map edge (4 directions).
  const reached = new Uint8Array(size);
  const queue: TileIndex[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x !== 0 && y !== 0 && x !== width - 1 && y !== height - 1) continue;
      const tile = y * width + x;
      if (wide[tile] === 1 && reached[tile] === 0) {
        reached[tile] = 1;
        queue.push(tile);
      }
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const tile = queue[head] as TileIndex;
    const x = tile % width;
    const y = Math.floor(tile / width);
    const visit = (nx: number, ny: number): void => {
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) return;
      const next = ny * width + nx;
      if (wide[next] !== 1 || reached[next] === 1) return;
      reached[next] = 1;
      queue.push(next);
    };
    visit(x, y - 1);
    visit(x - 1, y);
    visit(x + 1, y);
    visit(x, y + 1);
  }

  // Dilate every reached tile by the passage-width square.
  const half = (config.breach.minPassageWidth - 1) / 2;
  const open = new Uint8Array(size);
  for (const tile of queue) {
    const x = tile % width;
    const y = Math.floor(tile / width);
    for (let oy = -half; oy <= half; oy++) {
      for (let ox = -half; ox <= half; ox++) {
        const nx = x + ox;
        const ny = y + oy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        open[ny * width + nx] = 1;
      }
    }
  }

  let eligibleTiles = 0;
  let openTiles = 0;
  for (const tile of listGateHalfDiscTiles(width, height, gate.tile, gate.outward, config)) {
    const isPassable = Boolean(grid.passable[tile]);
    if (!isPassable && !Boolean(grid.breachable[tile])) continue;
    eligibleTiles += 1;
    if (isPassable && open[tile] === 1) openTiles += 1;
  }

  const openRatio = eligibleTiles > 0 ? openTiles / eligibleTiles : 0;
  let reason: GateEvaluation['reason'] = null;
  if (openRatio < config.gate.minOpenRatio) reason = 'lowOpenRatio';
  else if (openTiles < config.gate.minOpenTiles) reason = 'fewOpenTiles';
  return { valid: reason === null, openTiles, eligibleTiles, openRatio, reason };
}
