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

/** Building sheet words (W2-1 generator / device / battery sheet). */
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
  | 'closed'
  /** 개편 R5 WLD-213 hub block (locker / power panel). {tier} {n} placeholders. */
  | 'hubTier'
  | 'hubUpgrade'
  | 'hubUpgradeBusy'
  | 'hubUpgradeTierMax'
  | 'hubUpgradeNeedsPanel'
  | 'hubRelocate'
  | 'hubRelocating'
  | 'hubUpgrading'
  | 'combatPower'
  | 'combatPowerOn'
  | 'combatPowerOff'
  | 'combatPowerPending'
  | 'relayActivate'
  | 'relayPod'
  | 'relayProgress'
  | 'relayNextWave'
  | 'relayCompleted'
  | 'tradeTitle'
  | 'tradeCredits'
  | 'tradeRowStock'
  | 'tradeBuy'
  | 'tradeSell'
  | 'tradeTotal'
  | 'tradeConfirm'
  | 'tradeNoCaravan'
  | 'tradePodTitle'
  | 'tradePodTotal'
  | 'tradePodConfirm'
  | 'craftSlots'
  | 'craftEmpty'
  | 'craftCount'
  | 'craftPaused'
  | 'recipeParts'
  | 'recipeEmpAmmo'
  | 'recipeFirstAidKit';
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
  'hubTier',
  'hubUpgrade',
  'hubUpgradeBusy',
  'hubUpgradeTierMax',
  'hubUpgradeNeedsPanel',
  'hubRelocate',
  'hubRelocating',
  'hubUpgrading',
  'combatPower',
  'combatPowerOn',
  'combatPowerOff',
  'combatPowerPending',
  'relayActivate',
  'relayPod',
  'relayProgress',
  'relayNextWave',
  'relayCompleted',
  'tradeTitle',
  'tradeCredits',
  'tradeRowStock',
  'tradeBuy',
  'tradeSell',
  'tradeTotal',
  'tradeConfirm',
  'tradeNoCaravan',
  'tradePodTitle',
  'tradePodTotal',
  'tradePodConfirm',
  'craftSlots',
  'craftEmpty',
  'craftCount',
  'craftPaused',
  'recipeParts',
  'recipeEmpAmmo',
  'recipeFirstAidKit',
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
 * W2-2 P1a-04 opened-sheet words (UX-10): the stove sheet (overhaul R0: no zone sheets) and the colonist needs
 * block. Sheet text only (ARCH-15: the field HUD stays icon + number + colour).
 */
export type NeedsFoodSheetTextKey =
  /** Overhaul R0: the zone sheet strings (stockpile / growing) are deleted with zones. */
  /** Overhaul R3: stove bill / hygiene strings deleted (FOOD-56 4-row target lives in the 생산 tab). */
  | 'kitchen'
  | 'kitchenOn'
  | 'kitchenOff'
  | 'targetsHint'
  | 'stock'
  | 'needs'
  | 'hunger'
  | 'rest'
  | 'malnutrition'
  | 'exhaustion'
  | 'hoursLeft'
  | 'foodPolicy'
  | 'overridden';
export const NEEDS_FOOD_SHEET_TEXT_KEYS: readonly NeedsFoodSheetTextKey[] = [
  'kitchen',
  'kitchenOn',
  'kitchenOff',
  'targetsHint',
  'stock',
  'needs',
  'hunger',
  'rest',
  'malnutrition',
  'exhaustion',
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
/** Overhaul R3 (FOOD-56): bill order strings deleted; the 4-row meal target texts. Template: stockTarget {stock} {target}. */
export type ProductionTabTextKey = 'noFacility' | 'targets' | 'targetsHint' | 'stockTarget' | 'cooking' | 'kitchenOnly';
export const PRODUCTION_TAB_TEXT_KEYS: readonly ProductionTabTextKey[] = [
  'noFacility',
  'targets',
  'targetsHint',
  'stockTarget',
  'cooking',
  'kitchenOnly',
];

/**
 * Overhaul R3 tile structure sheet (field / rack tap, MAP-111 / PWR-60 / FOOD-53). Templates: growth {pct},
 * cooling {pct}.
 */
export type TileSheetTextKey = 'crop' | 'growth' | 'empty' | 'switchCrop' | 'power' | 'on' | 'off' | 'manualOff' | 'cooling';
export const TILE_SHEET_TEXT_KEYS: readonly TileSheetTextKey[] = [
  'crop',
  'growth',
  'empty',
  'switchCrop',
  'power',
  'on',
  'off',
  'manualOff',
  'cooling',
];

/** MOOD-41 mood block texts (colonist sheet + 정착민 › 개인). Template: hoursLeft {h}. */
export type MoodBlockTextKey = 'mood' | 'target' | 'nothingSpecial' | 'critical' | 'hoursLeft';
export const MOOD_BLOCK_TEXT_KEYS: readonly MoodBlockTextKey[] = ['mood', 'target', 'nothingSpecial', 'critical', 'hoursLeft'];
