import type { HostConfig } from '../data/hostConfig';
import type { ClockAdvance, ClockState } from './types';

/**
 * Fixed-timestep clock (ARCH-04): real frame time -> whole simulation steps plus the fraction
 * left over as the render interpolation factor.
 *
 * Speed only scales how many steps are due per real second; the tick size never changes.
 */

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function createClock(): ClockState {
  return { accumulatorTicks: 0 };
}

export function advanceClock(
  clock: ClockState,
  frameDeltaMs: number,
  speed: number,
  paused: boolean,
  config: HostConfig,
): ClockAdvance {
  if (paused) {
    return { clock: { accumulatorTicks: 0 }, steps: 0, alpha: 1 };
  }

  const dt = clamp(frameDeltaMs, 0, config.maxFrameDeltaMs);
  const deltaTicks = (dt * config.ticksPerSecond1x * speed) / 1000;
  const accumulated = clock.accumulatorTicks + deltaTicks;
  const steps = Math.floor(accumulated);
  const rest = accumulated - steps;

  return { clock: { accumulatorTicks: rest }, steps, alpha: clamp(rest, 0, 1) };
}

/**
 * PR-W3-3A host hitstop: the part of the real frame interval (prevTimeMs, timeMs] that lies after the hitstop end.
 * While a hitstop runs this is 0 — the frame time is DROPPED, not accumulated — so the clock owes no backlog of
 * ticks when the hitstop ends (no catch-up burst) and the frozen frames measure ~0 ms of simulation (the speed guard
 * never sees an over-budget streak caused by the hitstop). `hitStopUntilMs` null = no hitstop.
 */
export function hitStopFrameDelta(prevTimeMs: number, timeMs: number, hitStopUntilMs: number | null): number {
  if (hitStopUntilMs === null) return timeMs - prevTimeMs;
  return Math.max(0, timeMs - Math.max(prevTimeMs, hitStopUntilMs));
}
