/**
 * STY-30 base assets · STY-31 supply samples · STY-32 raid budget (PR-W3-2A). SSOT: docs/spec/storyteller.md.
 *
 * PHASE-1 COMPILE STUB (PR-W3-2A 1B): every function returns its neutral value (no samples kept, 0 assets / budget).
 * Implemented in stage 2 (worker).
 */

import type { BuildConfig, MapState } from '../map/types';
import type { RaidBudgetInput, StorytellerConfig } from './types';

export function appendSupplySample(
  samples: readonly number[],
  _supply: number,
  _config: StorytellerConfig,
): readonly number[] {
  return samples;
}

export function averageSupply(_samples: readonly number[]): number {
  return 0;
}

export function computeBaseAssets(_map: MapState, _buildConfig: BuildConfig, _config: StorytellerConfig): number {
  return 0;
}

export function computeRaidBudget(_input: RaidBudgetInput, _variance: number, _config: StorytellerConfig): number {
  return 0;
}
