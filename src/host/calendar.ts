import type { HostConfig } from '../data/hostConfig';
import type { GameTime } from './types';

/** Ticks in one full game day. */
export function ticksPerGameDay(config: HostConfig): number {
  return config.hoursPerGameDay * config.ticksPerGameHour;
}

/** 1-based game day plus hour (0..hoursPerGameDay - 1) and minute (0..59) for a tick. */
export function getGameTime(tick: number, config: HostConfig): GameTime {
  const dayLength = ticksPerGameDay(config);
  const ticksIntoDay = tick % dayLength;
  return {
    day: Math.floor(tick / dayLength) + 1,
    hour: Math.floor(ticksIntoDay / config.ticksPerGameHour),
    minute: Math.floor(((ticksIntoDay % config.ticksPerGameHour) * 60) / config.ticksPerGameHour),
  };
}

/** True when the tick interval crossed an autosave period boundary (one save per period crossing). */
export function autosaveDue(prevTick: number, currTick: number, config: HostConfig): boolean {
  const period = ticksPerGameDay(config) * config.saves.autosaveEveryGameDays;
  return Math.floor(currTick / period) > Math.floor(prevTick / period);
}
