/**
 * Aggregate commander orders state.
 *
 * Pure functions only: inputs are never mutated, new objects are returned.
 * Category/balance values come from the `OrdersConfig` argument in the other modules.
 */

import type { OrderId, OrdersState } from './types';
import { ORDER_IDS } from './types';

/** Whether one order is currently active (ORD-03). */
function isOrderActive(state: OrdersState, id: OrderId): boolean {
  return state[id].active;
}

/** Every order starts inactive with an empty preset / zone. */
export function createOrdersState(): OrdersState {
  return {
    battleFormation: { preset: [], active: false, deployment: [], drafted: [] },
    shelter: { active: false, safeZone: [] },
  };
}

/** Active orders in the fixed `ORDER_IDS` reporting order. */
export function getActiveOrders(state: OrdersState): readonly OrderId[] {
  const active: OrderId[] = [];
  for (const id of ORDER_IDS) {
    if (isOrderActive(state, id)) {
      active.push(id);
    }
  }
  return active;
}
