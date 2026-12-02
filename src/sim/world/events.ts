/**
 * WLD-18 / WLD-19 event log (headless, pure).
 *
 * Producers emit `SimEventDraft`s; stage 6 numbers them from `world.nextEventSeq` and appends them here.
 * Both retention limits apply (age AND count). The input log is never mutated.
 */

import type { SimEvent, WorldConfig } from './types';

/** WLD-19. Append + prune for the stage-6 tick; returns the same array when nothing is added or removed. */
export function appendEventLog(
  log: readonly SimEvent[],
  events: readonly SimEvent[],
  tick: number,
  config: WorldConfig,
): readonly SimEvent[] {
  const maxAge = config.eventLog.maxAgeHours * config.ticksPerGameHour;
  const combined = events.length > 0 ? [...log, ...events] : log;
  const aged = combined.filter((event) => tick - event.tick < maxAge);
  const kept =
    aged.length > config.eventLog.maxEntries ? aged.slice(aged.length - config.eventLog.maxEntries) : aged;

  if (events.length === 0 && kept.length === combined.length) return log;
  return kept;
}
