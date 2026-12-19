/**
 * 개편 R7 WLD-250~256 recruitment pure helper (docs/spec/world.md §12-3).
 */
import type { Act1PureApi, RecruitmentConfig } from './types';

/** WLD-252 track-C days until the next join (no flooring). */
export const trackCJoinDays: Act1PureApi['trackCJoinDays'] = (colonists: number, f: number, config: RecruitmentConfig): number => {
  const mtb = (config.baseMtbDays * colonists) / config.startColonists;
  return config.minDays + f * (2 * mtb - 2 * config.minDays);
};
