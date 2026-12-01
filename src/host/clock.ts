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
