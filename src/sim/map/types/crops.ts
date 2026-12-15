import type { ItemKindId } from '../../items/types';

/**
 * Crops a field can grow (FOOD-10). Overhaul R0 deletes the growing zone (MAP-60~62); the crop ids stay for the
 * world's `cropsByTile` growth state, which the R3 1×1 field fills again (WLD-167).
 */
export type GrowingCropId = Extract<ItemKindId, 'rice' | 'sweetPotato'>;
export const GROWING_CROP_IDS: readonly GrowingCropId[] = ['rice', 'sweetPotato'];
