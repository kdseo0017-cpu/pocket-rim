import type { DesignationKind, StructureKind, TilePos, ZoneKind } from '../../sim/map/types';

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
