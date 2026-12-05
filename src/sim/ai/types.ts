/**
 * Autonomous work AI contract (headless). SSOT: `docs/spec/ai.md` (AI-xx).
 *
 * Schedules (AI-01~05), the need pre-emption layers (AI-20~25), skill talents / XP / decay and colonist generation
 * (AI-30~35). ARCH-01: this domain imports only its own types, `../needs` and `../rng` — never `../world` (the world
 * depends on `ai`, one way). So the skill ids live here and `sim/world/types` re-exports them (values and order
 * unchanged).
 * All functions are pure (inputs never mutated), deterministic and take every number from `AiConfig` (ARCH-03).
 */

import type { FoodPolicy, NeedsConfig, NeedsSeverities, NeedsState } from '../needs/types';
import type { RngDraw, RngState } from '../rng/types';

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

/** GDD §2-1 seven core skills, in GDD order (moved from sim/world, W2-3 — values and order unchanged). */
export type SkillId = 'shooting' | 'construction' | 'crafting' | 'plants' | 'cooking' | 'medicine' | 'research';
export const SKILL_IDS: readonly SkillId[] = [
  'shooting',
  'construction',
  'crafting',
  'plants',
  'cooking',
  'medicine',
  'research',
];

/** AI-01 schedule presets (표준 · 야간 · 휴양 · 비상), UI order. */
export type SchedulePresetId = 'standard' | 'nightShift' | 'conserve' | 'emergencyWork';
export const SCHEDULE_PRESET_IDS: readonly SchedulePresetId[] = ['standard', 'nightShift', 'conserve', 'emergencyWork'];

/** AI-01 one hour of a schedule (수면 · 자유 · 작업 · 오락). Derived from the preset + the clock hour, never saved. */
export type ScheduleSlot = 'sleep' | 'anything' | 'work' | 'recreation';
export const SCHEDULE_SLOTS: readonly ScheduleSlot[] = ['sleep', 'anything', 'work', 'recreation'];

/**
 * AI-20 need layers, highest first: criticalMeal (1-2) · criticalSleep (1-3) · warningMeal (2-1) · normalMeal (2-2) ·
 * normalSleep (2-3) · recreationRest (2-4). Layer 0 (incapacitated / dead, WLD-61), 1-1 (patients, week 3) and layer 3
 * (work jobs) have no key.
 */
export type NeedLayerId =
  | 'criticalMeal'
  | 'criticalSleep'
  | 'warningMeal'
  | 'normalMeal'
  | 'normalSleep'
  | 'recreationRest';
export const NEED_LAYER_IDS: readonly NeedLayerId[] = [
  'criticalMeal',
  'criticalSleep',
  'warningMeal',
  'normalMeal',
  'normalSleep',
  'recreationRest',
];

/** AI-20 forced layers (ignore the AI-23 protection, cancel at once). The other three are soft. */
export const FORCED_NEED_LAYERS: readonly NeedLayerId[] = ['criticalMeal', 'criticalSleep', 'warningMeal'];

/** AI-20 meal layers (hold only when the world has an eat plan, AI-24). */
export const MEAL_NEED_LAYERS: readonly NeedLayerId[] = ['criticalMeal', 'warningMeal', 'normalMeal'];

/** AI-20 sleep layers. */
export const SLEEP_NEED_LAYERS: readonly NeedLayerId[] = ['criticalSleep', 'normalSleep'];

/** AI-30 talent tiers: none (일반) / passion (★) / genius (✨). */
export type SkillTalent = 'none' | 'passion' | 'genius';
export const SKILL_TALENTS: readonly SkillTalent[] = ['none', 'passion', 'genius'];

/** AI-31 occupation buckets, in the spec table order (the weighted draw uses this order). */
export type OccupationBucketId =
  | 'constCraft'
  | 'craftRes'
  | 'resMed'
  | 'medShoot'
  | 'shootCook'
  | 'cookPlant'
  | 'plantConst'
  | 'prodigy';
export const OCCUPATION_BUCKET_IDS: readonly OccupationBucketId[] = [
  'constCraft',
  'craftRes',
  'resMed',
  'medShoot',
  'shootCook',
  'cookPlant',
  'plantConst',
  'prodigy',
];

/** AI-31 occupation name keys (labels live in `src/ui/i18n/ko.ts`, ARCH-17). Per-bucket lists: `AiConfig.generation`. */
export type OccupationKey =
  | 'siteForeman'
  | 'carpenter'
  | 'shipWelder'
  | 'facilityRepairer'
  | 'mechanic'
  | 'precisionTechnician'
  | 'gearModder'
  | 'ironworksMaster'
  | 'ecologySurveyor'
  | 'fieldResearcher'
  | 'geologist'
  | 'soilAnalyst'
  | 'fieldMedic'
  | 'rescuer'
  | 'countryDoctor'
  | 'erNurse'
  | 'hunter'
  | 'forestRanger'
  | 'poachingWarden'
  | 'campKeeper'
  | 'headChef'
  | 'cafeteriaCook'
  | 'baker'
  | 'lodgeKeeper'
  | 'farmhand'
  | 'lumberjack'
  | 'greenhouseKeeper'
  | 'orchardKeeper'
  | 'autodidact'
  | 'unknownApprentice'
  | 'wanderingTrainee'
  | 'frontierMigrant';

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

/** Skill levels `0..skill.maxLevel` for every SkillId (WLD `Skills`). */
export type SkillLevels = Readonly<Record<SkillId, number>>;

/** AI-30 talent of every SkillId. */
export type SkillTalents = Readonly<Record<SkillId, SkillTalent>>;

/** AI-33 XP inside the current level (or the cap buffer at the cap) of every SkillId, >= 0. */
export type SkillXp = Readonly<Record<SkillId, number>>;

/** AI-31/32 generated colonist identity. Saved (v7, `WorldState.profileById`). */
export interface ColonistProfile {
  readonly bucketId: OccupationBucketId;
  readonly occupationKey: OccupationKey;
  /** [R 21~48] years, flavour only. */
  readonly age: number;
  /** AI-32 genius flaw slot (`generation.geniusFlawTraitId`), null = no slot. No simulation effect in W2-3. */
  readonly flawTraitId: string | null;
}

/** AI-31/32 output of one generation. */
export interface GeneratedColonist {
  readonly profile: ColonistProfile;
  readonly skills: SkillLevels;
  readonly talents: SkillTalents;
}

/** AI-33/34 one skill's level + XP. */
export interface SkillProgress {
  readonly level: number;
  readonly xp: number;
}

/**
 * AI-23 the fields of a job the soft-preemption protection reads (no world types). World jobs satisfy it
 * structurally (`MoveJob` has no stage, only `CookJob` has `fetched`).
 */
export interface PreemptJobView {
  readonly kind: string;
  readonly stage?: string;
  readonly fetched?: number;
}

/** AI-20 need-layer input: one colonist at one tick. */
export interface NeedLayerInput {
  /** hunger / rest / recreation / lastMealStartTick are read. */
  readonly needs: NeedsState;
  /** malnutrition / exhaustion (HealthState fields). */
  readonly severities: NeedsSeverities;
  /** Effective food policy (getColonistFoodPolicy: personal policy + ration override, ORD-51). */
  readonly policy: FoodPolicy;
  /** The tick being simulated. */
  readonly tick: number;
  /** Effective schedule preset (AI-02). */
  readonly preset: SchedulePresetId;
  /** Current slot = getScheduleSlot(preset, getGameTime(tick).hour) (AI-02). */
  readonly slot: ScheduleSlot;
}

/** AI-21 emergency-sleep wake input (the sleeping colonist's current values). */
export interface EmergencyWakeInput {
  readonly rest: number;
  readonly exhaustion: number;
  readonly slot: ScheduleSlot;
}

// ---------------------------------------------------------------------------
// Config (values live in src/data/aiConfig.ts)
// ---------------------------------------------------------------------------

/** Inclusive integer range. */
export interface LevelRange {
  readonly min: number;
  readonly max: number;
}

/** AI-30/34 one talent tier. */
export interface TalentSpec {
  /** [F] XP multiplier (none 1 / passion 2 / genius 4). */
  readonly xpMultiplier: number;
  /** [F] level cap (none 6 / passion 9 / genius 12). */
  readonly levelCap: number;
  /** AI-34 hourly decay; null = never decays (none). */
  readonly decay: {
    /** [F] decay applies while level >= this (passion 8 / genius 10). */
    readonly fromLevel: number;
    /** [T] XP lost per needsMood bucket (passion 30 / genius 60). */
    readonly xpPerHour: number;
  } | null;
}

/** AI-31 one occupation bucket: a general bucket (main + sub skill) or the prodigy (원석형) bucket. */
export type OccupationBucketSpec =
  | {
      readonly kind: 'general';
      /** [T 10] weighted draw weight. */
      readonly weight: number;
      /** Main skill (level general.mainLevel). */
      readonly main: SkillId;
      /** Sub skill (level general.subLevel). */
      readonly sub: SkillId;
      /** Occupation name keys, in draw order. */
      readonly occupationKeys: readonly OccupationKey[];
    }
  | {
      readonly kind: 'prodigy';
      /** [T 10] weighted draw weight. */
      readonly weight: number;
      /** Occupation name keys, in draw order. */
      readonly occupationKeys: readonly OccupationKey[];
    };

export interface AiConfig {
  /** [F 'standard'] preset of a colonist without a schedulePresetById entry (AI-02). */
  readonly defaultPreset: SchedulePresetId;
  /** [T] AI-01 24-slot tables (index = clock hour 0..hoursPerGameDay-1). */
  readonly presets: Readonly<Record<SchedulePresetId, readonly ScheduleSlot[]>>;
  /** AI-03/05 slot thresholds. */
  readonly schedule: {
    /** [T 75] sleep slot: normalSleep when rest < this. */
    readonly sleepSlotStartBelow: number;
    /** [T 90] recreation slot: recreationRest (no new work) while recreation < this. */
    readonly recreationSlotResumeAtOrAbove: number;
    /** [T 85] recreation slot: a running work job is soft-preempted only while recreation < this (< resume line). */
    readonly recreationSlotPreemptBelow: number;
  };
  /** AI-20/21 layer thresholds. */
  readonly preempt: {
    /** [F 0.40] criticalMeal: malnutrition >= this (AND hunger < criticalHungerBelow). */
    readonly criticalMalnutritionAtOrAbove: number;
    /** [F 15] criticalMeal: hunger < this (with the malnutrition condition). */
    readonly criticalHungerBelow: number;
    /** [F 15] warningMeal: hunger < this. */
    readonly warningHungerBelow: number;
    /** [F 0.85] emergencyWork criticalSleep: exhaustion >= this; emergency wake also needs exhaustion < this. */
    readonly emergencyExhaustionAtOrAbove: number;
    /** [F 25] emergency wake: rest >= this. */
    readonly emergencyWakeRestAtOrAbove: number;
  };
  /** AI-30/33/34 skills. */
  readonly skill: {
    /** [F 12] highest level. */
    readonly maxLevel: number;
    /** [T] XP from level L to L+1, index L = 0..maxLevel-1 (12 entries). */
    readonly xpToNext: readonly number[];
    /** [T 100] XP per game hour of work before the talent multiplier (per work tick: / ticksPerGameHour). */
    readonly baseXpPerHour: number;
    /** [F 0.9] decay floor: dropping below fromLevel sets xp = floor(xpToNext[level] × this). */
    readonly decayFloorRatio: number;
    readonly talents: Readonly<Record<SkillTalent, TalentSpec>>;
  };
  /** AI-31/32 colonist generation. */
  readonly generation: {
    readonly buckets: Readonly<Record<OccupationBucketId, OccupationBucketSpec>>;
    /** [R 21~48] age, integer uniform. */
    readonly ageRange: LevelRange;
    readonly general: {
      /** [T 4~6] main skill level. */
      readonly mainLevel: LevelRange;
      /** [T 2~4] sub skill level. */
      readonly subLevel: LevelRange;
      /** [T 0.45 / 0.30 / 0.15 / 0.10] weights of the other skills' level (index = level). */
      readonly otherLevelWeights: readonly number[];
      /** [T 2] first-talent candidates need level >= this. */
      readonly firstTalentMinLevel: number;
      /** [T 2] how many top skills become first-talent candidates. */
      readonly firstTalentCandidates: number;
      /** [T 0.08] the first talent is genius with this chance. */
      readonly geniusChance: number;
    };
    readonly prodigy: {
      /** [T 1~2] main skill level. */
      readonly mainLevel: LevelRange;
      /** [T 0.50 / 0.35 / 0.15] weights of the other skills' level (index = level). */
      readonly otherLevelWeights: readonly number[];
      /** [T 0.06] f < this -> both base talents genius (✨✨). */
      readonly doubleGeniusChance: number;
      /** [T 0.30] f < doubleGeniusChance + this -> main genius + second passion. */
      readonly geniusChance: number;
    };
    /** AI-32 extra passions: chance = min(max, level² × coefficient) for level >= minLevel. */
    readonly extraPassion: {
      /** [T 2] */
      readonly minLevel: number;
      /** [T 0.035] */
      readonly coefficient: number;
      /** [T 0.85] */
      readonly max: number;
    };
    /** [F 'pending_genius_flaw'] flaw slot id of a genius (general) / double genius (prodigy). */
    readonly geniusFlawTraitId: string;
  };
}

/** Runtime config of the need layers and the per-tick XP (needs thresholds + the tick length). */
export interface AiRuntimeConfig {
  readonly ai: AiConfig;
  readonly needs: NeedsConfig;
  readonly ticksPerGameHour: number;
}

// ---------------------------------------------------------------------------
// API (implemented in ./ai.ts, re-exported from ./index.ts in phase 2)
// ---------------------------------------------------------------------------

export interface AiApi {
  /** AI-02: `config.presets[preset][hour]` (`hour` = getGameTime(tick).hour, an integer in [0, presets[preset].length)). */
  getScheduleSlot(preset: SchedulePresetId, hour: number, config: AiConfig): ScheduleSlot;

  /**
   * AI-20 every layer that is on, highest first (NEED_LAYER_IDS order). No food check (the world does it, AI-24).
   * With mealOk = needs `wantsToEat({ needs, policy, tick }, { needs, ticksPerGameHour })` (NDS-20/22, awake rule):
   *   criticalMeal   = mealOk && (hunger === 0 || (malnutrition >= preempt.criticalMalnutritionAtOrAbove &&
   *                    hunger < preempt.criticalHungerBelow))
   *   criticalSleep  = preset === 'emergencyWork' ? exhaustion >= preempt.emergencyExhaustionAtOrAbove : rest === 0
   *   warningMeal    = mealOk && hunger < preempt.warningHungerBelow
   *   normalMeal     = mealOk
   *   normalSleep    = slot !== 'work' && (rest <= needs.rest.sleepAtOrBelow ||
   *                    (slot === 'sleep' && rest < schedule.sleepSlotStartBelow))
   *   recreationRest = slot === 'recreation' && recreation < schedule.recreationSlotResumeAtOrAbove
   */
  getNeedLayers(input: NeedLayerInput, config: AiRuntimeConfig): readonly NeedLayerId[];

  /**
   * AI-23 a work job in a protected stage (soft layers 2-2 / 2-3 / 2-4 leave it alone):
   *   cook: fetched > 0 || stage === 'work' · repair: stage === 'work' · haul: stage === 'toStorage' ·
   *   unload: stage === 'toSlot' · deliver / refuel: stage === 'toSite'. Every other job / stage: false.
   */
  isSoftPreemptProtected(job: PreemptJobView): boolean;

  /**
   * AI-21 an `emergency` sleep ends: slot !== 'sleep' && rest >= preempt.emergencyWakeRestAtOrAbove &&
   * exhaustion < preempt.emergencyExhaustionAtOrAbove.
   */
  shouldEndEmergencySleep(input: EmergencyWakeInput, config: AiConfig): boolean;

  /** AI-30: `skill.talents[talent].levelCap`. */
  getSkillCap(talent: SkillTalent, config: AiConfig): number;

  /** AI-33 cap buffer: `skill.xpToNext[getSkillCap(talent) - 1]` (none 16,000 / passion 27,000 / genius 68,000). */
  getSkillCapBuffer(talent: SkillTalent, config: AiConfig): number;

  /** AI-33 XP of one work-stage progress tick: `skill.baseXpPerHour / ticksPerGameHour × talents[talent].xpMultiplier`. */
  getWorkTickXp(talent: SkillTalent, config: AiRuntimeConfig): number;

  /**
   * AI-33 adds `amount` (>= 0, the multiplier already applied) XP. cap = getSkillCap(talent):
   *   xp += amount; while level < cap && xp >= xpToNext[level]: xp -= xpToNext[level], level += 1.
   *   Then, when level >= cap (just reached or already there — a level above the cap is kept and treated as the cap):
   *   xp = min(xp, getSkillCapBuffer(talent)) (the AI-33 cap buffer: at the cap XP still accumulates up to the buffer).
   * Returns a new object (input never mutated).
   */
  gainSkillXp(progress: SkillProgress, talent: SkillTalent, amount: number, config: AiConfig): SkillProgress;

  /**
   * AI-34 one needsMood bucket of decay. Returns the input object itself when exempt: talents[talent].decay === null,
   * `worked` (the skill is in workedSkillsById), or level < decay.fromLevel. Otherwise xp -= decay.xpPerHour; when
   * xp < 0: level -= 1, then xp = level < decay.fromLevel ? floor(xpToNext[level] × skill.decayFloorRatio)
   * : max(0, xpToNext[level] + xp) (continuous subtraction, e.g. passion 9 buffer 20 -> level 8, 26,990).
   */
  decaySkillHour(progress: SkillProgress, talent: SkillTalent, worked: boolean, config: AiConfig): SkillProgress;

  /**
   * AI-33 `worked` plus `skill`, kept in SKILL_IDS order without duplicates. Returns `worked` itself when it already
   * holds `skill`.
   */
  addWorkedSkill(worked: readonly SkillId[], skill: SkillId): readonly SkillId[];

  /**
   * AI-31/32 one colonist from `rng` (the mapGen stream for the starting colonists, storyteller for joiners).
   * Draw order (every draw = one nextFloat, WLD-02):
   *   1. bucket = OCCUPATION_BUCKET_IDS[nextWeighted(buckets[id].weight in OCCUPATION_BUCKET_IDS order)]
   *   2. occupationKey = occupationKeys[nextInt(0, occupationKeys.length - 1)]
   *   3. age = nextInt(ageRange.min, ageRange.max)
   *   4. skills — general: main = nextInt(general.mainLevel), sub = nextInt(general.subLevel), then every other skill in
   *      SKILL_IDS order = nextWeighted(general.otherLevelWeights) (index = level).
   *      prodigy: main skill = SKILL_IDS[nextInt(0, SKILL_IDS.length - 1)], its level = nextInt(prodigy.mainLevel), then
   *      every other skill in SKILL_IDS order = nextWeighted(prodigy.otherLevelWeights).
   *   5. talents (every skill starts 'none'):
   *      general: candidates = the top `firstTalentCandidates` skills with level >= firstTalentMinLevel by level
   *        (descending); when the boundary level has more tied skills (SKILL_IDS order) than places left, each left
   *        place draws nextInt(0, ties.length - 1) from the remaining tied list (without replacement), otherwise no
   *        draw. Candidates in SKILL_IDS order -> first = nextWeighted(level² of each); nextChance(general.geniusChance)
   *        ? 'genius' : 'passion'. Then every other skill (SKILL_IDS order, first excluded) with level >=
   *        extraPassion.minLevel: nextChance(min(extraPassion.max, level² × extraPassion.coefficient)) -> 'passion'
   *        (no draw below minLevel). flawTraitId = geniusFlawTraitId iff a genius exists, else null.
   *      prodigy: second = the highest of the other six skills (ties in SKILL_IDS order -> nextInt(0, ties.length - 1),
   *        one -> no draw); f = nextFloat: f < doubleGeniusChance -> both 'genius'; f < doubleGeniusChance +
   *        geniusChance -> main 'genius' + second 'passion'; else both 'passion'. Then the remaining five skills get
   *        the general extra passion draws. flawTraitId = geniusFlawTraitId iff both are genius, else null.
   * Returns the colonist and the stream state after the last draw.
   */
  generateColonistProfile(rng: RngState, config: AiConfig): RngDraw<GeneratedColonist>;
}
