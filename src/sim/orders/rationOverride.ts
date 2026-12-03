/**
 * Ration override order (food).
 *
 * A single active mode ('feast' or 'survival') overrides every colonist's personal
 * food policy at read time. Personal policies are never overwritten, so releasing
 * the order returns everyone to their own policy (ORD-50~52).
 */

import { RATION_OVERRIDE_POLICY } from './types';
import type { FoodPolicy, RationOverrideMode, RationOverrideState } from './types';

export function setRationOverride(
  state: RationOverrideState,
  mode: RationOverrideMode,
): RationOverrideState {
  if (state.mode === mode) {
    return state;
  }

  return { mode };
}

export function getEffectiveFoodPolicy(
  personal: FoodPolicy,
  state: RationOverrideState,
): FoodPolicy {
  // W2-2 phase-1 contract alignment (FoodPolicy 'survival' -> 'ration'): read the override table.
  if (state.mode !== 'none') {
    return RATION_OVERRIDE_POLICY[state.mode];
  }

  return personal;
}
