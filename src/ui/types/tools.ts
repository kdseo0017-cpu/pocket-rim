import type { DesignationKind, StructureKind, TilePos } from '../../sim/map/types';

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
 * W2-2 (P1a-03): `forage` [채집] in the designate tray. Overhaul R0 (MAP-91 / WLD-167): the [구역] category
 * (stockpile / growing / zoneErase) is deleted with zones.
 */
export type ToolId =
  /** PR-S S2 [방어 ▸] category (FORT_TOOL_IDS, viewConfig): 2-thick wood rampart line, 2×2 wood gate, upgrade. */
  | 'rampart'
  | 'gate'
  | 'fortUpgrade'
  | 'wall'
  | 'door'
  | 'floor'
  | 'roof'
  | 'wire'
  /** Overhaul R3 MAP-110 card-row tile tools (FOOD_STRUCTURE_TOOL_IDS, viewConfig): no direct tray slot. */
  | 'riceField'
  | 'sweetPotatoField'
  | 'storageRack'
  | 'freezerRack'
  | 'mushroomRack'
  | 'mine'
  | 'chop'
  | 'deconstruct'
  | 'demolish'
  | 'forage'
  | 'cancel';
export const TOOL_IDS: readonly ToolId[] = [
  'rampart',
  'gate',
  'fortUpgrade',
  'wall',
  'door',
  'floor',
  'roof',
  'wire',
  'riceField',
  'sweetPotatoField',
  'storageRack',
  'freezerRack',
  'mushroomRack',
  'mine',
  'chop',
  'deconstruct',
  'demolish',
  'forage',
  'cancel',
];

export type ToolAction =
  | { readonly kind: 'blueprint'; readonly structure: StructureKind }
  | { readonly kind: 'designate'; readonly designation: DesignationKind }
  /** Removes blueprints (every layer) and designations on the tiles. */
  | { readonly kind: 'cancel' }
  /** PR-S S2 WLD-157: adds the next material tier to completed ramparts / gates (upgradeStructures, MAP-78). */
  | { readonly kind: 'upgrade' };

/**
 * Drag selection shape: filled rectangle, or its perimeter (walls 1 tile, ramparts ViewConfig.lineHandles.thickness
 * tiles thick), or PR-S S2 `block2` = one 2×2 block at the end tile (the gate stamp — it replaces the selection).
 */
export type SelectionShape = 'filled' | 'outline' | 'block2';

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
  /**
   * PR-S S2: outward edges (CARDINAL_BIT mask, MAP-77 computeOutwardMasks — the same result the command gets) of a
   * valid rampart / gate preview tile; absent = none.
   */
  readonly outward?: number;
}

/** Two-step selection: tiles picked (stage 1) waiting for the confirm button (stage 2). */
export interface ToolSelection {
  readonly tool: ToolId;
  readonly tiles: readonly TilePos[];
}
