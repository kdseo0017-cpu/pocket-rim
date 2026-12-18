import type { BuildingInstance, BuildingKindId, BuildConfig, BuildingStateValue } from '../map/types';
import type { PowerConfig, PowerRole, PowerSlots } from './types';

/** PWR-04. HVAC has dynamic demand. Other roles come from the power and build registries. */
export function getPowerRole(kind: BuildingKindId, config: PowerConfig, buildConfig: BuildConfig): PowerRole {
  if (config.fuelGenerators[kind] !== undefined) return 'fuelGenerator';
  if (config.solarPanels[kind] !== undefined) return 'solar';
  if (config.batteries[kind] !== undefined) return 'battery';
  const dynamicLoad = buildConfig.buildings[kind].dynamicLoad;
  if (dynamicLoad !== undefined || buildConfig.buildings[kind].powerDelta < 0) return 'consumer';
  return 'none';
}

function numberSlot(value: BuildingStateValue | undefined, fallback: number): number {
  return typeof value === 'number' ? value : fallback;
}

function booleanSlot(value: BuildingStateValue | undefined, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/** PWR-05. Typed view of the power slots with defaults for missing / wrongly typed values. Never throws. */
export function readPowerSlots(building: BuildingInstance, config: PowerConfig): PowerSlots {
  const state = building.state;
  return {
    fuel: numberSlot(state['fuel'], 0),
    overdrive: booleanSlot(state['overdrive'], false),
    autoRefuel: booleanSlot(state['autoRefuel'], config.autoRefuelDefault),
    heat: numberSlot(state['heat'], 0),
    stored: numberSlot(state['stored'], 0),
    durability: numberSlot(state['durability'], 1),
    broken: booleanSlot(state['broken'], false),
    repairRequested: booleanSlot(state['repairRequested'], false),
    powered: booleanSlot(state['powered'], false),
    shed: booleanSlot(state['shed'], false),
    hvacCooldownUntilTick: numberSlot(state.hvacCooldownUntilTick, 0),
    restartTick: numberSlot(state['restartTick'], 0),
    output: numberSlot(state['output'], 0),
  };
}

/**
 * PWR-05. Returns `building` itself when every patched key already holds the same raw value, otherwise a new
 * instance with the merged state.
 */
export function writePowerSlots(building: BuildingInstance, patch: Partial<PowerSlots>): BuildingInstance {
  const keys = Object.keys(patch) as (keyof PowerSlots)[];
  let unchanged = true;
  for (const key of keys) {
    if (building.state[key] !== patch[key]) {
      unchanged = false;
      break;
    }
  }
  if (unchanged) return building;
  return { ...building, state: { ...building.state, ...patch } };
}
