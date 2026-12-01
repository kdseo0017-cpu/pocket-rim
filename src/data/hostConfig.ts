import { WORLD_CONFIG } from './worldConfig';

/**
 * Host (render loop / save / debug) settings for the browser app. Not simulation balance: nothing here
 * changes a simulation result (ARCH-04 — speeds only change how many `stepWorld` calls run per second).
 * Self-contained types (ARCH-01: src/data imports no render / ui code).
 *
 * [F] from WORLD_CONFIG: 10 ticks per real second at 1x, 375 ticks per game hour (ARCH-04).
 * [F] week-1 directive: 3 rolling auto slots + 2 manual slots, autosave every game day.
 * [T] Tunable (Claude proposal, director confirmation pending):
 * - 24 game hours per game day (the GDD gives 1 h = 375 ticks but no day length)
 * - frame spike clamp 250 ms, HUD refresh 200 ms, FPS window 500 ms
 * - debug: skip +1 h / +6 h / +1 day, +50 resources, 10 damage, default seed 1
 */
export interface HostConfig {
  /** Ticks per real second at 1x (= WorldConfig.ticksPerRealSecond1x). */
  readonly ticksPerSecond1x: number;
  /** Ticks per game hour (= WorldConfig.ticksPerGameHour). */
  readonly ticksPerGameHour: number;
  /** Game hours per game day (calendar + autosave period). */
  readonly hoursPerGameDay: number;
  /** A real frame delta above this (ms) is clamped (tab switch / GC spike guard). */
  readonly maxFrameDeltaMs: number;
  /** Minimum interval (ms) between two periodic HUD snapshot publications. */
  readonly hudRefreshMs: number;
  /** FPS is measured over windows of at least this length (ms). */
  readonly fpsWindowMs: number;
  readonly saves: {
    readonly autoSlotCount: number;
    readonly manualSlotCount: number;
    /** Autosave whenever the game day number increases by this many days. */
    readonly autosaveEveryGameDays: number;
  };
  readonly debug: {
    /** Time-skip buttons, in game hours. */
    readonly skipHours: readonly number[];
    readonly resourceAmount: number;
    readonly damageAmount: number;
    readonly defaultSeed: number;
  };
}

export const HOST_CONFIG: HostConfig = {
  ticksPerSecond1x: WORLD_CONFIG.ticksPerRealSecond1x,
  ticksPerGameHour: WORLD_CONFIG.ticksPerGameHour,
  hoursPerGameDay: 24,
  maxFrameDeltaMs: 250,
  hudRefreshMs: 200,
  fpsWindowMs: 500,
  saves: {
    autoSlotCount: 3,
    manualSlotCount: 2,
    autosaveEveryGameDays: 1,
  },
  debug: {
    skipHours: [1, 6, 24],
    resourceAmount: 50,
    damageAmount: 10,
    defaultSeed: 1,
  },
};
