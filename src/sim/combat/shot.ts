/**
 * CMB-16 / CMB-17 hit-part roll and one resolved shot (PR-W3-1).
 *
 * PHASE-1 COMPILE STUB (PR-W3-1 1단계): placeholder bodies so that `npm run typecheck` stays at 0 errors while the RED
 * tests describe the contract (`docs/spec/combat.md`). The phase-2 worker replaces every body.
 */

import type { HealthConfig } from '../health/types';
import type { RngState } from '../rng/types';
import type { CombatConfig, PartRollResult, ShotInput, ShotResolution } from './types';

/** CMB-16 (stub: torso, nothing drawn). */
export function rollHitPart(_effectiveCover: number, rng: RngState, _healthConfig: HealthConfig): PartRollResult {
  return { part: 'torso', rng };
}

/** CMB-17 (stub: never fired, nothing drawn). */
export function resolveShot(
  input: ShotInput,
  rng: RngState,
  _config: CombatConfig,
  _healthConfig: HealthConfig,
): ShotResolution {
  return { fired: false, blocker: 'noLineOfSight', rng, prdStreak: input.shooter.prdStreak };
}
