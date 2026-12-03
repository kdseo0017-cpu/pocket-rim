import type { HealthConfig } from '../../health/types';
import type { ItemConfig } from '../../items/types';
import type { BuildConfig, DesignationKind, IntRange, MapConfig, MovementConfig, ResourceId } from '../../map/types';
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
  readonly startingStorage: Readonly<Record<ResourceId, number>>;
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

export interface WorkConfig {
  /** [F] GDD §2-5 order, left = first. */
  readonly workTypeOrder: readonly WorkTypeId[];
  /** Priority given to every work type at spawn (1..4). */
  readonly defaultPriority: number;
  /** 11 entries, index = skill level 0..10 (OQ-105). */
  readonly skillSpeedByLevel: readonly number[];
  /** OQ-105 lower clamp. */
  readonly minWorkSpeed: number;
  /** Max resources carried per trip (WLD-44). */
  readonly carryCapacity: number;
  /** Starting skill level range [R, mapGen] (WLD-20). */
  readonly startingSkillLevel: IntRange;
  /** Work type + skill per designation kind (GDD §2-1: mining = construction, chopping = plants). */
  readonly designationWork: Readonly<Record<DesignationKind, WorkAssignment>>;
  /** Work type + skill for blueprint delivery and building. */
  readonly construction: WorkAssignment;
  /** Work type for hauling ground items to storage (no skill). */
  readonly hauling: { readonly workType: WorkTypeId };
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
}
