import type { OrdersConfig } from '../sim/orders/types';

/**
 * Commander protocol data (Block 2-6). SSOT: `docs/spec/orders.md` §6.
 *
 * Confirmed spec values (do not change without a design decision):
 * - categories: battleFormation = combat, shelter = safety (OQ-010). Overhaul R0 ORD-60: the emergency work /
 *   power saving / ration override orders and their data (emergency preset id, exempt device kinds) are deleted.
 *
 * Structural rules that are NOT numbers and therefore live in the contract (`sim/orders/types.ts`):
 * single fixed formation preset, 1-tile shortest corridors, always-automatic safe zone (ORD-61).
 */
export const ORDERS_CONFIG: OrdersConfig = {
  categories: {
    battleFormation: 'combat',
    shelter: 'safety',
  },
};
