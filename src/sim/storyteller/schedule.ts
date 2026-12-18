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
    relayWavesComposed: 0,
    relayCompletionHandled: false,
  };
}

/** 개편 R5 STY-63 the "no combat locker" warning chip condition (pure). */
export function isFirstRaidLockerWarning(
  state: StorytellerState,
  day: number,
  hasCompletedCombatLocker: boolean,
  config: StorytellerConfig,
): boolean {
  return state.raidsLaunched === 0 && day >= config.lockerGate.warnFromDay && !hasCompletedCombatLocker;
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
  // STY-60: latch the first bucket tick that sees a completed locker (even while raids are disabled).
  if (current.lockerReadyTick === null && input.hasCompletedCombatLocker) {
    current = { ...current, lockerReadyTick: input.tick };
  }
  let cursor = rng;
  if (!config.raids.enabled) return { state: current, rng: cursor };

  const ticksPerHour = calendar.ticksPerGameHour;
  const ticksPerDay = ticksPerHour * calendar.hoursPerGameDay;
  const dayStart = (day: number): number => ((day - 1) * calendar.hoursPerGameDay - calendar.startHour) * ticksPerHour;

  if (current.raidsLaunched === 0 && current.plannedRaid === null) {
    // STY-61 first-raid window drawn once, with one nextFloat shared by the natural and forced times.
    if (current.firstRaidWindow === null && getStorytellerDay(input.tick, calendar) >= config.firstRaid.fromDay) {
      const endOfWindow =
        (config.firstRaid.toDay * calendar.hoursPerGameDay - calendar.startHour) * ticksPerHour;
      const end = Math.max(endOfWindow, input.tick + ticksPerDay);
      const draw = nextFloat(cursor);
      cursor = draw.rng;
      const naturalTick = input.tick + Math.floor(draw.value * (end - input.tick));
      const { forcedFromDay, forcedToDay } = config.lockerGate;
      const forced =
        dayStart(forcedFromDay) +
        Math.floor(draw.value * (forcedToDay - forcedFromDay + 1) * ticksPerDay);
      const deadlineTick = Math.max(naturalTick, forced);
      current = { ...current, firstRaidWindow: { naturalTick, deadlineTick } };
    }
    // STY-62 target tick recomputed each bucket until composed.
    if (current.firstRaidWindow !== null) {
      const { naturalTick, deadlineTick } = current.firstRaidWindow;
      const nextRaidTick =
        current.lockerReadyTick === null
          ? deadlineTick
          : Math.min(
              deadlineTick,
              Math.max(naturalTick, current.lockerReadyTick + config.lockerGate.graceHours * ticksPerHour),
            );
      current = { ...current, nextRaidTick };
    }
  }

  if (
    current.nextRaidTick !== null &&
    current.plannedRaid === null &&
    input.tick >= current.nextRaidTick - config.compose.leadHours * ticksPerHour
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
