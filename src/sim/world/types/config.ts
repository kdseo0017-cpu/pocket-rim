import type { CaravanConfig, RecruitmentConfig } from './act1';
import type { AiConfig } from '../../ai/types';
import type { AimConfig } from '../../assist/types';
import type { AmmoKindId, ArmorId, CombatConfig, EnemyKindId, WeaponId } from '../../combat/types';
import type { FoodConfig } from '../../food/types';
import type { HealthConfig } from '../../health/types';
import type { ItemConfig, ItemKindId } from '../../items/types';
import type {
  BuildConfig,
  BuildingKindId,
  DesignationKind,
  IntRange,
  MapConfig,
  MovementConfig,
  ResourceId,
} from '../../map/types';
import type { MoodConfig } from '../../mood/types';
import type { NeedsActivity, NeedsConfig } from '../../needs/types';
import type { PowerConfig } from '../../power/types';
import type { ResearchConfig, ResearchNodeId } from '../../research/types';
import type { StorytellerConfig } from '../../storyteller/types';
import type { TempConfig, WeatherConfig } from '../../temp/types';
import type { SkillId, WorkTypeId } from './entities';

// ---------------------------------------------------------------------------
// Config (values live in src/data/worldConfig.ts and workConfig.ts)
// ---------------------------------------------------------------------------

/**
 * WLD-17 hourly computation buckets (ARCH-04 매시 계산): each domain runs once per game hour at its own offset so
 * the hourly work is spread over the 375-tick hour instead of landing on one tick.
 */
export type HourlyBucketId = 'power' | 'temp' | 'food' | 'needsMood' | 'storyteller';
export const HOURLY_BUCKET_IDS: readonly HourlyBucketId[] = ['power', 'temp', 'food', 'needsMood', 'storyteller'];

/**
 * Overhaul R0 WLD-165 25-tick realtime buckets (R2 thermal / R4 morale / R5 power plug in; nothing calls them in R0).
 */
export type RealtimeBucketId = 'power' | 'thermal' | 'morale';
export const REALTIME_BUCKET_IDS: readonly RealtimeBucketId[] = ['power', 'thermal', 'morale'];

export interface WorldConfig {
  /** [F 375] ARCH-04. */
  readonly ticksPerGameHour: number;
  /**
   * WLD-165. `ticksPerStep` [F 25] divides ticksPerGameHour (375 / 25 = 15 steps an hour); `offsets` [T power 0 ·
   * thermal 5 · morale 10] are distinct integers in [0, ticksPerStep).
   */
  readonly realtime: {
    readonly ticksPerStep: number;
    readonly offsets: Readonly<Record<RealtimeBucketId, number>>;
  };
  /** [T] WLD-17 tick offset of each bucket inside the hour: distinct integers in [0, ticksPerGameHour). */
  readonly hourlyOffsets: Readonly<Record<HourlyBucketId, number>>;
  /** WLD-19 event log retention: both limits apply (age AND count). */
  readonly eventLog: {
    /** [T 200] most recent events kept. */
    readonly maxEntries: number;
    /** [T 24] game hours of history kept (24 x 375 = 9,000 ticks). */
    readonly maxAgeHours: number;
  };
  /** [F 24] game hours per game day (WLD-16 calendar). */
  readonly hoursPerGameDay: number;
  /** [T 6] clock hour of tick 0 on day 1 (WLD-16: the colony starts in the morning). 0 <= startHour < hoursPerGameDay. */
  readonly startHour: number;
  /** [F 10] ARCH-04. */
  readonly ticksPerRealSecond1x: number;
  /** [F 3] starting colonists. */
  readonly colonistCount: number;
  /** [F 1, 3, 6, 12]. */
  readonly speedOptions: readonly number[];
  /** Every material plus (W2-2) the starting food: preservedMeal [F 15] (shelter emergency food, NDS-23). */
  readonly startingStorage: Readonly<Record<ResourceId, number>> & Readonly<Partial<Record<ItemKindId, number>>>;
  /** WLD-102 hatch storage rules (W2-2). */
  readonly storage: StorageRulesConfig;
}

/**
 * WLD-102 hatch storage rules (overhaul R0 WLD-166: stockpile priorities and cooldowns deleted) + overhaul R3 물류안 A
 * (WLD-191 ranks / cooldown, WLD-193 freezer cold hold). Rack ranks live in `StructureSpec.shelf`.
 */
export interface StorageRulesConfig {
  /** [F 8] hatch virtual slots: Σ ceil(storage[kind] / maxStack) over the stored kinds (claims included) <= this. */
  readonly hatchVirtualSlots: number;
  /**
   * WLD-191 [F] ranks of the non-shelf places per class: hatch perishable 2 · non-perishable 1; every other tile
   * (ground, field, mushroom rack, a shelf that refuses the class) 0. Perishable = spoilageGroup !== 'none'.
   */
  readonly rank: {
    readonly hatch: { readonly perishable: number; readonly nonPerishable: number };
    readonly ground: { readonly perishable: number; readonly nonPerishable: number };
  };
  /** WLD-191 [F] (pre-R0 G5) srcRank >= 1 moves: overall [F 15] ticks and per item kind [F 60] ticks since the last one. */
  readonly cooldownTicks: { readonly global: number; readonly perKind: number };
  /**
   * WLD-193 freezer rack cold hold, game hours (the gauge moves by stepHours / hours per realtime power step):
   * fill [T 1] while powered, drain [T 5] while not (SSOT "4~6h 보냉 유예" middle).
   */
  readonly cooling: { readonly fillHours: number; readonly drainHours: number };
}

/** WLD-17 minimal hourly-bucket contract. */
export type HourlyConfig = Pick<WorldConfig, 'ticksPerGameHour' | 'hourlyOffsets'>;

/** WLD-165 minimal realtime-bucket contract. */
export type RealtimeConfig = Pick<WorldConfig, 'realtime'>;

/** WLD-16 minimal calendar contract (also satisfied by the host config, which copies these values). */
export type CalendarConfig = Pick<WorldConfig, 'ticksPerGameHour' | 'hoursPerGameDay' | 'startHour'>;

/** WLD-16 calendar reading of a tick. */
export interface GameTime {
  /** 1-based game day (day 1 starts at 00:00, the colony arrives at startHour). */
  readonly day: number;
  /** 0 .. hoursPerGameDay - 1. */
  readonly hour: number;
  /** 0 .. 59. */
  readonly minute: number;
}

export interface WorkAssignment {
  readonly workType: WorkTypeId;
  readonly skill: SkillId;
}

/** A designation's work assignment + its NDS-04 needs activity (W2-2: mine / chop / forage / ... burn tiers). */
export interface DesignationWork extends WorkAssignment {
  readonly activity: NeedsActivity;
}

export interface WorkConfig {
  readonly protectProgressAt: number;
  /** [F] GDD §2-5 order, left = first. */
  readonly workTypeOrder: readonly WorkTypeId[];
  /** Priority given to every work type at spawn (1..4). */
  readonly defaultPriority: number;
  /** [F 0..4] AI-10 accepted priorities (integers min..max; 0 = disabled, 1 = first). */
  readonly priorityRange: IntRange;
  /** 13 entries, index = skill level 0..12 (OQ-105, W2-3 extension; AI-30). */
  readonly skillSpeedByLevel: readonly number[];
  /** OQ-105 lower clamp. */
  readonly minWorkSpeed: number;
  /** Max resources carried per trip (WLD-44). */
  readonly carryCapacity: number;
  /**
   * Work type + skill + needs activity per designation kind (GDD §2-1: mining = construction, chopping = plants;
   * W2-2 forage = growing / plants, activity 'forage').
   */
  readonly designationWork: Readonly<Record<DesignationKind, DesignationWork>>;
  /** Work type + skill for blueprint delivery and building. */
  readonly construction: WorkAssignment;
  /** Work type for hauling ground items to storage (no skill). */
  readonly hauling: { readonly workType: WorkTypeId };
  /** W2-2 WLD-108: sowing / harvesting crops (GDD §2-5 growing, skill plants). */
  readonly growing: WorkAssignment;
  /** W2-2 WLD-109: cooking bills (GDD §2-5 cooking, skill cooking). */
  readonly cooking: WorkAssignment;
  /**
   * W2-4 WLD-114 / RES-31: research jobs (GDD §2-5 research, skill research — the director's "intellectual" skill is
   * the existing `research` skill). Its work type joins the AI-41 active work-grid columns.
   */
  readonly research: WorkAssignment;
}

/**
 * W2-4 world-side research settings (RES-21~23, WLD-114). They name building kinds, which the pure research domain
 * cannot import (ARCH-01), so they are typed here and live in the same `research` config object.
 */
export interface ResearchWorldConfig {
  /** [F ['researchBench']] completed buildings of these kinds are research benches (WLD-114). */
  readonly benchKinds: readonly BuildingKindId[];
  readonly job: {
    /** [T 2 (1~4)] WLD-114 a research job ends after sessionHours × tph ticks of work stage (re-assigned at stage 3). */
    readonly sessionHours: number;
  };
}

/** W2-4 the whole `research` config object (src/data/researchConfig.ts). */
export type ResearchSimConfig = ResearchConfig & ResearchWorldConfig;

/** W2-4 the whole `mood` config object (src/data/moodConfig.ts). */
export type MoodSimConfig = MoodConfig;

/** Every config the world needs, injected as an argument (ARCH-03). */
/** 개편 R5 WLD-206 combat locker recipes: 부품 가공 · 탄약 (EMP 탄) · 구급킷. */
export type LockerRecipeId = 'parts' | 'empAmmo' | 'firstAidKit';
export const LOCKER_RECIPE_IDS: readonly LockerRecipeId[] = ['parts', 'empAmmo', 'firstAidKit'];

/** 개편 R5 WLD-206 one locker recipe (combatWorld.lockerCraft.recipes[id]). */
export interface LockerRecipeSpec {
  /** Taken remotely at the unit start (WLD-192 order: hatch storage, then racks). Integers > 0. */
  readonly input: Readonly<Partial<Record<ItemKindId, number>>>;
  /** item -> world.storage[item] += amount; ammo -> combat.ammoStock[ammo] += amount. */
  readonly output:
    | { readonly kind: 'item'; readonly item: ItemKindId; readonly amount: number }
    | { readonly kind: 'ammo'; readonly ammo: AmmoKindId; readonly amount: number };
  /** Work per unit (work speed 1.0 for 1 tick = 1). */
  readonly workTicks: number;
  /** Research node that unlocks it; null = tier 0. */
  readonly research: ResearchNodeId | null;
}

/** WLD-139 (PR-W3-2A) combat world settings (src/data/combatWorldConfig.ts). */
export interface CombatWorldConfig {
  /** [F] starting loadout of every colonist (WLD-20 / WLD-130): pistol + workwear. */
  readonly colonistLoadout: { readonly weapon: WeaponId; readonly armor: readonly ArmorId[] };
  /** [T] WLD-131 loot dropped where an enemy dies (QoL #2: ground stacks, haulable at once). */
  readonly loot: Readonly<Record<EnemyKindId, Readonly<Partial<Record<ResourceId, number>>>>>;
  /** [F 20] WLD-134 / 개편 R5 WLD-203 ticks spent at a locker changing outfit (2 s at 1×). */
  readonly gearSwapTicks: number;
  /** [F 15] 개편 R5 WLD-205 ticks spent at a locker returning the combat gear (1.5 s at 1×, no power needed). */
  readonly gearReturnTicks: number;
  /** [T 10] 개편 R5 WLD-202 ticks spent at the power panel pulling the lever (1 s at 1×). */
  readonly leverTicks: number;
  /** [F ['powerPanel']] 개편 R5 WLD-200 / 202 power panel kinds (ARCH-18): lever target, upgrade prerequisite. */
  readonly powerPanelKinds: readonly BuildingKindId[];
  /**
   * 개편 R5 WLD-207 the locker tier an armour needs (setCombatOutfit -> lockerTierLocked when greater than
   * max(1, highest completed locker tier)). workwear [T 1] · lightArmor [T 2] · lightHelmet [T 2]; missing = 1.
   */
  readonly armorLockerTier: Readonly<Partial<Record<ArmorId, number>>>;
  /** 개편 R5 WLD-206 the combat locker craft hub (SSOT Q9-4). */
  readonly lockerCraft: {
    /** [T 99] largest count setLockerCraft accepts. */
    readonly maxCount: number;
    readonly recipes: Readonly<Record<LockerRecipeId, LockerRecipeSpec>>;
  };
  /** [T 30] WLD-137 ticks of an emergency tend. */
  readonly tendWorkTicks: number;
  /** [T 1] WLD-134 personal smoke slots per colonist. */
  readonly smokeSlotCapacity: number;
  /** STY-21 / MAP-58 building kinds that give the radar warning while operating (ARCH-18). */
  readonly alarmRadarKinds: readonly BuildingKindId[];
  /**
   * WLD-134 / ORD-36 shared combat locker kinds (ARCH-18): a completed one means hasCombatLocker, and its MAP-54 access
   * tiles are where a colonist changes outfit (PR-W3-2A stage 3 — the contract named the locker in prose only).
   */
  readonly lockerKinds: readonly BuildingKindId[];
  /**
   * WLD-134 outfit research: an equippable weapon / armour maps to the node that unlocks it (null = tier 0). A kind
   * missing here cannot be worn by colonists (setCombatOutfit -> invalidOutfit).
   */
  readonly outfitResearch: {
    readonly weapons: Readonly<Partial<Record<WeaponId, ResearchNodeId | null>>>;
    readonly armor: Readonly<Partial<Record<ArmorId, ResearchNodeId | null>>>;
  };
  /**
   * [F 'standard'] WLD-135 (PR-W3-3B, CMB-27) the shared ammo a colonist cycle falls back to when the selected stocked
   * kind has less than one shot (ammoPerShot) left, and what the shared ammo reverts to when that stock reaches 0.
   * Must be an unstocked kind (combatConfig.test.ts).
   */
  readonly fallbackAmmo: AmmoKindId;
}

export interface SimConfig {
  readonly world: WorldConfig;
  readonly map: MapConfig;
  readonly build: BuildConfig;
  readonly movement: MovementConfig;
  readonly work: WorkConfig;
  readonly health: HealthConfig;
  /** WLD-91 item registry. */
  readonly item: ItemConfig;
  /** PWR (src/data/powerConfig.ts). */
  readonly power: PowerConfig;
  /** TMP (src/data/tempConfig.ts). */
  readonly temp: TempConfig;
  /** TMP weather (src/data/weatherConfig.ts); `weather.rain` doubles as the power domain's RainPowerEffects. */
  readonly weather: WeatherConfig;
  /** NDS (src/data/needsConfig.ts, W2-2). */
  readonly needs: NeedsConfig;
  /** FOOD (src/data/foodConfig.ts, W2-2). */
  readonly food: FoodConfig;
  /** AI (src/data/aiConfig.ts, W2-3): schedules, need layers, skills, colonist generation. */
  readonly ai: AiConfig;
  /** RES (src/data/researchConfig.ts, W2-4): nodes, speed, benches, session (overhaul R0: no light / dark rule). */
  readonly research: ResearchSimConfig;
  /** MOOD (src/data/moodConfig.ts, W2-4): factors, convergence, bands, memories (overhaul R0: no dining tables). */
  readonly mood: MoodSimConfig;
  /** CMB (src/data/combatConfig.ts, PR-W3-2A WLD-139). */
  readonly combat: CombatConfig;
  /** STY (src/data/storytellerConfig.ts, PR-W3-2A WLD-139); the 1st-layer bench turns raids off (BNC-04). */
  readonly storyteller: StorytellerConfig;
  /** WLD-130~137 (src/data/combatWorldConfig.ts, PR-W3-2A). */
  readonly combatWorld: CombatWorldConfig;
  /** AST (src/data/assistConfig.ts, 개편 R6): magnetic aim tuning (all three cores always on). */
  readonly assist: AimConfig;
  /** 개편 R7 WLD-250~256 (src/data/recruitmentConfig.ts). */
  readonly recruitment: RecruitmentConfig;
  /** 개편 R7 WLD-260~266 (src/data/caravanConfig.ts). */
  readonly caravan: CaravanConfig;
}
