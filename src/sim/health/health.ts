/**
 * Headless health simulation — overhaul R1 single HP (HLT-40~53).
 *
 * Pure functions only: inputs are never mutated, new objects are returned.
 * Every balance number comes from the `HealthConfig` argument.
 *
 * R1 1B: minimal compile stub. Every function keeps the `HealthApi` signature and returns a neutral value
 * (the input state, zeros, `false`); the bodies are implemented in stage 2 against `health.test.ts`.
 */

import type {
  HealthConfig,
  HealthContext,
  HealthEnvironment,
  HealthHit,
  HealthState,
  HealthStatus,
  HealthTrait,
  InjuryArmor,
  PainLevel,
  PhysicalSevereInjuryId,
  SevereInjuryEffect,
} from './types';

const ZERO_EFFECT: SevereInjuryEffect = { moveSpeed: 0, workSpeed: 0, fireRate: 0, accuracy: 0, damageTaken: 0 };

/** HLT-41. */
export function createHealthState(config: HealthConfig): HealthState {
  return {
    hp: config.maxHp,
    bleedRatePerHour: 0,
    severeInjury: null,
    malnutrition: 0,
    exhaustion: 0,
    hypothermia: 0,
    heatstroke: 0,
    climateExposure: 0,
    medicineBonus: 0,
  };
}

/** HLT-42 / HLT-43 / HLT-50 — 1B stub (stage 2). */
export function applyDamage(
  state: HealthState,
  _hit: HealthHit,
  _traits: readonly HealthTrait[],
  _context: HealthContext,
  _config: HealthConfig,
): HealthState {
  return state;
}

/** HLT-43 — 1B stub (stage 2). */
export function pickSevereInjury(_armor: InjuryArmor, _injuryRoll: number, _config: HealthConfig): PhysicalSevereInjuryId {
  return 'leg';
}

/** HLT-44 — 1B stub (stage 2). */
export function tendWounds(state: HealthState, _medicineLevel: number, _config: HealthConfig): HealthState {
  return state;
}

/** HLT-45 — 1B stub (stage 2). */
export function advanceHealth(
  state: HealthState,
  _hours: number,
  _env: HealthEnvironment,
  _config: HealthConfig,
): HealthState {
  return state;
}

/** HLT-46 — 1B stub (stage 2). */
export function getPainLevel(_state: HealthState, _config: HealthConfig): PainLevel {
  return 'none';
}

/** HLT-47 / HLT-48 / HLT-49 / HLT-51 — 1B stub (stage 2). */
export function evaluateHealth(
  state: HealthState,
  _traits: readonly HealthTrait[],
  _context: HealthContext,
  _config: HealthConfig,
): HealthStatus {
  return {
    alive: true,
    incapacitated: false,
    incapacitationCauses: [],
    painLevel: 'none',
    painSuppressed: false,
    bleedRatePerHour: state.bleedRatePerHour,
    severeInjury: state.severeInjury,
    injuryEffect: ZERO_EFFECT,
  };
}

/** HLT-49 — 1B stub (stage 2). */
export function scaleHealthConfig(config: HealthConfig, _multiplier: number): HealthConfig {
  return config;
}

/** HLT-49 — 1B stub (stage 2). */
export function shouldVagrantRetreat(_state: HealthState, _config: HealthConfig): boolean {
  return false;
}

/** HLT-52 — 1B stub (stage 2). */
export function getDownRecoveryProgress(_state: HealthState, _config: HealthConfig): number {
  return 0;
}
