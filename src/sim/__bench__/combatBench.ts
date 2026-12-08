/**
 * PR-W3-2A layer-2 combat arena bench (docs/BALANCE_BENCH.md §4-1 BNC-20~24).
 *
 * 1B COMPILE STUB — every function keeps the CombatBenchApi signature but does nothing (stage 2 implements it: the
 * arena builder over createWorld + composeRaid, the KPI aggregate and the markdown report). The clock only enters
 * through the injected `now` (ARCH-01 / ARCH-14).
 */
import type { SimConfig } from '../world/types';
import type {
  CombatBenchArena,
  CombatBenchConfig,
  CombatBenchOptions,
  CombatBenchResult,
  CombatBenchRunRecord,
  CombatBenchVariant,
  CombatKpi,
} from './types';

/** BNC-20 STUB (stage 2). */
export function buildCombatBenchArena(
  _seed: number,
  _variant: CombatBenchVariant,
  _config: SimConfig,
  _bench: CombatBenchConfig,
): CombatBenchArena {
  throw new Error('buildCombatBenchArena: PR-W3-2A stage 2');
}

/** BNC-21 STUB (stage 2): no KPI. */
export function computeCombatKpis(_runs: readonly CombatBenchRunRecord[], _bench: CombatBenchConfig): readonly CombatKpi[] {
  return [];
}

/** BNC-23 STUB (stage 2): no runs. */
export function runCombatBench(
  _options: CombatBenchOptions,
  _config: SimConfig,
  _bench: CombatBenchConfig,
  now: () => number,
): CombatBenchResult {
  const start = now();
  return { runs: [], kpis: [], elapsedMs: now() - start };
}

/** BNC-23 STUB (stage 2): empty report. */
export function formatCombatBenchReport(_result: CombatBenchResult): string {
  return '';
}
