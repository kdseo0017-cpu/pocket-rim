/**
 * Host contract: the browser-side loop that drives the headless simulation (ARCH-04, ARCH-12, ARCH-16).
 *
 * - Fixed timestep: the simulation advances only through `stepWorld`, 10 ticks per real second at 1x.
 *   Speeds 1/3/6/12 only change how many `stepWorld` calls run per second, never the tick size.
 * - The host keeps `prevWorld -> currWorld` and an interpolation factor `alpha` for 60 fps rendering.
 * - UI code never changes a WorldState: it enqueues `SimCommand`s (`dispatch`). The host hands the queue
 *   to the next `stepWorld` call. Replacing the whole world (new map / load) is a host-level session
 *   change, not a simulation mutation.
 */

import type { HostConfig } from '../data/hostConfig';
import type { SimCommand, SimConfig, SimEvent, StepResult, WorldState } from '../sim/world/types';

export type { HostConfig };

/** `stepWorld` signature (injectable for tests). */
export type StepFn = (world: WorldState, commands: readonly SimCommand[], config: SimConfig) => StepResult;

// ---------------------------------------------------------------------------
// Pure fixed-timestep clock (src/host/clock.ts)
// ---------------------------------------------------------------------------

export interface ClockState {
  /** Fractional ticks accumulated but not yet simulated, in [0, 1). */
  readonly accumulatorTicks: number;
}

export interface ClockAdvance {
  readonly clock: ClockState;
  /** Number of `stepWorld` calls due this frame (>= 0). */
  readonly steps: number;
  /** Interpolation factor in [0, 1] (= remaining accumulator; 1 while paused). */
  readonly alpha: number;
}

// ---------------------------------------------------------------------------
// Pure host state (src/host/host.ts)
// ---------------------------------------------------------------------------

export interface HostState {
  readonly prevWorld: WorldState;
  readonly currWorld: WorldState;
  readonly clock: ClockState;
  readonly alpha: number;
}

export interface HostFrameResult {
  readonly host: HostState;
  /** Events of every step run this frame, in order. */
  readonly events: readonly SimEvent[];
  /** `stepWorld` calls run this frame. */
  readonly steps: number;
  /** How many of the given commands were handed to `stepWorld` (0 or all of them). */
  readonly consumedCommands: number;
}

// ---------------------------------------------------------------------------
// Speed guard (src/host/speedGuard.ts) — GDD Block 6-3, UX-06
// ---------------------------------------------------------------------------

export interface SpeedGuardState {
  /** Consecutive animation frames whose simulation time exceeded HostConfig.speedGuard.frameBudgetMs. */
  readonly overBudgetStreak: number;
}

export interface SpeedGuardResult {
  readonly state: SpeedGuardState;
  /** Speed to switch to this frame (one gear down), or null. */
  readonly downshiftTo: number | null;
}

/** The time controls the guard looks at (WorldState fields). */
export interface TimeControls {
  readonly paused: boolean;
  readonly speed: number;
}

// ---------------------------------------------------------------------------
// Calendar (src/host/calendar.ts)
// ---------------------------------------------------------------------------

/** WLD-16 calendar reading (defined by the simulation; the host calendar reuses it). */
export type { GameTime } from '../sim/world/types';

// ---------------------------------------------------------------------------
// Runtime (src/host/runtime.ts) — the only place that touches requestAnimationFrame
// ---------------------------------------------------------------------------

/** requestAnimationFrame / cancelAnimationFrame, injected (tests use a fake). */
export interface FrameScheduler {
  request(callback: (timeMs: number) => void): number;
  cancel(handle: number): void;
}

export interface RuntimeOptions {
  readonly world: WorldState;
  readonly simConfig: SimConfig;
  readonly hostConfig: HostConfig;
  readonly scheduler: FrameScheduler;
  /** Defaults to the real `stepWorld`. */
  readonly step?: StepFn;
  /**
   * Monotonic clock in ms used only to measure the simulation time of a frame (speed guard).
   * Defaults to `performance.now`.
   */
  readonly now?: () => number;
}

/** Everything the renderer needs for one frame. */
export interface FrameSnapshot {
  readonly prevWorld: WorldState;
  readonly currWorld: WorldState;
  readonly alpha: number;
}

/** Throttled snapshot for the React HUD (stable reference between publications). */
export interface HudSnapshot {
  readonly world: WorldState;
  /** Frames per second over the last completed FPS window (0 before the first window ends). */
  readonly fps: number;
  /** Commands dispatched but not yet handed to stepWorld. */
  readonly pendingCommands: number;
}

export interface GameRuntime {
  /** Starts the rAF loop (no-op if running). The first frame has a delta of 0 ms. */
  start(): void;
  /** Stops the rAF loop (no-op if stopped). */
  stop(): void;
  isRunning(): boolean;
  /**
   * Queues a command for the next stepWorld call. Publishes a HUD snapshot.
   * The speed guard (R1) queues its own `setSpeed` downshift the same way.
   */
  dispatch(command: SimCommand): void;
  /** Replaces the world (new map / load): prev = curr = world, alpha 1, queue and clock cleared. Publishes. */
  replaceWorld(world: WorldState): void;
  getFrame(): FrameSnapshot;
  getHud(): HudSnapshot;
  /** For useSyncExternalStore. Returns an unsubscribe function. */
  subscribeHud(listener: () => void): () => void;
  /** Called once per animation frame after the simulation advanced. */
  onFrame(listener: (frame: FrameSnapshot, timeMs: number) => void): () => void;
  /** Called with the events of a frame when there is at least one. */
  onEvents(listener: (events: readonly SimEvent[]) => void): () => void;
  /** Called with the current world when a frame crosses an autosave boundary (calendar.ts). */
  onAutosave(listener: (world: WorldState) => void): () => void;
  /**
   * PR-W3-3A combat hitstop: freezes the simulation clock for `durationMs` (clamped to HostConfig.hitStop.maxMs) from
   * the last frame time. The frozen frame time is dropped (`hitStopFrameDelta`): no step runs, alpha stays, queued
   * commands wait, and the clock owes no backlog afterwards (no catch-up burst, no speed-guard downshift). Overlapping
   * requests keep the later end. No-op while the loop is not running. Never changes a WorldState.
   */
  hitStop(durationMs: number): void;
  /** True while a hitstop freezes the clock (as of the last frame). */
  isHitStopped(): boolean;
}
