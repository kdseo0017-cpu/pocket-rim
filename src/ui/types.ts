/**
 * UI contract (ARCH-15, ARCH-17). UI code reads WorldState and emits SimCommands; it never mutates state.
 * Player-facing text lives only in src/ui/i18n/ko.ts, icons only in src/ui/icons.ts.
 */

import type { DesignationKind, StructureKind, TilePos } from '../sim/map/types';
import type { ResourceId } from '../sim/map/types';

// ---------------------------------------------------------------------------
// Modes and tools (two-step build / designate)
// ---------------------------------------------------------------------------

/** select = default (tap colonist, tap tile to move it). build / designate open a tool tray. */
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
// HUD
// ---------------------------------------------------------------------------

export type SignalLevel = 'green' | 'yellow' | 'red';

/** Field HUD buttons (icon only, ARCH-15). Long press shows the ko.ts tip. */
export type HudButtonId =
  | 'modeSelect'
  | 'modeBuild'
  | 'modeDesignate'
  | 'speed'
  | 'pause'
  | 'undo'
  | 'confirm'
  | 'clear'
  | 'zoom'
  | 'debug'
  | 'save';
export const HUD_BUTTON_IDS: readonly HudButtonId[] = [
  'modeSelect',
  'modeBuild',
  'modeDesignate',
  'speed',
  'pause',
  'undo',
  'confirm',
  'clear',
  'zoom',
  'debug',
  'save',
];

/** Top status bar items (icon + number + signal). */
export type StatusItemId = ResourceId | 'day' | 'clock' | 'rooms';

/** Sheets (text allowed inside an opened sheet, ARCH-15). */
export type SheetId = 'debug' | 'save';
export const SHEET_IDS: readonly SheetId[] = ['debug', 'save'];

/** Every icon in src/ui/icons.ts. */
export type IconId =
  | ToolId
  | ResourceId
  | 'modeSelect'
  | 'modeBuild'
  | 'modeDesignate'
  | 'speed'
  | 'pause'
  | 'play'
  | 'undo'
  | 'confirm'
  | 'clear'
  | 'zoomTactical'
  | 'zoomDefault'
  | 'zoomStrategic'
  | 'debug'
  | 'save'
  | 'day'
  | 'clock'
  | 'room'
  | 'close'
  | 'rotate';

/**
 * One SVG icon: path data for a 24x24 viewBox. Rendered as
 * <svg viewBox="0 0 24 24"><path d=... /></svg> with `currentColor` (stroke, or fill when `filled`).
 */
export interface IconDef {
  readonly paths: readonly string[];
  readonly filled: boolean;
}
