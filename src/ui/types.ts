/**
 * UI contract (ARCH-15, ARCH-17). UI code reads WorldState and emits SimCommands; it never mutates state.
 * Player-facing text lives only in src/ui/i18n/ko.ts, icons only in src/ui/icons.ts.
 */

import type { LensId, StockpilePresetId, ViewConfig, ZoneToolId } from '../data/viewConfig';
import type { OccupationKey, SchedulePresetId, ScheduleSlot, SkillId, SkillTalent } from '../sim/ai/types';
import type { BillMode, RecipeId, StoveHygiene } from '../sim/food/types';
import type { ItemCategory, ItemKindId } from '../sim/items/types';
import type { MalnutritionStage } from '../sim/needs/types';
import type { FoodPolicy } from '../sim/orders/types';
import type { TempBand } from '../render/types';
import type { PowerRole } from '../sim/power/types';
import type { IllnessKind, RoomTempStatus, TemperatureTrend, WeatherKind } from '../sim/temp/types';
import type {
  BuildingId,
  BuildingKindId,
  BuildingPlacementRejectReason,
  DesignationKind,
  GrowingCropId,
  MapObjectId,
  ObjectDesignationKind,
  ResourceAmounts,
  ResourceId,
  StockpilePriority,
  StockpileSettings,
  StructureKind,
  TileIndex,
  TilePos,
  ZoneId,
  ZoneKind,
  ZoneSettings,
} from '../sim/map/types';
import type { ColonistId, SimCommand, SimConfig, WorkTypeId, WorldState } from '../sim/world/types';
import type { GameTime } from '../sim/world/types';

// ---------------------------------------------------------------------------
// Modes and tools (two-step build / designate)
// ---------------------------------------------------------------------------

/**
 * select = the default view / select state (UX-01: no button; tap targets, drag pans).
 * build = [건설] tray, designate = [명령] tray (UX-07). Both paint-select tiles with one finger (UX-15).
 */
export type ModeId = 'select' | 'build' | 'designate';
export const MODE_IDS: readonly ModeId[] = ['select', 'build', 'designate'];

/**
 * `wire` (W2-1, MAP-55): outdoor power wire, build tray [구조].
 * W2-2 (P1a-03): `forage` [채집] in the designate tray; `stockpile` / `growing` / `zoneErase` = the build tray's [구역]
 * category (ZoneToolId, viewConfig) — painting them opens the zone lens (viewConfig.zoneTools.lens).
 */
export type ToolId =
  | 'wall'
  | 'door'
  | 'floor'
  | 'roof'
  | 'wire'
  | 'mine'
  | 'chop'
  | 'deconstruct'
  | 'demolish'
  | 'forage'
  | 'stockpile'
  | 'growing'
  | 'zoneErase'
  | 'cancel';
export const TOOL_IDS: readonly ToolId[] = [
  'wall',
  'door',
  'floor',
  'roof',
  'wire',
  'mine',
  'chop',
  'deconstruct',
  'demolish',
  'forage',
  'stockpile',
  'growing',
  'zoneErase',
  'cancel',
];

export type ToolAction =
  | { readonly kind: 'blueprint'; readonly structure: StructureKind }
  | { readonly kind: 'designate'; readonly designation: DesignationKind }
  /** W2-2: creates a zone of this kind on the painted tiles (zoneToolCommands). */
  | { readonly kind: 'zone'; readonly zone: ZoneKind }
  /** W2-2: removes the painted tiles from every zone (zoneToolCommands). */
  | { readonly kind: 'zoneErase' }
  /** Removes blueprints (every layer) and designations on the tiles. */
  | { readonly kind: 'cancel' };

/** Drag selection shape: filled rectangle, or its 1-tile perimeter (walls). */
export type SelectionShape = 'filled' | 'outline';

export interface ToolSpec {
  readonly id: ToolId;
  readonly action: ToolAction;
  readonly shape: SelectionShape;
  /** Tool trays that show this tool, in tray order. */
  readonly modes: readonly ModeId[];
}

/** Preview of one selected tile before confirmation (green = valid, red = invalid). */
export interface PreviewTile {
  readonly x: number;
  readonly y: number;
  readonly valid: boolean;
}

/** Two-step selection: tiles picked (stage 1) waiting for the confirm button (stage 2). */
export interface ToolSelection {
  readonly tool: ToolId;
  readonly tiles: readonly TilePos[];
}

// ---------------------------------------------------------------------------
// HUD (UX v1 P0 layout, ARCH-15: field buttons are icon only)
// ---------------------------------------------------------------------------

export type SignalLevel = 'green' | 'yellow' | 'red';

/**
 * Field HUD buttons (icon only, ARCH-15). Long press shows the ko.ts tip (UX-15).
 * Bottom-left [건설][명령] + [기지 복귀] chip (UX-07) · right [일시정지][배속] (UX-06) ·
 * top-right [렌즈][≡] (UX-04) · tool tray [되돌리기][확정][비우기] (UX-07).
 * W2-1: top-left temperature group / ⚡ row hit boxes (UX-02: tap = lens, long press = tooltip + lens preview),
 * lens bar [전력][온도] (UX-04), build tray [설비 ▸] catalog and [회전] while placing (UX-07).
 * W2-2: `[식량 n일]` status item (statusFood, P1a-01), lens bar [구역] (lensZone), build tray [구역 ▸] (zones, P1a-03).
 */
export type HudButtonId =
  | 'modeBuild'
  | 'modeDesignate'
  | 'baseReturn'
  | 'pause'
  | 'speed'
  | 'lens'
  | 'hub'
  | 'undo'
  | 'confirm'
  | 'clear'
  | 'statusTemp'
  | 'statusPower'
  | 'lensPower'
  | 'lensTemp'
  | 'facility'
  | 'rotate'
  | 'statusFood'
  | 'lensZone'
  | 'zones';
export const HUD_BUTTON_IDS: readonly HudButtonId[] = [
  'modeBuild',
  'modeDesignate',
  'baseReturn',
  'pause',
  'speed',
  'lens',
  'hub',
  'undo',
  'confirm',
  'clear',
  'statusTemp',
  'statusPower',
  'lensPower',
  'lensTemp',
  'facility',
  'rotate',
  'statusFood',
  'lensZone',
  'zones',
];

/** Top-left indicator items (UX-02): day + time; outdoor temperature + trend; indoor summary dot; ⚡ used / total. */
export type StatusItemId = 'dayTime' | 'outdoorTemp' | 'indoorTemp' | 'power' | 'food';
export const STATUS_ITEM_IDS: readonly StatusItemId[] = ['dayTime', 'outdoorTemp', 'indoorTemp', 'power', 'food'];

/** Current-speed icons (UX-06): one per WorldConfig.speedOptions entry. */
export type SpeedIconId = 'speed1' | 'speed3' | 'speed6' | 'speed12';
export const SPEED_ICON_IDS: readonly SpeedIconId[] = ['speed1', 'speed3', 'speed6', 'speed12'];

/** Every icon in src/ui/icons.ts. */
export type IconId =
  | ToolId
  | ResourceId
  | SpeedIconId
  | BuildingKindId
  | 'lensPower'
  | 'lensTemp'
  | 'facility'
  | 'bolt'
  | 'thermometer'
  | 'trendRising'
  | 'trendSteady'
  | 'trendFalling'
  | 'overdrive'
  | 'autoRefuel'
  | 'powerToggle'
  | 'repair'
  | 'targetUp'
  | 'targetDown'
  | 'hypothermia'
  | 'heatstroke'
  | 'room'
  | 'weatherRain'
  | 'weatherHeatwave'
  | 'weatherColdSnap'
  | 'modeBuild'
  | 'modeDesignate'
  | 'baseReturn'
  | 'pause'
  | 'play'
  | 'undo'
  | 'confirm'
  | 'clear'
  | 'lens'
  | 'hub'
  | 'zoomTactical'
  | 'zoomBase'
  | 'zoomStrategic'
  | 'colonist'
  | 'system'
  | 'save'
  | 'debug'
  | 'day'
  | 'close'
  | 'expand'
  | 'collapse'
  | 'rotate'
  | 'lensZone'
  | 'zones'
  | 'food'
  | 'hunger'
  | 'rest'
  /** W2-3 (AI-41) locked work-grid column. */
  | 'lock';

/**
 * One SVG icon: path data for a 24x24 viewBox. Rendered as
 * <svg viewBox="0 0 24 24"><path d=... /></svg> with `currentColor` (stroke, or fill when `filled`).
 */
export interface IconDef {
  readonly paths: readonly string[];
  readonly filled: boolean;
}

// ---------------------------------------------------------------------------
// Management hub ≡ (UX-13)
// ---------------------------------------------------------------------------

/**
 * Hub tabs (AI-40, W2-3): 정착민 · 물자 · 시스템 (연구 · 생산 W2-4, 연대기 P1c). UI order. Labels <= 4 characters.
 */
export type HubTabId = 'colonists' | 'stock' | 'system';
export const HUB_TAB_IDS: readonly HubTabId[] = ['colonists', 'stock', 'system'];

/** Pages of the 정착민 tab (AI-41/42): 개인 · 작업 · 일과. */
export type ColonistsPageId = 'personal' | 'work' | 'schedule';
export const COLONISTS_PAGE_IDS: readonly ColonistsPageId[] = ['personal', 'work', 'schedule'];

/** Pages of the 물자 tab (AI-43): 재고. */
export type StockPageId = 'inventory';
export const STOCK_PAGE_IDS: readonly StockPageId[] = ['inventory'];

/** Pages of the 시스템 tab. P0: 저장 · 개발자 (설정 · 지원 later). 개발자 only when HostConfig.debug.devTools. */
export type SystemPageId = 'save' | 'developer';
export const SYSTEM_PAGE_IDS: readonly SystemPageId[] = ['save', 'developer'];

export type HubPageId = ColonistsPageId | StockPageId | SystemPageId;

/** AI-40 pages of every tab, UI order (every HubPageId belongs to exactly one tab). */
export const HUB_PAGES_BY_TAB: Readonly<Record<HubTabId, readonly HubPageId[]>> = {
  colonists: COLONISTS_PAGE_IDS,
  stock: STOCK_PAGE_IDS,
  system: SYSTEM_PAGE_IDS,
};

/**
 * AI-40 hub navigation, remembered for the session (App state, never saved): the open tab and the last page of every
 * tab. First open = 정착민 › 개인.
 */
export interface HubNav {
  readonly tab: HubTabId;
  readonly pageByTab: {
    readonly colonists: ColonistsPageId;
    readonly stock: StockPageId;
    readonly system: SystemPageId;
  };
}

/** AI-41 one skill row of 정착민 › 개인 (SKILL_IDS order). */
export interface SkillRowModel {
  readonly skill: SkillId;
  /** 0..maxLevel. */
  readonly level: number;
  readonly talent: SkillTalent;
  /** level >= getSkillCap(talent) (a level above the cap counts as the cap). Shown as MAX. */
  readonly atCap: boolean;
  /**
   * XP bar 0..1: below the cap xp / xpToNext[level]; at the cap xp / getSkillCapBuffer(talent) (buffer fill).
   * Clamped to [0, 1].
   */
  readonly progress: number;
}

/** AI-41 정착민 › 개인 identity + skills (needs / health / policy reuse colonistNeedsModel and the colonist sheet). */
export interface ColonistProfileModel {
  readonly colonistId: ColonistId;
  /** null = no generation info (old saves): shown as —. */
  readonly occupationKey: OccupationKey | null;
  readonly age: number | null;
  /** AI-32 flaw slot present -> the flaw preview badge (tooltip: revealed when traits arrive). */
  readonly hasFlaw: boolean;
  readonly skills: readonly SkillRowModel[];
}

/** AI-41 one column of 정착민 › 작업. */
export interface WorkGridColumn {
  readonly workType: WorkTypeId;
  /** A column the simulation has work for (tappable); otherwise dimmed + lock icon, taps ignored. */
  readonly active: boolean;
}

/** AI-41 one living colonist row: priorities in column order (0 = —). */
export interface WorkGridRow {
  readonly colonistId: ColonistId;
  readonly priorities: readonly number[];
}

export interface WorkGridModel {
  /** workTypeOrder without firefighting (OQ-111), in order. */
  readonly columns: readonly WorkGridColumn[];
  /** Living (not dead) colonists, colonistIds order. */
  readonly rows: readonly WorkGridRow[];
}

/** AI-42 one living colonist row of 정착민 › 일과. */
export interface ScheduleRowModel {
  readonly colonistId: ColonistId;
  /** Effective preset (getColonistSchedulePreset). */
  readonly preset: SchedulePresetId;
  /** config.ai.presets[preset] (24 slots, read only). */
  readonly slots: readonly ScheduleSlot[];
}

export interface ScheduleModel {
  /** getGameTime(world.tick).hour (current-time marker). */
  readonly currentHour: number;
  readonly rows: readonly ScheduleRowModel[];
}

/** AI-43 one item row of 물자 › 재고. */
export interface InventoryRowModel {
  readonly itemKind: ItemKindId;
  /** storage + ground stacks (carried units excluded). */
  readonly total: number;
  readonly storage: number;
  readonly ground: number;
  /**
   * Count-weighted freshness % (Math.round(100 × Σ freshness × amount / Σ amount) over storage (storageFreshness) and
   * ground stacks) of a perishable kind (spoilageGroup !== 'none') with total > 0; otherwise null.
   */
  readonly freshnessPct: number | null;
}

export interface InventoryCategoryModel {
  readonly category: ItemCategory;
  /** ITEM_KIND_IDS order; kinds with total 0 hidden except the material category (always all shown). */
  readonly rows: readonly InventoryRowModel[];
}

export interface InventoryModel {
  /** `[식량 n일]` at the top: the same model as foodIndicator. */
  readonly food: FoodIndicatorModel;
  /** ITEM_CATEGORIES order; a category without any row is omitted. */
  readonly categories: readonly InventoryCategoryModel[];
}

// ---------------------------------------------------------------------------
// Field targets & bottom slim sheet (UX-09, UX-10)
// ---------------------------------------------------------------------------

/**
 * What the bottom slim sheet shows: a colonist (roster / field tap), a natural object, a completed building
 * (W2-1: generator / device / battery / vent sheet) or an indoor room (W2-1 room sheet).
 */
export type TargetRef =
  | { readonly kind: 'colonist'; readonly id: ColonistId }
  | { readonly kind: 'object'; readonly tile: TileIndex }
  | { readonly kind: 'building'; readonly id: BuildingId }
  | { readonly kind: 'room'; readonly roomId: number }
  /** W2-2 P1a-04: a stockpile / growing zone sheet. */
  | { readonly kind: 'zone'; readonly id: ZoneId };

/** Slim sheet height: half open (summary + verbs) / full open (details). */
export type SheetDetent = 'half' | 'full';
export const SHEET_DETENTS: readonly SheetDetent[] = ['half', 'full'];

/**
 * Object sheet (P0-08): a natural object that takes a 1-tap designation (its MapObjectSpec has a harvest).
 */
export interface ObjectSheetModel {
  readonly tile: TileIndex;
  readonly object: MapObjectId;
  /** config.map.objects[object].harvest.designation. */
  readonly designation: ObjectDesignationKind;
  /** A designation already exists on the tile. */
  readonly designated: boolean;
  /** Ruins: every tile of the ruin cluster (getRuinClusterTiles, ascending). Other objects: []. */
  readonly clusterTiles: readonly TileIndex[];
  /** Cluster tiles without a designation yet, ascending (what [군락 전체 해체] designates; its badge count). */
  readonly clusterOpenTiles: readonly TileIndex[];
  /** config.map.objects[object].harvest.yield. */
  readonly yield: ResourceAmounts;
}

/** Verbs of the object sheet: designate this tile / designate the whole ruin cluster / cancel the designation. */
export type ObjectSheetAction = 'designate' | 'designateCluster' | 'cancel';

/**
 * Decision of a tap in the default view / select state (src/ui/targets.ts `viewTap`). OQ-124 (W2-1): the
 * transitional "selected colonist + ground tap = move" is gone; a target tap switches the sheet, an empty tap closes it.
 */
export type ViewTapResult =
  | { readonly kind: 'selectColonist'; readonly id: ColonistId }
  | { readonly kind: 'openObject'; readonly tile: TileIndex }
  | { readonly kind: 'openBuilding'; readonly id: BuildingId }
  | { readonly kind: 'openRoom'; readonly roomId: number }
  /**
   * W2-2: the tapped tile belongs to a zone. Order: colonist -> building -> object -> zone -> room (a zone is ground
   * paint, so anything standing on it wins; it still wins over the room around it). Same zone again -> deselect.
   */
  | { readonly kind: 'openZone'; readonly id: ZoneId }
  | { readonly kind: 'deselect' }
  | { readonly kind: 'none' };

export interface ViewTapInput {
  /** pickColonist at the tapped point (null = no colonist within the pick radius). */
  readonly picked: ColonistId | null;
  /** Tapped tile, null outside the map. */
  readonly tile: TilePos | null;
  /** Index of the tapped tile when it holds an object with a sheet (objectSheetModel !== null), else null. */
  readonly objectTile: TileIndex | null;
  /** Completed building covering the tapped tile (getBuildingAt), else null. */
  readonly buildingId: BuildingId | null;
  /** Indoor room of the tapped tile (roomIdByTile >= 0 and rooms[id].indoor), else null. */
  readonly roomId: number | null;
  /** W2-2: zone holding the tapped tile, else null. Absent = null (callers before W2-2). */
  readonly zoneId?: ZoneId | null;
  /** Current sheet target. */
  readonly target: TargetRef | null;
}

// ---------------------------------------------------------------------------
// W2-1 power / temperature HUD, sheets, lenses and facility placement (src/ui/powerTemp.ts)
// ---------------------------------------------------------------------------

/** UX-02 row 2 `⚡ 사용/총` (PWR-40 getPowerSummary of world.map at world.tick). */
export interface PowerIndicatorModel {
  /** Math.round(summary.demand). */
  readonly used: number;
  /** Math.round(summary.supply). */
  readonly total: number;
  /**
   * 'red' when summary.shedCount > 0; else 'yellow' when summary.brokenCount > 0, or summary.demand >
   * summary.supply (batteries draining), or 0 < shelterHoursLeft <= max(config.power.shelterBattery.warnHoursLeft);
   * else 'green'.
   */
  readonly level: SignalLevel;
  readonly shedCount: number;
  readonly brokenCount: number;
  /** Math.round(summary.stored) / Math.round(summary.capacity) (long-press tooltip). */
  readonly stored: number;
  readonly capacity: number;
  readonly shelterHoursLeft: number;
}

/** UX-02 row 1 temperature group (TMP-10 / 12 / 40). */
export interface TempIndicatorModel {
  /** Math.round(outdoorTemperature(world.tick, world.climate.weather, ...)). */
  readonly outdoorC: number;
  /** outdoorTrend(world.tick, world.climate.weather, ...). */
  readonly trend: TemperatureTrend;
  /** tempBand of the unrounded outdoor temperature. */
  readonly band: TempBand;
  /** getWeatherKind(world.climate.weather, world.tick) (UX-11 rain / anomaly icon; 'clear' shows none). */
  readonly weather: WeatherKind;
  /** getIndoorSummary(world.map, world.climate.roomTemps, outdoor, config.temp). */
  readonly indoorWarn: number;
  readonly indoorDanger: number;
  /** Indoor summary dot: null (hidden) when warn + danger === 0, 'red' when danger > 0, else 'yellow'. */
  readonly indoorLevel: SignalLevel | null;
  /** warn + danger (the number next to the dot). */
  readonly indoorCount: number;
}

/** Generator / electric device / battery / vent sheet (UX-10, W2-1). */
export interface BuildingSheetModel {
  readonly id: BuildingId;
  readonly kind: BuildingKindId;
  readonly anchor: TileIndex;
  /** getPowerRole(kind). */
  readonly role: PowerRole;
  readonly enabled: boolean;
  /** [전원] is shown: role !== 'none' or the kind is in config.temp.vents. */
  readonly canToggle: boolean;
  /** The kind is in config.temp.vents ([전원] reads 열림 / 닫힘, no power). */
  readonly isVent: boolean;
  /** readPowerSlots(building) values. */
  readonly powered: boolean;
  readonly shed: boolean;
  readonly broken: boolean;
  readonly repairRequested: boolean;
  /** fuelGenerator / solar: slots.output (last balance); every other role 0. */
  readonly output: number;
  /** consumer: -powerDelta (its draw while powered); every other role 0. */
  readonly consumption: number;
  /** fuelGenerator only (spec = config.power.fuelGenerators[kind]), else null. */
  readonly generator: {
    readonly fuel: number;
    readonly fuelCapacity: number;
    /** slots.heat (0..1). */
    readonly heat: number;
    /** slots.heat >= spec.heatWarnRatio. */
    readonly heatWarn: boolean;
    readonly overdrive: boolean;
    readonly autoRefuel: boolean;
  } | null;
  /** battery only (spec = config.power.batteries[kind]), else null. */
  readonly battery: { readonly stored: number; readonly capacity: number } | null;
  /** Kinds in config.temp.heaters / coolers: getDeviceTarget(building); else null. */
  readonly target: number | null;
  /** target !== null && target < config.temp.targetRange.max. */
  readonly canTargetUp: boolean;
  /** target !== null && target > config.temp.targetRange.min. */
  readonly canTargetDown: boolean;
}

/** Building sheet verbs: [전원] [과출력] [자동급유] [수리] and target ±. */
export type BuildingSheetAction = 'toggleEnabled' | 'toggleOverdrive' | 'toggleAutoRefuel' | 'repair' | 'targetUp' | 'targetDown';

/** Room sheet (UX-10 방 바닥, W2-1): temperature, size in tiles, insulation (TMP-21). */
export interface RoomSheetModel {
  readonly roomId: number;
  readonly tileCount: number;
  /** roomTemps[id] ?? outdoor temperature (unrounded). */
  readonly tempC: number;
  readonly band: TempBand;
  /** getRoomStatus. */
  readonly status: RoomTempStatus;
  /** computeRoomThermals entry of the room. */
  readonly exposedEdges: number;
  readonly insulatedEdges: number;
  readonly doorEdges: number;
  readonly conductance: number;
}

/** Facility placement preview (UX-07): footprint marks + wall-embedded front / back sides. */
export interface FacilityPreview {
  /** In-grid tiles of the rotated footprint rectangle anchored at `anchor` (row-major), each with valid === `valid`. */
  readonly tiles: readonly PreviewTile[];
  /** placeBuildingBlueprint(world.map, kind, anchor, rotation, ...).rejected === null. */
  readonly valid: boolean;
  readonly reason: BuildingPlacementRejectReason | null;
  /** wallEmbedded kinds with the anchor inside the grid: getEmbedSides (a side outside the grid => null). Else both null. */
  readonly front: TilePos | null;
  readonly back: TilePos | null;
}

/** UX-03 / UX-11 roster badge: the temperature illness that is visibly progressing. */
export type TempBadge = IllnessKind | null;

export type { LensId };

// ---------------------------------------------------------------------------
// ESC / right click cascade (src/ui/escape.ts)
// ---------------------------------------------------------------------------

export interface EscapeContext {
  readonly hubOpen: boolean;
  readonly lensOpen: boolean;
  /** A tile paint-select drag is in progress. */
  readonly dragging: boolean;
  /** Tiles of the 2-step selection waiting for [확정]. */
  readonly pendingTiles: number;
  /** A colonist, object, building or room is selected (slim sheet open). */
  readonly hasTarget: boolean;
  readonly mode: ModeId;
}

/** One ESC press undoes exactly one level, in this order. */
export type EscapeAction = 'closeHub' | 'closeLens' | 'cancelDrag' | 'clearTiles' | 'deselect' | 'exitMode' | 'none';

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

// ---------------------------------------------------------------------------
// W2-3 colony hub (P1a-05, AI-40~44) — implemented in src/ui/colonyHub.ts (phase 2)
// ---------------------------------------------------------------------------

export interface ColonyHubUiApi {
  /** AI-40 first open: { tab: 'colonists', pageByTab: { colonists: 'personal', stock: 'inventory', system: 'save' } }. */
  initialHubNav(): HubNav;
  /** AI-40 switch tab, keeping every tab's last page. The open tab again -> the same object. */
  selectHubTab(nav: HubNav, tab: HubTabId): HubNav;
  /**
   * AI-40 open `page`: tab = the tab owning it (HUB_PAGES_BY_TAB), pageByTab[tab] = page. Already open -> the same
   * object. UX-02: the `[식량 n일]` tap = open the hub with selectHubPage(nav, 'inventory').
   */
  selectHubPage(nav: HubNav, page: HubPageId): HubNav;
  /** AI-40 the open page: nav.pageByTab[nav.tab]. */
  currentHubPage(nav: HubNav): HubPageId;
  /**
   * AI-41 colonist shown by 개인: `selected` when it is in colonistIds and not dead, else the first living colonist
   * (colonistIds order), else null.
   */
  defaultHubColonist(world: WorldState, selected: ColonistId | null): ColonistId | null;
  /** AI-41 개인 identity + skills; null for an unknown colonist. Missing W2-3 table entries read as none / 0 / null. */
  colonistProfileModel(world: WorldState, colonistId: ColonistId, config: SimConfig): ColonistProfileModel | null;
  /**
   * AI-41 작업 grid. active columns = the work types workConfig actually wires: designationWork[*].workType ∪
   * construction.workType ∪ hauling.workType ∪ growing.workType ∪ cooking.workType (W2-3: cooking · construction ·
   * growing · hauling).
   */
  workGridModel(world: WorldState, config: SimConfig): WorkGridModel;
  /**
   * AI-41 cell tap: an active column of a living colonist -> [setWorkPriority next] with next = p >= priorityRange.max
   * ? priorityRange.min : p + 1 (1 -> 2 -> 3 -> 4 -> 0 -> 1). Locked / non-grid column (firefighting), unknown or dead
   * colonist -> [].
   */
  workPriorityTapCommands(world: WorldState, colonistId: ColonistId, workType: WorkTypeId, config: SimConfig): readonly SimCommand[];
  /** AI-42 일과 rows (living colonists, colonistIds order) + the current hour. */
  scheduleModel(world: WorldState, config: SimConfig): ScheduleModel;
  /** AI-43 물자 › 재고. */
  inventoryModel(world: WorldState, config: SimConfig, view: ViewConfig): InventoryModel;
}

/** AI-44 HUD calendar (implemented in src/ui/hudModel.ts, phase 2). */
export interface DayClockUiApi {
  /** WLD-16 `Day N · HH:MM`: formatTemplate(KO.templates.dayClock, { day: time.day, clock: formatClock(time) }). */
  formatDayClock(time: GameTime): string;
}
