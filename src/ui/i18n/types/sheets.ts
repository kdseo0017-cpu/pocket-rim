/**
 * Sheet and colony-hub text keys (ARCH-17).
 */

import type { WorkTypeId } from '../../../sim/world/types';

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

// ---------------------------------------------------------------------------
// W2-4 research tab (RES-30/32), production tab (RES-40/41), mood block (MOOD-41)
// ---------------------------------------------------------------------------

/** RES-30 / RES-32 research tab and catalog-lock texts. Templates: weekPlanned {week}, needsResearch {node}. */
export type ResearchTabTextKey =
  | 'chooseResearch'
  | 'stop'
  | 'noBench'
  | 'noResearcher'
  | 'switchKeepsProgress'
  | 'unlocks'
  | 'weekPlanned'
  | 'prerequisites'
  | 'needsResearch';
export const RESEARCH_TAB_TEXT_KEYS: readonly ResearchTabTextKey[] = [
  'chooseResearch',
  'stop',
  'noBench',
  'noResearcher',
  'switchKeepsProgress',
  'unlocks',
  'weekPlanned',
  'prerequisites',
  'needsResearch',
];

/** RES-40 / RES-41 production tab texts. */
export type ProductionTabTextKey = 'noFacility' | 'addBill' | 'moveUp' | 'moveDown' | 'order';
export const PRODUCTION_TAB_TEXT_KEYS: readonly ProductionTabTextKey[] = ['noFacility', 'addBill', 'moveUp', 'moveDown', 'order'];

/** MOOD-41 mood block texts (colonist sheet + 정착민 › 개인). Template: hoursLeft {h}. */
export type MoodBlockTextKey = 'mood' | 'target' | 'nothingSpecial' | 'critical' | 'hoursLeft';
export const MOOD_BLOCK_TEXT_KEYS: readonly MoodBlockTextKey[] = ['mood', 'target', 'nothingSpecial', 'critical', 'hoursLeft'];
