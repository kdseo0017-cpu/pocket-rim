/**
 * W2-2 needs / food UI models (P1a-01 / 03 / 06; overhaul R0 deletes the zone lens / sheets / tools). Contract: `NeedsFoodUiApi` in ./types.ts.
 * Pure (ARCH-03/04): no input mutation, no randomness, no clocks.
 */

import type { NeedsFoodUiApi } from './types';
import {
  buildingHeaderStatus,
  colonistNeedsModel,
  foodIndicator,
  rosterBadge,
  stoveSheetModel,
} from './needsFoodStatus';

export { buildingHeaderStatus, colonistNeedsModel, foodIndicator, rosterBadge, stoveSheetModel };

// W2-3: the full NeedsFoodUiApi contract.
const _api: NeedsFoodUiApi = {
  foodIndicator,
  stoveSheetModel,
  colonistNeedsModel,
  rosterBadge,
  buildingHeaderStatus,
};
void _api;
