/**
 * Health domain contract (headless).
 *
 * This module only needs the minimal health state of one creature.
 * It deliberately knows nothing about Pawn, UI, rendering, mood or mental breaks.
 * All balance numbers live in `src/data/healthConfig.ts` and are passed in as `HealthConfig`.
 *
 * All functions are pure: they never mutate their inputs and return new objects.
 */

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

export type BodyPartId = 'eye' | 'head' | 'torso' | 'arm' | 'leg';

export const BODY_PART_IDS: readonly BodyPartId[] = ['eye', 'head', 'torso', 'arm', 'leg'];

/** Functional capacity provided by a body part. */
export type CapacityId = 'sight' | 'manipulation' | 'moving';

/** What happens when a body part reaches 0 HP. */
export type DestroyedEffect = 'death' | 'permanentLoss';

export type PainLevel = 'none' | 'minor' | 'moderate' | 'extreme';

/** Only health-related traits. Mood/mental traits do NOT belong here. */
export type HealthTrait = 'tough' | 'berserker';

/** What the creature is currently doing (only what the health rules care about). */
export type HealthActivity = 'combat' | 'hunting' | 'other';

/** Fixed reporting order: head, torso, bloodLoss, hypothermia, heatstroke. */
export type DeathCause = 'headDestroyed' | 'torsoDestroyed' | 'bloodLoss' | 'hypothermia' | 'heatstroke';

/** Fixed reporting order: legDestroyed, bloodLoss, painShock. */
export type IncapacitationCause = 'legDestroyed' | 'bloodLoss' | 'painShock';

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

export interface HealthState {
  /** Current HP per body part, in [0, config.parts[id].maxHp]. Fractional values allowed. */
  readonly partHp: Readonly<Record<BodyPartId, number>>;
  /** Accumulated blood loss, in [0, config.blood.maxBloodLoss]. */
  readonly bloodLoss: number;
  /** True once wounds were tended (bleeding stopped). Any new damage > 0 resets it to false. */
  readonly bleedingTended: boolean;
  /** Hypothermia severity, 0..1 (1 = 100%). Driven by an external temperature system. */
  readonly hypothermia: number;
  /** Heatstroke severity, 0..1 (1 = 100%). Driven by an external temperature system. */
  readonly heatstroke: number;
}

/** Situational input for evaluation (supplied by the caller each tick). */
export interface HealthContext {
  readonly activity: HealthActivity;
  /**
   * Hours since the creature's last combat ended.
   * `null` = no recent combat. Ignored while `activity === 'combat'`.
   */
  readonly hoursSinceCombatEnded: number | null;
}

/** Environmental input for time advancement. */
export interface HealthEnvironment {
  /** Resting in a bed accelerates natural blood recovery. */
  readonly inBed: boolean;
}

export type Capacities = Readonly<Record<CapacityId, number>>;

/** Derived, read-only snapshot. Never stored; recompute from HealthState. */
export interface HealthStatus {
  readonly alive: boolean;
  /** Empty when alive. Ordered as documented on `DeathCause`. */
  readonly deathCauses: readonly DeathCause[];
  /** Always false when dead. */
  readonly incapacitated: boolean;
  /** Empty when dead. Ordered as documented on `IncapacitationCause`. */
  readonly incapacitationCauses: readonly IncapacitationCause[];
  readonly painPoints: number;
  /** Reported as-is even when pain shock is suppressed. */
  readonly painLevel: PainLevel;
  /** True when the berserker rule currently suppresses pain shock (regardless of pain level). */
  readonly painShockSuppressed: boolean;
  /** 0 when bleeding is tended. */
  readonly bleedRatePerHour: number;
  /** Each capacity in [0, 1]. Never affected by traits. */
  readonly capacities: Capacities;
  /** Parts with destroyedEffect 'permanentLoss' that are at 0 HP, in BODY_PART_IDS order. */
  readonly permanentLosses: readonly BodyPartId[];
}

// ---------------------------------------------------------------------------
// Config (values live in src/data/healthConfig.ts)
// ---------------------------------------------------------------------------

export interface BodyPartConfig {
  readonly maxHp: number;
  /** Blood loss per hour per lost HP while untended. */
  readonly bleedWeight: number;
  /** Pain points per lost HP. */
  readonly painPerLostHp: number;
  readonly destroyedEffect: DestroyedEffect;
  /** Capacity this part provides (capacity = hp / maxHp; min across parts if shared). */
  readonly capacity: CapacityId | null;
  /** If true, the creature is incapacitated while this part is at 0 HP. */
  readonly incapacitatesWhenDestroyed: boolean;
}

export interface HealthConfig {
  readonly parts: Readonly<Record<BodyPartId, BodyPartConfig>>;
  readonly blood: {
    /** 100% blood loss = death. */
    readonly maxBloodLoss: number;
    /** bloodLoss >= maxBloodLoss * ratio => incapacitated. */
    readonly incapacitationRatio: number;
    /** Recovery per hour once bleeding is tended (or there is nothing to bleed). */
    readonly naturalRecoveryPerHour: number;
    /** Recovery multiplier while resting in bed. */
    readonly bedRestRecoveryMultiplier: number;
  };
  readonly pain: {
    /** Inclusive lower bounds in pain points: minor <= moderate <= extreme. */
    readonly thresholds: {
      readonly minor: number;
      readonly moderate: number;
      readonly extreme: number;
    };
  };
  readonly temperature: {
    /** Severity >= this value (1 = 100%) => death. */
    readonly lethalSeverity: number;
  };
  readonly traits: {
    readonly tough: {
      /** Fraction of incoming damage removed (0.25 = -25%). */
      readonly damageReduction: number;
    };
    readonly berserker: {
      /** Pain shock stays suppressed while hoursSinceCombatEnded < this. */
      readonly painShockGraceHours: number;
    };
  };
}

// ---------------------------------------------------------------------------
// Public API contract (implemented in ./health.ts)
// ---------------------------------------------------------------------------

export interface HealthApi {
  /** Full HP, 0 blood loss, bleedingTended=false, temperatures 0. */
  createHealthState(config: HealthConfig): HealthState;

  /**
   * Deals damage to one part. `amount <= 0` returns an equal, unchanged state.
   * 'tough' reduces the amount by config.traits.tough.damageReduction.
   * HP is clamped at 0. Any effective damage > 0 sets bleedingTended=false.
   */
  applyDamage(
    state: HealthState,
    part: BodyPartId,
    amount: number,
    traits: readonly HealthTrait[],
    config: HealthConfig,
  ): HealthState;

  /** Stops bleeding (bleedingTended=true). */
  tendWounds(state: HealthState): HealthState;

  /** sum((maxHp - hp) * bleedWeight); 0 if bleedingTended. */
  getBleedRatePerHour(state: HealthState, config: HealthConfig): number;

  /** sum((maxHp - hp) * painPerLostHp) across all parts (stacking). */
  getPainPoints(state: HealthState, config: HealthConfig): number;

  /** Maps pain points to a level using inclusive thresholds. */
  getPainLevel(state: HealthState, config: HealthConfig): PainLevel;

  /** capacity = hp / maxHp of the providing part (min if several), in [0, 1]. */
  getCapacities(state: HealthState, config: HealthConfig): Capacities;

  /**
   * Advances time.
   * - hours <= 0 or the creature is dead => unchanged.
   * - bleeding (untended and rate > 0) => bloodLoss += rate * hours, clamped to maxBloodLoss.
   * - otherwise => bloodLoss -= naturalRecoveryPerHour * (inBed ? bedRestRecoveryMultiplier : 1) * hours, clamped to 0.
   * Part HP and temperature severities are not changed.
   */
  advanceHealth(
    state: HealthState,
    hours: number,
    env: HealthEnvironment,
    config: HealthConfig,
  ): HealthState;

  /** Full derived status. See HealthStatus for field semantics. */
  evaluateHealth(
    state: HealthState,
    traits: readonly HealthTrait[],
    context: HealthContext,
    config: HealthConfig,
  ): HealthStatus;
}
