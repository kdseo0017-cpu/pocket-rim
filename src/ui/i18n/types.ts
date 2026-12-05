/**
 * Text catalog shape (ARCH-17). `ko.ts` implements it; a future `en.ts` / `ja.ts` implements the same
 * shape. The simulation only returns identifier keys; every displayed string comes from a Catalog.
 *
 * `label`: menu tile / tab / sheet word, at most ViewConfig.hud.menuLabelMaxChars (4) characters — except the
 * natural-object names (`objects`), which are target-sheet titles (UX-10): at most ViewConfig.hud.sheetTitleMaxChars
 * (10) characters, spaces included (setting sync 2026-12-05).
 * `tip`: long-press tooltip or opened-sheet text (one short sentence).
 */

import type { FacilityCategoryId, LensId, StockpilePresetId, ZoomPresetId } from '../../data/viewConfig';
import type { BillMode, RecipeId, StoveHygiene } from '../../sim/food/types';
import type { ItemCategory, ItemKindId } from '../../sim/items/types';
import type { MalnutritionStage } from '../../sim/needs/types';
import type { FoodPolicy } from '../../sim/orders/types';
import type { ColonistActivity, PowerLensState } from '../../render/types';
import type { IllnessKind, RoomTempStatus, WeatherKind } from '../../sim/temp/types';
import type { BodyPartId } from '../../sim/health/types';
import type {
  BuildingKindId,
  BuildingPlacementRejectReason,
  DesignationRejectReason,
  MapObjectId,
  PlacementRejectReason,
  ResourceId,
  StockpilePriority,
} from '../../sim/map/types';
import type { CommandRejectReason, LifeState, SimEventKind } from '../../sim/world/types';
import type { SaveErrorKey } from '../../save/types';
import type {
  BuildingHeaderStatus,
  ColonistsPageId,
  HubTabId,
  HudButtonId,
  ModeId,
  StatusItemId,
  StockPageId,
  SystemPageId,
  ToolId,
} from '../types';
import type { OccupationKey, SchedulePresetId, ScheduleSlot, SkillId, SkillTalent } from '../../sim/ai/types';
import type { WorkTypeId } from '../../sim/world/types';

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
/**
 * speedTip {current} {next}; colonistName {n}; W2-1: powerTip {used} {total} {stored} {capacity} {hours} (⚡ long press),
 * tempTip {outdoor} {count} (temperature long press), tileCount {n} (room size), celsius {t} (sheet values).
 */
export type TemplateKey = 'speedTip' | 'colonistName' | 'powerTip' | 'tempTip' | 'tileCount' | 'celsius' | 'dayClock';
export const TEMPLATE_KEYS: readonly TemplateKey[] = ['speedTip', 'colonistName', 'powerTip', 'tempTip', 'tileCount', 'celsius', 'dayClock'];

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

/** Building sheet words (W2-1 generator / device / battery / vent sheet). */
export type BuildingSheetTextKey =
  | 'output'
  | 'consumption'
  | 'fuel'
  | 'heat'
  | 'stored'
  | 'target'
  | 'powered'
  | 'unpowered'
  | 'shed'
  | 'broken'
  | 'repairRequested'
  | 'overdrive'
  | 'autoRefuel'
  | 'power'
  | 'repair'
  | 'on'
  | 'off'
  | 'open'
  | 'closed';
export const BUILDING_SHEET_TEXT_KEYS: readonly BuildingSheetTextKey[] = [
  'output',
  'consumption',
  'fuel',
  'heat',
  'stored',
  'target',
  'powered',
  'unpowered',
  'shed',
  'broken',
  'repairRequested',
  'overdrive',
  'autoRefuel',
  'power',
  'repair',
  'on',
  'off',
  'open',
  'closed',
];

/** Room sheet words (W2-1). */
export type RoomSheetTextKey = 'title' | 'temperature' | 'size' | 'insulation' | 'exposed' | 'insulated' | 'doors';
export const ROOM_SHEET_TEXT_KEYS: readonly RoomSheetTextKey[] = [
  'title',
  'temperature',
  'size',
  'insulation',
  'exposed',
  'insulated',
  'doors',
];

/**
 * W2-2 P1a-04 opened-sheet words (UX-10): stockpile / growing zone sheets, the stove sheet and the colonist needs
 * block. Sheet text only (ARCH-15: the field HUD stays icon + number + colour).
 */
export type NeedsFoodSheetTextKey =
  | 'stockpileZone'
  | 'growingZone'
  | 'priority'
  | 'preset'
  | 'customPreset'
  | 'categories'
  | 'items'
  | 'tiles'
  | 'usedTiles'
  | 'deleteZone'
  | 'crop'
  | 'fallow'
  | 'planted'
  | 'mature'
  | 'growth'
  | 'frost'
  | 'hygiene'
  | 'bills'
  | 'addBill'
  | 'removeBill'
  | 'billTarget'
  | 'stock'
  | 'done'
  | 'needs'
  | 'hunger'
  | 'rest'
  | 'recreation'
  | 'malnutrition'
  | 'exhaustion'
  | 'wellFed'
  | 'hoursLeft'
  | 'foodPolicy'
  | 'overridden';
export const NEEDS_FOOD_SHEET_TEXT_KEYS: readonly NeedsFoodSheetTextKey[] = [
  'stockpileZone',
  'growingZone',
  'priority',
  'preset',
  'customPreset',
  'categories',
  'items',
  'tiles',
  'usedTiles',
  'deleteZone',
  'crop',
  'fallow',
  'planted',
  'mature',
  'growth',
  'frost',
  'hygiene',
  'bills',
  'addBill',
  'removeBill',
  'billTarget',
  'stock',
  'done',
  'needs',
  'hunger',
  'rest',
  'recreation',
  'malnutrition',
  'exhaustion',
  'wellFed',
  'hoursLeft',
  'foodPolicy',
  'overridden',
];

/** W2-2 P1a-06 roster badge long-press tips (the temp badge uses `illnesses`). */
export type RosterBadgeTextKey = 'hunger' | 'rest';
export const ROSTER_BADGE_TEXT_KEYS: readonly RosterBadgeTextKey[] = ['hunger', 'rest'];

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
    /** W2-3 AI-41/42. */
    readonly colonistsPages: Readonly<Record<ColonistsPageId, LabelTip>>;
    /** W2-3 AI-43. */
    readonly stockPages: Readonly<Record<StockPageId, LabelTip>>;
    readonly systemPages: Readonly<Record<SystemPageId, LabelTip>>;
  };
  /** Natural / map object names (slim sheet headers). */
  /** Target-sheet titles: labels up to ViewConfig.hud.sheetTitleMaxChars (not the 4-character menu limit). */
  readonly objects: Readonly<Record<MapObjectId, LabelTip>>;
  /** W2-1 building names (sheet header, catalog tile long press). */
  readonly buildings: Readonly<Record<BuildingKindId, LabelTip>>;
  /** UX-07 facility catalog sections. */
  readonly facilityCategories: Readonly<Record<FacilityCategoryId, LabelTip>>;
  /** UX-04 lenses. */
  readonly lenses: Readonly<Record<LensId, LabelTip>>;
  readonly buildingSheet: Readonly<Record<BuildingSheetTextKey, string>>;
  readonly roomSheet: Readonly<Record<RoomSheetTextKey, string>>;
  readonly roomStatus: Readonly<Record<RoomTempStatus, string>>;
  readonly illnesses: Readonly<Record<IllnessKind, string>>;
  readonly weather: Readonly<Record<WeatherKind, string>>;
  /** Power lens legend. */
  readonly powerLensStates: Readonly<Record<PowerLensState, string>>;
  /** MAP-53 building placement rejections (facility preview). */
  readonly buildingRejected: Readonly<Record<BuildingPlacementRejectReason, string>>;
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
  /** W2-2 item names (stockpile item filters, bills, food events) in ITEM_KIND_IDS order. */
  readonly items: Readonly<Record<ItemKindId, string>>;
  /** W2-2 stockpile filter categories (MAP-60). */
  readonly itemCategories: Readonly<Record<ItemCategory, string>>;
  readonly stockpilePriorities: Readonly<Record<StockpilePriority, string>>;
  /** OQ-126 stockpile presets (sheet chips): label <= 4 characters. */
  readonly stockpilePresets: Readonly<Record<StockpilePresetId, LabelTip>>;
  readonly recipes: Readonly<Record<RecipeId, string>>;
  readonly billModes: Readonly<Record<BillMode, string>>;
  readonly stoveHygiene: Readonly<Record<StoveHygiene, string>>;
  /** NDS-20 food policies (1-tap chips on the colonist sheet): label <= 4 characters. */
  readonly foodPolicies: Readonly<Record<FoodPolicy, LabelTip>>;
  readonly malnutritionStages: Readonly<Record<MalnutritionStage, string>>;
  readonly rosterBadges: Readonly<Record<RosterBadgeTextKey, string>>;
  /** W2-1 memo: building sheet header status (buildingHeaderStatus). */
  readonly buildingHeaderStatus: Readonly<Record<Exclude<BuildingHeaderStatus, null>, string>>;
  readonly needsFoodSheet: Readonly<Record<NeedsFoodSheetTextKey, string>>;
  /** W2-3 AI-41 work grid columns (OQ-111: no firefighting column, so no firefighting text): label <= 4 characters. */
  readonly workTypes: Readonly<Record<GridWorkTypeId, LabelTip>>;
  /** W2-3 AI-42 schedule preset buttons (표준 · 야간 · 휴양 · 비상): label <= 4 characters. */
  readonly schedulePresets: Readonly<Record<SchedulePresetId, LabelTip>>;
  /** W2-3 AI-42 timeline slot legend (수면 · 자유 · 작업 · 오락). */
  readonly scheduleSlots: Readonly<Record<ScheduleSlot, string>>;
  /** W2-3 AI-41 skill rows (GDD §2-1). */
  readonly skills: Readonly<Record<SkillId, string>>;
  /** W2-3 AI-30 talent names (icons ★ / ✨ come from the icon catalog). */
  readonly talents: Readonly<Record<SkillTalent, string>>;
  /** W2-3 AI-31 occupation names (ai.md §4-4 table). */
  readonly occupations: Readonly<Record<OccupationKey, string>>;
  readonly colonyHub: Readonly<Record<ColonyHubTextKey, string>>;
}

/** AI-41 grid columns: every work type except firefighting (OQ-111). */
export type GridWorkTypeId = Exclude<WorkTypeId, 'firefighting'>;

/** W2-3 texts inside the colony hub pages (AI-41~43). */
export type ColonyHubTextKey =
  | 'occupation'
  | 'age'
  | 'unknown'
  | 'skills'
  | 'max'
  | 'flawPending'
  | 'flawTip'
  | 'locked'
  | 'priorityOff'
  | 'now'
  | 'total'
  | 'storage'
  | 'ground'
  | 'freshness';
export const COLONY_HUB_TEXT_KEYS: readonly ColonyHubTextKey[] = [
  'occupation',
  'age',
  'unknown',
  'skills',
  'max',
  'flawPending',
  'flawTip',
  'locked',
  'priorityOff',
  'now',
  'total',
  'storage',
  'ground',
  'freshness',
];
