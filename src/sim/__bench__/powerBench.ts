/**
 * PR-W3-0.5 layer-1 power stress bench (docs/BALANCE_BENCH.md BNC-01~14).
 *
 * PHASE-1 COMPILE STUB (PR-W3-0.5 1단계): placeholder bodies so that `npm run typecheck` stays at 0 errors while the
 * RED tests in `powerBench.test.ts` describe the contract. The phase-2 worker replaces every body (and writes the
 * `npm run sim:power` CLI, scripts/sim-power-sweep.mjs).
 */

import type { SimConfig } from '../world/types';
import type {
  PowerDistributionStats,
  PowerHourSample,
  PowerSampleWindow,
  PowerSweepAxes,
  PowerSweepCell,
  PowerSweepCellResult,
  PowerSweepConfig,
} from './types';

const EMPTY_STATS: PowerDistributionStats = {
  samples: 0,
  nightHours: 0,
  nightOutageHours: 0,
  nightOutageRate: null,
  dawn: null,
  evening: null,
  peakStored: 0,
  peakCapacity: 0,
};

/** BNC-03 (stub). */
export function summarizePowerSamples(
  _samples: readonly PowerHourSample[],
  _sampling: PowerSampleWindow,
): PowerDistributionStats {
  return EMPTY_STATS;
}

/** BNC-11 (stub). */
export function listPowerSweepCells(_axes: PowerSweepAxes): readonly PowerSweepCell[] {
  return [];
}

/** BNC-10/12/13 (stub). */
export function runPowerSweepCell(
  cell: PowerSweepCell,
  _sweep: PowerSweepConfig,
  _config: SimConfig,
): PowerSweepCellResult {
  return { cell, capacity: 0, stats: EMPTY_STATS, selfDischargeLoss: 0, prep: { baselineStored: 0, preppedStored: 0 } };
}

/** BNC-11 (stub). */
export function runPowerSweep(_sweep: PowerSweepConfig, _config: SimConfig): readonly PowerSweepCellResult[] {
  return [];
}

/** BNC-14 (stub). */
export function formatPowerSweepReport(_results: readonly PowerSweepCellResult[]): string {
  return '';
}
