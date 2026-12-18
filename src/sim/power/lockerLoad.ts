/**
 * 개편 R5 combat locker load (PWR-72 / 74). SSOT: docs/spec/power.md §4-4. Contract: CombatLockerPowerApi.
 *
 * TODO(R5 stage 2): 1B compile stubs. Replace the bodies (and wire PWR-70~73 into dispatchPower — balance.ts).
 */

import type { BuildingInstance } from '../map/types';
import type { CombatLockerLoad, PowerConfig } from './types';

/** PWR-72. TODO(R5 stage 2): stub — no demand. */
export function getCombatLockerLoad(
  _tier: number,
  _combatPowerMode: boolean,
  _crafting: boolean,
  config: PowerConfig,
): CombatLockerLoad {
  return { demand: 0, priority: config.loadShed.priority.combatLockerCraft };
}

/** PWR-74. TODO(R5 stage 2): stub — never powered. */
export function isCombatLockerPowered(_building: BuildingInstance, _config: PowerConfig): boolean {
  return false;
}
