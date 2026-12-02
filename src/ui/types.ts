/**
 * UI contract (ARCH-15, ARCH-17). UI code reads WorldState and emits SimCommands; it never mutates state.
 * Player-facing text lives only in src/ui/i18n/ko.ts, icons only in src/ui/icons.ts.
 */

import type {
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

export type ToolId = 'wall' | 'door' | 'floor' | 'roof' | 'mine' | 'chop' | 'deconstruct' | 'demolish' | 'cancel';
export const TOOL_IDS: readonly ToolId[] = [
  'wall',
  'door',
  'floor',
  'roof',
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
  | 'clear';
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
];

/** Top-left indicator items (UX-02; P0: integrated day + time only). */
export type StatusItemId = 'dayTime';
export const STATUS_ITEM_IDS: readonly StatusItemId[] = ['dayTime'];

/** Current-speed icons (UX-06): one per WorldConfig.speedOptions entry. */
export type SpeedIconId = 'speed1' | 'speed3' | 'speed6' | 'speed12';
export const SPEED_ICON_IDS: readonly SpeedIconId[] = ['speed1', 'speed3', 'speed6', 'speed12'];

/** Every icon in src/ui/icons.ts. */
export type IconId =
  | ToolId
  | ResourceId
  | SpeedIconId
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

/** What the bottom slim sheet shows: a colonist (roster / field tap) or a natural object (field tap). */
export type TargetRef =
  | { readonly kind: 'colonist'; readonly id: ColonistId }
  | { readonly kind: 'object'; readonly tile: TileIndex };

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

/** Decision of a tap in the default view / select state (src/ui/targets.ts `viewTap`). */
export type ViewTapResult =
  | { readonly kind: 'selectColonist'; readonly id: ColonistId }
  | { readonly kind: 'openObject'; readonly tile: TileIndex }
  | { readonly kind: 'move'; readonly id: ColonistId; readonly tile: TilePos }
  | { readonly kind: 'deselect' }
  | { readonly kind: 'none' };

export interface ViewTapInput {
  /** pickColonist at the tapped point (null = no colonist within the pick radius). */
  readonly picked: ColonistId | null;
  /** Tapped tile, null outside the map. */
  readonly tile: TilePos | null;
  /** Index of the tapped tile when it holds an object with a sheet (objectSheetModel !== null), else null. */
  readonly objectTile: TileIndex | null;
  /** Current sheet target. */
  readonly target: TargetRef | null;
}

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
  /** A colonist or object is selected (slim sheet open). */
  readonly hasTarget: boolean;
  readonly mode: ModeId;
}

/** One ESC press undoes exactly one level, in this order. */
export type EscapeAction = 'closeHub' | 'closeLens' | 'cancelDrag' | 'clearTiles' | 'deselect' | 'exitMode' | 'none';
