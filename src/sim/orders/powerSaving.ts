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
  PowerSavingDeactivation,
  PowerSavingState,
  SwitchReservation,
} from './types';

/** Activation request as seen by `getPowerSavingReservations` (no exemptions yet). */
function emptyActiveState(): PowerSavingState {
  return { active: true, manualOnExemptions: [], cutOffDeviceIds: [] };
}

export function activatePowerSaving(
  state: PowerSavingState,
  devices: readonly PowerDevice[],
  config: OrdersConfig,
): PowerSavingActivation {
  if (state.active) {
    return { state, reservations: [] };
  }

  const reservations = getPowerSavingReservations(emptyActiveState(), devices, config);

  return {
    state: {
      active: true,
      manualOnExemptions: [],
      cutOffDeviceIds: reservations.map((reservation) => reservation.deviceId),
    },
    reservations,
  };
}

export function deactivatePowerSaving(state: PowerSavingState): PowerSavingDeactivation {
  if (!state.active) {
    return { state, reservations: [] };
  }

  return {
    state: { active: false, manualOnExemptions: [], cutOffDeviceIds: [] },
    reservations: state.cutOffDeviceIds.map((deviceId) => ({ deviceId, target: 'on' as const })),
  };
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
    cutOffDeviceIds: state.cutOffDeviceIds.filter((id) => id !== deviceId),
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
