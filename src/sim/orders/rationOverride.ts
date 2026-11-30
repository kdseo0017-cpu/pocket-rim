/**
 * Ration override order (food).
 *
 * A single active mode ('feast' or 'survival') overrides every colonist's personal
 * food policy at read time. Personal policies are never overwritten, so releasing
 * the order returns everyone to their own policy (ORD-50~52).
 */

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
  if (state.mode === 'feast' || state.mode === 'survival') {
    return state.mode;
  }

  return personal;
}
