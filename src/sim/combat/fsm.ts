/**
 * CMB-18 shot cycle · CMB-37 enemy FSM · CMB-38 target selection (PR-W3-2A). SSOT: docs/spec/combat.md.
 *
 * PHASE-1 COMPILE STUB (PR-W3-2A 1B): decideEnemyState keeps the input state, selectTarget returns null and
 * resolveShotCycle fires nothing. Implemented in stage 2 (worker).
 */

import type { RngState } from '../rng/types';
import type {
  CombatConfig,
  CombatGrid,
  EnemyDecision,
  EnemyDecisionInput,
  ShotCycleInput,
  ShotCycleResult,
  TargetCandidate,
  TargetPolicy,
  TargetShooter,
} from './types';

export function decideEnemyState(input: EnemyDecisionInput, _config: CombatConfig): EnemyDecision {
  return { state: input.state, pressure: input.pressure, advancePath: input.advancePath };
}

export function selectTarget(
  _shooter: TargetShooter,
  _candidates: readonly TargetCandidate[],
  _grid: CombatGrid,
  _config: CombatConfig,
  _policy: TargetPolicy = 'nearest',
): TargetCandidate | null {
  return null;
}

export function resolveShotCycle(input: ShotCycleInput, rng: RngState, _config: CombatConfig): ShotCycleResult {
  return {
    shotsFired: 0,
    nextShotTick: input.nextShotTick,
    prdStreak: input.shot.shooter.prdStreak,
    targetHealth: input.target.health,
    targetHit: false,
    rng,
    events: [],
  };
}
