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
import type { ItemKindId } from '../sim/items/types';
import type {
  BlueprintKind,
  BuildingId,
  BuildingKindId,
  DesignationKind,
  GrowingCropId,
  MapObjectId,
  MapState,
  StockpilePriority,
  StructureKind,
  TerrainId,
  TileIndex,
  TilePos,
  ZoneKind,
} from '../sim/map/types';
import { MAP_OBJECT_IDS } from '../sim/map/types';
import type { RoomTempStatus } from '../sim/temp/types';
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

/**
 * Camera fling (src/render/camera.ts `stepInertia`, ARCH-16): the release velocity of a pure pan drag,
 * in screen CSS px per second, same sign as the finger movement (the content keeps moving with the finger).
 */
export interface CameraInertia {
  readonly vx: number;
  readonly vy: number;
}

export interface InertiaStep {
  readonly camera: CameraState;
  /** null once the fling has stopped (speed below ViewConfig.inertia.stopSpeed). */
  readonly inertia: CameraInertia | null;
}

// ---------------------------------------------------------------------------
// Gestures (src/render/gestures.ts) — pure pointer state machine
// ---------------------------------------------------------------------------

/**
 * What a single-pointer drag does: pan the camera (view mode) or paint-select tiles (build / command tool).
 * Fixed for the whole gesture at the first pointer down.
 */
export type DragMode = 'pan' | 'select';

/**
 * Which button started the gesture. Touch, pen and the left mouse button are 'primary'.
 * 'secondary' (right mouse) and 'middle' (wheel click) always pan when dragged, in every mode (desktop).
 * Space + left drag is 'primary' with DragMode 'pan' chosen by the app.
 */
export type PointerButton = 'primary' | 'secondary' | 'middle';

export interface PointerInput {
  readonly id: number;
  readonly sx: number;
  readonly sy: number;
  /** Event time in ms (PointerEvent.timeStamp). Used only for the fling velocity. */
  readonly t: number;
}

export type GesturePhase = 'idle' | 'pressed' | 'dragging' | 'selecting' | 'pinching' | 'cooldown';

export interface TrackedPointer {
  readonly id: number;
  readonly sx: number;
  readonly sy: number;
}

/** One position of the panning pointer (dragging phase), for the release velocity. */
export interface PanSample {
  readonly sx: number;
  readonly sy: number;
  readonly t: number;
}

export interface GestureState {
  readonly phase: GesturePhase;
  /** Tracked pointers (at most 2), in press order. */
  readonly pointers: readonly TrackedPointer[];
  /** Where / when the first pointer went down. */
  readonly startX: number;
  readonly startY: number;
  readonly startT: number;
  /** Drag behaviour of this gesture (G1: 'pan' whenever the button is not 'primary'). */
  readonly dragMode: DragMode;
  /** Button of the first pointer. */
  readonly button: PointerButton;
  /** Previous pinch distance (px) / midpoint, valid while phase === 'pinching'. */
  readonly pinchDistance: number;
  readonly pinchMidX: number;
  readonly pinchMidY: number;
  /**
   * Pan positions of the dragging phase, oldest first: every sample with
   * t >= newest.t - ViewConfig.inertia.sampleWindowMs (the newest is always kept).
   */
  readonly panSamples: readonly PanSample[];
}

export type GestureEvent =
  | { readonly kind: 'tap'; readonly sx: number; readonly sy: number }
  /** Right-click without a drag (desktop): the app treats it like ESC (UX v1 1.5-week controls). */
  | { readonly kind: 'secondaryTap'; readonly sx: number; readonly sy: number }
  | { readonly kind: 'pan'; readonly dx: number; readonly dy: number }
  /** A pure pan drag was released while moving: start camera inertia with this velocity (px / s). */
  | { readonly kind: 'fling'; readonly vx: number; readonly vy: number }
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
// Level of detail (src/render/visuals/index.ts `lodForZoom`)
// ---------------------------------------------------------------------------

/**
 * 'detailed' = the shaped Canvas 2D visuals; 'simple' = flat colour blocks / dots for the strategic
 * overview (zoom < ViewConfig.lod.simpleBelowZoom).
 */
export type LodLevel = 'detailed' | 'simple';
export const LOD_LEVELS: readonly LodLevel[] = ['detailed', 'simple'];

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
  readonly carrying: ItemKindId | null;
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

/**
 * MAP-03 natural objects drawn per tile (layer 4). The 2x2 orbital beam node (MAP-10) is the one multi-tile object: it
 * is drawn once per footprint through `VisualRegistry.orbitalBeamNode` (MAP-16), never per tile.
 */
export type TileObjectId = Exclude<MapObjectId, 'orbitalBeamNode'>;
export const TILE_OBJECT_IDS: readonly TileObjectId[] = MAP_OBJECT_IDS.filter(
  (id): id is TileObjectId => id !== 'orbitalBeamNode',
);

/**
 * Draws one MAP-10 orbital beam node covering the `w` x `h` tiles from its top-left anchor (x, y): the footprint of
 * getOrbitalBeamNodeFootprints (MAP-16) — 2x2, or 1x1 for a legacy node migrated from a v7 save (WLD-88).
 */
export type FootprintDrawer = (env: DrawEnv, x: number, y: number, w: number, h: number) => void;

export interface VisualRegistry {
  /** Layer 1 — ground. */
  readonly terrain: Readonly<Record<TerrainId, TileDrawer>>;
  /** Layer 2 — completed floor structure. */
  readonly floor: TileDrawer;
  /** Layer 2 — completed power wire (MAP-55), drawn over floors. */
  readonly wire: TileDrawer;
  /** Layer 2 — tint of a tile that belongs to an indoor room (MAP-40). */
  readonly indoorRoom: TileDrawer;
  /**
   * Layer 2 — W2-2 growing crop on a tile (FOOD-10~12, world.cropsByTile), drawn after floors / wires / indoor tint:
   * growth 0..1 (>= 1 = ready to harvest), frost 0..1 (frost-bitten tint).
   */
  readonly crop: (env: DrawEnv, x: number, y: number, crop: GrowingCropId, growth: number, frost: number) => void;
  /**
   * Layer 2 (after floors / wires / indoor tint / crops) — one orbital beam node, a flush ground pad (MAP-10). The renderer
   * calls it exactly once per footprint of getOrbitalBeamNodeFootprints that intersects the view (ARCH-16: never once per
   * footprint tile); node tiles get no object drawer and no object shadow. Canvas 2D placeholder until the PR-2.5B art.
   */
  readonly orbitalBeamNode: FootprintDrawer;
  /** Layer 3 — shadows. */
  readonly shadow: {
    readonly object: TileDrawer;
    readonly building: TileDrawer;
    readonly colonist: (env: DrawEnv, pos: Vec2) => void;
  };
  /** Layer 4 (depth sorted) — the per-tile natural / map objects (every MapObjectId but the orbital beam node). */
  readonly objects: Readonly<Record<TileObjectId, TileDrawer>>;
  /**
   * Layer 4 (depth sorted) — W2-2 (FOOD-20) a berry bush without ripe berries: world.berryRegrowByTile[tile] > tick.
   * Drawn instead of objects.berryBush on that tile (same object shadow); a ready bush keeps objects.berryBush.
   */
  readonly berryBushRegrowing: TileDrawer;
  /**
   * Layer 4 (depth sorted) — completed building-layer structures, keyed by structure kind (ARCH-18). The renderer
   * draws (and casts a building shadow for) every `structures.building` cell whose kind has an entry here and never
   * names structure ids itself; every building-layer kind of `buildConfig` must have an entry.
   */
  readonly buildings: Readonly<Partial<Record<StructureKind, TileDrawer>>>;
  /**
   * Layer 4 (depth sorted, at the footprint's bottom row) — a completed building (MAP-51) covering the `w` x `h`
   * tiles from its anchor (x, y) (rotated size). One drawer for every kind (placeholder visuals until W2-1~5).
   */
  readonly facility: (env: DrawEnv, x: number, y: number, w: number, h: number, kind: BuildingKindId) => void;
  /** Layer 4 (depth sorted) — ground item stack. */
  readonly groundItem: (env: DrawEnv, x: number, y: number, itemKind: ItemKindId, amount: number) => void;
  /** Layer 4 (depth sorted) — colonist at its interpolated position. */
  readonly colonist: (env: DrawEnv, pos: Vec2, look: ColonistLook) => void;
  /** Layer 5 — completed roof (drawn faintly over everything). */
  readonly roof: TileDrawer;
  /**
   * Layer 5 — blueprint on one tile; progress = workDone / required work, 0..1. A building blueprint is drawn on every
   * tile of its footprint.
   */
  readonly blueprint: (env: DrawEnv, x: number, y: number, kind: BlueprintKind, progress: number) => void;
  /** Layer 5 — harvest / demolish designation marker. */
  readonly designation: Readonly<Record<DesignationKind, TileDrawer>>;
  /** Layer 5 — two-step build preview (green = valid, red = invalid). */
  readonly preview: (env: DrawEnv, x: number, y: number, valid: boolean) => void;
  /** Layer 5 — selection ring around the selected colonist. */
  readonly selection: (env: DrawEnv, pos: Vec2) => void;
  /** Layer 5 — remaining path of the selected colonist (first point = its interpolated position). */
  readonly path: (env: DrawEnv, points: readonly Vec2[]) => void;
  /**
   * Layer 5 — W2-1 lens overlays (UX-04) and facility placement sides (UX-07), drawn after `preview` / `selection` /
   * `path`. The simplified (strategic) registry draws colour only: its `roomLabel` draws nothing.
   */
  readonly lens: {
    /** Power lens: one visible conducting tile of a net with `status`. */
    readonly netTile: (env: DrawEnv, x: number, y: number, status: PowerNetStatus) => void;
    /** Power lens: a building mark over its footprint bounding box (top-left x, y; size w x h). */
    readonly building: (env: DrawEnv, x: number, y: number, w: number, h: number, state: PowerLensState) => void;
    /** Temperature lens: one visible tile of an indoor room, tinted by band. */
    readonly roomTile: (env: DrawEnv, x: number, y: number, band: TempBand) => void;
    /** Temperature lens: the room's number label at its label tile (shows Math.round(tempC); no unit text). */
    readonly roomLabel: (env: DrawEnv, x: number, y: number, tempC: number, band: TempBand) => void;
    /**
     * W2-2 zone lens (UX-04, P1a-01/03): one visible zone tile — stockpile tinted by priority, growing tinted by crop
     * (null crop = fallow). The simplified (strategic) registry draws the same colours (ARCH-16).
     */
    readonly zoneTile: (env: DrawEnv, x: number, y: number, zone: ZoneKind, priority: StockpilePriority | null, crop: GrowingCropId | null) => void;
    /** Wall-embedded placement side marker: front = blue arrow, back = red arrow. */
    readonly embedSide: (env: DrawEnv, x: number, y: number, side: 'front' | 'back') => void;
  };
}

// ---------------------------------------------------------------------------
// Renderer (src/render/renderer.ts)
// ---------------------------------------------------------------------------

export interface PreviewMark {
  readonly x: number;
  readonly y: number;
  readonly valid: boolean;
}

/** UX-04 power lens building colour (W2-1). */
export type PowerLensState = 'producing' | 'consuming' | 'shed' | 'broken' | 'off' | 'idle' | 'battery';
export const POWER_LENS_STATES: readonly PowerLensState[] = ['producing', 'consuming', 'shed', 'broken', 'off', 'idle', 'battery'];

/** A power net with a shed consumer is in deficit. */
export type PowerNetStatus = 'ok' | 'deficit';

/** Temperature colour band against TempConfig.comfort: below min / inside / above max. */
export type TempBand = 'cold' | 'comfort' | 'hot';

export interface PowerLensBuilding {
  readonly id: BuildingId;
  readonly anchor: TileIndex;
  /** Footprint tiles (row-major). */
  readonly tiles: readonly TileIndex[];
  readonly state: PowerLensState;
}

/** UX-04 power lens: conducting tiles tinted per net status + building state marks. */
export interface PowerLensOverlay {
  readonly kind: 'power';
  /** WorldState.powerGrid.netByTile (-1 = not conducting). */
  readonly netByTile: Int32Array;
  /** Indexed by net id. */
  readonly netStatus: readonly PowerNetStatus[];
  readonly buildings: readonly PowerLensBuilding[];
}

export interface TempLensRoom {
  readonly roomId: number;
  /** Tile that carries the number label (base zoom; strategic zoom shows the colour only). */
  readonly labelTile: TileIndex;
  /** Unrounded room temperature (the label shows Math.round). */
  readonly tempC: number;
  readonly band: TempBand;
  readonly status: RoomTempStatus;
}

/** UX-04 temperature lens: every indoor room tinted by band, number label at labelTile. */
export interface TempLensOverlay {
  readonly kind: 'temp';
  readonly rooms: readonly TempLensRoom[];
}

/** W2-2 zone lens tile (structurally a subset of the UI's ZoneLensTile, so the app passes those through). */
export interface ZoneLensMark {
  readonly tile: TileIndex;
  readonly kind: ZoneKind;
  /** Stockpile priority, null for a growing zone. */
  readonly priority: StockpilePriority | null;
  /** Growing crop (null = fallow), null for a stockpile. */
  readonly crop: GrowingCropId | null;
}

/** UX-04 zone lens (W2-2): every listed tile drawn through registry.lens.zoneTile when visible. */
export interface ZoneLensOverlay {
  readonly kind: 'zone';
  readonly tiles: readonly ZoneLensMark[];
}

export type LensOverlay = PowerLensOverlay | TempLensOverlay | ZoneLensOverlay;

export interface OverlayState {
  readonly preview: readonly PreviewMark[];
  readonly selectedColonistId: ColonistId | null;
  /** Active lens (UX-04), null = none. */
  readonly lens: LensOverlay | null;
  /** Wall-embedded facility placement (UX-07): front side (blue arrow) / back side (red arrow); null = none. */
  readonly embedSides: { readonly front: TilePos | null; readonly back: TilePos | null } | null;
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

// ---------------------------------------------------------------------------
// Static terrain cache (src/render/terrainCache.ts, ARCH-16, W2-0)
// ---------------------------------------------------------------------------

/** An offscreen drawing surface (a canvas) made by the app layer. */
export interface CacheSurface {
  readonly ctx: CanvasRenderingContext2D;
  /** What `drawImage` reads (the surface canvas). */
  readonly image: CanvasImageSource;
  readonly widthPx: number;
  readonly heightPx: number;
}

/** Creates a surface of the given pixel size (DOM / OffscreenCanvas lives in the app layer). */
export type CacheSurfaceFactory = (widthPx: number, heightPx: number) => CacheSurface;

/**
 * Pre-drawn terrain + completed floors of the whole map on one surface at `pxPerTile` cache px per tile, drawn
 * through a cache Projection (createCacheProjection) with the registry's `terrain` / `floor` drawers.
 */
export interface TerrainCache {
  readonly pxPerTile: number;
  /**
   * The surface for `map` drawn with `registry`. It is (re)drawn only when one of these changed since the last call:
   * `map.terrain` reference, `map.structures.floor` reference, map width / height, `registry.terrain` /
   * `registry.floor` reference. A size change makes a new surface through the factory.
   */
  surfaceFor(map: MapState, registry: VisualRegistry): CacheSurface;
  /** Number of times a surface has been drawn so far (diagnostics / tests). */
  buildCount(): number;
}

/** Fixed depth layers (ARCH-16), drawn in this order. */
export type RenderLayer = 'ground' | 'floor' | 'shadow' | 'depth' | 'overlay';
export const RENDER_LAYERS: readonly RenderLayer[] = ['ground', 'floor', 'shadow', 'depth', 'overlay'];
