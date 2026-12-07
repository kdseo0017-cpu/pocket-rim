/**
 * PWR-35 base-support discharge (PR-W3-0.5). SSOT: `docs/spec/power.md` PWR-35.
 *
 * PHASE-1 COMPILE STUB (PR-W3-0.5 1단계): fixed placeholder results so that `npm run typecheck` stays at 0 errors
 * while the RED tests in `power.test.ts` describe the contract. The phase-2 worker replaces both bodies.
 */

import type { BuildConfig, MapState } from '../map/types';
import type { PowerConfig, SupportDischargeResult } from './types';

/** PWR-35 (stub: always 0 until phase 2). */
export function getSupportAvailableEnergy(
  _map: MapState,
  _config: PowerConfig,
  _buildConfig: BuildConfig,
): number {
  return 0;
}

/** PWR-35 (stub: always rejects without discharging until phase 2). */
export function dischargeBatteriesForSupport(
  map: MapState,
  _amount: number,
  _config: PowerConfig,
  _buildConfig: BuildConfig,
): SupportDischargeResult {
  return { ok: false, reason: 'insufficientEnergy', buildingsById: map.buildingsById, available: 0 };
}
