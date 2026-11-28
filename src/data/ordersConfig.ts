import type { OrdersConfig } from '../sim/orders/types';

/**
 * Commander emergency orders data (Block 2-6).
 *
 * Confirmed spec values (do not change without a design decision):
 * - categories: emergencyWork = labor, powerSaving = power, battleFormation = combat, shelter = safety
 * - powerSaving never cuts temperature devices: cooler, heater
 *
 * Tunable / naming values (MVP placeholders): the emergency schedule preset id.
 *
 * Structural rules that are NOT numbers and therefore live in the contract (`sim/orders/types.ts`):
 * single fixed formation preset, 1-tile shortest corridors, permanent manual lock of the safe zone.
 */
export const ORDERS_CONFIG: OrdersConfig = {
  categories: {
    emergencyWork: 'labor',
    powerSaving: 'power',
    battleFormation: 'combat',
    shelter: 'safety',
  },
  emergencyWork: {
    presetId: 'emergencyWork',
  },
  powerSaving: {
    exemptDeviceKinds: ['cooler', 'heater'],
  },
};
