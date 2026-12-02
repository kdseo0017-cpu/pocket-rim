/**
 * WLD-17 staggered hourly buckets (headless, pure).
 *
 * Each hourly domain runs once per game hour at its own offset inside the tick hour, so the hourly work is spread
 * over the 375 ticks instead of landing on one tick. W2-1~5 call this from their own stage.
 */

import type { HourlyBucketId, HourlyConfig } from './types';

/** WLD-17. True iff `tick` is this bucket's slot inside the hour. */
export function isHourlyDue(tick: number, bucket: HourlyBucketId, config: HourlyConfig): boolean {
  return tick % config.ticksPerGameHour === config.hourlyOffsets[bucket];
}
