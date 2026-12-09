import { WORLD_CONFIG } from './worldConfig';

/**
 * Host (render loop / save / debug) settings for the browser app. Not simulation balance: nothing here
 * changes a simulation result (ARCH-04 — speeds only change how many `stepWorld` calls run per second).
 * Self-contained types (ARCH-01: src/data imports no render / ui code).
 *
 * [F] from WORLD_CONFIG: 10 ticks per real second at 1x, 375 ticks per game hour (ARCH-04), and the WLD-16 calendar
 *     (24 game hours per day, day 1 starts at startHour) — the host calendar reuses the simulation calendar.
 * [F] week-1 directive: 3 rolling auto slots + 2 manual slots, autosave every game day.
 * [F] GDD Block 6-3 / UX-06 (2026-12-01 v2): a frame whose simulation steps take more than 8 ms drops the
 *     speed one gear (12x -> 6x -> 3x -> 1x); there is no automatic speed-up.
 * [T] Tunable (Claude proposal, director confirmation pending):
 * - frame spike clamp 250 ms, HUD refresh 200 ms, FPS window 500 ms
 * - debug: skip +1 h / +6 h / +1 day, +50 resources, 10 damage, default seed 1
 * - speed guard: 3 consecutive over-budget frames before one downshift (a single GC / tab spike never
 *   downshifts) (Claude proposal 2026-12-02)
 * - developer tools (≡ › 시스템 › 개발자) shown in every build until a release build flag exists
 * - PR-W3-3A hitstop cap 150 ms: one hitstop request never freezes the simulation clock longer than this (the combat
 *   juice asks for 80~100 ms; the cap keeps a bad request from stalling the game) (Claude proposal 2026-12-09)
 */
export interface HostConfig {
  /** Ticks per real second at 1x (= WorldConfig.ticksPerRealSecond1x). */
  readonly ticksPerSecond1x: number;
  /** Ticks per game hour (= WorldConfig.ticksPerGameHour). */
  readonly ticksPerGameHour: number;
  /** Game hours per game day (= WorldConfig.hoursPerGameDay, WLD-16 calendar + autosave period). */
  readonly hoursPerGameDay: number;
  /** Clock hour of tick 0 on day 1 (= WorldConfig.startHour, WLD-16). */
  readonly startHour: number;
  /** A real frame delta above this (ms) is clamped (tab switch / GC spike guard). */
  readonly maxFrameDeltaMs: number;
  /** Minimum interval (ms) between two periodic HUD snapshot publications. */
  readonly hudRefreshMs: number;
  /** FPS is measured over windows of at least this length (ms). */
  readonly fpsWindowMs: number;
  readonly saves: {
    readonly autoSlotCount: number;
    readonly manualSlotCount: number;
    /** Autosave whenever the WLD-16 calendar day number crosses a multiple of this many days. */
    readonly autosaveEveryGameDays: number;
  };
  /** Automatic speed downshift under load (src/host/speedGuard.ts). */
  readonly speedGuard: {
    /** Simulation time (ms, stepWorld calls of one animation frame) above which the frame is over budget. */
    readonly frameBudgetMs: number;
    /** Consecutive over-budget frames that trigger one downshift. */
    readonly overBudgetFrames: number;
  };
  /** PR-W3-3A combat hitstop (src/host/runtime.ts `hitStop`): render-only freeze, the frame time is dropped. */
  readonly hitStop: {
    /** Longest freeze (ms) one request can ask for; longer requests are clamped. */
    readonly maxMs: number;
  };
  /**
   * PR-W3-3A Android haptics (src/platform WebHapticAdapter, `navigator.vibrate` where it exists — iOS Safari has none):
   * one vibration pattern (ms on / off / on ...) per HapticPatternId. [T] Claude proposal.
   */
  readonly haptics: {
    readonly patternsMs: {
      readonly tap: readonly number[];
      readonly confirm: readonly number[];
      readonly reject: readonly number[];
      readonly impactLight: readonly number[];
      readonly impactHeavy: readonly number[];
      readonly success: readonly number[];
      readonly warning: readonly number[];
    };
  };
  readonly debug: {
    /** Shows the developer page (debug tools) in the management hub (UX-13: dev / preview builds only). */
    readonly devTools: boolean;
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
  hoursPerGameDay: WORLD_CONFIG.hoursPerGameDay,
  startHour: WORLD_CONFIG.startHour,
  maxFrameDeltaMs: 250,
  hudRefreshMs: 200,
  fpsWindowMs: 500,
  saves: {
    autoSlotCount: 3,
    manualSlotCount: 2,
    autosaveEveryGameDays: 1,
  },
  speedGuard: {
    frameBudgetMs: 8,
    overBudgetFrames: 3,
  },
  hitStop: {
    maxMs: 150,
  },
  haptics: {
    patternsMs: {
      tap: [8],
      confirm: [15],
      reject: [30, 40, 30],
      impactLight: [12],
      impactHeavy: [40],
      success: [20, 60, 20],
      warning: [60, 80, 60],
    },
  },
  debug: {
    devTools: true,
    skipHours: [1, 6, 24],
    resourceAmount: 50,
    damageAmount: 10,
    defaultSeed: 1,
  },
};
