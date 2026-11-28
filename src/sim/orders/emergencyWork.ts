/**
 * Emergency work order (labor).
 *
 * Switches the schedule to the emergency preset and remembers the preset that was
 * active beforehand, so it can be restored on release.
 */

import type {
  EmergencyWorkResult,
  EmergencyWorkState,
  OrdersConfig,
  ScheduleState,
} from './types';

export function activateEmergencyWork(
  state: EmergencyWorkState,
  schedule: ScheduleState,
  config: OrdersConfig,
): EmergencyWorkResult {
  if (state.active) {
    return { state, schedule };
  }

  return {
    state: { active: true, previousPresetId: schedule.activePresetId },
    schedule: { activePresetId: config.emergencyWork.presetId },
  };
}

export function deactivateEmergencyWork(
  state: EmergencyWorkState,
  schedule: ScheduleState,
): EmergencyWorkResult {
  if (!state.active) {
    return { state, schedule };
  }

  // While active the contract guarantees a remembered preset. The fallback only
  // guards against an inconsistent input state; it is not reachable normally.
  return {
    state: { active: false, previousPresetId: null },
    schedule: { activePresetId: state.previousPresetId ?? schedule.activePresetId },
  };
}
