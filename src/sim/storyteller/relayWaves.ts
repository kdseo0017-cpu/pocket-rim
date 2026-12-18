/**
 * 개편 R7 STY-74 / 76 / 79 relay waves and the raid intel filter (docs/spec/storyteller.md §4-5).
 * 1B COMPILE STUBS — R7 2단계 implements them (the RED tests in storyteller.test.ts pin the behaviour).
 */
import type { RngState } from '../rng/types';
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
  _n: number,
  _deps: StorytellerDeps,
): number => activatedTick;

export const relayWaveSpec: StorytellerRelayApi['relayWaveSpec'] = (_n: number, config: StorytellerConfig): RelayWaveSpec =>
  config.relay.extraWave;

export const composeRelayWave: StorytellerRelayApi['composeRelayWave'] = (
  state: StorytellerState,
  _input: StorytellerHourInput,
  _n: number,
  _arrivalTick: number,
  rng: RngState,
  _deps: StorytellerDeps,
): StorytellerStep => ({ state, rng });

export const getRaidIntel: StorytellerRelayApi['getRaidIntel'] = (
  _plan: PlannedRaid | null,
  _tick: number,
  _radarOperating: boolean,
): RaidIntel | null => null;
