/**
 * Headless item stack logic (WLD-91~93). SSOT: `docs/spec/world.md` §4-10.
 *
 * Pure functions only: inputs are never mutated, new objects are returned (ARCH-03).
 * Every value comes from the `ItemConfig` argument; only the registry properties are read (ARCH-18).
 */

import type {
  ItemConfig,
  ItemKindId,
  ItemStack,
  StackMergeResult,
} from './types';

/** WLD-91: a kind perishes unless its spoilageGroup is `none`. */
export function isPerishable(kind: ItemKindId, config: ItemConfig): boolean {
  return config.items[kind].spoilageGroup !== 'none';
}

/** WLD-93: new stacks start fresh (1) for perishable kinds and carry no freshness otherwise. */
export function initialFreshness(kind: ItemKindId, config: ItemConfig): number | null {
  return isPerishable(kind, config) ? 1 : null;
}

function isValidAmount(amount: number): boolean {
  return Number.isInteger(amount) && amount >= 1;
}

function isValidFreshness(freshness: number | null, perishable: boolean): boolean {
  if (!perishable) {
    return freshness === null;
  }
  return typeof freshness === 'number' && freshness >= 0 && freshness <= 1;
}

function invalidStack(): RangeError {
  return new RangeError('invalidStack');
}

/**
 * WLD-92: merges `incoming` into `target` (both stacks of `kind`; a null `target` is an empty slot).
 * Throws RangeError('invalidStack') for stacks that violate the `ItemStack` contract.
 */
export function mergeStacks(
  kind: ItemKindId,
  target: ItemStack | null,
  incoming: ItemStack,
  config: ItemConfig,
): StackMergeResult {
  const perishable = isPerishable(kind, config);

  if (!isValidAmount(incoming.amount)) {
    throw invalidStack();
  }
  if (target !== null && !isValidAmount(target.amount)) {
    throw invalidStack();
  }
  if (!isValidFreshness(incoming.freshness, perishable)) {
    throw invalidStack();
  }
  if (target !== null && !isValidFreshness(target.freshness, perishable)) {
    throw invalidStack();
  }

  const targetAmount = target?.amount ?? 0;
  const room = Math.max(0, config.items[kind].maxStack - targetAmount);
  const moved = Math.min(incoming.amount, room);
  const overflowAmount = incoming.amount - moved;
  const overflow: ItemStack | null =
    overflowAmount > 0 ? { amount: overflowAmount, freshness: incoming.freshness } : null;

  if (moved === 0 && target !== null) {
    return { merged: target, overflow };
  }

  const freshness = perishable
    ? target === null
      ? incoming.freshness
      : ((target.amount as number) * (target.freshness as number) +
          moved * (incoming.freshness as number)) /
        (targetAmount + moved)
    : null;

  return {
    merged: { amount: targetAmount + moved, freshness },
    overflow,
  };
}
