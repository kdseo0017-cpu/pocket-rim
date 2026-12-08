/**
 * CMB-01 / 10 / 11 / 14 distance, line of sight, effective cover and smoke (PR-W3-1).
 *
 * PHASE-1 COMPILE STUB (PR-W3-1 1단계): placeholder bodies so that `npm run typecheck` stays at 0 errors while the RED
 * tests describe the contract (`docs/spec/combat.md`). The phase-2 worker replaces every body.
 */

import type { CombatConfig, CombatGrid, SmokeArea, TileIndex } from './types';

/** CMB-01 (stub: 0). */
export function tileDistance(_width: number, _a: TileIndex, _b: TileIndex): number {
  return 0;
}

/** CMB-10 (stub: []). */
export function traceSightLine(_width: number, _from: TileIndex, _to: TileIndex): readonly TileIndex[] {
  return [];
}

/** CMB-10 (stub: false). */
export function hasLineOfSight(_grid: CombatGrid, _from: TileIndex, _to: TileIndex): boolean {
  return false;
}

/** CMB-11 (stub: 0). */
export function getEffectiveCover(
  _grid: CombatGrid,
  _shooter: TileIndex,
  _target: TileIndex,
  _config: CombatConfig,
): number {
  return 0;
}

/** CMB-14 (stub: false). */
export function isTileInSmoke(_width: number, _tile: TileIndex, _areas: readonly SmokeArea[], _tick: number): boolean {
  return false;
}

/** CMB-14 (stub: 0). */
export function getSmokeAccuracyMultiplier(
  _width: number,
  _shooter: TileIndex,
  _target: TileIndex,
  _areas: readonly SmokeArea[],
  _tick: number,
  _config: CombatConfig,
): number {
  return 0;
}
