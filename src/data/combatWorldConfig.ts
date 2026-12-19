/**
 * PR-W3-2A combat world settings (docs/spec/world.md WLD-130~139). [F] director-fixed, [T] Claude 1B candidates
 * (OQ-334 — confirmed by the 2nd-layer / 1st-layer measurements).
 */
import type { CombatWorldConfig } from '../sim/world/types';

export const COMBAT_WORLD_CONFIG: CombatWorldConfig = {
  // [F] every colonist starts with a pistol and workwear (CMB-24 / CMB-21 tier-0 gear).
  colonistLoadout: { weapon: 'pistol', armor: ['workwear'] },
  // WLD-131 loot (director 2026-12-09 — textile circulates back through raids, graded by enemy tier; QoL #2 — haulable
  // at once): vagrant steel 2 · textile 1, the three raider lines steel 3 · textile 1, commander steel 4 · textile 2 ·
  // parts 1.
  loot: {
    vagrantRaider: { steel: 2, textile: 1 },
    raiderAssault: { steel: 3, textile: 1 },
    raiderShooter: { steel: 3, textile: 1 },
    raiderSupport: { steel: 3, textile: 1 },
    raiderCommander: { steel: 4, textile: 2, parts: 1 },
    // 개편 R7 CMB-103 [T] the siege ram's scrap (lands in a supply crate — WLD-271).
    siegeRam: { steel: 6, parts: 2 },
  },
  // [F 20] ticks (2 real seconds at 1x) at a locker — 개편 R5 WLD-203 (SSOT Q7-2 "일제히 환복(2초)").
  gearSwapTicks: 20,
  // [F 15] 개편 R5 WLD-205 (SSOT Q7-2 "1.5초 장비 반납", no power needed).
  gearReturnTicks: 15,
  // [T 10] 개편 R5 WLD-202 lever pull (1 real second at 1x — not in the SSOT).
  leverTicks: 10,
  // 개편 R5 WLD-200 / 202 the power panel (lever, T2 prerequisite).
  powerPanelKinds: ['powerPanel'],
  // 개편 R5 WLD-207 [T] SSOT Q7-1 "T2 방어구 선행": light armour / helmet need a tier-2 locker.
  armorLockerTier: { workwear: 1, lightArmor: 2, lightHelmet: 2 },
  // 개편 R5 WLD-206 [T] locker craft hub (SSOT Q9-4 / Q6-2): inputs, outputs and work per unit are this PR's values.
  lockerCraft: {
    maxCount: 99,
    recipes: {
      parts: { input: { steel: 3 }, output: { kind: 'item', item: 'parts', amount: 1 }, workTicks: 300, research: 'componentCrafting' },
      empAmmo: { input: { steel: 2, parts: 1 }, output: { kind: 'ammo', ammo: 'emp', amount: 10 }, workTicks: 300, research: null },
      firstAidKit: {
        input: { textile: 3 },
        output: { kind: 'item', item: 'firstAidKit', amount: 1 },
        workTicks: 300,
        research: 'medicineRefining',
      },
    },
  },
  // [T 30] ticks of an emergency tend (WLD-137).
  tendWorkTicks: 30,
  // [T 1] personal smoke slots (CMB-53, OQ-325 kit item).
  smokeSlotCapacity: 1,
  // MAP-58 the alarm radar (STY-21 radar warning source).
  alarmRadarKinds: ['alarmRadar'],
  // ORD-36 the shared 2x4 combat locker (WLD-134 gear swap at its access tiles).
  lockerKinds: ['combatLocker'],
  // WLD-134: wearable gear and its unlock node (research.md RES-05 upcoming keys: t2LightArms = carbine / hunting
  // rifle, t2BasicArmor = light body armour / helmet). smg (enemy-only) and emergencyStrike (CMB-24 fallback) are
  // not wearable.
  outfitResearch: {
    weapons: { pistol: null, carbine: 't2LightArms', huntingRifle: 't2LightArms' },
    armor: { workwear: null, lightArmor: 't2BasicArmor', lightHelmet: 't2BasicArmor' },
  },
  // [F] WLD-135 / CMB-27 (PR-W3-3B): an empty EMP stock falls back to / reverts the shared ammo to standard rounds.
  fallbackAmmo: 'standard',
};
