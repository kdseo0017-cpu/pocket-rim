/**
 * CMB-60 gate 9-tile half-disc (PR-W3-1). Full gate validation (40% / 45 tiles / 3-wide) is the gate 1B (PR-W3-2).
 *
 * PHASE-1 COMPILE STUB (PR-W3-1 1단계): placeholder bodies so that `npm run typecheck` stays at 0 errors while the RED
 * tests describe the contract (`docs/spec/combat.md`). The phase-2 worker replaces every body.
 */

import type { CombatConfig, GateOutward, TileIndex } from './types';

/** CMB-60 (stub: false). */
export function isInGateHalfDisc(
  _width: number,
  _gate: TileIndex,
  _outward: GateOutward,
  _tile: TileIndex,
  _config: CombatConfig,
): boolean {
  return false;
}

/** CMB-60 (stub: []). */
export function listGateHalfDiscTiles(
  _width: number,
  _height: number,
  _gate: TileIndex,
  _outward: GateOutward,
  _config: CombatConfig,
): readonly TileIndex[] {
  return [];
}
