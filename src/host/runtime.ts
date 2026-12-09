import { autosaveDue } from './calendar';
import { hitStopFrameDelta } from './clock';
import { createHostState, advanceHost } from './host';
import { createSpeedGuard, updateSpeedGuard } from './speedGuard';
import type {
  FrameSnapshot,
  GameRuntime,
  HudSnapshot,
  RuntimeOptions,
  SpeedGuardState,
  StepFn,
} from './types';
import type { SimCommand, SimEvent, WorldState } from '../sim/world/types';
import { stepWorld } from '../sim/world';

/**
 * Browser host loop (ARCH-04/12/16): a rAF-driven fixed-timestep loop around the pure host state.
 * The scheduler is injected; this is the only host module that talks to requestAnimationFrame.
 */

export function createGameRuntime(options: RuntimeOptions): GameRuntime {
  const { simConfig, hostConfig, scheduler } = options;
  const step: StepFn = options.step ?? stepWorld;
  const now: () => number = options.now ?? (() => performance.now());

  let host = createHostState(options.world);
  let queue: SimCommand[] = [];
  let running = false;
  let handle = 0;
  let lastFrameTimeMs: number | null = null;
  let guardState: SpeedGuardState = createSpeedGuard();
  /** PR-W3-3A hitstop end (rAF time, ms); null = none. */
  let hitStopUntilMs: number | null = null;

  let hud: HudSnapshot = { world: options.world, fps: 0, pendingCommands: 0 };
  let fps = 0;
  let fpsWindowStart: number | null = null;
  let fpsCount = 0;
  let lastPublishMs: number | null = null;

  const hudListeners = new Set<() => void>();
  const frameListeners = new Set<(frame: FrameSnapshot, timeMs: number) => void>();
  const eventListeners = new Set<(events: readonly SimEvent[]) => void>();
  const autosaveListeners = new Set<(world: WorldState) => void>();

  function publishHud(): void {
    hud = { world: host.currWorld, fps, pendingCommands: queue.length };
    for (const listener of hudListeners) listener();
  }

  function frame(timeMs: number): void {
    if (!running) return;

    const delta = lastFrameTimeMs === null ? 0 : hitStopFrameDelta(lastFrameTimeMs, timeMs, hitStopUntilMs);
    lastFrameTimeMs = timeMs;
    if (hitStopUntilMs !== null && timeMs >= hitStopUntilMs) hitStopUntilMs = null;

    const prevTick = host.currWorld.tick;
    const before = host.currWorld;
    const t0 = now();
    const result = advanceHost(host, delta, queue, simConfig, hostConfig, step);
    const simMs = now() - t0;
    let consumedCommands = 0;
    if (result.consumedCommands > 0) {
      queue = queue.slice(result.consumedCommands);
      consumedCommands = result.consumedCommands;
    }
    host = result.host;

    const guard = updateSpeedGuard(
      guardState,
      simMs,
      { paused: before.paused, speed: before.speed },
      simConfig.world.speedOptions,
      hostConfig,
    );
    guardState = guard.state;
    if (guard.downshiftTo !== null) {
      queue.push({ type: 'setSpeed', speed: guard.downshiftTo });
      publishHud();
    }

    if (result.events.length > 0) {
      for (const listener of eventListeners) listener(result.events);
    }

    if (autosaveDue(prevTick, host.currWorld.tick, hostConfig)) {
      for (const listener of autosaveListeners) listener(host.currWorld);
    }

    if (fpsWindowStart === null) {
      fpsWindowStart = timeMs;
      fpsCount = 0;
    } else {
      fpsCount += 1;
      if (timeMs - fpsWindowStart >= hostConfig.fpsWindowMs) {
        fps = (fpsCount * 1000) / (timeMs - fpsWindowStart);
        fpsWindowStart = timeMs;
        fpsCount = 0;
      }
    }

    if (lastPublishMs === null) {
      lastPublishMs = timeMs;
    }

    const differs =
      hud.world !== host.currWorld || hud.fps !== fps || hud.pendingCommands !== queue.length;
    if (consumedCommands > 0 || (timeMs - lastPublishMs >= hostConfig.hudRefreshMs && differs)) {
      publishHud();
      lastPublishMs = timeMs;
    }

    const snapshot = getFrame();
    for (const listener of frameListeners) listener(snapshot, timeMs);

    if (running) handle = scheduler.request(frame);
  }

  function getFrame(): FrameSnapshot {
    return { prevWorld: host.prevWorld, currWorld: host.currWorld, alpha: host.alpha };
  }

  function addListener<T>(set: Set<T>, listener: T): () => void {
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  }

  return {
    start(): void {
      if (!running) {
        running = true;
        handle = scheduler.request(frame);
      }
    },
    stop(): void {
      if (running) {
        scheduler.cancel(handle);
        running = false;
        lastFrameTimeMs = null;
        hitStopUntilMs = null;
      }
    },
    isRunning(): boolean {
      return running;
    },
    dispatch(command: SimCommand): void {
      queue.push(command);
      publishHud();
    },
    replaceWorld(world: WorldState): void {
      host = createHostState(world);
      queue = [];
      guardState = createSpeedGuard();
      hitStopUntilMs = null;
      publishHud();
    },
    getFrame,
    getHud(): HudSnapshot {
      return hud;
    },
    subscribeHud(listener: () => void): () => void {
      return addListener(hudListeners, listener);
    },
    onFrame(listener: (frame: FrameSnapshot, timeMs: number) => void): () => void {
      return addListener(frameListeners, listener);
    },
    onEvents(listener: (events: readonly SimEvent[]) => void): () => void {
      return addListener(eventListeners, listener);
    },
    onAutosave(listener: (world: WorldState) => void): () => void {
      return addListener(autosaveListeners, listener);
    },
    hitStop(durationMs: number): void {
      if (!running || lastFrameTimeMs === null || !(durationMs > 0)) return;
      const until = lastFrameTimeMs + Math.min(durationMs, hostConfig.hitStop.maxMs);
      hitStopUntilMs = hitStopUntilMs === null ? until : Math.max(hitStopUntilMs, until);
    },
    isHitStopped(): boolean {
      return hitStopUntilMs !== null;
    },
  };
}
