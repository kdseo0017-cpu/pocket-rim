/**
 * 개편 R5 combat locker load (PWR-72 / 74). SSOT: docs/spec/power.md §4-4. Contract: CombatLockerPowerApi.
 */

import type { BuildingInstance } from '../map/types';
import type { CombatLockerLoad, PowerConfig } from './types';
import { readPowerSlots } from './slots';

/** PWR-72. Combat load wins over crafting; otherwise peace + crafting uses the craft load; else demand 0. */
export function getCombatLockerLoad(
  tier: number,
  combatPowerMode: boolean,
  crafting: boolean,
  config: PowerConfig,
): CombatLockerLoad {
  if (combatPowerMode) {
    return {
      demand: config.lockerLoad.combat[tier] ?? 0,
      priority: config.loadShed.priority.combatLockerCombat,
    };
  }
  if (crafting) {
    return {
      demand: config.lockerLoad.craft[tier] ?? 0,
      priority: config.loadShed.priority.combatLockerCraft,
    };
  }
  return { demand: 0, priority: config.loadShed.priority.combatLockerCraft };
}

/** PWR-74. The locker received power at the last dispatch = the powered slot. */
export function isCombatLockerPowered(building: BuildingInstance, config: PowerConfig): boolean {
  return readPowerSlots(building, config).powered;
}
