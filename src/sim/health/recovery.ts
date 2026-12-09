/**
 * HLT-27 part HP recovery · HLT-30 bleed-out imminent (PR-W3-2A). SSOT: docs/spec/health.md.
 */

import { computeDeathCauses, getBleedRatePerHour } from './health';
import type { BodyPartId, HealthConfig, HealthEnvironment, HealthState } from './types';
import { BODY_PART_IDS } from './types';

export function recoverPartHp(
  state: HealthState,
  hours: number,
  env: HealthEnvironment,
  config: HealthConfig,
): HealthState {
  if (
    hours <= 0 ||
    computeDeathCauses(state, config).length > 0 ||
    getBleedRatePerHour(state, config) > 0
  ) {
    return state;
  }

  const multiplier =
    (env.inBed ? config.recovery.bedRestMultiplier : 1) * (env.recoveryMultiplier ?? 1);
  const partHp = { ...state.partHp };
  const burnLoss: Partial<Record<BodyPartId, number>> = {};

  for (const part of BODY_PART_IDS) {
    const maxHp = config.parts[part].maxHp;
    let hp = state.partHp[part];
    if (hp > 0 && hp < maxHp) {
      const recovered = Math.min(
        maxHp,
        hp + maxHp * config.recovery.partHpRatioPerHour * multiplier * hours,
      );
      hp = maxHp - recovered <= config.boundarySnapEpsilon ? maxHp : recovered;
      partHp[part] = hp;
    }
    const burn = Math.min(state.burnLoss?.[part] ?? 0, maxHp - hp);
    if (burn > 0) {
      burnLoss[part] = burn;
    }
  }

  const { burnLoss: _previous, ...rest } = state;
  return Object.keys(burnLoss).length > 0
    ? { ...rest, partHp, burnLoss }
    : { ...rest, partHp };
}

export function getHoursUntilBleedOut(state: HealthState, config: HealthConfig): number | null {
  const rate = getBleedRatePerHour(state, config);
  if (rate <= 0) {
    return null;
  }
  return (config.blood.maxBloodLoss - state.bloodLoss) / rate;
}

export function isBleedOutImminent(state: HealthState, config: HealthConfig): boolean {
  const hours = getHoursUntilBleedOut(state, config);
  return hours !== null && hours <= config.stabilize.imminentBleedOutHours;
}
