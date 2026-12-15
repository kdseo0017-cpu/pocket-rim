/**
 * WLD-17 staggered hourly buckets (headless, pure).
 *
 * Each hourly domain runs once per game hour at its own offset inside the tick hour, so the hourly work is spread
 * over the 375 ticks instead of landing on one tick. W2-1~5 call this from their own stage.
 */

import type { HourlyBucketId, HourlyConfig, RealtimeBucketId, RealtimeConfig } from './types';

/** WLD-17. True iff `tick` is this bucket's slot inside the hour. */
export function isHourlyDue(tick: number, bucket: HourlyBucketId, config: HourlyConfig): boolean {
  return tick % config.ticksPerGameHour === config.hourlyOffsets[bucket];
}

/**
 * Overhaul R0 WLD-165. True iff `tick` is this realtime bucket's slot inside its 25-tick step. Interface only in R0:
 * no domain calls it yet.
 */
export function isRealtimeDue(tick: number, bucket: RealtimeBucketId, config: RealtimeConfig): boolean {
  void tick;
  void bucket;
  void config;
  return false; // STUB (overhaul R0 1B) — body in stage 2
}
