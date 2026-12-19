/**
 * 개편 R7 1st-act roaming caravan + emergency pod (docs/spec/world.md §12-4, WLD-260~266 — SSOT Q11-2, drive master
 * GDD v2.0 §4-3-4). [F] = SSOT / GDD-fixed, [T] = Claude R7 1B candidates.
 *
 * Price table: base credit values per unit [T] (materials ≈ STY-30 asset weights × 2, food / kits by their inputs).
 * Arbitrage brake [F]: sell 55 % · ±15 % · special buy −25 % · high sell +30 % → lowest buy 0.75 > highest sell 0.715.
 */
import type { CaravanConfig } from '../sim/world/types';

export const CARAVAN_CONFIG: CaravanConfig = {
  // [T] credits of a new colony (a first small purchase is possible before selling).
  startCredits: 60,
  // [F] SSOT "6~7일차 시작".
  firstVisit: { fromDay: 6, toDay: 7 },
  // [F] "12h 배너".
  dockHours: 12,
  // [T 5.5] "MTB 5~6일" · [F] "최소 3.5일 / 최대 8일 천장".
  mtbDays: 5.5,
  minDays: 3.5,
  maxDays: 8,
  // [T] base values (object order = the price draw order, WLD-262). Every base is >= 2: with integer prices a base of 1
  // gives buy = sell = 1 and breaks the arbitrage brake (worker report, R7 2단계).
  basePrice: {
    wood: 2,
    stone: 2,
    steel: 4,
    parts: 20,
    textile: 3,
    preservedMeal: 6,
    simpleMeal: 4,
    rice: 2,
    emergencySmoke: 15,
    firstAidKit: 18,
  },
  // [F] textile every visit (SSOT Q11-1 "직물 100% 고정 취급") + [T] steel · parts · preserved meal · smoke · kits (GDD
  // §4-3-4 "강철·부품·보존식·…·구급킷"). Wood / stone / rice / simple meal are buy-back only (stock 0 → not listed).
  stock: {
    textile: 30,
    steel: 30,
    parts: 6,
    preservedMeal: 10,
    emergencySmoke: 3,
    firstAidKit: 2,
  },
  sellRatio: 0.55,
  priceVariation: 0.15,
  specialBuyRatio: 0.75,
  highSellRatio: 1.3,
  // [T] SSOT Q11-2 "고정 배달료 + 1.4~1.5배 할증" — buy-only essentials.
  pod: {
    items: ['textile', 'steel', 'parts', 'preservedMeal', 'emergencySmoke', 'firstAidKit'],
    markup: 1.45,
    fee: 25,
  },
};
