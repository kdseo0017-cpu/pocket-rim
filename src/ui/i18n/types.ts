/**
 * Text catalog shape (ARCH-17). `ko.ts` implements it; a future `en.ts` / `ja.ts` implements the same
 * shape. The simulation only returns identifier keys; every displayed string comes from a Catalog.
 *
 * `label`: menu tile / tab / sheet word, at most ViewConfig.hud.menuLabelMaxChars (4) characters.
 * `tip`: long-press tooltip or opened-sheet text (one short sentence).
 */

import type { ZoomPresetId } from '../../data/viewConfig';
import type { BodyPartId } from '../../sim/health/types';
import type { DesignationRejectReason, PlacementRejectReason, ResourceId } from '../../sim/map/types';
import type { CommandRejectReason, SimEventKind } from '../../sim/world/types';
import type { SaveErrorKey } from '../../save/types';
import type { HudButtonId, ModeId, SheetId, ToolId } from '../types';

export interface LabelTip {
  readonly label: string;
  readonly tip: string;
}

/** Texts inside the opened debug sheet. */
export type DebugTextKey =
  | 'seed'
  | 'newMap'
  | 'timeSkip'
  | 'addResource'
  | 'damage'
  | 'colonist'
  | 'bodyPart'
  | 'fps'
  | 'tick'
  | 'reservations'
  | 'rooms'
  | 'indoorRooms'
  | 'hourUnit'
  | 'dayUnit';
export const DEBUG_TEXT_KEYS: readonly DebugTextKey[] = [
  'seed',
  'newMap',
  'timeSkip',
  'addResource',
  'damage',
  'colonist',
  'bodyPart',
  'fps',
  'tick',
  'reservations',
  'rooms',
  'indoorRooms',
  'hourUnit',
  'dayUnit',
];

/** Texts inside the opened save sheet. */
export type SaveTextKey =
  | 'autoSlot'
  | 'manualSlot'
  | 'empty'
  | 'corrupt'
  | 'save'
  | 'load'
  | 'remove'
  | 'exportJson'
  | 'importFile'
  | 'importText'
  | 'importApply'
  | 'saved'
  | 'loaded';
export const SAVE_TEXT_KEYS: readonly SaveTextKey[] = [
  'autoSlot',
  'manualSlot',
  'empty',
  'corrupt',
  'save',
  'load',
  'remove',
  'exportJson',
  'importFile',
  'importText',
  'importApply',
  'saved',
  'loaded',
];

/** App-level texts (outside the field HUD). */
export type AppTextKey = 'title' | 'rotateDevice' | 'close';
export const APP_TEXT_KEYS: readonly AppTextKey[] = ['title', 'rotateDevice', 'close'];

export interface Catalog {
  readonly tools: Readonly<Record<ToolId, LabelTip>>;
  readonly modes: Readonly<Record<ModeId, LabelTip>>;
  readonly hudButtons: Readonly<Record<HudButtonId, LabelTip>>;
  readonly zoomPresets: Readonly<Record<ZoomPresetId, LabelTip>>;
  readonly resources: Readonly<Record<ResourceId, LabelTip>>;
  readonly status: Readonly<Record<'day' | 'clock' | 'rooms', LabelTip>>;
  readonly sheets: Readonly<Record<SheetId, LabelTip>>;
  readonly bodyParts: Readonly<Record<BodyPartId, string>>;
  readonly debug: Readonly<Record<DebugTextKey, string>>;
  readonly save: Readonly<Record<SaveTextKey, string>>;
  readonly saveErrors: Readonly<Record<SaveErrorKey, string>>;
  readonly commandRejected: Readonly<Record<CommandRejectReason, string>>;
  readonly placementRejected: Readonly<Record<PlacementRejectReason, string>>;
  readonly designationRejected: Readonly<Record<DesignationRejectReason, string>>;
  readonly events: Readonly<Record<SimEventKind, string>>;
  readonly app: Readonly<Record<AppTextKey, string>>;
}
