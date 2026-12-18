/**
 * 개편 R7 STY-74 / 76 / 79 relay waves and the raid intel filter (docs/spec/storyteller.md §4-5).
 */
import { nextFloat } from '../rng';
import type { RngState } from '../rng/types';
import { averageSupply, computeBaseAssets, computeRaidBudget, getStorytellerDay } from './budget';
import { applyCommanderVariant, composeWaveKinds, rollRaidWarnings } from './compose';
import type {
  PlannedRaid,
  RaidIntel,
  RelayWaveSpec,
  StorytellerConfig,
  StorytellerDeps,
  StorytellerHourInput,
  StorytellerRelayApi,
  StorytellerState,
  StorytellerStep,
} from './types';

export const relayWaveArrival: StorytellerRelayApi['relayWaveArrival'] = (
  activatedTick: number,
  n: number,
  deps: StorytellerDeps,
): number => {
  const { waveHours, extraIntervalHours } = deps.config.relay;
  const hours =
    n <= waveHours.length
      ? waveHours[n - 1]!
      : waveHours[waveHours.length - 1]! + (n - waveHours.length) * extraIntervalHours;
  return activatedTick + hours * deps.calendar.ticksPerGameHour;
};

export const relayWaveSpec: StorytellerRelayApi['relayWaveSpec'] = (n: number, config: StorytellerConfig): RelayWaveSpec =>
  n <= config.relay.waves.length ? config.relay.waves[n - 1]! : config.relay.extraWave;

export const composeRelayWave: StorytellerRelayApi['composeRelayWave'] = (
  state: StorytellerState,
  input: StorytellerHourInput,
  n: number,
  arrivalTick: number,
  rng: RngState,
  deps: StorytellerDeps,
): StorytellerStep => {
  const { config } = deps;
  const spec = relayWaveSpec(n, config);
  const v = nextFloat(rng);
  const variance = -config.budget.variance + v.value * 2 * config.budget.variance;
  const budget =
    computeRaidBudget(
      {
        colonists: input.colonists,
        day: getStorytellerDay(input.tick, deps.calendar),
        assets: computeBaseAssets(input.map, deps.buildConfig, config),
        avgSupply: averageSupply(state.supplySamples),
      },
      variance,
      config,
    ) * spec.budgetMultiplier;
  const greedy = composeWaveKinds(budget, deps.combatConfig, config, spec.siegeShare);
  const commander = applyCommanderVariant(greedy, v.rng, deps.combatConfig, config);
  const warnings = rollRaidWarnings(arrivalTick, input.tick, spec.directionCount, commander.rng, deps);
  const plannedRaid: PlannedRaid = {
    raidId: state.raidsLaunched + 1,
    arrivalTick,
    detectorWarningTick: warnings.detectorWarningTick,
    radarWarningTick: warnings.radarWarningTick,
    enemyKinds: commander.kinds,
    budget,
    directions: warnings.directions,
    relayWave: n,
  };
  return { state: { ...state, plannedRaid, relayWavesComposed: n }, rng: warnings.rng };
};

export const getRaidIntel: StorytellerRelayApi['getRaidIntel'] = (
  plan: PlannedRaid | null,
  tick: number,
  radarOperating: boolean,
): RaidIntel | null => {
  if (plan === null || tick < plan.radarWarningTick) return null;
  if (!radarOperating) return { level: 'sign', directions: plan.directions };
  return { level: 'scan', directions: plan.directions, arrivalTick: plan.arrivalTick, enemyKinds: plan.enemyKinds };
};
