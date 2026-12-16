/**
 * WLD-16 game calendar (headless, pure).
 *
 * The host calendar (`src/host/calendar.ts`) reuses these functions; the formula lives here only.
 * Tick 0 is day 1 at `startHour:00`, and days roll over at 00:00.
 */

import type { CalendarConfig, GameTime } from './types';

/** WLD-16. Ticks in one full game day: hoursPerGameDay * ticksPerGameHour. */
export function ticksPerGameDay(config: CalendarConfig): number {
  return config.hoursPerGameDay * config.ticksPerGameHour;
}

/** WLD-16. 1-based game day plus hour and minute for a tick (integer >= 0). */
export function getGameTime(tick: number, config: CalendarConfig): GameTime {
  const dayLength = ticksPerGameDay(config);
  const t = tick + config.startHour * config.ticksPerGameHour;
  const ticksIntoDay = t % dayLength;
  return {
    day: Math.floor(t / dayLength) + 1,
    hour: Math.floor(ticksIntoDay / config.ticksPerGameHour),
    minute: Math.floor(((ticksIntoDay % config.ticksPerGameHour) * 60) / config.ticksPerGameHour),
  };
}

/**
 * Overhaul R0 WLD-164 continuous hour of day in [0, 24) (the former TMP-10 formula, now owned by the calendar):
 * `((tick + startHour * tph) mod (hoursPerGameDay * tph)) / tph`, the modulo taken non-negative.
 */
export function hourOfDay(tick: number, config: CalendarConfig): number {
  const tph = config.ticksPerGameHour;
  const dayTicks = ticksPerGameDay(config);
  const raw = (tick + config.startHour * tph) % dayTicks;
  return (((raw % dayTicks) + dayTicks) % dayTicks) / tph;
}
