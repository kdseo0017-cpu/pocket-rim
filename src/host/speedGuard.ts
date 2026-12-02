import type { HostConfig } from '../data/hostConfig';
import type { SpeedGuardResult, SpeedGuardState, TimeControls } from './types';

/**
 * Automatic speed downshift under load (GDD Block 6-3, UX-06).
 *
 * A frame whose simulation steps take more than `speedGuard.frameBudgetMs` is over budget. After
 * `speedGuard.overBudgetFrames` such frames in a row the speed drops exactly one gear. There is no
 * automatic speed-up; a frame within budget (or a paused world) restarts the streak.
 */

export function createSpeedGuard(): SpeedGuardState {
  return { overBudgetStreak: 0 };
}

/** Option before `current` in `options` order; null when current is options[0] or not in options. */
export function lowerSpeed(current: number, options: readonly number[]): number | null {
  const index = options.indexOf(current);
  if (index <= 0) return null;
  return options[index - 1] ?? null;
}

export function updateSpeedGuard(
  state: SpeedGuardState,
  simMs: number,
  time: TimeControls,
  options: readonly number[],
  config: HostConfig,
): SpeedGuardResult {
  if (time.paused || simMs <= config.speedGuard.frameBudgetMs) {
    return { state: { overBudgetStreak: 0 }, downshiftTo: null };
  }

  const streak = state.overBudgetStreak + 1;
  if (streak >= config.speedGuard.overBudgetFrames) {
    return { state: { overBudgetStreak: 0 }, downshiftTo: lowerSpeed(time.speed, options) };
  }

  return { state: { overBudgetStreak: streak }, downshiftTo: null };
}
