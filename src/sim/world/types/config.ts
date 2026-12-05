import type { AiConfig } from '../../ai/types';
import type { FoodConfig } from '../../food/types';
import type { HealthConfig } from '../../health/types';
import type { ItemConfig, ItemKindId } from '../../items/types';
import type {
  BuildConfig,
  DesignationKind,
  IntRange,
  MapConfig,
  MovementConfig,
  ResourceId,
  StockpilePriority,
} from '../../map/types';
import type { NeedsActivity, NeedsConfig } from '../../needs/types';
import type { PowerConfig } from '../../power/types';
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

export interface WorldConfig {
  /** [F 375] ARCH-04. */
  readonly ticksPerGameHour: number;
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
  /** WLD-102~105 storage destinations (OQ-126, W2-2). */
  readonly storage: StorageRulesConfig;
}

/** WLD-102~105 (OQ-126 결정 2026-12-02 + 아키텍트 보완 4항). */
export interface StorageRulesConfig {
  /** [F] effective priority rank of each stockpile priority (low 1 / normal 2 / high 3). 0 = not stored (WLD-102). */
  readonly priorityRank: Readonly<Record<StockpilePriority, number>>;
  /** [F 'low'] the shelter hatch storage's fixed priority (OQ-126). */
  readonly hatchPriority: StockpilePriority;
  /** [F 8] hatch virtual slots: Σ ceil(storage[kind] / maxStack) over the stored kinds (claims included) <= this. */
  readonly hatchVirtualSlots: number;
  /** [F 15] ticks between two stockpile -> stockpile haul assignments (any kind). Not for hatch moves (보완 ②). */
  readonly stockpileHaulGlobalCooldownTicks: number;
  /** [F 60] ticks between two stockpile -> stockpile haul assignments of the same item kind (보완 ②). */
  readonly stockpileHaulSameKindCooldownTicks: number;
}

/** WLD-17 minimal hourly-bucket contract. */
export type HourlyConfig = Pick<WorldConfig, 'ticksPerGameHour' | 'hourlyOffsets'>;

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
}

/** Every config the world needs, injected as an argument (ARCH-03). */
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
}
