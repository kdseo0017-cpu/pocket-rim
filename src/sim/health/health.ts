/**
 * Headless health simulation.
 *
 * Pure functions only: inputs are never mutated, new objects are returned.
 * Every balance number comes from the `HealthConfig` argument.
 */

import type {
  HealthDamageKind,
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

const FULL_CAPACITIES: Capacities = { sight: 1, consciousness: 1, manipulation: 1, moving: 1 };

const NO_PAIN_PENALTY = { accuracy: 0, moveSpeed: 0 } as const;

/** Lost HP for one part (maxHp - currentHp). */
function lostHp(state: HealthState, part: BodyPartId, config: HealthConfig): number {
  return config.parts[part].maxHp - state.partHp[part];
}

function hasTrait(traits: readonly HealthTrait[], trait: HealthTrait): boolean {
  return traits.includes(trait);
}

/** W2-4.5 ⑥: write `value` as `lo` / `hi` exactly when within ε (IEEE 754 residue), else leave it unchanged. */
function snapToBounds(value: number, lo: number, hi: number, eps: number): number {
  if (Math.abs(value - lo) <= eps) return lo;
  if (Math.abs(value - hi) <= eps) return hi;
  return value;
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
  if (state.malnutrition >= config.needs.starvationLethal) {
    causes.push('starvation');
  }

  return causes;
}

/** Incapacitation conditions in the fixed reporting order documented on `IncapacitationCause`. */
function computeIncapacitationCauses(
  state: HealthState,
  painLevel: PainLevel,
  painShockSuppressed: boolean,
  config: HealthConfig,
): IncapacitationCause[] {
  const causes: IncapacitationCause[] = [];

  const hasDestroyedIncapacitatingPart = BODY_PART_IDS.some(
    (part) => config.parts[part].incapacitatesWhenDestroyed && state.partHp[part] <= 0,
  );
  if (hasDestroyedIncapacitatingPart) {
    causes.push('legDestroyed');
  }
  if (state.bloodLoss >= config.blood.maxBloodLoss * config.blood.incapacitationRatio) {
    causes.push('bloodLoss');
  }
  if (painLevel === 'extreme' && !painShockSuppressed) {
    causes.push('painShock');
  }
  if (state.malnutrition >= config.needs.starvationIncapacitation) {
    causes.push('starvation');
  }
  if (state.exhaustion >= config.needs.exhaustionIncapacitation) {
    causes.push('exhaustion');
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
    // W2-2 phase-1 contract alignment (HLT-28 HealthState fields).
    malnutrition: 0,
    exhaustion: 0,
  };
}

// PHASE-1 COMPILE STUB (PR-W3-2A 1B): `_kind` (HLT-03 / HLT-29 burn) is accepted but not used yet — stage 2.
export function applyDamage(
  state: HealthState,
  part: BodyPartId,
  amount: number,
  traits: readonly HealthTrait[],
  config: HealthConfig,
  _kind: HealthDamageKind = 'physical',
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

  const headMaxHp = config.parts.head.maxHp;
  if (
    part === 'head' &&
    state.partHp.head >= headMaxHp &&
    reduced >= state.partHp.head
  ) {
    return {
      ...state,
      partHp: {
        ...state.partHp,
        head: 1,
        torso: Math.max(0, state.partHp.torso - (reduced - (headMaxHp - 1))),
      },
      bleedingTended: false,
    };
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
    const multiplier =
      (env.inBed ? config.blood.bedRestRecoveryMultiplier : 1) * (env.recoveryMultiplier ?? 1);
    const recovered = config.blood.naturalRecoveryPerHour * multiplier * hours;
    bloodLoss = Math.max(0, state.bloodLoss - recovered);
  }
  bloodLoss = snapToBounds(bloodLoss, 0, config.blood.maxBloodLoss, config.boundarySnapEpsilon);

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
  const baseDeath = computeDeathCauses(state, config);

  const painPoints = getPainPoints(state, config);
  const painLevel = getPainLevel(state, config);

  const painShockSuppressed =
    hasTrait(traits, 'berserker') &&
    context.activity !== 'hunting' &&
    (context.activity === 'combat' ||
      (context.hoursSinceCombatEnded !== null &&
        context.hoursSinceCombatEnded < config.traits.berserker.painShockGraceHours));

  const incapConditions = computeIncapacitationCauses(
    state,
    painLevel,
    painShockSuppressed,
    config,
  );

  let deathCauses: DeathCause[];
  let incapacitationCauses: IncapacitationCause[];

  if (context.faction === 'enemy') {
    deathCauses = [...baseDeath];
    for (const cause of incapConditions) {
      if (!deathCauses.includes(cause)) {
        deathCauses.push(cause);
      }
    }
    incapacitationCauses = [];
  } else {
    deathCauses = baseDeath;
    incapacitationCauses = deathCauses.length === 0 ? incapConditions : [];
  }

  const alive = deathCauses.length === 0;
  const incapacitated =
    context.faction === 'colonist' && alive && incapacitationCauses.length > 0;

  const painPenalty = painShockSuppressed
    ? NO_PAIN_PENALTY
    : painPoints >= config.pain.thresholds.moderate
      ? {
          accuracy: config.pain.moderatePenalty.accuracy,
          moveSpeed: config.pain.moderatePenalty.moveSpeed,
        }
      : NO_PAIN_PENALTY;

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
    incapacitated,
    incapacitationCauses,
    painPoints,
    painLevel,
    painShockSuppressed,
    painPenalty,
    bleedRatePerHour: getBleedRatePerHour(state, config),
    capacities: getCapacities(state, config),
    permanentLosses,
  };
}

/**
 * Health config for a scaled enemy (HLT-21): every part maxHp and every pain threshold is
 * multiplied by `multiplier`; everything else is copied unchanged. Pure.
 */
export function scaleHealthConfig(config: HealthConfig, multiplier: number): HealthConfig {
  const parts = {} as Record<BodyPartId, (typeof config.parts)[BodyPartId]>;
  for (const part of BODY_PART_IDS) {
    parts[part] = {
      ...config.parts[part],
      maxHp: config.parts[part].maxHp * multiplier,
    };
  }

  return {
    ...config,
    parts,
    pain: {
      ...config.pain,
      thresholds: {
        minor: config.pain.thresholds.minor * multiplier,
        moderate: config.pain.thresholds.moderate * multiplier,
        extreme: config.pain.thresholds.extreme * multiplier,
      },
    },
  };
}

/**
 * Vagrant raider retreat check (HLT-21). Pure numeric check against the given config's
 * thresholds; traits, activity and alive/dead are not considered.
 */
export function shouldVagrantRetreat(state: HealthState, config: HealthConfig): boolean {
  const ratio = config.enemyRetreat.vagrancyThresholdRatio;

  return (
    getPainPoints(state, config) >= config.pain.thresholds.extreme * ratio ||
    state.bloodLoss >=
      config.blood.maxBloodLoss * config.blood.incapacitationRatio * ratio
  );
}
