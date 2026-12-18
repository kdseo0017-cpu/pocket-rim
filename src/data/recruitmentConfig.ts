/**
 * 개편 R7 recruitment (docs/spec/world.md §12-3, WLD-250~256 — SSOT Q11-1, OQ-403 R7 반영).
 * [F] = SSOT-fixed, [T] = Claude R7 1B candidates (OQ-403 권장안: uniform model on the storyteller stream).
 */
import type { RecruitmentConfig } from '../sim/world/types';

export const RECRUITMENT_CONFIG: RecruitmentConfig = {
  // [T] SSOT "초반 고정 합류자" (day 3, 09:00) · [F 4] "제작★ Lv4+".
  fixedJoiner: { day: 3, hour: 9, minCraftingLevel: 4 },
  // [F 3] start colonists (WLD-20).
  startColonists: 3,
  // [T] mtb(n) = 4 × n / 3 days (3 → 4 days, 7 → 9.3 days), at least 2 days apart.
  baseMtbDays: 4,
  minDays: 2,
  // [T] 35 % of the track-C joins are downed survivors (rescued by the doctor).
  survivorChance: 0.35,
  // [T] HP ≤ 0 → incapacitated on arrival, no bleeding.
  survivorHp: -10,
  // [F 8] SSOT Q11-1 "8명 상한 도달 시 종료".
  cap: 8,
};
