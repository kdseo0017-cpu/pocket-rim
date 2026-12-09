/**
 * Health domain contract (headless). SSOT: `docs/spec/health.md` (HLT-xx).
 *
 * This module only needs the minimal health state of one creature (colonist or human enemy —
 * both use the same 5-part model, HLT-01/HLT-21).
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

/** Functional capacity provided by a body part (HLT-07, HLT-23). */
export type CapacityId = 'sight' | 'consciousness' | 'manipulation' | 'moving';

/** What happens when a body part reaches 0 HP. */
export type DestroyedEffect = 'death' | 'permanentLoss';

export type PainLevel = 'none' | 'minor' | 'moderate' | 'extreme';

/** Only health-related traits. Mood/mental traits do NOT belong here. */
export type HealthTrait = 'tough' | 'berserker';

/** What the creature is currently doing (only what the health rules care about). */
export type HealthActivity = 'combat' | 'hunting' | 'other';

/**
 * Who the creature is (HLT-21).
 * - 'colonist': incapacitation conditions incapacitate.
 * - 'enemy' (human enemy): incapacitation conditions kill immediately.
 */
export type HealthFaction = 'colonist' | 'enemy';

/**
 * Reporting order:
 *   headDestroyed, torsoDestroyed, bloodLoss, hypothermia, heatstroke, starvation   (HLT-17 / HLT-28, every faction)
 *   then, for 'enemy' only, every incapacitation condition not already listed, in
 *   IncapacitationCause order: legDestroyed, bloodLoss, painShock, starvation, exhaustion   (HLT-21)
 * ('exhaustion' is a death cause only through that enemy rule: a colonist never dies of exhaustion.)
 */
export type DeathCause =
  | 'headDestroyed'
  | 'torsoDestroyed'
  | 'bloodLoss'
  | 'hypothermia'
  | 'heatstroke'
  | 'starvation'
  | 'legDestroyed'
  | 'painShock'
  | 'exhaustion';

/** Fixed reporting order: legDestroyed, bloodLoss, painShock, starvation, exhaustion (W2-2 HLT-28 appended). */
export type IncapacitationCause = 'legDestroyed' | 'bloodLoss' | 'painShock' | 'starvation' | 'exhaustion';

/**
 * HLT-29 (PR-W3-2A, OQ-318) damage kind handed to applyDamage. Owned here; the combat domain re-exports it (ARCH-01).
 * 'physical' = the pre-PR-W3-2A behaviour; 'burn' = same HP loss, keeps bleedingTended and records burnLoss.
 */
export type HealthDamageKind = 'physical' | 'burn';
export const HEALTH_DAMAGE_KINDS: readonly HealthDamageKind[] = ['physical', 'burn'];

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
  /** HLT-28 (W2-2) malnutrition severity, 0..1. Driven by the needs domain (NDS-40/41). */
  readonly malnutrition: number;
  /** HLT-28 (W2-2) sleep exhaustion severity, 0..1. Driven by the needs domain (NDS-43). */
  readonly exhaustion: number;
  /**
   * HLT-29 (PR-W3-2A) sparse per-part HP lost to burns (never bleeds). Absent / missing part = 0. createHealthState
   * does not write it (old states and saves compare equal). Invariant: burnLoss[p] <= maxHp[p] − partHp[p].
   */
  readonly burnLoss?: Readonly<Partial<Record<BodyPartId, number>>>;
}

/** Situational input for evaluation (supplied by the caller each tick). */
export interface HealthContext {
  readonly faction: HealthFaction;
  readonly activity: HealthActivity;
  /**
   * Hours since the creature's last combat ended.
   * `null` = no recent combat. Ignored while `activity === 'combat'`.
   */
  readonly hoursSinceCombatEnded: number | null;
}

/** Environmental input for time advancement. */
export interface HealthEnvironment {
  /** Resting in a bed accelerates natural blood recovery (W2-2: the world passes true while the colonist sleeps in a bed). */
  readonly inBed: boolean;
  /**
   * HLT-15 (W2-2) extra natural-recovery multiplier, e.g. the well-fed buff (needsConfig.wellFed.bloodRecoveryMultiplier
   * 1.25). Absent = 1.
   */
  readonly recoveryMultiplier?: number;
}

export type Capacities = Readonly<Record<CapacityId, number>>;

/**
 * Fractions to subtract from a stat (0.1 = -10%). Applied by consumers through the modifier
 * pipeline (ARCH-11); health only reports them.
 */
export interface PainPenalty {
  readonly accuracy: number;
  readonly moveSpeed: number;
}

/** Derived, read-only snapshot. Never stored; recompute from HealthState. */
export interface HealthStatus {
  readonly alive: boolean;
  /** Empty when alive. Ordered as documented on `DeathCause`. */
  readonly deathCauses: readonly DeathCause[];
  /** Always false when dead, and always false for 'enemy' (they die instead). */
  readonly incapacitated: boolean;
  /** Empty when dead or 'enemy'. Ordered as documented on `IncapacitationCause`. */
  readonly incapacitationCauses: readonly IncapacitationCause[];
  readonly painPoints: number;
  /** Reported as-is even when pain is ignored. */
  readonly painLevel: PainLevel;
  /**
   * True when the berserker rule currently ignores pain completely (HLT-19): no pain shock AND no
   * moderate pain penalty. Reported regardless of the pain level.
   */
  readonly painShockSuppressed: boolean;
  /**
   * Moderate pain penalty (HLT-25).
   * painShockSuppressed => { accuracy: 0, moveSpeed: 0 }.
   * Otherwise painPoints >= pain.thresholds.moderate (i.e. level 'moderate' or 'extreme')
   *   => config.pain.moderatePenalty; below => { accuracy: 0, moveSpeed: 0 }.
   */
  readonly painPenalty: PainPenalty;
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

/**
 * Share of hits assigned to this part (HLT-24). Each column sums to 1 over all parts.
 * The roll itself is done by the combat domain with the 'combat' PRNG stream; health only stores data.
 */
export interface HitWeight {
  /** Effective cover rate 0 (or point-blank 1~2 tiles). */
  readonly exposed: number;
  /** Effective cover rate > 0. */
  readonly covered: number;
}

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
  readonly hitWeight: HitWeight;
}

export interface HealthConfig {
  /**
   * W2-4.5 [F 1e-9] IEEE 754 boundary snap (`BOUNDARY_SNAP_EPSILON`): after an accumulate / decrement step a guarded
   * value v with |v − b| ≤ ε for one of its boundaries b is written as b exactly. Guarded: `bloodLoss` (0, blood.maxBloodLoss) — HLT-15.
   */
  readonly boundarySnapEpsilon: number;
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
    /** Stat penalty while pain >= thresholds.moderate (HLT-25). */
    readonly moderatePenalty: PainPenalty;
  };
  readonly temperature: {
    /** Severity >= this value (1 = 100%) => death. */
    readonly lethalSeverity: number;
  };
  /** HLT-28 (W2-2) need-driven severities (inclusive thresholds, 1 = 100%). */
  readonly needs: {
    /** [F 0.85] malnutrition >= this => incapacitated ('starvation'). */
    readonly starvationIncapacitation: number;
    /** [F 1] malnutrition >= this => death ('starvation'). */
    readonly starvationLethal: number;
    /** [F 1] exhaustion >= this => incapacitated ('exhaustion'). */
    readonly exhaustionIncapacitation: number;
  };
  readonly traits: {
    readonly tough: {
      /** Fraction of incoming damage removed (0.25 = -25%). */
      readonly damageReduction: number;
    };
    readonly berserker: {
      /** Pain stays ignored while hoursSinceCombatEnded < this (HLT-19). */
      readonly painShockGraceHours: number;
    };
  };
  readonly enemyScaling: {
    /** Heavy raider multiplier for every part maxHp and every pain threshold (HLT-21). */
    readonly heavyRaider: number;
  };
  readonly enemyRetreat: {
    /** Vagrant variant retreats at this fraction of the incapacitation thresholds (HLT-21). */
    readonly vagrancyThresholdRatio: number;
  };
  /** HLT-27 (PR-W3-2A, OQ-313) part HP recovery while bleeding has stopped. */
  readonly recovery: {
    /** [T 0.02] fraction of the part's maxHp recovered per game hour. */
    readonly partHpRatioPerHour: number;
    /** [T 2] multiplier while resting in bed (same axis as blood.bedRestRecoveryMultiplier). */
    readonly bedRestMultiplier: number;
  };
  /** HLT-30 (PR-W3-2A, QoL #6 Stabilize Here). */
  readonly stabilize: {
    /** [T 4] bleed-out is imminent when the hours left until bloodLoss reaches maxBloodLoss are <= this. */
    readonly imminentBleedOutHours: number;
  };
}

// ---------------------------------------------------------------------------
// Public API contract (implemented in ./health.ts, re-exported from ./index.ts)
// ---------------------------------------------------------------------------

export interface HealthApi {
  /** Full HP, 0 blood loss, bleedingTended=false, temperatures 0, malnutrition 0, exhaustion 0. */
  createHealthState(config: HealthConfig): HealthState;

  /**
   * Deals damage to one part. `amount <= 0` returns an equal, unchanged state.
   * 1. effective = amount * (1 - config.traits.tough.damageReduction) if 'tough', else amount.
   * 2. Head two-hit guarantee (HLT-22): if part === 'head', the head is at full HP
   *    (partHp.head >= parts.head.maxHp) and effective >= partHp.head, then
   *    head = 1 and torso = max(0, torso - (effective - (parts.head.maxHp - 1))).
   * 3. Otherwise the part's HP = max(0, hp - effective).
   * Any effective damage > 0 sets bleedingTended=false.
   * PR-W3-2A HLT-03 / HLT-29 (OQ-318): `kind` defaults to 'physical' (the behaviour above). 'burn' applies the same
   * HP loss but keeps bleedingTended unchanged and adds the actual HP decrease of every part it lowered (the
   * two-hit-guarantee spill-over counts as torso burn) to burnLoss, capped at that part's lost HP.
   */
  applyDamage(
    state: HealthState,
    part: BodyPartId,
    amount: number,
    traits: readonly HealthTrait[],
    config: HealthConfig,
    kind?: HealthDamageKind,
  ): HealthState;

  /** Stops bleeding (bleedingTended=true). */
  tendWounds(state: HealthState): HealthState;

  /**
   * sum((maxHp - hp) * bleedWeight); 0 if bleedingTended.
   * PR-W3-2A HLT-11: the bleeding loss of a part is max(0, (maxHp − hp) − burnLoss[part]).
   */
  getBleedRatePerHour(state: HealthState, config: HealthConfig): number;

  /** sum((maxHp - hp) * painPerLostHp) across all parts (stacking). */
  getPainPoints(state: HealthState, config: HealthConfig): number;

  /** Maps pain points to a level using inclusive thresholds. */
  getPainLevel(state: HealthState, config: HealthConfig): PainLevel;

  /** capacity = hp / maxHp of the providing part (min if several), in [0, 1]. No provider => 1. */
  getCapacities(state: HealthState, config: HealthConfig): Capacities;

  /**
   * Advances time.
   * - hours <= 0 or the creature is dead by an HLT-17 cause (head/torso destroyed, blood loss 100%,
   *   hypothermia/heatstroke 100%) => unchanged. Faction is not known here.
   * - bleeding (untended and rate > 0) => bloodLoss += rate * hours, clamped to maxBloodLoss.
   * - otherwise => bloodLoss -= naturalRecoveryPerHour * (inBed ? bedRestRecoveryMultiplier : 1) *
   *   (env.recoveryMultiplier ?? 1) * hours, clamped to 0.
   * Part HP, temperature severities and need severities (malnutrition / exhaustion) are not changed.
   * The HLT-17 death check above includes malnutrition >= needs.starvationLethal (HLT-28).
   */
  advanceHealth(
    state: HealthState,
    hours: number,
    env: HealthEnvironment,
    config: HealthConfig,
  ): HealthState;

  /**
   * Full derived status. See HealthStatus / DeathCause for field semantics.
   * Pain is ignored (painShockSuppressed) when the creature has 'berserker', activity !== 'hunting'
   * and (activity === 'combat' or hoursSinceCombatEnded !== null && hoursSinceCombatEnded < grace).
   * Incapacitation conditions: a part with incapacitatesWhenDestroyed at 0 HP (legDestroyed),
   * bloodLoss >= maxBloodLoss * incapacitationRatio (bloodLoss), extreme pain while pain is not
   * ignored (painShock), malnutrition >= needs.starvationIncapacitation (starvation, HLT-28),
   * exhaustion >= needs.exhaustionIncapacitation (exhaustion, HLT-28).
   * Death (HLT-17 + HLT-28): ... heatstroke, then malnutrition >= needs.starvationLethal (starvation).
   */
  evaluateHealth(
    state: HealthState,
    traits: readonly HealthTrait[],
    context: HealthContext,
    config: HealthConfig,
  ): HealthStatus;

  /**
   * Health config for a scaled enemy, e.g. a heavy raider with `config.enemyScaling.heavyRaider`
   * (HLT-21). Every parts[p].maxHp and every pain.thresholds value is multiplied by `multiplier`;
   * everything else is copied unchanged. The input config is not mutated.
   */
  scaleHealthConfig(config: HealthConfig, multiplier: number): HealthConfig;

  /**
   * Vagrant raider variant retreat check (HLT-21): true when
   *   painPoints >= pain.thresholds.extreme * r
   *   or bloodLoss >= blood.maxBloodLoss * blood.incapacitationRatio * r,
   * with r = config.enemyRetreat.vagrancyThresholdRatio (inclusive). Pure numeric check: traits,
   * activity and alive/dead are not considered.
   */
  shouldVagrantRetreat(state: HealthState, config: HealthConfig): boolean;

  /**
   * HLT-27 (PR-W3-2A) part HP recovery, separate from advanceHealth. Unchanged unless hours > 0, the creature is not
   * dead by an HLT-17 / HLT-28 cause and getBleedRatePerHour === 0. Then every part with 0 < hp < maxHp:
   *   hp = min(maxHp, hp + maxHp × recovery.partHpRatioPerHour × (inBed ? recovery.bedRestMultiplier : 1)
   *        × (env.recoveryMultiplier ?? 1) × hours), snapped to maxHp within boundarySnapEpsilon.
   * Parts at 0 HP never recover. burnLoss[p] = min(burnLoss[p], maxHp − newHp) (normal loss heals first); a part whose
   * burn loss reaches 0 is dropped from burnLoss and an empty burnLoss is removed.
   */
  recoverPartHp(state: HealthState, hours: number, env: HealthEnvironment, config: HealthConfig): HealthState;

  /** HLT-30 rate = getBleedRatePerHour > 0 ? (blood.maxBloodLoss − bloodLoss) / rate : null (game hours). */
  getHoursUntilBleedOut(state: HealthState, config: HealthConfig): number | null;

  /** HLT-30 getHoursUntilBleedOut !== null and <= stabilize.imminentBleedOutHours (inclusive). */
  isBleedOutImminent(state: HealthState, config: HealthConfig): boolean;
}
