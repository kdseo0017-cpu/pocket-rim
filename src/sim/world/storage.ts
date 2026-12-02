/**
 * WLD-94 shelter storage (headless, pure).
 *
 * The shelter at `map.hatchIndex` has built-in unlimited storage. Perishable kinds also keep a count-weighted
 * freshness so mixing deposits does not lose information. Spoilage over time is W2-2.
 */

import { isPerishable } from '../items';
import type { ItemKindId } from '../items/types';
import type { SimConfig, WorldState } from './types';

/** WLD-94. Adds `amount` of `itemKind` to the shelter storage (never mutates the input). */
export function depositToStorage(
  world: WorldState,
  itemKind: ItemKindId,
  amount: number,
  freshness: number | null,
  config: SimConfig,
): WorldState {
  const prevCount = world.storage[itemKind] ?? 0;
  const storage = { ...world.storage, [itemKind]: prevCount + amount };

  if (!isPerishable(itemKind, config.item)) {
    return { ...world, storage, storageFreshness: world.storageFreshness };
  }

  const prev = world.storageFreshness[itemKind];
  const incoming = freshness as number;
  const blended =
    prev === undefined || prevCount === 0
      ? incoming
      : (prevCount * prev + amount * incoming) / (prevCount + amount);
  return {
    ...world,
    storage,
    storageFreshness: { ...world.storageFreshness, [itemKind]: blended },
  };
}
