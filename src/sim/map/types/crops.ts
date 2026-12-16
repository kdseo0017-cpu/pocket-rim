import type { ItemKindId } from '../../items/types';

/**
 * Crops a 1×1 crop tile can grow (FOOD-50). Overhaul R0 deletes the growing zone (MAP-60~62); overhaul R3 grows them on
 * the `crop` structures (MAP-110: rice field · sweet potato field · mushroom rack) — logic reads `StructureSpec.crop`.
 */
export type GrowingCropId = Extract<ItemKindId, 'rice' | 'sweetPotato' | 'mushroom'>;
export const GROWING_CROP_IDS: readonly GrowingCropId[] = ['rice', 'sweetPotato', 'mushroom'];
