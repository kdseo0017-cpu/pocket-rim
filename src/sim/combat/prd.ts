/**
 * CMB-15 hit roll and the player-side PRD (AST-20~23 — implemented here until `src/sim/assist` exists, PR-W3-3).
 *
 * PHASE-1 COMPILE STUB (PR-W3-1 1단계): placeholder bodies so that `npm run typecheck` stays at 0 errors while the RED
 * tests describe the contract (`docs/spec/combat.md`). The phase-2 worker replaces every body.
 */

import type { RngState } from '../rng/types';
import type { CombatConfig, HitRollInput, HitRollResult } from './types';

/** AST-21 C(p) (stub: 0). */
export function solvePrdConstant(_p: number, _config: CombatConfig): number {
  return 0;
}

/** CMB-15 (stub: miss, nothing drawn). */
export function rollHitOutcome(input: HitRollInput, rng: RngState, _config: CombatConfig): HitRollResult {
  return { hit: false, prdStreak: input.prdStreak, rng };
}
