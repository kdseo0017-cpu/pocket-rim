import { describe, expect, it } from 'vitest';
import { HOST_CONFIG } from '../data/hostConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { createWorld } from '../sim/world';
import type { SimCommand, SimEvent, StepResult, WorldState } from '../sim/world/types';
import { getGameTime, ticksPerGameDay } from './calendar';
import { createGameRuntime } from './runtime';
import type { FrameScheduler, StepFn } from './types';

/** Fake requestAnimationFrame: frames run only when the test calls `frame(t)`. */
class FakeScheduler implements FrameScheduler {
  private next = 1;
  private readonly pending = new Map<number, (t: number) => void>();

  request(callback: (timeMs: number) => void): number {
    const handle = this.next++;
    this.pending.set(handle, callback);
    return handle;
  }

  cancel(handle: number): void {
    this.pending.delete(handle);
  }

  get size(): number {
    return this.pending.size;
  }

  frame(timeMs: number): void {
    const callbacks = [...this.pending.values()];
    this.pending.clear();
    for (const cb of callbacks) cb(timeMs);
  }
}

const W0 = createWorld(5, SIM_CONFIG);
const ADD: SimCommand = { type: 'debugAddResource', resource: 'parts', amount: 2 };

function countingStep(calls: Array<readonly SimCommand[]>, tickIncrement = 1): StepFn {
  return (world: WorldState, commands: readonly SimCommand[]): StepResult => {
    calls.push(commands);
    const events: SimEvent[] =
      commands.length > 0
        ? [{ id: world.nextEventSeq, tick: world.tick, kind: 'commandRejected', causeKey: 'system', payload: { command: 'setSpeed', reason: 'invalidSpeed' } }]
        : [];
    return { world: { ...world, tick: world.tick + tickIncrement }, events };
  };
}

function setup(world: WorldState = W0, tickIncrement = 1) {
  const scheduler = new FakeScheduler();
  const calls: Array<readonly SimCommand[]> = [];
  const runtime = createGameRuntime({
    world,
    simConfig: SIM_CONFIG,
    hostConfig: HOST_CONFIG,
    scheduler,
    step: countingStep(calls, tickIncrement),
  });
  return { scheduler, calls, runtime };
}

describe('ARCH-04/12 game runtime (rAF loop)', () => {
  it('start schedules frames; the first frame has delta 0; stop cancels', () => {
    const { scheduler, calls, runtime } = setup();
    expect(runtime.isRunning()).toBe(false);
    runtime.start();
    runtime.start(); // idempotent
    expect(runtime.isRunning()).toBe(true);
    expect(scheduler.size).toBe(1);
    scheduler.frame(1000);
    expect(calls).toHaveLength(0);
    scheduler.frame(1100); // 100 ms at 1x = 1 step
    expect(calls).toHaveLength(1);
    runtime.stop();
    expect(runtime.isRunning()).toBe(false);
    expect(scheduler.size).toBe(0);
    scheduler.frame(5000);
    expect(calls).toHaveLength(1);
  });

  it('dispatch queues commands for the next stepWorld call (ARCH-12)', () => {
    const { scheduler, calls, runtime } = setup();
    runtime.start();
    scheduler.frame(0);
    runtime.dispatch(ADD);
    expect(runtime.getHud().pendingCommands).toBe(1);
    scheduler.frame(50); // no step due yet
    expect(calls).toHaveLength(0);
    scheduler.frame(100);
    expect(calls).toEqual([[ADD]]);
    expect(runtime.getHud().pendingCommands).toBe(0);
  });

  it('getFrame exposes prev/curr/alpha; onFrame fires every frame', () => {
    const { scheduler, runtime } = setup();
    const seen: number[] = [];
    runtime.onFrame((frame, t) => seen.push(t + frame.alpha));
    runtime.start();
    scheduler.frame(0);
    scheduler.frame(150);
    const frame = runtime.getFrame();
    expect(frame.currWorld.tick).toBe(W0.tick + 1);
    expect(frame.prevWorld.tick).toBe(W0.tick);
    expect(frame.alpha).toBeCloseTo(0.5, 9);
    expect(seen).toHaveLength(2);
  });

  it('onEvents receives the events of a frame; unsubscribe stops delivery', () => {
    const { scheduler, runtime } = setup();
    const got: SimEvent[][] = [];
    const off = runtime.onEvents((events) => got.push([...events]));
    runtime.start();
    scheduler.frame(0);
    runtime.dispatch(ADD);
    scheduler.frame(100);
    expect(got).toHaveLength(1);
    off();
    runtime.dispatch(ADD);
    scheduler.frame(200);
    expect(got).toHaveLength(1);
  });

  it('replaceWorld resets prev = curr = world, clears the queue and publishes the HUD', () => {
    const { scheduler, calls, runtime } = setup();
    let notified = 0;
    runtime.subscribeHud(() => notified++);
    runtime.start();
    scheduler.frame(0);
    runtime.dispatch(ADD);
    const other = createWorld(6, SIM_CONFIG);
    const before = notified;
    runtime.replaceWorld(other);
    expect(notified).toBeGreaterThan(before);
    expect(runtime.getFrame()).toEqual({ prevWorld: other, currWorld: other, alpha: 1 });
    expect(runtime.getHud().world).toBe(other);
    expect(runtime.getHud().pendingCommands).toBe(0);
    scheduler.frame(100);
    expect(calls).toEqual([[]]);
  });

  it('getHud is a stable reference until the next publication (useSyncExternalStore)', () => {
    const { scheduler, runtime } = setup();
    runtime.start();
    scheduler.frame(0);
    const a = runtime.getHud();
    expect(runtime.getHud()).toBe(a);
    scheduler.frame(10); // no step, no publication
    expect(runtime.getHud()).toBe(a);
    // Steps happen, and after hudRefreshMs the HUD is republished with the new world.
    let t = 10;
    while (t < HOST_CONFIG.hudRefreshMs * 2) {
      t += 20;
      scheduler.frame(t);
    }
    const b = runtime.getHud();
    expect(b).not.toBe(a);
    expect(b.world.tick).toBeGreaterThan(a.world.tick);
  });

  it('measures FPS over fpsWindowMs windows', () => {
    const { scheduler, runtime } = setup();
    runtime.start();
    let t = 0;
    scheduler.frame(t);
    while (t < HOST_CONFIG.fpsWindowMs * 3) {
      t += 20;
      scheduler.frame(t);
    }
    expect(runtime.getHud().fps).toBeCloseTo(50, 0);
  });

  it('onAutosave fires once when a frame crosses a game-day boundary', () => {
    // First autosave boundary: midnight ending calendar day `autosaveEveryGameDays` (day 1 starts at startHour, WLD-16).
    const day =
      ticksPerGameDay(HOST_CONFIG) * HOST_CONFIG.saves.autosaveEveryGameDays - HOST_CONFIG.startHour * HOST_CONFIG.ticksPerGameHour;
    expect(getGameTime(day - 1, HOST_CONFIG).day).toBe(HOST_CONFIG.saves.autosaveEveryGameDays);
    expect(getGameTime(day, HOST_CONFIG).day).toBe(HOST_CONFIG.saves.autosaveEveryGameDays + 1);
    const { scheduler, runtime } = setup({ ...W0, tick: day - 1 });
    const saved: number[] = [];
    runtime.onAutosave((world) => saved.push(world.tick));
    runtime.start();
    scheduler.frame(0);
    scheduler.frame(100); // tick day-1 -> day
    scheduler.frame(200);
    expect(saved).toEqual([day]);
  });
});

describe('PR-W3-3A host hitstop (dt dropped: no catch-up burst, no speed-guard downshift)', () => {
  /** A step that costs `costMs` of the injected monotonic clock (the speed guard measures it). */
  function timedSetup(world: WorldState, costMs: number) {
    const scheduler = new FakeScheduler();
    const calls: Array<readonly SimCommand[]> = [];
    let clockMs = 0;
    const inner = countingStep(calls);
    const runtime = createGameRuntime({
      world,
      simConfig: SIM_CONFIG,
      hostConfig: HOST_CONFIG,
      scheduler,
      now: () => clockMs,
      step: (w, commands, config) => {
        clockMs += costMs;
        return inner(w, commands, config);
      },
    });
    return { scheduler, calls, runtime };
  }

  it('frames inside the hitstop run no step, keep alpha and keep the queued commands', () => {
    const { scheduler, calls, runtime } = setup();
    runtime.start();
    scheduler.frame(1000);
    scheduler.frame(1150); // 1 step, alpha 0.5
    expect(calls).toHaveLength(1);
    const alpha = runtime.getFrame().alpha;
    runtime.hitStop(100); // frozen until 1250
    expect(runtime.isHitStopped()).toBe(true);
    runtime.dispatch(ADD);
    scheduler.frame(1200);
    scheduler.frame(1250);
    expect(calls).toHaveLength(1);
    expect(runtime.getFrame().alpha).toBe(alpha);
    expect(runtime.getHud().pendingCommands).toBe(1);
    expect(runtime.isHitStopped()).toBe(false);
    scheduler.frame(1300); // 50 ms after release: 0.5 + 0.5 = one step, with the queued command
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual([ADD]);
    expect(runtime.getHud().pendingCommands).toBe(0);
  });

  it('the release frame runs only the steps owed after the hitstop end (the frozen time is not made up)', () => {
    const { scheduler, calls, runtime } = setup({ ...W0, speed: 12 });
    runtime.start();
    scheduler.frame(0);
    scheduler.frame(25); // 25 ms × 12x = 3 steps
    expect(calls).toHaveLength(3);
    runtime.hitStop(100);
    scheduler.frame(125); // entirely frozen
    expect(calls).toHaveLength(3);
    scheduler.frame(150); // 25 ms after release -> 3 steps, not 15
    expect(calls).toHaveLength(6);
  });

  it('a request is clamped to hostConfig.hitStop.maxMs; overlapping requests keep the later end', () => {
    const { scheduler, calls, runtime } = setup();
    runtime.start();
    scheduler.frame(0);
    runtime.hitStop(HOST_CONFIG.hitStop.maxMs * 10);
    runtime.hitStop(10);
    scheduler.frame(HOST_CONFIG.hitStop.maxMs);
    expect(calls).toHaveLength(0);
    expect(runtime.isHitStopped()).toBe(false);
    scheduler.frame(HOST_CONFIG.hitStop.maxMs + 100); // 100 ms after release at 1x = 1 step
    expect(calls).toHaveLength(1);
  });

  it('is a no-op while the loop is stopped; stop / replaceWorld clear it', () => {
    const { scheduler, calls, runtime } = setup();
    runtime.hitStop(100);
    expect(runtime.isHitStopped()).toBe(false);
    runtime.start();
    scheduler.frame(0);
    runtime.hitStop(100);
    runtime.replaceWorld(W0);
    expect(runtime.isHitStopped()).toBe(false);
    scheduler.frame(100);
    expect(calls).toHaveLength(1);
    runtime.hitStop(100);
    runtime.stop();
    expect(runtime.isHitStopped()).toBe(false);
  });

  it('repeated hitstops at 12x never trigger a speed-guard downshift (no over-budget burst frames)', () => {
    // 16 ms frames at 12x owe ~1.9 steps; 3 ms per step stays under the 8 ms budget unless a burst happens.
    const costMs = 3;
    expect(costMs * 2).toBeLessThanOrEqual(HOST_CONFIG.speedGuard.frameBudgetMs);
    const { scheduler, calls, runtime } = timedSetup({ ...W0, speed: 12 }, costMs);
    runtime.start();
    let t = 0;
    scheduler.frame(t);
    let maxStepsPerFrame = 0;
    for (let i = 0; i < 120; i++) {
      if (i % 10 === 0) runtime.hitStop(HOST_CONFIG.hitStop.maxMs);
      const before = calls.length;
      t += 16;
      scheduler.frame(t);
      maxStepsPerFrame = Math.max(maxStepsPerFrame, calls.length - before);
    }
    expect(maxStepsPerFrame).toBeLessThanOrEqual(2);
    expect(calls.flat().some((c) => c.type === 'setSpeed')).toBe(false);
    expect(runtime.getHud().pendingCommands).toBe(0);
  });
});
