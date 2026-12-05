import type { StockpilePresetId, ViewConfig, ZoneToolId } from '../../data/viewConfig';
import type { BillMode, RecipeId, StoveHygiene } from '../../sim/food/types';
import type { ItemCategory, ItemKindId } from '../../sim/items/types';
import type {
  BuildingId,
  BuildingKindId,
  GrowingCropId,
  StockpilePriority,
  StockpileSettings,
  TileIndex,
  TilePos,
  ZoneId,
  ZoneKind,
  ZoneSettings,
} from '../../sim/map/types';
import type { MalnutritionStage } from '../../sim/needs/types';
import type { FoodPolicy } from '../../sim/orders/types';
import type { IllnessKind } from '../../sim/temp/types';
import type { ColonistId, SimCommand, SimConfig, WorldState } from '../../sim/world/types';
import type { SignalLevel } from './hud';
import type { BuildingSheetModel } from './powerTemp';

// ---------------------------------------------------------------------------
// W2-2 needs / food / stockpile HUD, lens and sheets (src/ui/needsFood.ts) — P1a-01 / 03 / 04 / 06
// ---------------------------------------------------------------------------

/**
 * P1a-01 `[식량 n일]`. nutrition = Σ over food kinds of needs.nutrition[kind] × (storage[kind] + every ground stack of
 * that kind). dailyNeed = living (lifeById !== 'dead') colonists × 24 × (100 / needs.hunger.hoursToEmpty) ×
 * tierMultiplier.light. days = dailyNeed > 0 ? floor(nutrition / dailyNeed) : null.
 */
export interface FoodIndicatorModel {
  readonly days: number | null;
  readonly nutrition: number;
  readonly dailyNeed: number;
  /** days === null -> 'green'; days >= signals.foodDays.yellowBelowDays green, >= redBelowDays yellow, else red. */
  readonly level: SignalLevel;
}

/** UX-04 zone lens: one entry per zone tile, ascending zone id then ascending tile. */
export interface ZoneLensTile {
  readonly tile: TileIndex;
  readonly zoneId: ZoneId;
  readonly kind: ZoneKind;
  /** Stockpile priority, null for a growing zone. */
  readonly priority: StockpilePriority | null;
  /** Growing crop (null = 휴경 / fallow), null for a stockpile. */
  readonly crop: GrowingCropId | null;
}

export interface ZoneLensOverlay {
  readonly tiles: readonly ZoneLensTile[];
}

/** P1a-04 stockpile sheet (half: presets + priority + category toggles + delete; full: per-item accordion). */
export interface StockpileSheetModel {
  readonly zoneId: ZoneId;
  readonly priority: StockpilePriority;
  /** First preset (STOCKPILE_PRESET_IDS order) whose categories equal allowedCategories, deniedItems is empty and
   *  whose priority is null or equal to the zone's; null when none matches. */
  readonly preset: StockpilePresetId | null;
  readonly tileCount: number;
  /** Zone tiles holding a ground stack. */
  readonly usedTiles: number;
  /** ITEM_CATEGORIES order. */
  readonly categories: readonly { readonly category: ItemCategory; readonly allowed: boolean }[];
  /** ITEM_KIND_IDS order: allowed = category allowed && not denied. */
  readonly items: readonly { readonly itemKind: ItemKindId; readonly category: ItemCategory; readonly allowed: boolean }[];
}

/** One stockpile sheet edit (applyStockpileEdit). */
export type StockpileSheetEdit =
  | { readonly kind: 'preset'; readonly preset: StockpilePresetId }
  | { readonly kind: 'priority'; readonly priority: StockpilePriority }
  | { readonly kind: 'category'; readonly category: ItemCategory; readonly allowed: boolean }
  | { readonly kind: 'item'; readonly itemKind: ItemKindId; readonly allowed: boolean };

/** OQ-126 보완 ③ UI-side debounce of zone filter edits: the last settings per zone and when to send them. */
export interface ZoneSettingsQueue {
  /** Ascending zoneId, at most one entry per zone. */
  readonly pending: readonly { readonly zoneId: ZoneId; readonly settings: ZoneSettings; readonly dueMs: number }[];
}

/** P1a-04 growing zone sheet (벼 / 고구마 / 휴경 + growth / frost summary + delete). */
export interface GrowingSheetModel {
  readonly zoneId: ZoneId;
  readonly crop: GrowingCropId | null;
  readonly tileCount: number;
  /** Zone tiles with a crop. */
  readonly planted: number;
  /** Planted tiles with growth >= 1. */
  readonly mature: number;
  /** Math.round(100 × mean growth of the planted tiles), 0 when none. */
  readonly growthPct: number;
  /** Math.round(100 × max frost of the planted tiles), 0 when none. */
  readonly frostPct: number;
}

/** P1a-04 one bill row of the stove sheet. */
export interface BillRowModel {
  readonly id: number;
  readonly recipe: RecipeId;
  readonly mode: BillMode;
  readonly target: number;
  readonly done: number;
  /** Product units in storage + on the ground (doUntilX reads it). */
  readonly stock: number;
  /** isBillActive(bill, stock). */
  readonly active: boolean;
}

/** P1a-04 electric stove sheet: power / hygiene + bills + [+지시] (recipes × modes) + delete. */
export interface StoveSheetModel {
  readonly id: BuildingId;
  readonly kind: BuildingKindId;
  /** readPowerSlots(building).powered && building.enabled && !broken. */
  readonly powered: boolean;
  readonly hygiene: StoveHygiene;
  /** food.stoves[kind].recipes. */
  readonly recipes: readonly RecipeId[];
  readonly bills: readonly BillRowModel[];
  /** bills.length < food.stoves[kind].maxBills. */
  readonly canAddBill: boolean;
}

/** P1a-04 colonist sheet needs block (hunger / rest gauges, malnutrition / well-fed, 1-tap policy). */
export interface ColonistNeedsModel {
  readonly colonistId: ColonistId;
  /** Math.round of the 0..100 gauges. */
  readonly hunger: number;
  readonly rest: number;
  readonly recreation: number;
  /** Math.round(100 × health.malnutrition). */
  readonly malnutritionPct: number;
  readonly malnutritionStage: MalnutritionStage;
  readonly exhaustionPct: number;
  readonly wellFed: boolean;
  /** ceil((wellFedUntilTick - tick) / ticksPerGameHour) while well-fed, else 0. */
  readonly wellFedHoursLeft: number;
  /** foodPolicyById[id] ?? needs.defaultPolicy. */
  readonly policy: FoodPolicy;
  /** getColonistFoodPolicy (ration override applied). */
  readonly effectivePolicy: FoodPolicy;
  /** effectivePolicy !== policy. */
  readonly overridden: boolean;
}

/**
 * P1a-06 roster badge (UX-03: only the worst one). Candidates with an urgency u in (0, 1]:
 * temp: tempBadge(health) !== null -> u = that illness severity; hunger: hunger < needs.hunger.hungryBelow ->
 * u = 1 - hunger / hungryBelow; rest: rest < view.rosterBadges.restBelow -> u = 1 - rest / restBelow.
 * The highest u wins; ties in the order temp > hunger > rest. No candidate (or dead) -> null.
 */
export type RosterBadge =
  | { readonly kind: 'temp'; readonly illness: IllnessKind }
  | { readonly kind: 'hunger' }
  | { readonly kind: 'rest' }
  | null;

/**
 * W2-1 memo (P1a-04): building sheet header status by role, first match: broken -> 'broken'; canToggle && !enabled ->
 * (isVent ? 'ventClosed' : 'off'); isVent -> 'ventOpen'; fuelGenerator -> generator.fuel <= 0 ? 'noFuel' :
 * output > 0 ? 'generating' : 'idle'; solar -> output > 0 ? 'generating' : 'idle'; battery -> 'storing';
 * consumer -> shed ? 'shed' : powered ? 'powered' : 'unpowered'; role 'none' -> null (no power header: bed, table, ...).
 */
export type BuildingHeaderStatus =
  | 'broken'
  | 'off'
  | 'ventOpen'
  | 'ventClosed'
  | 'noFuel'
  | 'generating'
  | 'idle'
  | 'storing'
  | 'shed'
  | 'powered'
  | 'unpowered'
  | null;

/** src/ui/needsFood.ts contract (phase 2 implements it; tests cast the module). */
export interface NeedsFoodUiApi {
  foodIndicator(world: WorldState, config: SimConfig, view: ViewConfig): FoodIndicatorModel;
  zoneLensOverlay(world: WorldState): ZoneLensOverlay;
  /** null for an unknown zone or a growing zone. */
  stockpileSheetModel(world: WorldState, zoneId: ZoneId, config: SimConfig, view: ViewConfig): StockpileSheetModel | null;
  /**
   * preset -> { ...settings, allowedCategories: preset.categories, deniedItems: [], priority: preset.priority ??
   * settings.priority }; priority -> priority replaced; category -> category added (canonical order) / removed, and
   * deniedItems loses the kinds of that category; item allowed=false -> added to deniedItems (registry order; when its
   * category is not allowed nothing changes); item allowed=true -> removed from deniedItems and, if its category was
   * not allowed, the category is added and every other kind of that category is denied. Pure.
   */
  applyStockpileEdit(settings: StockpileSettings, edit: StockpileSheetEdit, view: ViewConfig): StockpileSettings;
  /** Replaces the zone's pending entry with `settings`, due at nowMs + view.zoneFilterDebounceMs. Pure. */
  queueZoneSettings(queue: ZoneSettingsQueue, zoneId: ZoneId, settings: ZoneSettings, nowMs: number, view: ViewConfig): ZoneSettingsQueue;
  /** Entries with dueMs <= nowMs become setZoneSettings commands (ascending zoneId) and leave the queue. Pure. */
  flushZoneSettings(queue: ZoneSettingsQueue, nowMs: number): { readonly queue: ZoneSettingsQueue; readonly commands: readonly SimCommand[] };
  /** null for an unknown zone or a stockpile. */
  growingSheetModel(world: WorldState, zoneId: ZoneId, config: SimConfig): GrowingSheetModel | null;
  /** null for an unknown building or a kind without food.stoves entry. */
  stoveSheetModel(world: WorldState, buildingId: BuildingId, config: SimConfig): StoveSheetModel | null;
  /** null for an unknown colonist. */
  colonistNeedsModel(world: WorldState, colonistId: ColonistId, config: SimConfig): ColonistNeedsModel | null;
  rosterBadge(world: WorldState, colonistId: ColonistId, config: SimConfig, view: ViewConfig): RosterBadge;
  buildingHeaderStatus(model: BuildingSheetModel): BuildingHeaderStatus;
  /**
   * AI-44 (W2-3) the one helper for a new zone's settings (zone tool preview in selection.ts + zoneToolCommands):
   * stockpile -> { kind: 'stockpile', priority: view.zoneDefaults.stockpile.priority, allowedCategories:
   * [...view.stockpilePresets[view.zoneDefaults.stockpile.preset].categories], deniedItems: [] };
   * growing -> { kind: 'growing', crop: view.zoneDefaults.growingCrop }. Fresh arrays every call.
   */
  defaultZoneSettings(kind: ZoneKind, view: ViewConfig): ZoneSettings;
  /**
   * [구역] tools: stockpile / growing -> [createZone { zone: defaultZoneSettings(tool, view), tiles }] (AI-44: the
   * injected `view`, never VIEW_CONFIG directly); zoneErase -> one removeZoneTiles per zone that holds >= 1 painted
   * tile (ascending zoneId, its painted tiles in input order). No tiles -> [].
   */
  zoneToolCommands(tool: ZoneToolId, tiles: readonly TilePos[], world: WorldState, view: ViewConfig): readonly SimCommand[];
}
