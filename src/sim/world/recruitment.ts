/**
 * 개편 R7 WLD-250~256 recruitment pure helper (docs/spec/world.md §12-3).
 * 1B COMPILE STUB — R7 2단계 implements it (RED tests: src/sim/world/recruitment.test.ts).
 */
import type { Act1PureApi, RecruitmentConfig } from './types';

export const trackCJoinDays: Act1PureApi['trackCJoinDays'] = (_colonists: number, _f: number, _config: RecruitmentConfig): number => 0;
