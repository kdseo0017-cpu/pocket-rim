/**
 * STY-20 warnings · STY-40~42 wave composition · STY-12 compose (PR-W3-2A). SSOT: docs/spec/storyteller.md.
 *
 * PHASE-1 COMPILE STUB (PR-W3-2A 1B): no members, no draws, warnings = arrival, composeRaid leaves the state unchanged.
 * Implemented in stage 2 (worker).
 */

import type { CombatConfig, EnemyKindId } from '../combat/types';
import type { RngState } from '../rng/types';
import type {
  RaidWarningTicks,
  StorytellerConfig,
  StorytellerDeps,
  StorytellerHourInput,
  StorytellerState,
  StorytellerStep,
} from './types';

export function composeWaveKinds(
  _budget: number,
  _combatConfig: CombatConfig,
  _config: StorytellerConfig,
): readonly EnemyKindId[] {
  return [];
}

export function applyCommanderVariant(
  kinds: readonly EnemyKindId[],
  rng: RngState,
  _combatConfig: CombatConfig,
  _config: StorytellerConfig,
): { readonly kinds: readonly EnemyKindId[]; readonly rng: RngState } {
  return { kinds, rng };
}

export function rollRaidWarnings(
  arrivalTick: number,
  _composeTick: number,
  rng: RngState,
  _deps: StorytellerDeps,
): RaidWarningTicks & { readonly rng: RngState } {
  return { detectorWarningTick: arrivalTick, radarWarningTick: arrivalTick, rng };
}

export function composeRaid(
  state: StorytellerState,
  _input: StorytellerHourInput,
  rng: RngState,
  _deps: StorytellerDeps,
): StorytellerStep {
  return { state, rng };
}
