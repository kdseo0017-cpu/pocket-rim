/**
 * HLT-27 part HP recovery · HLT-30 bleed-out imminent (PR-W3-2A). SSOT: docs/spec/health.md.
 *
 * PHASE-1 COMPILE STUB (PR-W3-2A 1B): signatures only — recoverPartHp returns the input, getHoursUntilBleedOut
 * returns null, isBleedOutImminent returns false. Implemented in stage 2 (worker).
 */

import type { HealthConfig, HealthEnvironment, HealthState } from './types';

export function recoverPartHp(
  state: HealthState,
  _hours: number,
  _env: HealthEnvironment,
  _config: HealthConfig,
): HealthState {
  return state;
}

export function getHoursUntilBleedOut(_state: HealthState, _config: HealthConfig): number | null {
  return null;
}

export function isBleedOutImminent(_state: HealthState, _config: HealthConfig): boolean {
  return false;
}
