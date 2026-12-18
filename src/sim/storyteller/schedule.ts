/**
 * STY-01 state · STY-03 hourly bucket · STY-10 / 11 raid times · STY-50 launch (PR-W3-2A). SSOT:
 * docs/spec/storyteller.md.
 *
 * createStorytellerState = the STY-01 defaults (needed by createWorld / the v11 migration).
 */

import { nextFloat } from '../rng';
import type { RngState } from '../rng/types';
import { appendSupplySample, getStorytellerDay } from './budget';
import { composeRaid } from './compose';
import type {
  RaidLaunch,
  StorytellerConfig,
  StorytellerDeps,
  StorytellerHourInput,
  StorytellerState,
  StorytellerStep,
} from './types';

export function createStorytellerState(): StorytellerState {
  return {
    nextRaidTick: null,
    plannedRaid: null,
    raidsLaunched: 0,
    lastRaidEndedTick: null,
    supplySamples: [],
    // 개편 R5 STY-60 / 61 (WLD-211): both null in a new world.
    lockerReadyTick: null,
    firstRaidWindow: null,
  };
}

/** 개편 R5 STY-63. TODO(R5 stage 2): 1B compile stub — always false. */
export function isFirstRaidLockerWarning(
  _state: StorytellerState,
  _day: number,
  _hasCompletedCombatLocker: boolean,
  _config: StorytellerConfig,
): boolean {
  return false;
}

export function runStorytellerHour(
  state: StorytellerState,
  input: StorytellerHourInput,
  rng: RngState,
  deps: StorytellerDeps,
): StorytellerStep {
  const { config, calendar } = deps;
  let current: StorytellerState = {
    ...state,
    supplySamples: appendSupplySample(state.supplySamples, input.supply, config),
  };
  let cursor = rng;
  if (!config.raids.enabled) return { state: current, rng: cursor };

  const ticksPerDay = calendar.ticksPerGameHour * calendar.hoursPerGameDay;
  if (
    current.raidsLaunched === 0 &&
    current.nextRaidTick === null &&
    current.plannedRaid === null &&
    getStorytellerDay(input.tick, calendar) >= config.firstRaid.fromDay
  ) {
    const endOfWindow = (config.firstRaid.toDay * calendar.hoursPerGameDay - calendar.startHour) * calendar.ticksPerGameHour;
    const end = Math.max(endOfWindow, input.tick + ticksPerDay);
    const draw = nextFloat(cursor);
    cursor = draw.rng;
    current = { ...current, nextRaidTick: input.tick + Math.floor(draw.value * (end - input.tick)) };
  }

  if (
    current.nextRaidTick !== null &&
    current.plannedRaid === null &&
    input.tick >= current.nextRaidTick - config.compose.leadHours * calendar.ticksPerGameHour
  ) {
    return composeRaid(current, input, cursor, deps);
  }
  return { state: current, rng: cursor };
}

export function scheduleNextRaid(
  state: StorytellerState,
  endedTick: number,
  rng: RngState,
  deps: StorytellerDeps,
): StorytellerStep {
  const { config, calendar } = deps;
  if (!config.raids.enabled) return { state, rng };
  const { mtbDays, minRestDays } = config.trackB;
  const draw = nextFloat(rng);
  const days = minRestDays + draw.value * (2 * mtbDays - 2 * minRestDays);
  const ticksPerDay = calendar.ticksPerGameHour * calendar.hoursPerGameDay;
  return {
    state: { ...state, nextRaidTick: endedTick + Math.floor(days * ticksPerDay), lastRaidEndedTick: endedTick },
    rng: draw.rng,
  };
}

export function launchPlannedRaid(state: StorytellerState, tick: number, raidActive: boolean): RaidLaunch {
  const plan = state.plannedRaid;
  if (plan === null || tick < plan.arrivalTick) return { state, raid: null };
  if (raidActive) {
    return { state: { ...state, plannedRaid: { ...plan, arrivalTick: tick + 1 } }, raid: null };
  }
  return { state: { ...state, plannedRaid: null, raidsLaunched: state.raidsLaunched + 1 }, raid: plan };
}
