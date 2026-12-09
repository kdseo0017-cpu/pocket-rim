import { describe, expect, it } from 'vitest';
import { HOST_CONFIG } from '../data/hostConfig';
import type { HostConfig } from '../data/hostConfig';
import { SIM_CONFIG, WORLD_CONFIG } from '../data/worldConfig';
import { createWorld, getGameTime as simGetGameTime, stepWorld, ticksPerGameDay as simTicksPerGameDay } from '../sim/world';
import type { SimCommand, StepResult, WorldState } from '../sim/world/types';
import { autosaveDue, getGameTime, ticksPerGameDay } from './calendar';
import { advanceClock, createClock, hitStopFrameDelta } from './clock';
import { advanceHost, createHostState } from './host';
import type { StepFn } from './types';

const host: HostConfig = HOST_CONFIG;
const TPS = host.ticksPerSecond1x;
/** 25 ms frames are exact in binary floating point at every speed (0.25 tick at 1x). */
const FRAME = 25;

describe('ARCH-04 fixed 10 TPS clock', () => {
  it('host timing comes from the world config', () => {
    expect(host.ticksPerSecond1x).toBe(WORLD_CONFIG.ticksPerRealSecond1x);
    expect(host.ticksPerGameHour).toBe(WORLD_CONFIG.ticksPerGameHour);
  });

  it('starts empty', () => {
    expect(createClock()).toEqual({ accumulatorTicks: 0 });
  });

  it('one tick interval at 1x = exactly one step, alpha 0', () => {
    const r = advanceClock(createClock(), 1000 / TPS, 1, false, host);
    expect(r.steps).toBe(1);
    expect(r.alpha).toBeCloseTo(0, 9);
  });

  it('accumulates partial frames and exposes the remainder as alpha', () => {
    let clock = createClock();
    let total = 0;
    const alphas: number[] = [];
    for (let i = 0; i < 3; i++) {
      const r = advanceClock(clock, FRAME, 1, false, host);
      clock = r.clock;
      total += r.steps;
      alphas.push(r.alpha);
    }
    expect(total).toBe(0);
    expect(alphas[2]).toBeCloseTo((3 * FRAME * TPS) / 1000, 9);
    const r = advanceClock(clock, FRAME, 1, false, host);
    expect(r.steps).toBe(1);
    expect(r.alpha).toBeCloseTo(0, 9);
  });

  it('speeds 1/3/6/12 only change the number of steps per real second (10 / 30 / 60 / 120)', () => {
    for (const speed of WORLD_CONFIG.speedOptions) {
      let clock = createClock();
      let total = 0;
      for (let i = 0; i < 1000 / FRAME; i++) {
        const r = advanceClock(clock, FRAME, speed, false, host);
        clock = r.clock;
        total += r.steps;
        expect(r.alpha).toBeGreaterThanOrEqual(0);
        expect(r.alpha).toBeLessThanOrEqual(1);
      }
      expect(total).toBe(TPS * speed);
    }
  });

  it('clamps frame spikes to maxFrameDeltaMs and ignores negative deltas', () => {
    const r = advanceClock(createClock(), 60_000, 1, false, host);
    const due = (host.maxFrameDeltaMs * TPS) / 1000;
    expect(r.steps).toBe(Math.floor(due));
    expect(r.alpha).toBeCloseTo(due - Math.floor(due), 9);
    const neg = advanceClock({ accumulatorTicks: 0.5 }, -100, 1, false, host);
    expect(neg.steps).toBe(0);
    expect(neg.clock.accumulatorTicks).toBeCloseTo(0.5, 9);
  });

  it('paused: no steps, accumulator reset, alpha 1', () => {
    const r = advanceClock({ accumulatorTicks: 0.75 }, 1000, 10, true, host);
    expect(r).toEqual({ clock: { accumulatorTicks: 0 }, steps: 0, alpha: 1 });
  });
});

// ---------------------------------------------------------------------------
// advanceHost: prev/curr bookkeeping + command hand-off
// ---------------------------------------------------------------------------

const W0 = createWorld(11, SIM_CONFIG);

interface Recorded {
  readonly commands: readonly SimCommand[];
  readonly tickBefore: number;
}

/** A fake stepWorld: tick + 1 unless paused, applies togglePause, records its calls. */
function fakeStep(calls: Recorded[], pauseAfterCall?: number): StepFn {
  return (world: WorldState, commands: readonly SimCommand[]): StepResult => {
    calls.push({ commands, tickBefore: world.tick });
    let paused = world.paused;
    for (const c of commands) if (c.type === 'togglePause') paused = !paused;
    if (pauseAfterCall !== undefined && calls.length === pauseAfterCall) paused = true;
    const next: WorldState = { ...world, paused, tick: paused ? world.tick : world.tick + 1 };
    return {
      world: next,
      events: [{ id: world.nextEventSeq, tick: world.tick, kind: 'commandRejected', causeKey: 'system', payload: { command: 'setSpeed', reason: 'invalidSpeed' } }],
    };
  };
}

const ADD: SimCommand = { type: 'debugAddResource', resource: 'wood', amount: 1 };

describe('ARCH-04/12/16 host: prev/curr worlds, alpha and the command queue', () => {
  it('createHostState: prev = curr = world, empty clock, alpha 1', () => {
    expect(createHostState(W0)).toEqual({ prevWorld: W0, currWorld: W0, clock: { accumulatorTicks: 0 }, alpha: 1 });
  });

  it('the first step of the frame receives every queued command; later steps get none', () => {
    const calls: Recorded[] = [];
    // 3x speed: 100 ms = 3 ticks due (stays under the maxFrameDeltaMs spike clamp).
    const fast: WorldState = { ...W0, speed: 3 };
    const r = advanceHost(createHostState(fast), 100, [ADD], SIM_CONFIG, host, fakeStep(calls));
    expect(r.steps).toBe(3);
    expect(calls.map((c) => c.commands)).toEqual([[ADD], [], []]);
    expect(r.consumedCommands).toBe(1);
    expect(r.host.currWorld.tick).toBe(fast.tick + 3);
    expect(r.host.prevWorld.tick).toBe(fast.tick + 2);
    expect(r.events).toHaveLength(3);
    expect(r.host.alpha).toBeCloseTo(0, 9);
  });

  it('a frame longer than maxFrameDeltaMs is clamped (regression: no catch-up burst)', () => {
    const calls: Recorded[] = [];
    const r = advanceHost(createHostState(W0), 10_000, [], SIM_CONFIG, host, fakeStep(calls));
    expect(r.steps).toBe(Math.floor((host.maxFrameDeltaMs * TPS) / 1000));
  });

  it('no step due: commands stay queued, worlds unchanged, alpha advances', () => {
    const calls: Recorded[] = [];
    const h0 = createHostState(W0);
    const r = advanceHost(h0, 50, [ADD], SIM_CONFIG, host, fakeStep(calls));
    expect(r.steps).toBe(0);
    expect(r.consumedCommands).toBe(0);
    expect(calls).toEqual([]);
    expect(r.host.currWorld).toBe(W0);
    expect(r.host.prevWorld).toBe(W0);
    expect(r.host.alpha).toBeCloseTo((50 * TPS) / 1000, 9);
  });

  it('paused world without commands: nothing runs, prev = curr, alpha 1', () => {
    const paused: WorldState = { ...W0, paused: true };
    const calls: Recorded[] = [];
    const r = advanceHost(createHostState(paused), 500, [], SIM_CONFIG, host, fakeStep(calls));
    expect(calls).toEqual([]);
    expect(r.steps).toBe(0);
    expect(r.host.prevWorld).toBe(paused);
    expect(r.host.currWorld).toBe(paused);
    expect(r.host.alpha).toBe(1);
  });

  it('paused world with commands: exactly one step applies them immediately', () => {
    const paused: WorldState = { ...W0, paused: true };
    const calls: Recorded[] = [];
    const r = advanceHost(createHostState(paused), 0, [ADD], SIM_CONFIG, host, fakeStep(calls));
    expect(calls.map((c) => c.commands)).toEqual([[ADD]]);
    expect(r.consumedCommands).toBe(1);
    expect(r.host.currWorld.tick).toBe(paused.tick);
    expect(r.host.alpha).toBe(1);
  });

  it('a step that pauses the world stops the remaining steps of the frame', () => {
    const calls: Recorded[] = [];
    // 250 ms = 2.5 ticks due -> 2 steps, but the first one pauses the world.
    const r = advanceHost(createHostState(W0), 250, [], SIM_CONFIG, host, fakeStep(calls, 1));
    expect(calls).toHaveLength(1);
    expect(r.host.currWorld.paused).toBe(true);
    expect(r.host.alpha).toBe(1);
  });

  it('with the real stepWorld the result equals calling stepWorld directly (determinism)', () => {
    let h = createHostState(W0);
    let direct = W0;
    const cmds: SimCommand[] = [{ type: 'debugAddResource', resource: 'stone', amount: 3 }];
    h = advanceHost(h, 100, cmds, SIM_CONFIG, host).host;
    direct = stepWorld(direct, cmds, SIM_CONFIG).world;
    for (let i = 0; i < 4; i++) {
      h = advanceHost(h, 100, [], SIM_CONFIG, host).host;
      direct = stepWorld(direct, [], SIM_CONFIG).world;
    }
    expect(h.currWorld).toEqual(direct);
  });

  it('never mutates the host state or the command array', () => {
    const h0 = createHostState(W0);
    const cmds = [ADD];
    const snapshot = JSON.stringify({ clock: h0.clock, alpha: h0.alpha, cmds });
    advanceHost(h0, 300, cmds, SIM_CONFIG, host, fakeStep([]));
    expect(JSON.stringify({ clock: h0.clock, alpha: h0.alpha, cmds })).toBe(snapshot);
    expect(h0.currWorld).toBe(W0);
  });
});

describe('game calendar & autosave boundary (reuses the WLD-16 simulation calendar)', () => {
  const day = ticksPerGameDay(host);
  const tph = host.ticksPerGameHour;
  /** First tick of calendar day 2 (day 1 starts at startHour). */
  const firstMidnight = (host.hoursPerGameDay - host.startHour) * tph;

  it('host calendar values are the world calendar values', () => {
    expect(host.hoursPerGameDay).toBe(WORLD_CONFIG.hoursPerGameDay);
    expect(host.startHour).toBe(WORLD_CONFIG.startHour);
    expect(host.ticksPerGameHour).toBe(WORLD_CONFIG.ticksPerGameHour);
  });

  it('one game day = hoursPerGameDay x ticksPerGameHour', () => {
    expect(day).toBe(host.hoursPerGameDay * tph);
    expect(day).toBe(simTicksPerGameDay(WORLD_CONFIG));
  });

  it('getGameTime is the simulation calendar: day 1 starts at startHour, days roll over at 00:00', () => {
    expect(getGameTime(0, host)).toEqual({ day: 1, hour: host.startHour, minute: 0 });
    expect(getGameTime(firstMidnight, host)).toEqual({ day: 2, hour: 0, minute: 0 });
    for (const tick of [0, 1, Math.floor(tph / 2), tph, firstMidnight - 1, firstMidnight, day * 3 + 1234]) {
      expect(getGameTime(tick, host)).toEqual(simGetGameTime(tick, WORLD_CONFIG));
    }
  });

  it('autosaveDue when a frame crosses a calendar-day boundary that is a multiple of the autosave period', () => {
    const n = host.saves.autosaveEveryGameDays;
    const period = (tick: number): number => Math.floor((simGetGameTime(tick, WORLD_CONFIG).day - 1) / n);
    expect(autosaveDue(0, 1, host)).toBe(false);
    expect(autosaveDue(10, 10, host)).toBe(false);
    const ticks = [0, 1, firstMidnight - 1, firstMidnight, firstMidnight + 1, firstMidnight + day - 1, firstMidnight + day, firstMidnight + day * 5 + 7];
    for (const prev of ticks) {
      for (const curr of ticks) {
        if (curr < prev) continue;
        expect(autosaveDue(prev, curr, host), `${prev} -> ${curr}`).toBe(period(curr) > period(prev));
      }
    }
    if (n === 1) {
      expect(autosaveDue(firstMidnight - 1, firstMidnight, host)).toBe(true);
      expect(autosaveDue(firstMidnight, firstMidnight + 1, host)).toBe(false);
      expect(autosaveDue(firstMidnight - 5, firstMidnight + day + 5, host)).toBe(true);
    }
  });
});

describe('PR-W3-3A hitstop frame delta (the frozen time is dropped, never accumulated)', () => {
  it('no hitstop: the plain frame interval', () => {
    expect(hitStopFrameDelta(1000, 1016, null)).toBe(16);
  });

  it('a frame entirely inside the hitstop contributes 0 ms', () => {
    expect(hitStopFrameDelta(1000, 1016, 1080)).toBe(0);
    expect(hitStopFrameDelta(1064, 1080, 1080)).toBe(0);
  });

  it('the release frame contributes only the time after the hitstop end', () => {
    expect(hitStopFrameDelta(1064, 1096, 1080)).toBe(16);
  });

  it('an already-passed hitstop end changes nothing', () => {
    expect(hitStopFrameDelta(1100, 1116, 1080)).toBe(16);
  });

  it('a 100 ms hitstop over 16 ms frames owes exactly the unfrozen time (no backlog)', () => {
    let clock = createClock();
    let steps = 0;
    let prev = 0;
    for (let t = 25; t <= 500; t += 25) {
      // the hitstop is requested at t = 100 (frames before it never see it)
      const r = advanceClock(clock, hitStopFrameDelta(prev, t, t > 100 ? 200 : null), 1, false, host);
      clock = r.clock;
      steps += r.steps;
      prev = t;
    }
    // 500 ms of frames, 100 ms frozen (100..200) -> 400 ms at 1x
    expect(steps).toBe(Math.floor((400 * TPS) / 1000));
  });
});
