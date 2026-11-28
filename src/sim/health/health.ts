/**
 * Headless health simulation.
 *
 * Pure functions only: inputs are never mutated, new objects are returned.
 * Every balance number comes from the `HealthConfig` argument.
 */

import type {
  BodyPartId,
  Capacities,
  CapacityId,
  DeathCause,
  HealthConfig,
  HealthContext,
  HealthEnvironment,
  HealthState,
  HealthStatus,
  HealthTrait,
  IncapacitationCause,
  PainLevel,
} from './types';
import { BODY_PART_IDS } from './types';

const FULL_CAPACITIES: Capacities = { sight: 1, manipulation: 1, moving: 1 };

/** Lost HP for one part (maxHp - currentHp). */
function lostHp(state: HealthState, part: BodyPartId, config: HealthConfig): number {
  return config.parts[part].maxHp - state.partHp[part];
}

function hasTrait(traits: readonly HealthTrait[], trait: HealthTrait): boolean {
  return traits.includes(trait);
}

/** Death causes in the fixed reporting order documented on `DeathCause`. */
function computeDeathCauses(state: HealthState, config: HealthConfig): DeathCause[] {
  const causes: DeathCause[] = [];

  if (state.partHp.head <= 0 && config.parts.head.destroyedEffect === 'death') {
    causes.push('headDestroyed');
  }
  if (state.partHp.torso <= 0 && config.parts.torso.destroyedEffect === 'death') {
    causes.push('torsoDestroyed');
  }
  if (state.bloodLoss >= config.blood.maxBloodLoss) {
    causes.push('bloodLoss');
  }
  if (state.hypothermia >= config.temperature.lethalSeverity) {
    causes.push('hypothermia');
  }
  if (state.heatstroke >= config.temperature.lethalSeverity) {
    causes.push('heatstroke');
  }

  return causes;
}

export function createHealthState(config: HealthConfig): HealthState {
  const partHp = {} as Record<BodyPartId, number>;
  for (const part of BODY_PART_IDS) {
    partHp[part] = config.parts[part].maxHp;
  }

  return {
    partHp,
    bloodLoss: 0,
    bleedingTended: false,
    hypothermia: 0,
    heatstroke: 0,
  };
}

export function applyDamage(
  state: HealthState,
  part: BodyPartId,
  amount: number,
  traits: readonly HealthTrait[],
  config: HealthConfig,
): HealthState {
  if (amount <= 0) {
    return state;
  }

  const reduced = hasTrait(traits, 'tough')
    ? amount * (1 - config.traits.tough.damageReduction)
    : amount;

  if (reduced <= 0) {
    return state;
  }

  const currentHp = state.partHp[part];
  const nextHp = Math.max(0, currentHp - reduced);

  return {
    ...state,
    partHp: {
      ...state.partHp,
      [part]: nextHp,
    },
    bleedingTended: false,
  };
}

export function tendWounds(state: HealthState): HealthState {
  return {
    ...state,
    bleedingTended: true,
  };
}

export function getBleedRatePerHour(state: HealthState, config: HealthConfig): number {
  if (state.bleedingTended) {
    return 0;
  }

  let rate = 0;
  for (const part of BODY_PART_IDS) {
    rate += lostHp(state, part, config) * config.parts[part].bleedWeight;
  }
  return rate;
}

export function getPainPoints(state: HealthState, config: HealthConfig): number {
  let points = 0;
  for (const part of BODY_PART_IDS) {
    points += lostHp(state, part, config) * config.parts[part].painPerLostHp;
  }
  return points;
}

export function getPainLevel(state: HealthState, config: HealthConfig): PainLevel {
  const points = getPainPoints(state, config);
  const { extreme, moderate, minor } = config.pain.thresholds;

  if (points >= extreme) {
    return 'extreme';
  }
  if (points >= moderate) {
    return 'moderate';
  }
  if (points >= minor) {
    return 'minor';
  }
  return 'none';
}

export function getCapacities(state: HealthState, config: HealthConfig): Capacities {
  const capacities: Record<CapacityId, number> = { ...FULL_CAPACITIES };

  for (const part of BODY_PART_IDS) {
    const partConfig = config.parts[part];
    const capacityId = partConfig.capacity;
    if (capacityId === null) {
      continue;
    }

    const value = Math.min(1, Math.max(0, state.partHp[part] / partConfig.maxHp));
    capacities[capacityId] = Math.min(capacities[capacityId], value);
  }

  return capacities;
}

export function advanceHealth(
  state: HealthState,
  hours: number,
  env: HealthEnvironment,
  config: HealthConfig,
): HealthState {
  if (hours <= 0 || computeDeathCauses(state, config).length > 0) {
    return state;
  }

  const bleedRate = getBleedRatePerHour(state, config);

  let bloodLoss: number;
  if (bleedRate > 0) {
    bloodLoss = Math.min(config.blood.maxBloodLoss, state.bloodLoss + bleedRate * hours);
  } else {
    const multiplier = env.inBed ? config.blood.bedRestRecoveryMultiplier : 1;
    const recovered = config.blood.naturalRecoveryPerHour * multiplier * hours;
    bloodLoss = Math.max(0, state.bloodLoss - recovered);
  }

  return {
    ...state,
    bloodLoss,
  };
}

export function evaluateHealth(
  state: HealthState,
  traits: readonly HealthTrait[],
  context: HealthContext,
  config: HealthConfig,
): HealthStatus {
  const deathCauses = computeDeathCauses(state, config);
  const alive = deathCauses.length === 0;

  const painPoints = getPainPoints(state, config);
  const painLevel = getPainLevel(state, config);

  const painShockSuppressed =
    hasTrait(traits, 'berserker') &&
    context.activity !== 'hunting' &&
    (context.activity === 'combat' ||
      (context.hoursSinceCombatEnded !== null &&
        context.hoursSinceCombatEnded < config.traits.berserker.painShockGraceHours));

  const incapacitationCauses: IncapacitationCause[] = [];
  if (alive) {
    const hasDestroyedIncapacitatingPart = BODY_PART_IDS.some(
      (part) =>
        config.parts[part].incapacitatesWhenDestroyed && state.partHp[part] <= 0,
    );
    if (hasDestroyedIncapacitatingPart) {
      incapacitationCauses.push('legDestroyed');
    }
    if (state.bloodLoss >= config.blood.maxBloodLoss * config.blood.incapacitationRatio) {
      incapacitationCauses.push('bloodLoss');
    }
    if (painLevel === 'extreme' && !painShockSuppressed) {
      incapacitationCauses.push('painShock');
    }
  }

  const permanentLosses: BodyPartId[] = [];
  for (const part of BODY_PART_IDS) {
    const partConfig = config.parts[part];
    if (partConfig.destroyedEffect === 'permanentLoss' && state.partHp[part] <= 0) {
      permanentLosses.push(part);
    }
  }

  return {
    alive,
    deathCauses,
    incapacitated: alive && incapacitationCauses.length > 0,
    incapacitationCauses,
    painPoints,
    painLevel,
    painShockSuppressed,
    bleedRatePerHour: getBleedRatePerHour(state, config),
    capacities: getCapacities(state, config),
    permanentLosses,
  };
}
