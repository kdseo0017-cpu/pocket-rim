import type { ItemCategory, ItemKindId } from '../../items/types';
import type { TileIndex } from './structures';

/** MAP-60 zone id: `MapState.nextZoneSeq` at creation (1, 2, 3, ...). */
export type ZoneId = number;

/** MAP-60 stockpile priority (haul destination order is W2-2, OQ-126). */
export type StockpilePriority = 'low' | 'normal' | 'high';
export const STOCKPILE_PRIORITIES: readonly StockpilePriority[] = ['low', 'normal', 'high'];

/** MAP-60 crops a growing zone can be set to (week 2). */
export type GrowingCropId = Extract<ItemKindId, 'rice' | 'sweetPotato'>;
export const GROWING_CROP_IDS: readonly GrowingCropId[] = ['rice', 'sweetPotato'];

/** MAP-61 zone tile rejection reasons, checked in this order. */
export type ZoneTileRejectReason = 'outOfBounds' | 'impassable' | 'notSoil' | 'zoneOccupied';

/** MAP-60 stockpile settings (a flexible filter contract that any OQ-126 outcome can use). */
export interface StockpileSettings {
  readonly kind: 'stockpile';
  readonly priority: StockpilePriority;
  /** Accepted categories, deduplicated, in ITEM_CATEGORIES order. */
  readonly allowedCategories: readonly ItemCategory[];
  /** Item kinds refused even when their category is allowed, deduplicated, in ITEM_KIND_IDS order. */
  readonly deniedItems: readonly ItemKindId[];
}

/** MAP-60 growing zone settings. */
export interface GrowingSettings {
  readonly kind: 'growing';
  readonly crop: GrowingCropId | null;
}

export type ZoneSettings = StockpileSettings | GrowingSettings;
export type ZoneKind = ZoneSettings['kind'];

/** MAP-60 a zone: its settings + id + tiles (ascending, no duplicates, never empty). Plain JSON (saved). */
export type Zone = ZoneSettings & {
  readonly id: ZoneId;
  readonly tiles: readonly TileIndex[];
};
