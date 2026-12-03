/**
 * WLD-18 / WLD-19 event log (headless, pure).
 *
 * Producers emit `SimEventDraft`s; stage 6 numbers them from `world.nextEventSeq` and appends them here.
 * Both retention limits apply (age AND count). The input log is never mutated.
 */

import type { SimEvent, WorldConfig } from './types';
import { EVENT_LOG_EXCLUDED_KINDS } from './types';

/** WLD-19. Append the milestone events + prune for the stage-6 tick; returns the same array when nothing changes. */
export function appendEventLog(
  log: readonly SimEvent[],
  events: readonly SimEvent[],
  tick: number,
  config: WorldConfig,
): readonly SimEvent[] {
  const kept = events.filter((event) => !EVENT_LOG_EXCLUDED_KINDS.includes(event.kind));
  const maxAge = config.eventLog.maxAgeHours * config.ticksPerGameHour;
  const combined = kept.length > 0 ? [...log, ...kept] : log;
  const aged = combined.filter((event) => tick - event.tick < maxAge);
  const pruned =
    aged.length > config.eventLog.maxEntries ? aged.slice(aged.length - config.eventLog.maxEntries) : aged;

  if (kept.length === 0 && pruned.length === combined.length) return log;
  return pruned;
}
