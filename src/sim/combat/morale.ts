/**
 * CMB-31~35 remaining eHP, wave morale, commander kills, auto mop-up and raid outcome (PR-W3-1).
 *
 * PHASE-1 COMPILE STUB (PR-W3-1 1단계): placeholder bodies so that `npm run typecheck` stays at 0 errors while the RED
 * tests describe the contract (`docs/spec/combat.md`). The phase-2 worker replaces every body.
 */

import type { HealthConfig, HealthState } from '../health/types';
import type {
  CombatantId,
  CombatConfig,
  CombatEventDraft,
  EnemyKindId,
  MoraleEvaluation,
  RaidOutcome,
  WaveMoraleState,
} from './types';

/** CMB-31 (stub: 0). */
export function getRemainingEhp(
  _health: HealthState,
  _alive: boolean,
  _baseEhp: number,
  _healthConfig: HealthConfig,
): number {
  return 0;
}

/** CMB-32 (stub: initialPower 0). */
export function createWaveMorale(raidId: number, _kinds: readonly EnemyKindId[], _config: CombatConfig): WaveMoraleState {
  return { raidId, initialPower: 0, commanderKillIds: [], retreatTriggered: false };
}

/** CMB-32 (stub: no loss, no retreat). */
export function evaluateWaveMorale(
  morale: WaveMoraleState,
  _currentPower: number,
  _config: CombatConfig,
): MoraleEvaluation {
  return { morale, casualtyLoss: 0, commanderLoss: 0, moraleLoss: 0, shouldRetreat: false };
}

/** CMB-33 (stub: unchanged, no event). */
export function recordCommanderKill(
  morale: WaveMoraleState,
  _enemyId: CombatantId,
  _kind: EnemyKindId,
  _config: CombatConfig,
): { readonly morale: WaveMoraleState; readonly event: CombatEventDraft | null } {
  return { morale, event: null };
}

/** CMB-34 (stub: false). */
export function shouldAutoMopUp(_enemyPower: number, _actionableColonists: number, _config: CombatConfig): boolean {
  return false;
}

/** CMB-35 (stub: always 'repelled'). */
export function decideRaidOutcome(
  morale: WaveMoraleState,
  _mopUpTriggered: boolean,
): { readonly outcome: RaidOutcome; readonly event: CombatEventDraft } {
  return { outcome: 'repelled', event: { kind: 'raidEnded', payload: { raidId: morale.raidId, outcome: 'repelled' } } };
}
