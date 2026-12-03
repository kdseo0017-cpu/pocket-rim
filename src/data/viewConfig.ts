/**
 * Camera / input / HUD presentation settings (ARCH-15, ARCH-16, UX v1). Not simulation balance.
 * Self-contained types (ARCH-01: src/data imports no render / ui code).
 *
 * [F] ARCH-15: touch targets >= 44 px, HUD <= 20% of the screen, menu labels <= 4 characters.
 * [F] 1.5-week director decisions (2026-12-01, PR-C; revised 2026-12-02, PR-D for the 160×120 map):
 *     - 3 zoom presets reached only through the [렌즈] preset buttons, free pinch / wheel zoom in between
 *       (no magnetic snap): tactical = defence line + enemy marksmen, >= 22 tiles across;
 *       base = act-1 base body + gate semicircle; strategic = 'fitMapWidth' — the whole map width exactly fills the
 *       screen width (852 px -> 5.325 px, 780 px -> 4.875 px per tile, no black side bars) with simplified
 *       icon / colour-block visuals (LOD). (PR-C had a fixed 6 px.)
 *     - minZoom 4.5 (PR-D, was 5) so the 780 px fit-width zoom is reachable.
 *     - inertia (fling) only for pure camera panning; never for build / command paint drags.
 * [T] Tunable (Claude proposal 2026-12-02, director confirmation pending):
 *     presets 32 / 20 px per tile, max zoom 64, LOD below 10 px per tile, 2-tile edge overscroll,
 *     8 px drag threshold, 450 ms long press, 300 ms double tap, 1.5-tile interpolation snap,
 *     0.75-tile colonist pick radius, fling sampling / friction, resource signal thresholds.
 * [T] W2-0 (Claude proposal 2026-12-02): static terrain cache at 8 cache px per tile (160x120 -> 1280x960 surface).
 * [F] W2-1 (director instruction 2026-12-03, UX-04 / UX-07): two lenses (power / temp, one at a time) and the facility
 *     catalog half-sheet sections 전력 · 생활/온도 · 생산/저장; placing a power facility opens the power lens and a
 *     living / temperature facility the temp lens.
 */

import type { BuildingKindId } from '../sim/map/types';

/** Three camera zoom presets: tactical (closest) / base / strategic (overview). */
export type ZoomPresetId = 'tactical' | 'base' | 'strategic';
export const ZOOM_PRESET_IDS: readonly ZoomPresetId[] = ['tactical', 'base', 'strategic'];

/**
 * Zoom of one preset: a fixed number of screen CSS px per tile, or 'fitMapWidth' = viewport width / map width
 * (the whole map width on screen, centred horizontally — no black side bars). Always clamped to [minZoom, maxZoom].
 */
export type ZoomPresetSpec = number | 'fitMapWidth';

/** UX-04 information lenses (one at a time): power net / room temperatures. */
export type LensId = 'power' | 'temp';
export const LENS_IDS: readonly LensId[] = ['power', 'temp'];

/** UX-07 facility catalog half-sheet sections, in sheet order. */
export type FacilityCategoryId = 'power' | 'livingTemp' | 'production';
export const FACILITY_CATEGORY_IDS: readonly FacilityCategoryId[] = ['power', 'livingTemp', 'production'];

export interface FacilityCategorySpec {
  /** Buildings of the section, in tile order (every BuildingKindId appears in exactly one section). */
  readonly kinds: readonly BuildingKindId[];
  /** Lens opened automatically while placing a building of this section (null = keep the current lens). */
  readonly lens: LensId | null;
}

export interface ViewConfig {
  /** Zoom of each preset (see ZoomPresetSpec; resolved by render/camera.ts `presetZoom`). */
  readonly zoomPresets: Readonly<Record<ZoomPresetId, ZoomPresetSpec>>;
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
  /**
   * ARCH-16 static terrain cache (W2-0, 160x120 strategic zoom at 60fps): terrain + floors pre-drawn once on an
   * offscreen surface at `pxPerTile` cache px per tile and blitted with drawImage. The app uses it for the
   * simplified (strategic) LOD, where the whole map can be on screen; the detailed LOD draws visible tiles directly.
   */
  readonly terrainCache: {
    readonly pxPerTile: number;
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
  /** UX-07 facility catalog (W2-1). */
  readonly facilityCatalog: Readonly<Record<FacilityCategoryId, FacilityCategorySpec>>;
  /** 3-colour status signals (green / yellow / red). */
  readonly signals: {
    /** Resource amount: >= yellowBelow green, >= redBelow yellow, otherwise red. */
    readonly resource: { readonly yellowBelow: number; readonly redBelow: number };
  };
}

export const VIEW_CONFIG: ViewConfig = {
  zoomPresets: { tactical: 32, base: 20, strategic: 'fitMapWidth' },
  minZoom: 4.5,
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
  terrainCache: {
    pxPerTile: 8,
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
  facilityCatalog: {
    power: { kinds: ['powerPanel', 'woodGenerator', 'solarPanel', 'battery'], lens: 'power' },
    livingTemp: { kinds: ['heater', 'cooler', 'vent', 'lamp', 'bed', 'table'], lens: 'temp' },
    production: { kinds: ['electricStove', 'researchBench'], lens: null },
  },
  signals: {
    resource: { yellowBelow: 10, redBelow: 1 },
  },
};
