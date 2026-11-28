/**
 * Power saving order (power).
 *
 * Demands a physical switch-OFF reservation for every electric device except the
 * temperature device kinds listed in the config. A manual ON reservation made while
 * the order is active exempts that device until the order is deactivated.
 */

import type {
  DeviceId,
  OrdersConfig,
  PowerDevice,
  PowerSavingActivation,
  PowerSavingState,
  SwitchReservation,
} from './types';

export function activatePowerSaving(
  state: PowerSavingState,
  devices: readonly PowerDevice[],
  config: OrdersConfig,
): PowerSavingActivation {
  if (state.active) {
    return { state, reservations: [] };
  }

  const newState: PowerSavingState = { active: true, manualOnExemptions: [] };

  return {
    state: newState,
    reservations: getPowerSavingReservations(newState, devices, config),
  };
}

export function deactivatePowerSaving(state: PowerSavingState): PowerSavingState {
  if (!state.active) {
    return state;
  }

  return { active: false, manualOnExemptions: [] };
}

export function registerManualOnReservation(
  state: PowerSavingState,
  deviceId: DeviceId,
): PowerSavingState {
  if (!state.active || state.manualOnExemptions.includes(deviceId)) {
    return state;
  }

  return {
    ...state,
    manualOnExemptions: [...state.manualOnExemptions, deviceId],
  };
}

export function getPowerSavingReservations(
  state: PowerSavingState,
  devices: readonly PowerDevice[],
  config: OrdersConfig,
): readonly SwitchReservation[] {
  if (!state.active) {
    return [];
  }

  const exemptKinds = config.powerSaving.exemptDeviceKinds;
  const reservations: SwitchReservation[] = [];

  for (const device of devices) {
    if (exemptKinds.includes(device.kind)) {
      continue;
    }
    if (state.manualOnExemptions.includes(device.id)) {
      continue;
    }
    reservations.push({ deviceId: device.id, target: 'off' });
  }

  return reservations;
}
