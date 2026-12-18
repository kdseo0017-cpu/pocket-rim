/**
 * Item domain contract (headless). SSOT: `docs/spec/world.md` §4-10 (WLD-91~93).
 *
 * Data-driven item registry (ARCH-18): the week-1 materials plus the week-2 foods. Logic reads only the
 * registry properties (category, maxStack, spoilageGroup), never item ids. This module imports nothing.
 *
 * Every function is pure: inputs are never mutated. All balance numbers come from ItemConfig (src/data).
 */

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

/**
 * Week-1 raw materials (GDD §3-1). Also the map's `ResourceId` (harvest yields, construction costs).
 * PR-W3-2A (OQ-325): `textile` 직물 — shelter emergency kit (WLD-90), ruin deconstruction (MAP-26), sandbag cost
 * (MAP-56). Materials always have a storage key (WLD-90).
 */
export type MaterialItemId = 'wood' | 'stone' | 'steel' | 'parts' | 'textile';

/**
 * WLD-91. Week-2 foods: raw crops / wild berries, cooked meals and the preserved meal (OQ-123).
 * Overhaul R3 FOOD-52: `mushroom` 버섯 (raw, mushroom rack) · `luxuryMeal` 호화식 (cooked, dedicated kitchen only).
 * `fineMeal` keeps its id and is shown as "일반식".
 */
export type FoodItemId =
  | 'rice'
  | 'sweetPotato'
  | 'wildBerry'
  | 'mushroom'
  | 'simpleMeal'
  | 'fineMeal'
  | 'luxuryMeal'
  | 'preservedMeal';
export const FOOD_ITEM_IDS: readonly FoodItemId[] = [
  'rice',
  'sweetPotato',
  'wildBerry',
  'mushroom',
  'simpleMeal',
  'fineMeal',
  'luxuryMeal',
  'preservedMeal',
];

/**
 * PR-W3-2A (OQ-325, WLD-90 / WLD-134): personal carry items. `emergencySmoke` = 비상 개인 연막 — equipped from storage
 * into a drafted colonist's support slot on muster (CMB-53 / AST-06).
 */
export type EquipmentItemId =
  | 'emergencySmoke'
  /**
   * 개편 R5 WLD-206 구급킷 — crafted at a combat locker (textile → kit, research medicineRefining). R5 only makes and
   * stores it; the rule that consumes it is not in the SSOT yet (R6+, world.md 해석(R5) ⑦).
   */
  | 'firstAidKit';

/** WLD-91 item kinds. The order is the fixed registry / reporting order. */
export type ItemKindId = MaterialItemId | FoodItemId | EquipmentItemId;
export const ITEM_KIND_IDS: readonly ItemKindId[] = [
  'wood',
  'stone',
  'steel',
  'parts',
  'textile',
  ...FOOD_ITEM_IDS,
  'emergencySmoke',
  'firstAidKit',
];

/**
 * WLD-91 item categories (stockpile filters use them, MAP-60). The order is the fixed canonical order.
 * PR-W3-2A: `equipment` (personal carry items).
 */
export type ItemCategory = 'material' | 'rawFood' | 'cookedMeal' | 'preservedFood' | 'equipment';
export const ITEM_CATEGORIES: readonly ItemCategory[] = ['material', 'rawFood', 'cookedMeal', 'preservedFood', 'equipment'];

/**
 * WLD-91 room-temperature shelf-life group (GDD §3 조각 ④): `none` = never spoils (materials, preserved meal),
 * `long` = 20 days (rice, sweet potato, berries), `short` = 3 days (cooked meals). Spoilage rates are W2-2.
 */
export type SpoilageGroup = 'none' | 'long' | 'short';
export const SPOILAGE_GROUPS: readonly SpoilageGroup[] = ['none', 'long', 'short'];

// ---------------------------------------------------------------------------
// Config (values live in src/data/itemConfig.ts)
// ---------------------------------------------------------------------------

export interface ItemSpec {
  readonly category: ItemCategory;
  /** [T] Maximum count of one stack (WLD-92). Integer >= 1. OQ-126 may replace these values (config only). */
  readonly maxStack: number;
  readonly spoilageGroup: SpoilageGroup;
}

export interface ItemConfig {
  readonly items: Readonly<Record<ItemKindId, ItemSpec>>;
}

// ---------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------

/**
 * One stack of a single item kind (the kind is passed separately).
 * `amount`: integer >= 1. `freshness`: `null` for a kind whose spoilageGroup is `none`, otherwise a number in
 * [0, 1] (1 = fresh, WLD-93).
 */
export interface ItemStack {
  readonly amount: number;
  readonly freshness: number | null;
}

/** WLD-92 merge result. */
export interface StackMergeResult {
  /** The target stack after the merge (the same `target` object when nothing could be moved). */
  readonly merged: ItemStack;
  /** What did not fit (`incoming.amount - moved` with the incoming freshness), or null when everything fit. */
  readonly overflow: ItemStack | null;
}

// ---------------------------------------------------------------------------
// Public API contract (implemented under ./, re-exported from ./index.ts)
// ---------------------------------------------------------------------------

export interface ItemsApi {
  /** WLD-91: spoilageGroup !== 'none'. */
  isPerishable(kind: ItemKindId, config: ItemConfig): boolean;

  /** WLD-93: freshness of a newly created stack — 1 for a perishable kind, null otherwise. */
  initialFreshness(kind: ItemKindId, config: ItemConfig): number | null;

  /**
   * WLD-92: merges `incoming` into `target` (both stacks of `kind`; `target` null = an empty slot).
   * moved = min(incoming.amount, max(0, maxStack - targetAmount)), targetAmount = target?.amount ?? 0.
   * merged.amount = targetAmount + moved; merged.freshness = null for a non-perishable kind, otherwise the
   * count-weighted average (targetAmount * target.freshness + moved * incoming.freshness) / merged.amount.
   * moved === 0 => merged is the `target` object itself. overflow = the rest with incoming.freshness, or null.
   * Throws RangeError('invalidStack') when a stack amount is not an integer >= 1, or a freshness is not null for a
   * non-perishable kind / not a number in [0, 1] for a perishable kind. Never mutates its inputs.
   */
  mergeStacks(kind: ItemKindId, target: ItemStack | null, incoming: ItemStack, config: ItemConfig): StackMergeResult;
}
