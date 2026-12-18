/**
 * 개편 R5 combat locker hub · power lever read-only queries (world.md §4-22 WLD-200~213). Contract: LockerWorldApi
 * (./types/api.ts). Pure: no state / rng change.
 */

import { getHubTier } from '../map';
import type { BuildingId, BuildingInstance } from '../map/types';
import { isCombatLockerPowered } from '../power';
import { isFirstRaidLockerWarning } from '../storyteller';
import { getGameTime } from './calendar';
import { LOCKER_RECIPE_IDS } from './types/config';
import type { ColonistId, CombatPowerSwitchUi, LockerCraftSlot, SimConfig, WorldState } from './types';

function readCraftSlot(building: BuildingInstance, slot: 0 | 1): LockerCraftSlot {
  const recipeRaw = building.state[`craft${slot}Recipe`];
  const recipe = typeof recipeRaw === 'string' && (LOCKER_RECIPE_IDS as readonly string[]).includes(recipeRaw)
    ? (recipeRaw as LockerCraftSlot['recipe'])
    : null;
  const countRaw = building.state[`craft${slot}Count`];
  const count = typeof countRaw === 'number' && Number.isInteger(countRaw) && countRaw >= 0 ? countRaw : 0;
  const workDoneRaw = building.state[`craft${slot}WorkDone`];
  const workDone = typeof workDoneRaw === 'number' && Number.isFinite(workDoneRaw) && workDoneRaw >= 0 ? workDoneRaw : 0;
  return { recipe, count, workDone };
}

export function hasCompletedCombatLocker(world: WorldState, config: SimConfig): boolean {
  return Object.values(world.map.buildingsById).some((b) => config.combatWorld.lockerKinds.includes(b.kind));
}

export function hasCompletedPowerPanel(world: WorldState, config: SimConfig): boolean {
  return Object.values(world.map.buildingsById).some((b) => config.combatWorld.powerPanelKinds.includes(b.kind));
}

export function getHighestLockerTier(world: WorldState, config: SimConfig): number {
  let highest = 0;
  for (const b of Object.values(world.map.buildingsById)) {
    if (!config.combatWorld.lockerKinds.includes(b.kind)) continue;
    const tier = getHubTier(b);
    if (tier > highest) highest = tier;
  }
  return highest;
}

export function readLockerCraftSlots(building: BuildingInstance): readonly [LockerCraftSlot, LockerCraftSlot] {
  return [readCraftSlot(building, 0), readCraftSlot(building, 1)];
}

export function canSwapAtLocker(world: WorldState, config: SimConfig, lockerId: BuildingId): boolean {
  const building = world.map.buildingsById[lockerId];
  if (building === undefined || !config.combatWorld.lockerKinds.includes(building.kind)) return false;
  if (world.combat.powerLever?.target === true) return false;
  if (getHubTier(building) <= 1) return true;
  return world.combat.combatPowerMode && isCombatLockerPowered(building, config.power);
}

export function isGearReleaseImmediate(world: WorldState, _config: SimConfig, colonistId: ColonistId): boolean {
  if ((world.lifeById[colonistId] ?? 'active') === 'incapacitated') return true;
  if (world.activityPolicyById[colonistId] === 'convalesce') return true;
  const health = world.healthById[colonistId];
  if (health === undefined) return false;
  return health.bleedRatePerHour > 0 || health.severeInjury !== null;
}

export function isLockerCraftPaused(world: WorldState): boolean {
  return world.battleFormation.active || world.combat.combatPowerMode;
}

export function getCombatPowerSwitchUi(world: WorldState, config: SimConfig): CombatPowerSwitchUi {
  if (!hasCompletedPowerPanel(world, config)) return 'hidden';
  return getHighestLockerTier(world, config) >= 2 ? 'locked' : 'optional';
}

export function getFirstRaidLockerWarning(world: WorldState, config: SimConfig): boolean {
  const day = getGameTime(world.tick, config.world).day;
  return isFirstRaidLockerWarning(
    world.storyteller,
    day,
    hasCompletedCombatLocker(world, config),
    config.storyteller,
  );
}
