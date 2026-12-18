/**
 * 개편 R7 WLD-260~266 caravan / emergency pod pure helpers (docs/spec/world.md §12-4).
 * 1B COMPILE STUBS — R7 2단계 implements them (RED tests: src/sim/world/caravan.test.ts).
 */
import type { ItemKindId } from '../items/types';
import type { RngState } from '../rng/types';
import type {
  Act1PureApi,
  CaravanConfig,
  CaravanVisit,
  PodEvaluation,
  PodEvaluationInput,
  TradeEvaluation,
  TradeEvaluationInput,
} from './types';

export const rollCaravanVisit: Act1PureApi['rollCaravanVisit'] = (
  seq: number,
  tick: number,
  _ticksPerGameHour: number,
  rng: RngState,
  _config: CaravanConfig,
): { readonly visit: CaravanVisit; readonly rng: RngState } => ({
  visit: { seq, arrivedTick: tick, departTick: tick, stock: {}, buyPrice: {}, sellPrice: {} },
  rng,
});

export const nextCaravanVisitTick: Act1PureApi['nextCaravanVisitTick'] = (
  tick: number,
  _ticksPerGameDay: number,
  rng: RngState,
  _config: CaravanConfig,
): { readonly tick: number; readonly rng: RngState } => ({ tick, rng });

export const evaluateTrade: Act1PureApi['evaluateTrade'] = (_input: TradeEvaluationInput): TradeEvaluation => ({
  ok: false,
  reason: 'invalidTrade',
});

export const evaluatePodOrder: Act1PureApi['evaluatePodOrder'] = (
  _input: PodEvaluationInput,
  _basePrice: Readonly<Partial<Record<ItemKindId, number>>>,
  _config: CaravanConfig,
): PodEvaluation => ({ ok: false, reason: 'podUnavailable' });
