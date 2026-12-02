/**
 * Camera / input / HUD presentation settings (ARCH-15, ARCH-16, UX v1). Not simulation balance.
 * Self-contained types (ARCH-01: src/data imports no render / ui code).
 *
 * [F] ARCH-15: touch targets >= 44 px, HUD <= 20% of the screen, menu labels <= 4 characters.
 * [F] 1.5-week director decisions (2026-12-01, 128×128 map, PR-C):
 *     - 3 zoom presets reached only through the [렌즈] preset buttons, free pinch / wheel zoom in between
 *       (no magnetic snap): tactical = defence line + enemy marksmen, >= 22 tiles across;
 *       base = act-1 base body + gate semicircle; strategic = about 6 px per tile wide overview
 *       with simplified icon / colour-block visuals (LOD).
 *     - minZoom lowered to the 5~6 px range.
 *     - inertia (fling) only for pure camera panning; never for build / command paint drags.
 * [T] Tunable (Claude proposal 2026-12-02, director confirmation pending):
 *     presets 32 / 20 / 6 px per tile, zoom range 5..64, LOD below 10 px per tile, 2-tile edge overscroll,
 *     8 px drag threshold, 450 ms long press, 300 ms double tap, 1.5-tile interpolation snap,
 *     0.75-tile colonist pick radius, fling sampling / friction, resource signal thresholds.
 */

/** Three camera zoom presets: tactical (closest) / base / strategic (overview). */
export type ZoomPresetId = 'tactical' | 'base' | 'strategic';
export const ZOOM_PRESET_IDS: readonly ZoomPresetId[] = ['tactical', 'base', 'strategic'];

export interface ViewConfig {
  /** Screen CSS px per tile for each preset. */
  readonly zoomPresets: Readonly<Record<ZoomPresetId, number>>;
  /** Free zoom (pinch / wheel) range, CSS px per tile. */
  readonly minZoom: number;
  readonly maxZoom: number;
  /** Tiles the view may scroll past each map edge (so tiles under the HUD can be reached). */
  readonly edgeMarginTiles: number;
  /** Mouse wheel: zoom factor = wheelZoomBase ^ (-deltaY / 100). */
  readonly wheelZoomBase: number;
  /** Pointer travel (CSS px) after which a press becomes a drag instead of a tap. */
  readonly dragThresholdPx: number;
  /** Press duration (ms) that opens a long-press tooltip on a HUD element (tooltip only, UX-15). */
  readonly longPressMs: number;
  /** A second tap on the same roster portrait within this time (ms) is a double tap (camera follow, UX-03). */
  readonly doubleTapMs: number;
  /** Interpolation: a unit that moved farther than this (tiles) in one tick is snapped, not lerped. */
  readonly snapDistanceTiles: number;
  /** A tap selects the nearest colonist within this distance (tiles) of the tapped point. */
  readonly pickRadiusTiles: number;
  /** Level of detail (strategic overview). */
  readonly lod: {
    /** Zoom (px per tile) strictly below which the simplified visual registry is used. */
    readonly simpleBelowZoom: number;
    /** Minimum on-screen radius (px) of a colonist dot in the simplified visuals. */
    readonly unitMinRadiusPx: number;
  };
  /** Camera fling (inertia) after a pure pan drag is released. Speeds in screen px per second. */
  readonly inertia: {
    /** Only pan samples this recent (ms before the release) count for the release velocity. */
    readonly sampleWindowMs: number;
    /** A release slower than this does not fling. */
    readonly minFlingSpeed: number;
    /** Release speeds above this are scaled down to it (direction kept). */
    readonly maxFlingSpeed: number;
    /** Exponential friction: velocity *= exp(-friction * seconds). */
    readonly friction: number;
    /** The fling stops once its speed falls below this. */
    readonly stopSpeed: number;
    /** One inertia step never integrates more than this many ms (tab switch / frame spike guard). */
    readonly maxStepMs: number;
  };
  readonly hud: {
    readonly minTouchTargetPx: number;
    /** Maximum fraction of the viewport area covered by the field HUD. */
    readonly maxScreenRatio: number;
    /** Maximum characters of a menu tile / tab label. */
    readonly menuLabelMaxChars: number;
  };
  /** 3-colour status signals (green / yellow / red). */
  readonly signals: {
    /** Resource amount: >= yellowBelow green, >= redBelow yellow, otherwise red. */
    readonly resource: { readonly yellowBelow: number; readonly redBelow: number };
  };
}

export const VIEW_CONFIG: ViewConfig = {
  zoomPresets: { tactical: 32, base: 20, strategic: 6 },
  minZoom: 5,
  maxZoom: 64,
  edgeMarginTiles: 2,
  wheelZoomBase: 1.2,
  dragThresholdPx: 8,
  longPressMs: 450,
  doubleTapMs: 300,
  snapDistanceTiles: 1.5,
  pickRadiusTiles: 0.75,
  lod: {
    simpleBelowZoom: 10,
    unitMinRadiusPx: 3,
  },
  inertia: {
    sampleWindowMs: 100,
    minFlingSpeed: 150,
    maxFlingSpeed: 4000,
    friction: 5,
    stopSpeed: 20,
    maxStepMs: 50,
  },
  hud: {
    minTouchTargetPx: 44,
    maxScreenRatio: 0.2,
    menuLabelMaxChars: 4,
  },
  signals: {
    resource: { yellowBelow: 10, redBelow: 1 },
  },
};
