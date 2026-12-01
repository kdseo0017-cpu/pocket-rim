/**
 * Camera / input / HUD presentation settings (ARCH-15, ARCH-16). Not simulation balance.
 * Self-contained types (ARCH-01: src/data imports no render / ui code).
 *
 * [F] ARCH-15: touch targets >= 44 px, HUD <= 20% of the screen, menu labels <= 4 characters.
 * [T] Tunable (Claude proposal, director confirmation pending): zoom presets 48 / 32 / 12 px per tile,
 *     zoom range 8..64, 2-tile edge overscroll, 8 px drag threshold, 450 ms long press,
 *     1.5-tile interpolation snap, 0.75-tile colonist pick radius, signal thresholds.
 */

/** Three camera zoom presets: tactical (closest) / default / strategic (overview). */
export type ZoomPresetId = 'tactical' | 'default' | 'strategic';
export const ZOOM_PRESET_IDS: readonly ZoomPresetId[] = ['tactical', 'default', 'strategic'];

export interface ViewConfig {
  /** Screen CSS px per tile for each preset. */
  readonly zoomPresets: Readonly<Record<ZoomPresetId, number>>;
  /** Free zoom (pinch / wheel) range, CSS px per tile. */
  readonly minZoom: number;
  readonly maxZoom: number;
  /** Tiles the view may scroll past each map edge (so tiles under the HUD rails can be reached). */
  readonly edgeMarginTiles: number;
  /** Mouse wheel: zoom factor = wheelZoomBase ^ (-deltaY / 100). */
  readonly wheelZoomBase: number;
  /** Pointer travel (CSS px) after which a press becomes a drag instead of a tap. */
  readonly dragThresholdPx: number;
  /** Press duration (ms) that opens a long-press tooltip on a HUD button. */
  readonly longPressMs: number;
  /** Interpolation: a unit that moved farther than this (tiles) in one tick is snapped, not lerped. */
  readonly snapDistanceTiles: number;
  /** A tap selects the nearest colonist within this distance (tiles) of the tapped point. */
  readonly pickRadiusTiles: number;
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
    /** Indoor room count: >= yellowBelow green, otherwise yellow (never red in week 1). */
    readonly indoorRooms: { readonly yellowBelow: number };
  };
}

export const VIEW_CONFIG: ViewConfig = {
  zoomPresets: { tactical: 48, default: 32, strategic: 12 },
  minZoom: 8,
  maxZoom: 64,
  edgeMarginTiles: 2,
  wheelZoomBase: 1.2,
  dragThresholdPx: 8,
  longPressMs: 450,
  snapDistanceTiles: 1.5,
  pickRadiusTiles: 0.75,
  hud: {
    minTouchTargetPx: 44,
    maxScreenRatio: 0.2,
    menuLabelMaxChars: 4,
  },
  signals: {
    resource: { yellowBelow: 10, redBelow: 1 },
    indoorRooms: { yellowBelow: 1 },
  },
};
