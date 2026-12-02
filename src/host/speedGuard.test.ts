import { describe, expect, it } from 'vitest';
import { HOST_CONFIG } from '../data/hostConfig';
import { SIM_CONFIG, WORLD_CONFIG } from '../data/worldConfig';
import { createWorld, stepWorld } from '../sim/world';
import type { SimCommand, StepResult, WorldState } from '../sim/world/types';
import { createGameRuntime } from './runtime';
import { createSpeedGuard, lowerSpeed, updateSpeedGuard } from './speedGuard';
import type { FrameScheduler } from './types';

const G = HOST_CONFIG.speedGuard;
const OPTS = WORLD_CONFIG.speedOptions;
const TOP = OPTS[OPTS.length - 1] as number;
const LOW = OPTS[0] as number;

describe('host config spec: speed guard', () => {
  it('[F] 8 ms per frame (GDD Block 6-3) · [T] 3 consecutive frames · dev tools on', () => {
    expect(G.frameBudgetMs).toBe(8);
    expect(G.overBudgetFrames).toBe(3);
    expect(HOST_CONFIG.debug.devTools).toBe(true);
  });
});

describe('S speed guard (pure)', () => {
  it('lowerSpeed: the previous option, null at the lowest option or for an unknown speed', () => {
    expect(OPTS).toEqual([1, 3, 6, 12]);
    expect(lowerSpeed(12, OPTS)).toBe(6);
    expect(lowerSpeed(6, OPTS)).toBe(3);
    expect(lowerSpeed(3, OPTS)).toBe(1);
    expect(lowerSpeed(1, OPTS)).toBeNull();
    expect(lowerSpeed(10, OPTS)).toBeNull();
  });

  it('S1 frames within the budget (or while paused) reset the streak and never downshift', () => {
    const s = { overBudgetStreak: G.overBudgetFrames - 1 };
    expect(updateSpeedGuard(s, G.frameBudgetMs, { paused: false, speed: TOP }, OPTS, HOST_CONFIG)).toEqual({
      state: { overBudgetStreak: 0 },
      downshiftTo: null,
    });
    expect(updateSpeedGuard(s, G.frameBudgetMs * 10, { paused: true, speed: TOP }, OPTS, HOST_CONFIG)).toEqual({
      state: { overBudgetStreak: 0 },
      downshiftTo: null,
    });
  });

  it('S2 overBudgetFrames consecutive over-budget frames downshift one gear and restart the count', () => {
    let state = createSpeedGuard();
    expect(state).toEqual({ overBudgetStreak: 0 });
    const over = G.frameBudgetMs + 0.5;
    for (let i = 1; i < G.overBudgetFrames; i++) {
      const r = updateSpeedGuard(state, over, { paused: false, speed: TOP }, OPTS, HOST_CONFIG);
      expect(r.downshiftTo).toBeNull();
      expect(r.state.overBudgetStreak).toBe(i);
      state = r.state;
    }
    const hit = updateSpeedGuard(state, over, { paused: false, speed: TOP }, OPTS, HOST_CONFIG);
    expect(hit).toEqual({ state: { overBudgetStreak: 0 }, downshiftTo: lowerSpeed(TOP, OPTS) });
  });

  it('S2 at the lowest gear the streak still restarts but nothing is downshifted', () => {
    const s = { overBudgetStreak: G.overBudgetFrames - 1 };
    expect(updateSpeedGuard(s, G.frameBudgetMs * 3, { paused: false, speed: LOW }, OPTS, HOST_CONFIG)).toEqual({
      state: { overBudgetStreak: 0 },
      downshiftTo: null,
    });
  });

  it('never mutates its input', () => {
    const s = { overBudgetStreak: 1 };
    const frozen = JSON.stringify(s);
    updateSpeedGuard(s, 100, { paused: false, speed: TOP }, OPTS, HOST_CONFIG);
    expect(JSON.stringify(s)).toBe(frozen);
  });
});

/** Fake requestAnimationFrame (frames only run when the test calls `frame(t)`). */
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
  frame(timeMs: number): void {
    const callbacks = [...this.pending.values()];
    this.pending.clear();
    for (const cb of callbacks) cb(timeMs);
  }
}

/**
 * Runtime with a fake clock: every stepWorld call costs `costMs` of fake time (the real stepWorld runs).
 * Each frame is 50 ms apart, so at 12x one frame runs several steps.
 */
function setup(world: WorldState, costMs: number) {
  let fakeNow = 0;
  const commands: SimCommand[][] = [];
  const scheduler = new FakeScheduler();
  const runtime = createGameRuntime({
    world,
    simConfig: SIM_CONFIG,
    hostConfig: HOST_CONFIG,
    scheduler,
    now: () => fakeNow,
    step: (w, c, cfg): StepResult => {
      fakeNow += costMs;
      if (c.length > 0) commands.push([...c]);
      return stepWorld(w, c, cfg);
    },
  });
  runtime.start();
  let t = 0;
  const frames = (n: number): void => {
    for (let i = 0; i < n; i++) {
      scheduler.frame(t);
      t += 50;
    }
  };
  return { runtime, frames, commands };
}

const W0 = createWorld(3, SIM_CONFIG);
const atSpeed = (speed: number, paused = false): WorldState => ({ ...W0, speed, paused });

describe('R1 runtime speed guard', () => {
  it('a 12x world whose steps cost more than the budget per frame drops to 6x after overBudgetFrames frames', () => {
    // One step = exactly the budget, so a frame with >= 2 steps is over budget (50 ms at 12x = 6 steps).
    const { runtime, frames, commands } = setup(atSpeed(TOP), G.frameBudgetMs);
    frames(1); // first frame: delta 0, no steps
    frames(G.overBudgetFrames);
    expect(runtime.getFrame().currWorld.speed).toBe(TOP);
    expect(runtime.getHud().pendingCommands).toBe(1);
    frames(1);
    expect(commands).toEqual([[{ type: 'setSpeed', speed: lowerSpeed(TOP, OPTS) }]]);
    expect(runtime.getFrame().currWorld.speed).toBe(lowerSpeed(TOP, OPTS));
  });

  it('cheap steps never downshift', () => {
    const { runtime, frames, commands } = setup(atSpeed(TOP), 0);
    frames(1 + G.overBudgetFrames * 4);
    expect(commands).toEqual([]);
    expect(runtime.getFrame().currWorld.speed).toBe(TOP);
  });

  it('the lowest gear and a paused world are never downshifted', () => {
    const low = setup(atSpeed(LOW), G.frameBudgetMs * 10);
    low.frames(1 + G.overBudgetFrames * 4);
    expect(low.commands).toEqual([]);
    const paused = setup(atSpeed(TOP, true), G.frameBudgetMs * 10);
    paused.frames(1 + G.overBudgetFrames * 4);
    expect(paused.commands).toEqual([]);
    expect(paused.runtime.getFrame().currWorld.speed).toBe(TOP);
  });
});
