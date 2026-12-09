/**
 * STY-30 base assets · STY-31 supply samples · STY-32 raid budget (PR-W3-2A). SSOT: docs/spec/storyteller.md.
 */

import type { BuildConfig, MapState, ResourceAmounts, ResourceId } from '../map/types';
import type { RaidBudgetInput, StorytellerCalendar, StorytellerConfig } from './types';

/** WLD-16 calendar day of `tick`. */
export function getStorytellerDay(tick: number, calendar: StorytellerCalendar): number {
  const ticksPerDay = calendar.ticksPerGameHour * calendar.hoursPerGameDay;
  return Math.floor((tick + calendar.startHour * calendar.ticksPerGameHour) / ticksPerDay) + 1;
}


/** STY-31 append and keep the last powerWindowHours samples. */
export function appendSupplySample(
  samples: readonly number[],
  supply: number,
  config: StorytellerConfig,
): readonly number[] {
  return [...samples, supply].slice(-config.budget.powerWindowHours);
}

/** STY-31 arithmetic mean (0 for no samples). */
export function averageSupply(samples: readonly number[]): number {
  if (samples.length === 0) return 0;
  return samples.reduce((sum, v) => sum + v, 0) / samples.length;
}

function costValue(cost: ResourceAmounts, config: StorytellerConfig): number {
  let total = 0;
  for (const resource of Object.keys(cost) as ResourceId[]) {
    total += (cost[resource] ?? 0) * (config.budget.assetValuePerResource[resource] ?? 0);
  }
  return total;
}

/** STY-30 Σ completed structures + buildings (defense kinds excluded) of cost × resource value. */
export function computeBaseAssets(map: MapState, buildConfig: BuildConfig, config: StorytellerConfig): number {
  let total = 0;
  for (const layer of Object.values(map.structures)) {
    for (const kind of layer) {
      if (kind === null) continue;
      const spec = buildConfig.structures[kind];
      if (spec.defense === true) continue;
      total += costValue(spec.cost, config);
    }
  }
  for (const building of Object.values(map.buildingsById)) {
    const spec = buildConfig.buildings[building.kind];
    if (spec.defense === true) continue;
    total += costValue(spec.cost, config);
  }
  return total;
}

/** STY-32 budget formula × (1 + variance). */
export function computeRaidBudget(input: RaidBudgetInput, variance: number, config: StorytellerConfig): number {
  const b = config.budget;
  const raw =
    b.base +
    input.colonists * b.perColonist +
    input.day * b.perDay +
    input.assets * b.perAssetValue +
    input.avgSupply * b.perAvgSupply;
  return raw * (1 + variance);
}
