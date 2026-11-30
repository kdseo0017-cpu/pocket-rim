import type { OrdersConfig } from '../sim/orders/types';

/**
 * Commander protocol data (Block 2-6). SSOT: `docs/spec/orders.md` §6.
 *
 * Confirmed spec values (do not change without a design decision):
 * - categories: emergencyWork = labor, powerSaving = power, battleFormation = combat, shelter = safety,
 *   rationOverride = food (OQ-010)
 * - powerSaving never cuts temperature devices: cooler, heater (OQ-011: purification jammer added in M5;
 *   unpowered turrets are never passed in as electric devices)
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
    rationOverride: 'food',
  },
  emergencyWork: {
    presetId: 'emergencyWork',
  },
  powerSaving: {
    exemptDeviceKinds: ['cooler', 'heater'],
  },
};
