/**
 * CMB-50~53 base-support discharge pulses (PWR-35) and the personal smoke auto-reflex (PR-W3-1).
 *
 * PHASE-1 COMPILE STUB (PR-W3-1 1단계): placeholder bodies so that `npm run typecheck` stays at 0 errors while the RED
 * tests describe the contract (`docs/spec/combat.md`). The phase-2 worker replaces every body.
 */

import type {
  AutoSmokeInput,
  CombatConfig,
  CombatPowerDeps,
  PulseActivationInput,
  PulseActivationResult,
  SmokeArea,
  TileIndex,
} from './types';

/** CMB-51 (stub: always rejects as 'coolingDown', nothing discharged). */
export function activateDischargePulse(input: PulseActivationInput, _deps: CombatPowerDeps): PulseActivationResult {
  return { ok: false, reason: 'coolingDown', buildingsById: input.map.buildingsById, cooldowns: input.cooldowns };
}

/** CMB-52 (stub: unchanged). */
export function applyDisruption(disruptedUntilTick: number, _tick: number, _config: CombatConfig): number {
  return disruptedUntilTick;
}

/** CMB-53 (stub: false). */
export function shouldAutoDeploySmoke(_input: AutoSmokeInput): boolean {
  return false;
}

/** CMB-53 (stub: radius 0, already expired). */
export function createSmokeArea(center: TileIndex, tick: number, _config: CombatConfig): SmokeArea {
  return { center, radius: 0, expiresAtTick: tick };
}
