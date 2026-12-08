/**
 * CMB-13 / CMB-17 1 base hit chance, shot blocker and nominal hit chance p (PR-W3-1).
 *
 * PHASE-1 COMPILE STUB (PR-W3-1 1단계): placeholder bodies so that `npm run typecheck` stays at 0 errors while the RED
 * tests describe the contract (`docs/spec/combat.md`). The phase-2 worker replaces every body.
 */

import type { CombatConfig, CombatGrid, HitChanceInput, ShotBlocker, TileIndex, WeaponId } from './types';

/** CMB-13 1 (stub: 0). */
export function getBaseHitChance(_weapon: WeaponId, _distance: number, _config: CombatConfig): number {
  return 0;
}

/** CMB-17 1 (stub: always 'noLineOfSight'). */
export function getShotBlocker(
  _grid: CombatGrid,
  _shooter: TileIndex,
  _target: TileIndex,
  _weapon: WeaponId,
  _config: CombatConfig,
): ShotBlocker | null {
  return 'noLineOfSight';
}

/** CMB-13 (stub: 0). */
export function computeHitChance(_input: HitChanceInput, _config: CombatConfig): number {
  return 0;
}
