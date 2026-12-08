/**
 * PR-W3-2A combat world settings (docs/spec/world.md WLD-130~139). [F] director-fixed, [T] Claude 1B candidates
 * (OQ-334 — confirmed by the 2nd-layer / 1st-layer measurements).
 */
import type { CombatWorldConfig } from '../sim/world/types';

export const COMBAT_WORLD_CONFIG: CombatWorldConfig = {
  // [F] every colonist starts with a pistol and workwear (CMB-24 / CMB-21 tier-0 gear).
  colonistLoadout: { weapon: 'pistol', armor: ['workwear'] },
  // [T] WLD-131 loot: steel 3 per raider, the commander adds parts 1 (QoL #2 — haulable at once).
  loot: {
    vagrantRaider: { steel: 3 },
    raiderAssault: { steel: 3 },
    raiderShooter: { steel: 3 },
    raiderSupport: { steel: 3 },
    raiderCommander: { steel: 3, parts: 1 },
  },
  // [T 20] ticks (2 real seconds at 1x) at a locker — 8 colonists on a 2x4 locker change in 1~2 turns (ORD-36).
  gearSwapTicks: 20,
  // [T 30] ticks of an emergency tend (WLD-137).
  tendWorkTicks: 30,
  // [T 1] personal smoke slots (CMB-53, OQ-325 kit item).
  smokeSlotCapacity: 1,
  // MAP-58 the alarm radar (STY-21 radar warning source).
  alarmRadarKinds: ['alarmRadar'],
  // WLD-134: wearable gear and its unlock node (research.md RES-05 upcoming keys: t2LightArms = carbine / hunting
  // rifle, t2BasicArmor = light body armour / helmet). smg (enemy-only) and emergencyStrike (CMB-24 fallback) are
  // not wearable.
  outfitResearch: {
    weapons: { pistol: null, carbine: 't2LightArms', huntingRifle: 't2LightArms' },
    armor: { workwear: null, lightArmor: 't2BasicArmor', lightHelmet: 't2BasicArmor' },
  },
};
