/**
 * Health domain contract (headless). SSOT: `docs/spec/health.md` (HLT-40~53, overhaul R1).
 *
 * Overhaul R1 replaces the 5-part HP model (HLT-01~30, deleted) with a single HP pool, a bleeding DoT and at most one
 * severe-injury tag per colonist (SSOT `pocket_rim_overhaul_lock.md` global principle 5 · Q3-3 · Q5).
 * Colonists never die: HP floors at minHp (−100) and every lethal path became incapacitation (HLT-48).
 * Human enemies die at HP <= 0, never go negative and never get a severe injury (HLT-49).
 *
 * This module only needs the minimal health state of one creature. It knows nothing about Pawn, UI, rendering, mood
 * or mental breaks. All balance numbers live in `src/data/healthConfig.ts` and are passed in as `HealthConfig`.
 * Health never draws random numbers: the severe-injury roll arrives in `HealthHit.injuryRoll` (CMB-17, ARCH-05).
 *
 * All functions are pure: they never mutate their inputs and return new objects (or the same object when nothing
 * changes, where documented).
 */

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

export type PainLevel = 'none' | 'minor' | 'moderate' | 'extreme';

/** Only health-related traits. Mood/mental traits do NOT belong here. */
export type HealthTrait = 'tough' | 'berserker';

/** What the creature is currently doing (only what the health rules care about). R1: 'hunting' deleted (SSOT Q11). */
export type HealthActivity = 'combat' | 'other';

/**
 * Who the creature is.
 * - 'colonist': HP floors at minHp, incapacitation latch (HLT-48), severe injuries (HLT-43), natural recovery.
 * - 'enemy' (human enemy): dies at hp <= 0, HP floors at 0, no severe injury, no recovery (HLT-49).
 */
export type HealthFaction = 'colonist' | 'enemy';

/**
 * HLT-42 damage kind handed to applyDamage. Owned here; the combat domain re-exports it (ARCH-01).
 * R1: 'burn' renamed 'thermal' (SSOT Q5-2 "열/화염 피해").
 * 'physical' adds bleeding; 'thermal' never changes the bleed rate and always yields 'deepBurn' as its severe injury.
 */
export type HealthDamageKind = 'physical' | 'thermal';
export const HEALTH_DAMAGE_KINDS: readonly HealthDamageKind[] = ['physical', 'thermal'];

/** HLT-43 severe-injury tags (SSOT Q5-2). A colonist has at most one at a time. */
export type SevereInjuryId = 'leg' | 'arm' | 'rib' | 'vision' | 'concussion' | 'deepBurn';
export const SEVERE_INJURY_IDS: readonly SevereInjuryId[] = ['leg', 'arm', 'rib', 'vision', 'concussion', 'deepBurn'];

/** Tags a physical hit can roll, in the fixed weighted-pick order of HLT-43. */
export type PhysicalSevereInjuryId = Exclude<SevereInjuryId, 'deepBurn'>;
export const PHYSICAL_SEVERE_INJURY_IDS: readonly PhysicalSevereInjuryId[] = ['leg', 'arm', 'rib', 'vision', 'concussion'];

/** Armor slot that softens a severe-injury weight (SSOT Q5-2: body armor → rib, helmet → vision · concussion). */
export type InjuryArmorSlot = 'body' | 'helmet';

/**
 * HLT-48 down conditions, in this fixed reporting order. R1: 'legDestroyed' · 'bloodLoss' · 'painShock' deleted;
 * 'hpDepleted' (hp <= 0) added; hypothermia / heatstroke moved here from the deleted death causes (transitional, R2).
 */
export type IncapacitationCause = 'hpDepleted' | 'starvation' | 'exhaustion' | 'hypothermia' | 'heatstroke';
export const INCAPACITATION_CAUSES: readonly IncapacitationCause[] = [
  'hpDepleted',
  'starvation',
  'exhaustion',
  'hypothermia',
  'heatstroke',
];

/**
 * HLT-45 rest kind for natural recovery (the world derives it — WLD-174).
 * 'bed' = sleeping in a bed or downed on a bed tile · 'floor' = sleeping on the floor or downed off a bed ·
 * 'awake' = anything else · 'none' = no recovery (enemies).
 */
export type HealthRestKind = 'none' | 'awake' | 'floor' | 'bed';
export const HEALTH_REST_KINDS: readonly HealthRestKind[] = ['none', 'awake', 'floor', 'bed'];

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

export interface HealthState {
  /**
   * HLT-40 single HP. Colonist range [config.minHp, config.maxHp] (−100..100); enemy range [0, maxHp].
   * Colonist hp <= 0 is a down condition (HLT-48); enemy hp <= 0 is death (HLT-49). Fractional values allowed.
   */
  readonly hp: number;
  /** HLT-42 bleed rate in HP per game hour, [0, config.bleed.maxRatePerHour]. Only tendWounds sets it back to 0. */
  readonly bleedRatePerHour: number;
  /** HLT-43 severe-injury tag (colonists only, at most one) or null. */
  readonly severeInjury: SevereInjuryId | null;
  /** NDS-40/41 malnutrition progress, 0..1. Driven by the needs domain; health only reads it (HLT-48). */
  readonly malnutrition: number;
  /** NDS-43 exhaustion progress, 0..1. Driven by the needs domain; health only reads it (HLT-48). */
  readonly exhaustion: number;
  /** TMP-30 hypothermia progress, 0..1. Transitional: R2 replaces it with climateExposure and deletes it. */
  readonly hypothermia: number;
  /** TMP-30 heatstroke progress, 0..1. Transitional: R2 replaces it with climateExposure and deletes it. */
  readonly heatstroke: number;
  /** HLT-53 single climate-exposure gauge slot (SSOT Q1-3). R1: created at 0, read and written by nothing (R2). */
  readonly climateExposure: number;
  /**
   * HLT-44 treatment bonus ratio from the last tender: medicine level × recovery.medicineBonusPerLevel.
   * Multiplies natural recovery (HLT-45). A new physical hit resets it to 0 (HLT-42).
   */
  readonly medicineBonus: number;
}

/** HLT-43 physical armor of the struck creature per slot (CMB-21 `ArmorProfile.slotPhysical`). */
export interface InjuryArmor {
  readonly body: number;
  readonly helmet: number;
}

/** HLT-42 one hit handed to applyDamage (the combat domain computes amount and draws injuryRoll — CMB-17/20). */
export interface HealthHit {
  /** Final damage after the combat formula, >= 0. `<= 0` is a no-op. */
  readonly amount: number;
  readonly kind: HealthDamageKind;
  /** Slot physical armor of the struck creature — only softens severe-injury weights (HLT-43). */
  readonly armor: InjuryArmor;
  /** Uniform roll in [0, 1) from the 'combat' stream (CMB-17); used only by a physical severe-injury pick. */
  readonly injuryRoll: number;
}

/** Situational input for evaluation and damage (supplied by the caller). */
export interface HealthContext {
  readonly faction: HealthFaction;
  readonly activity: HealthActivity;
  /**
   * Hours since the creature's last combat ended. `null` = no recent combat. Ignored while `activity === 'combat'`.
   */
  readonly hoursSinceCombatEnded: number | null;
  /**
   * HLT-48 latch input: whether the caller currently holds the creature as incapacitated (world:
   * `lifeById[id] === 'incapacitated'`). Ignored for 'enemy'.
   */
  readonly downed: boolean;
}

/** Environmental input for time advancement (HLT-45). */
export interface HealthEnvironment {
  readonly faction: HealthFaction;
  readonly rest: HealthRestKind;
}

/**
 * HLT-51 severe-injury effect sizes (fractions; 0.25 = −25%). Health only reports them (ARCH-11); consumers apply:
 * moveSpeed → WLD-30 `× (1 − moveSpeed)`, workSpeed → WLD-46 `× (1 − workSpeed)`, fireRate → CMB-18 cycle
 * `max(1, round(cycleTicks / (1 − fireRate)))`, accuracy → CMB-13 additive `− accuracy` (percentage points),
 * damageTaken → HLT-42 `× (1 + damageTaken)`.
 */
export interface SevereInjuryEffect {
  readonly moveSpeed: number;
  readonly workSpeed: number;
  readonly fireRate: number;
  readonly accuracy: number;
  readonly damageTaken: number;
}

/** Derived, read-only snapshot (ARCH-11). Never stored; recompute from HealthState. */
export interface HealthStatus {
  /** Colonist: always true (HLT-48). Enemy: hp > 0 (HLT-49). */
  readonly alive: boolean;
  /** Colonist HLT-48 latch result. Always false for 'enemy'. */
  readonly incapacitated: boolean;
  /**
   * Colonist down conditions that currently hold, in INCAPACITATION_CAUSES order (may be empty while a downed colonist
   * is still below the wake conditions). Always empty for 'enemy'.
   */
  readonly incapacitationCauses: readonly IncapacitationCause[];
  /** HLT-46, reported as-is even when pain is suppressed. */
  readonly painLevel: PainLevel;
  /** HLT-47 berserker in combat (or within the grace hours after it): pain morale ignored, combat effects zeroed. */
  readonly painSuppressed: boolean;
  readonly bleedRatePerHour: number;
  readonly severeInjury: SevereInjuryId | null;
  /** HLT-51 effect of severeInjury (all 0 without one); combat fields 0 while painSuppressed (HLT-47). */
  readonly injuryEffect: SevereInjuryEffect;
}

// ---------------------------------------------------------------------------
// Config (values live in src/data/healthConfig.ts)
// ---------------------------------------------------------------------------

export interface HealthConfig {
  /**
   * W2-4.5 [F 1e-9] IEEE 754 boundary snap: after advanceHealth a value |hp − b| <= ε for b ∈ {minHp, 0, maxHp} is
   * written as b exactly (HLT-45).
   */
  readonly boundarySnapEpsilon: number;
  /** HLT-40/41 [T 100] full HP (colonists and human enemies alike; heavy raiders scale it — HLT-49). */
  readonly maxHp: number;
  /** HLT-42 [F −100] colonist HP floor (SSOT Q5-1). Enemies floor at 0. */
  readonly minHp: number;
  /** HLT-42 bleeding (SSOT Q5-1). */
  readonly bleed: {
    /** [F 0.6] bleed rate added per HP of effective physical damage (HP/h per HP). */
    readonly perPhysicalDamage: number;
    /** [F 60] bleed rate cap (HP/h). */
    readonly maxRatePerHour: number;
  };
  /** HLT-46 pain bands on single HP (SSOT Q5-2). */
  readonly pain: {
    /** [F 75] hp < this => at least 'minor'. */
    readonly minorBelowHp: number;
    /** [F 50] hp <= this => at least 'moderate'. */
    readonly moderateAtOrBelowHp: number;
    /** [F 25] hp <= this => 'extreme'. */
    readonly extremeAtOrBelowHp: number;
  };
  /** HLT-43 / HLT-45 / HLT-51 severe injury (SSOT Q5-2 · Q5-4). */
  readonly severeInjury: {
    /** [F 0.3] trigger boundary = maxHp × this. */
    readonly triggerHpRatio: number;
    /** [F 80] severeInjury is cured once hp >= this (HLT-45). */
    readonly cureHp: number;
    /** [F 25] K in `w = base × K / (K + slot armor)`. */
    readonly armorConstant: number;
    /** [F] base weights: leg 1.0 · arm 1.0 · rib 1.0 · vision 0.5 · concussion 0.5. */
    readonly baseWeight: Readonly<Record<PhysicalSevereInjuryId, number>>;
    /** [F] softening slot: leg · arm null (no softening) · rib 'body' · vision · concussion 'helmet'. */
    readonly armorSlot: Readonly<Record<PhysicalSevereInjuryId, InjuryArmorSlot | null>>;
    /** [F] HLT-51 effect sizes per tag (concussion · deepBurn all 0 in R1 — R2/R4). */
    readonly effect: Readonly<Record<SevereInjuryId, SevereInjuryEffect>>;
  };
  /** HLT-44 / HLT-45 natural recovery while not bleeding (SSOT Q5-4). Colonists only. */
  readonly recovery: {
    /** [F 2] awake (activity) rate, HP/h — 0 while a severe injury is present. */
    readonly awakePerHour: number;
    /** [F 1] floor-sleep minimum, HP/h: floor rate = max(activity rate, this). */
    readonly floorSleepMinPerHour: number;
    /** [F 4] bed rate, HP/h (also with a severe injury). */
    readonly bedPerHour: number;
    /** [F 0.03] treatment bonus per medicine level of the tender (+3%/Lv). */
    readonly medicineBonusPerLevel: number;
  };
  /** HLT-48 colonist incapacitation latch (SSOT Q3-3 · Q5-4). */
  readonly incapacitation: {
    /** [F 1] malnutrition >= this => down ('starvation'). */
    readonly starvation: number;
    /** [F 1] exhaustion >= this => down ('exhaustion'). */
    readonly exhaustion: number;
    /** [F 1] hypothermia / heatstroke >= this => down; the wake rule needs both below it. */
    readonly temperature: number;
    /** [F 30] wake needs hp >= this. */
    readonly wakeMinHp: number;
    /** [F 0.70] wake needs malnutrition < this. */
    readonly wakeMalnutritionBelow: number;
    /** [F 0.50] wake needs exhaustion < this. */
    readonly wakeExhaustionBelow: number;
  };
  readonly traits: {
    readonly tough: {
      /** HLT-50 [F 0.25] fraction of incoming damage removed. */
      readonly damageReduction: number;
    };
    readonly berserker: {
      /** HLT-47 [T 1.5] pain stays suppressed while hoursSinceCombatEnded < this. */
      readonly painGraceHours: number;
    };
  };
  readonly enemyScaling: {
    /** HLT-49 [T 2.5] heavy raider maxHp multiplier. */
    readonly heavyRaider: number;
  };
  readonly enemyRetreat: {
    /** HLT-49 [F 0.6] vagrant retreats once hp <= maxHp × (1 − this). */
    readonly vagrancyThresholdRatio: number;
  };
}

// ---------------------------------------------------------------------------
// Public API contract (implemented in ./health.ts, re-exported from ./index.ts)
// ---------------------------------------------------------------------------

export interface HealthApi {
  /**
   * HLT-41: hp = maxHp, bleedRatePerHour 0, severeInjury null, malnutrition · exhaustion · hypothermia · heatstroke ·
   * climateExposure 0, medicineBonus 0.
   */
  createHealthState(config: HealthConfig): HealthState;

  /**
   * HLT-42 one hit. `hit.amount <= 0` returns the same object.
   * 1. effective = amount × (traits has 'tough' ? 1 − traits.tough.damageReduction : 1) × (1 + injuryEffect.damageTaken),
   *    injuryEffect = the current tag's effect as evaluateHealth(state, traits, context) reports it (berserker in combat
   *    → 0, HLT-47).
   * 2. hp = max(floor, hp − effective); floor = minHp for 'colonist', 0 for 'enemy'.
   * 3. 'physical': bleedRatePerHour = min(bleed.maxRatePerHour, bleed + effective × bleed.perPhysicalDamage) and
   *    medicineBonus = 0. 'thermal': bleedRatePerHour and medicineBonus unchanged.
   * 4. HLT-43 ('colonist' only): when severeInjury is null and (hpBefore > b and hpAfter <= b, b = maxHp ×
   *    severeInjury.triggerHpRatio) or (hpBefore > 0 and hpAfter <= 0): 'thermal' → 'deepBurn';
   *    'physical' → pickSevereInjury(hit.armor, hit.injuryRoll, config). An existing tag is never replaced.
   * malnutrition · exhaustion · hypothermia · heatstroke · climateExposure are copied unchanged.
   */
  applyDamage(
    state: HealthState,
    hit: HealthHit,
    traits: readonly HealthTrait[],
    context: HealthContext,
    config: HealthConfig,
  ): HealthState;

  /**
   * HLT-43 weighted pick over PHYSICAL_SEVERE_INJURY_IDS: w(i) = baseWeight[i] × K / (K + armor[armorSlot[i]])
   * (slot null → baseWeight[i]), K = severeInjury.armorConstant; t = injuryRoll × Σw; the first id whose running sum
   * exceeds t (none by floating-point residue → the last id).
   */
  pickSevereInjury(armor: InjuryArmor, injuryRoll: number, config: HealthConfig): PhysicalSevereInjuryId;

  /** HLT-44: bleedRatePerHour = 0, medicineBonus = medicineLevel × recovery.medicineBonusPerLevel. HP unchanged. */
  tendWounds(state: HealthState, medicineLevel: number, config: HealthConfig): HealthState;

  /**
   * HLT-45. `hours <= 0` returns the same object.
   * - bleedRatePerHour > 0: hp = max(floor, hp − bleed × hours) (floor per env.faction as HLT-42); no recovery.
   * - bleedRatePerHour = 0 and 'colonist': hp = min(maxHp, hp + rate × (1 + medicineBonus) × hours) where
   *   rate = bed → recovery.bedPerHour · floor → max(activity, recovery.floorSleepMinPerHour) · awake → activity ·
   *   none → 0, activity = severeInjury ? 0 : recovery.awakePerHour.
   * - 'enemy': no recovery.
   * Then hp within boundarySnapEpsilon of minHp · 0 · maxHp is snapped to it, and severeInjury becomes null when
   * hp >= severeInjury.cureHp. Returns the same object when nothing changed. Bleed rate and progress gauges unchanged.
   */
  advanceHealth(state: HealthState, hours: number, env: HealthEnvironment, config: HealthConfig): HealthState;

  /** HLT-46: hp <= extremeAtOrBelowHp → extreme · hp <= moderateAtOrBelowHp → moderate · hp < minorBelowHp → minor · none. */
  getPainLevel(state: HealthState, config: HealthConfig): PainLevel;

  /**
   * Full derived status (HealthStatus).
   * painSuppressed = traits has 'berserker' and (activity === 'combat' or (hoursSinceCombatEnded !== null and
   * hoursSinceCombatEnded < traits.berserker.painGraceHours)).
   * 'colonist': alive true; incapacitated per HLT-48 — not downed → any down condition (hp <= 0, malnutrition >=
   * incapacitation.starvation, exhaustion >= incapacitation.exhaustion, hypothermia or heatstroke >=
   * incapacitation.temperature); downed → NOT (hp >= wakeMinHp ∧ bleed = 0 ∧ malnutrition < wakeMalnutritionBelow ∧
   * exhaustion < wakeExhaustionBelow ∧ hypothermia < temperature ∧ heatstroke < temperature).
   * injuryEffect = severeInjury.effect[tag] (zeros without one), with moveSpeed · fireRate · accuracy · damageTaken
   * zeroed while painSuppressed.
   * 'enemy': alive = hp > 0, incapacitated false, causes [], injuryEffect zeros.
   */
  evaluateHealth(
    state: HealthState,
    traits: readonly HealthTrait[],
    context: HealthContext,
    config: HealthConfig,
  ): HealthStatus;

  /** HLT-49: a copy with maxHp × multiplier; everything else unchanged. The input is not mutated. */
  scaleHealthConfig(config: HealthConfig, multiplier: number): HealthConfig;

  /** HLT-49 vagrant retreat: hp <= maxHp × (1 − enemyRetreat.vagrancyThresholdRatio) (inclusive). */
  shouldVagrantRetreat(state: HealthState, config: HealthConfig): boolean;

  /** HLT-52: clamp((hp − minHp) / (incapacitation.wakeMinHp − minHp), 0, 1). */
  getDownRecoveryProgress(state: HealthState, config: HealthConfig): number;
}
