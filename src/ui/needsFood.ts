/**
 * W2-2 needs / food / stockpile UI models (P1a-01 / 03 / 04 / 06). Contract: `NeedsFoodUiApi` in ./types.ts.
 * Pure (ARCH-03/04): no input mutation, no randomness, no clocks — debounce uses the `nowMs` argument.
 */

import type { NeedsFoodUiApi } from './types';
import {
  buildingHeaderStatus,
  colonistNeedsModel,
  foodIndicator,
  rosterBadge,
  stoveSheetModel,
} from './needsFoodStatus';
import {
  applyStockpileEdit,
  defaultZoneSettings,
  flushZoneSettings,
  growingSheetModel,
  queueZoneSettings,
  stockpileSheetModel,
  zoneLensOverlay,
  zoneToolCommands,
} from './needsFoodZones';

export {
  applyStockpileEdit,
  buildingHeaderStatus,
  colonistNeedsModel,
  defaultZoneSettings,
  flushZoneSettings,
  foodIndicator,
  growingSheetModel,
  queueZoneSettings,
  rosterBadge,
  stockpileSheetModel,
  stoveSheetModel,
  zoneLensOverlay,
  zoneToolCommands,
};

// W2-3: the full NeedsFoodUiApi contract (AI-44 defaultZoneSettings included).
const _api: NeedsFoodUiApi = {
  foodIndicator,
  zoneLensOverlay,
  stockpileSheetModel,
  applyStockpileEdit,
  queueZoneSettings,
  flushZoneSettings,
  growingSheetModel,
  stoveSheetModel,
  colonistNeedsModel,
  rosterBadge,
  buildingHeaderStatus,
  defaultZoneSettings,
  zoneToolCommands,
};
void _api;
