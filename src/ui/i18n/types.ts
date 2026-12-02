/**
 * Text catalog shape (ARCH-17). `ko.ts` implements it; a future `en.ts` / `ja.ts` implements the same
 * shape. The simulation only returns identifier keys; every displayed string comes from a Catalog.
 *
 * `label`: menu tile / tab / sheet word, at most ViewConfig.hud.menuLabelMaxChars (4) characters.
 * `tip`: long-press tooltip or opened-sheet text (one short sentence).
 */

import type { ZoomPresetId } from '../../data/viewConfig';
import type { ColonistActivity } from '../../render/types';
import type { BodyPartId } from '../../sim/health/types';
import type { DesignationRejectReason, MapObjectId, PlacementRejectReason, ResourceId } from '../../sim/map/types';
import type { CommandRejectReason, LifeState, SimEventKind } from '../../sim/world/types';
import type { SaveErrorKey } from '../../save/types';
import type { HubTabId, HudButtonId, ModeId, StatusItemId, SystemPageId, ToolId } from '../types';

export interface LabelTip {
  readonly label: string;
  readonly tip: string;
}

/** Texts inside the opened debug sheet. */
export type DebugTextKey =
  | 'seed'
  | 'currentSeed'
  | 'newMap'
  | 'randomMap'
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
  'currentSeed',
  'newMap',
  'randomMap',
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
  | 'loaded'
  | 'persistHint';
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
  'persistHint',
];

/**
 * Text templates: `{name}` placeholders are filled by `formatTemplate` (src/ui/hudModel.ts).
 * speedTip (UX-06): "현재 N× · 누르면 M×" with {current} {next}; colonistName with {n} (1-based roster index).
 */
export type TemplateKey = 'speedTip' | 'colonistName';
export const TEMPLATE_KEYS: readonly TemplateKey[] = ['speedTip', 'colonistName'];

/** Texts inside the object slim sheet (P0-08). */
export type ObjectSheetTextKey = 'designated' | 'cancel' | 'clusterAll' | 'yield' | 'clusterPieces' | 'expand' | 'collapse';
export const OBJECT_SHEET_TEXT_KEYS: readonly ObjectSheetTextKey[] = [
  'designated',
  'cancel',
  'clusterAll',
  'yield',
  'clusterPieces',
  'expand',
  'collapse',
];

/** Texts inside the colonist slim sheet skeleton (P0-03). */
export type ColonistSheetTextKey = 'health' | 'following';
export const COLONIST_SHEET_TEXT_KEYS: readonly ColonistSheetTextKey[] = ['health', 'following'];

/** App-level texts (outside the field HUD). */
export type AppTextKey = 'title' | 'rotateDevice' | 'close';
export const APP_TEXT_KEYS: readonly AppTextKey[] = ['title', 'rotateDevice', 'close'];

export interface Catalog {
  readonly tools: Readonly<Record<ToolId, LabelTip>>;
  readonly modes: Readonly<Record<ModeId, LabelTip>>;
  readonly hudButtons: Readonly<Record<HudButtonId, LabelTip>>;
  readonly zoomPresets: Readonly<Record<ZoomPresetId, LabelTip>>;
  readonly resources: Readonly<Record<ResourceId, LabelTip>>;
  readonly status: Readonly<Record<StatusItemId, LabelTip>>;
  /** Roster portrait (UX-03): tip = tap / double tap / long press summary. */
  readonly roster: LabelTip;
  /** Management hub (UX-13): tab and page labels <= 4 characters. */
  readonly hub: {
    readonly tabs: Readonly<Record<HubTabId, LabelTip>>;
    readonly systemPages: Readonly<Record<SystemPageId, LabelTip>>;
  };
  /** Natural / map object names (slim sheet headers). */
  readonly objects: Readonly<Record<MapObjectId, LabelTip>>;
  readonly objectSheet: Readonly<Record<ObjectSheetTextKey, string>>;
  readonly colonistSheet: Readonly<Record<ColonistSheetTextKey, string>>;
  readonly lifeStates: Readonly<Record<LifeState, string>>;
  readonly activities: Readonly<Record<ColonistActivity, string>>;
  readonly templates: Readonly<Record<TemplateKey, string>>;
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
