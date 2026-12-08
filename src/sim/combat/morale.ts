/**
 * CMB-31~35 remaining eHP, wave morale, commander kills, auto mop-up and raid outcome (PR-W3-1).
 *
 * Pure functions over the injected `CombatConfig`: they never mutate their inputs and every number is read from
 * config (`docs/spec/combat.md`).
 */

import { getPainPoints } from '../health';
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

/** CMB-31 alive ? baseEhp × max(0, 1 − pain / pain.thresholds.extreme) : 0. */
export function getRemainingEhp(
  health: HealthState,
  alive: boolean,
  baseEhp: number,
  healthConfig: HealthConfig,
): number {
  if (!alive) return 0;
  const pain = getPainPoints(health, healthConfig);
  const remaining = 1 - pain / healthConfig.pain.thresholds.extreme;
  return baseEhp * Math.max(0, remaining);
}

/** CMB-32 initialPower = Σ enemies[kind].baseEhp, no kills, retreatTriggered false. */
export function createWaveMorale(raidId: number, kinds: readonly EnemyKindId[], config: CombatConfig): WaveMoraleState {
  let initialPower = 0;
  for (const kind of kinds) {
    initialPower += config.enemies[kind].baseEhp;
  }
  return { raidId, initialPower, commanderKillIds: [], retreatTriggered: false };
}

/** CMB-32 morale loss and retreat for the current wave power. */
export function evaluateWaveMorale(
  morale: WaveMoraleState,
  currentPower: number,
  config: CombatConfig,
): MoraleEvaluation {
  const casualtyLoss = morale.initialPower > 0 ? 1 - currentPower / morale.initialPower : 0;
  const commanderLoss = morale.commanderKillIds.length * config.morale.commanderKillMoraleLoss;
  const moraleLoss = Math.min(1, casualtyLoss + commanderLoss);
  const shouldRetreat = moraleLoss >= config.morale.retreatMoraleLoss;

  const updatedMorale =
    shouldRetreat && !morale.retreatTriggered ? { ...morale, retreatTriggered: true } : morale;

  return { morale: updatedMorale, casualtyLoss, commanderLoss, moraleLoss, shouldRetreat };
}

/** CMB-33 record a dead commander once; non-commander kinds and already recorded ids stay unchanged. */
export function recordCommanderKill(
  morale: WaveMoraleState,
  enemyId: CombatantId,
  kind: EnemyKindId,
  config: CombatConfig,
): { readonly morale: WaveMoraleState; readonly event: CombatEventDraft | null } {
  if (!config.enemies[kind].commander) return { morale, event: null };
  if (morale.commanderKillIds.includes(enemyId)) return { morale, event: null };

  return {
    morale: { ...morale, commanderKillIds: [...morale.commanderKillIds, enemyId] },
    event: {
      kind: 'commanderKilled',
      payload: { raidId: morale.raidId, enemyId, moraleLossAdded: config.morale.commanderKillMoraleLoss },
    },
  };
}

/** CMB-34 actionable > 0 and enemyPower < actionable × colonistBaseEhp × mopUpPowerRatio. */
export function shouldAutoMopUp(enemyPower: number, actionableColonists: number, config: CombatConfig): boolean {
  return (
    actionableColonists > 0 &&
    enemyPower < actionableColonists * config.morale.colonistBaseEhp * config.morale.mopUpPowerRatio
  );
}

/** CMB-35 retreated > moppedUp > repelled, with its raidEnded draft. */
export function decideRaidOutcome(
  morale: WaveMoraleState,
  mopUpTriggered: boolean,
): { readonly outcome: RaidOutcome; readonly event: CombatEventDraft } {
  const outcome: RaidOutcome = morale.retreatTriggered ? 'retreated' : mopUpTriggered ? 'moppedUp' : 'repelled';
  return { outcome, event: { kind: 'raidEnded', payload: { raidId: morale.raidId, outcome } } };
}
