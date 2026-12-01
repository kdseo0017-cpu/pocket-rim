/**
 * Render contract (ARCH-16). The renderer and the pointer/touch input only READ simulation state
 * (ARCH-01, ARCH-12): no function here returns or mutates a WorldState.
 *
 * Coordinates:
 * - tile space: continuous (x, y) in tiles; tile (tx, ty) covers [tx, tx+1) x [ty, ty+1).
 *   Colonist positions are already continuous (tile centre = tx + 0.5).
 * - screen space: CSS pixels of the canvas element, origin top-left.
 * The ONLY bridge between the two is a `Projection` (no `x * tileSize` anywhere else).
 */

import type { ZoomPresetId } from '../data/viewConfig';
import type { DesignationKind, MapObjectId, ResourceId, StructureKind, TerrainId } from '../sim/map/types';
import type { ColonistId, LifeState, Vec2, WorldState } from '../sim/world/types';

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

/** Canvas size in CSS pixels. */
export interface Viewport {
  readonly width: number;
  readonly height: number;
}

/** Map size in tiles. */
export interface MapSize {
  readonly width: number;
  readonly height: number;
}

export interface ScreenPoint {
  readonly sx: number;
  readonly sy: number;
}

/** Inclusive integer tile range. */
export interface TileBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/**
 * Tile <-> screen mapping. MVP: top-down (`createTopDownProjection`). A 2.5D renderer replaces only this.
 */
export interface Projection {
  /** Continuous tile point -> screen point. */
  tileToScreen(x: number, y: number): ScreenPoint;
  /** Screen point -> continuous tile point (exact inverse of tileToScreen). */
  screenToTile(sx: number, sy: number): Vec2;
  /** A length in tiles -> screen px. For SIZES only (radii, line widths), never for positions. */
  lengthToScreen(tiles: number): number;
}

// ---------------------------------------------------------------------------
// Camera (src/render/camera.ts)
// ---------------------------------------------------------------------------

export interface CameraState {
  /** Tile-space point shown at the viewport centre. */
  readonly centerX: number;
  readonly centerY: number;
  /** Screen CSS px per tile. */
  readonly zoom: number;
  /** Preset the zoom came from; null after a free pinch / wheel zoom. */
  readonly preset: ZoomPresetId | null;
}

// ---------------------------------------------------------------------------
// Gestures (src/render/gestures.ts) — pure pointer state machine
// ---------------------------------------------------------------------------

/** What a single-finger drag does: pan the camera (default mode) or select tiles (build / designate tool). */
export type DragMode = 'pan' | 'select';

export interface PointerInput {
  readonly id: number;
  readonly sx: number;
  readonly sy: number;
}

export type GesturePhase = 'idle' | 'pressed' | 'dragging' | 'selecting' | 'pinching' | 'cooldown';

export interface TrackedPointer {
  readonly id: number;
  readonly sx: number;
  readonly sy: number;
}

export interface GestureState {
  readonly phase: GesturePhase;
  /** Tracked pointers (at most 2), in press order. */
  readonly pointers: readonly TrackedPointer[];
  /** Where the first pointer went down. */
  readonly startX: number;
  readonly startY: number;
  /** Previous pinch distance (px) / midpoint, valid while phase === 'pinching'. */
  readonly pinchDistance: number;
  readonly pinchMidX: number;
  readonly pinchMidY: number;
}

export type GestureEvent =
  | { readonly kind: 'tap'; readonly sx: number; readonly sy: number }
  | { readonly kind: 'pan'; readonly dx: number; readonly dy: number }
  | { readonly kind: 'pinch'; readonly factor: number; readonly anchor: ScreenPoint }
  | { readonly kind: 'selectStart'; readonly sx: number; readonly sy: number }
  | { readonly kind: 'selectMove'; readonly sx: number; readonly sy: number }
  | { readonly kind: 'selectEnd'; readonly sx: number; readonly sy: number }
  | { readonly kind: 'selectCancel' };

export interface GestureResult {
  readonly state: GestureState;
  readonly events: readonly GestureEvent[];
}

// ---------------------------------------------------------------------------
// Visual registry (src/render/visuals/) — ARCH-16: every "what does X look like" lives here
// ---------------------------------------------------------------------------

/** What the colonist is doing, for its look (WLD job FSM -> visual state). */
export type ColonistActivity = 'idle' | 'moving' | 'working' | 'hauling';

export interface ColonistLook {
  readonly id: ColonistId;
  /** Index in world.colonistIds (stable colour). */
  readonly index: number;
  readonly activity: ColonistActivity;
  /** Resource carried right now, or null. */
  readonly carrying: ResourceId | null;
  readonly life: LifeState;
  readonly selected: boolean;
}

export interface DrawEnv {
  readonly ctx: CanvasRenderingContext2D;
  readonly projection: Projection;
  /** Animation clock (ms). */
  readonly timeMs: number;
}

/** Draws something that occupies tile (x, y). */
export type TileDrawer = (env: DrawEnv, x: number, y: number) => void;

export interface VisualRegistry {
  /** Layer 1 — ground. */
  readonly terrain: Readonly<Record<TerrainId, TileDrawer>>;
  /** Layer 2 — completed floor structure. */
  readonly floor: TileDrawer;
  /** Layer 2 — tint of a tile that belongs to an indoor room (MAP-40). */
  readonly indoorRoom: TileDrawer;
  /** Layer 3 — shadows. */
  readonly shadow: {
    readonly object: TileDrawer;
    readonly building: TileDrawer;
    readonly colonist: (env: DrawEnv, pos: Vec2) => void;
  };
  /** Layer 4 (depth sorted) — the 7 natural / map objects. */
  readonly objects: Readonly<Record<MapObjectId, TileDrawer>>;
  /** Layer 4 (depth sorted) — completed building-layer structures. */
  readonly buildings: Readonly<Record<'wall' | 'door', TileDrawer>>;
  /** Layer 4 (depth sorted) — ground item stack. */
  readonly groundItem: (env: DrawEnv, x: number, y: number, resource: ResourceId, amount: number) => void;
  /** Layer 4 (depth sorted) — colonist at its interpolated position. */
  readonly colonist: (env: DrawEnv, pos: Vec2, look: ColonistLook) => void;
  /** Layer 5 — completed roof (drawn faintly over everything). */
  readonly roof: TileDrawer;
  /** Layer 5 — blueprint; progress = workDone / required work, 0..1. */
  readonly blueprint: (env: DrawEnv, x: number, y: number, kind: StructureKind, progress: number) => void;
  /** Layer 5 — harvest / demolish designation marker. */
  readonly designation: Readonly<Record<DesignationKind, TileDrawer>>;
  /** Layer 5 — two-step build preview (green = valid, red = invalid). */
  readonly preview: (env: DrawEnv, x: number, y: number, valid: boolean) => void;
  /** Layer 5 — selection ring around the selected colonist. */
  readonly selection: (env: DrawEnv, pos: Vec2) => void;
  /** Layer 5 — remaining path of the selected colonist (first point = its interpolated position). */
  readonly path: (env: DrawEnv, points: readonly Vec2[]) => void;
}

// ---------------------------------------------------------------------------
// Renderer (src/render/renderer.ts)
// ---------------------------------------------------------------------------

export interface PreviewMark {
  readonly x: number;
  readonly y: number;
  readonly valid: boolean;
}

export interface OverlayState {
  readonly preview: readonly PreviewMark[];
  readonly selectedColonistId: ColonistId | null;
}

export interface RenderFrame {
  readonly prevWorld: WorldState;
  readonly currWorld: WorldState;
  /** Interpolation factor in [0, 1] between prevWorld and currWorld. */
  readonly alpha: number;
  readonly projection: Projection;
  readonly viewport: Viewport;
  /** window.devicePixelRatio (canvas backing store scale). */
  readonly dpr: number;
  readonly overlay: OverlayState;
  readonly timeMs: number;
}

/** Fixed depth layers (ARCH-16), drawn in this order. */
export type RenderLayer = 'ground' | 'floor' | 'shadow' | 'depth' | 'overlay';
export const RENDER_LAYERS: readonly RenderLayer[] = ['ground', 'floor', 'shadow', 'depth', 'overlay'];
