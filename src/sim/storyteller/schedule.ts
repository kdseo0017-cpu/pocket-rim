/**
 * STY-01 state · STY-03 hourly bucket · STY-10 / 11 raid times · STY-50 launch (PR-W3-2A). SSOT:
 * docs/spec/storyteller.md.
 *
 * createStorytellerState = the STY-01 defaults (needed by createWorld / the v11 migration). PHASE-1 COMPILE STUB
 * (PR-W3-2A 1B): getStorytellerDay returns 1; the bucket, the interval roll and the launch leave the state unchanged.
 * Implemented in stage 2 (worker).
 */

import type { RngState } from '../rng/types';
import type {
  RaidLaunch,
  StorytellerCalendar,
  StorytellerDeps,
  StorytellerHourInput,
  StorytellerState,
  StorytellerStep,
} from './types';

export function createStorytellerState(): StorytellerState {
  return { nextRaidTick: null, plannedRaid: null, raidsLaunched: 0, lastRaidEndedTick: null, supplySamples: [] };
}

export function getStorytellerDay(_tick: number, _calendar: StorytellerCalendar): number {
  return 1;
}

export function runStorytellerHour(
  state: StorytellerState,
  _input: StorytellerHourInput,
  rng: RngState,
  _deps: StorytellerDeps,
): StorytellerStep {
  return { state, rng };
}

export function scheduleNextRaid(
  state: StorytellerState,
  _endedTick: number,
  rng: RngState,
  _deps: StorytellerDeps,
): StorytellerStep {
  return { state, rng };
}

export function launchPlannedRaid(state: StorytellerState, _tick: number, _raidActive: boolean): RaidLaunch {
  return { state, raid: null };
}
