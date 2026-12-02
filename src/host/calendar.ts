import type { HostConfig } from '../data/hostConfig';
import { getGameTime as simGetGameTime, ticksPerGameDay as simTicksPerGameDay } from '../sim/world';
import type { GameTime } from './types';

/** Ticks in one full game day (reuses the WLD-16 simulation calendar). */
export function ticksPerGameDay(config: HostConfig): number {
  return simTicksPerGameDay(config);
}

/** 1-based game day plus hour (0..hoursPerGameDay - 1) and minute (0..59) for a tick. */
export function getGameTime(tick: number, config: HostConfig): GameTime {
  return simGetGameTime(tick, config);
}

/**
 * True when the tick interval crossed an autosave period boundary: the calendar-day bucket
 * `floor((day - 1) / autosaveEveryGameDays)` increased (WLD-16).
 */
export function autosaveDue(prevTick: number, currTick: number, config: HostConfig): boolean {
  const N = config.saves.autosaveEveryGameDays;
  const prev = Math.floor((getGameTime(prevTick, config).day - 1) / N);
  const curr = Math.floor((getGameTime(currTick, config).day - 1) / N);
  return curr > prev;
}
