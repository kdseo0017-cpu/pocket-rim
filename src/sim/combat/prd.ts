/**
 * CMB-15 hit roll and the player-side PRD (AST-20~23 — implemented here until `src/sim/assist` exists, PR-W3-3).
 *
 * Pure functions: the only randomness is the injected `RngState` draw, read from `../rng`.
 */

import { nextFloat } from '../rng';
import type { RngState } from '../rng/types';
import type { CombatConfig, HitRollInput, HitRollResult } from './types';

/**
 * AST-21 expected attempts until a hit under the PRD constant `c`, with per-attempt hit probability
 * min(1, c·n): E(c) = Σ n · P(first hit on attempt n). Private helper.
 */
function expectedAttempts(c: number): number {
  let survive = 1;
  let expected = 0;
  for (let n = 1; survive > 0; n++) {
    const ph = Math.min(1, c * n);
    expected += n * survive * ph;
    survive *= 1 - ph;
    if (ph >= 1) break;
  }
  return expected;
}

/** AST-21 C(p): the constant in [0, p] whose long-run mean hit rate 1 / E(c) equals p (bisection, fixed steps). */
export function solvePrdConstant(p: number, config: CombatConfig): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;

  let lo = 0;
  let hi = p;
  for (let i = 0; i < config.prd.solveIterations; i++) {
    const mid = (lo + hi) / 2;
    if (1 / expectedAttempts(mid) < p) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) / 2;
}

/** CMB-15 exactly one nextFloat draw: colonist + PRD → f < min(1, C(p)(m + 1)); otherwise f < p. */
export function rollHitOutcome(input: HitRollInput, rng: RngState, config: CombatConfig): HitRollResult {
  const draw = nextFloat(rng);
  const f = draw.value;

  if (input.faction === 'enemy') {
    return { hit: f < input.p, prdStreak: input.prdStreak, rng: draw.rng };
  }

  if (!input.prdEnabled) {
    return { hit: f < input.p, prdStreak: 0, rng: draw.rng };
  }

  const constant = solvePrdConstant(input.p, config);
  const threshold = Math.min(1, constant * (input.prdStreak + 1));
  const hit = f < threshold;
  return { hit, prdStreak: hit ? 0 : input.prdStreak + 1, rng: draw.rng };
}
