/**
 * UI contract (ARCH-15, ARCH-17). UI code reads WorldState and emits SimCommands; it never mutates state.
 * Player-facing text lives only in src/ui/i18n/ko.ts, icons only in src/ui/icons.ts.
 */

import type { LensId } from '../data/viewConfig';
import type { TempBand } from '../render/types';
import type { PowerRole } from '../sim/power/types';
import type { IllnessKind, RoomTempStatus, TemperatureTrend, WeatherKind } from '../sim/temp/types';
import type {
  BuildingId,
  BuildingKindId,
  BuildingPlacementRejectReason,
  DesignationKind,
  MapObjectId,
  ObjectDesignationKind,
  ResourceAmounts,
  ResourceId,
  StructureKind,
  TileIndex,
  TilePos,
} from '../sim/map/types';
import type { ColonistId } from '../sim/world/types';

// ---------------------------------------------------------------------------
// Modes and tools (two-step build / designate)
// ---------------------------------------------------------------------------

/**
 * select = the default view / select state (UX-01: no button; tap targets, drag pans).
 * build = [건설] tray, designate = [명령] tray (UX-07). Both paint-select tiles with one finger (UX-15).
 */
export type ModeId = 'select' | 'build' | 'designate';
export const MODE_IDS: readonly ModeId[] = ['select', 'build', 'designate'];

/** `wire` (W2-1, MAP-55): outdoor power wire, build tray [구조]. */
export type ToolId = 'wall' | 'door' | 'floor' | 'roof' | 'wire' | 'mine' | 'chop' | 'deconstruct' | 'demolish' | 'cancel';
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
  'cancel',
];

export type ToolAction =
  | { readonly kind: 'blueprint'; readonly structure: StructureKind }
  | { readonly kind: 'designate'; readonly designation: DesignationKind }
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
  | 'rotate';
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
];

/** Top-left indicator items (UX-02): day + time; outdoor temperature + trend; indoor summary dot; ⚡ used / total. */
export type StatusItemId = 'dayTime' | 'outdoorTemp' | 'indoorTemp' | 'power';
export const STATUS_ITEM_IDS: readonly StatusItemId[] = ['dayTime', 'outdoorTemp', 'indoorTemp', 'power'];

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
  | 'rotate';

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

/** Hub tabs. P0 has only 시스템; P1a~P1c add 정착민 · 연구 · 생산 · 물자 · 연대기. */
export type HubTabId = 'system';
export const HUB_TAB_IDS: readonly HubTabId[] = ['system'];

/** Pages of the 시스템 tab. P0: 저장 · 개발자 (설정 · 지원 later). 개발자 only when HostConfig.debug.devTools. */
export type SystemPageId = 'save' | 'developer';
export const SYSTEM_PAGE_IDS: readonly SystemPageId[] = ['save', 'developer'];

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
  | { readonly kind: 'room'; readonly roomId: number };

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
