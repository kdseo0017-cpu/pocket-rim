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
 * [F] PR-2.5B-1 (ART_PIPELINE v4.0 / art master DB v4.0, director-confirmed 2026-12-05): terrain details from 16 px per
 *     tile, zone outer-edge dashes from 14 px per tile, hatch LED radius >= 1.8 px, simplified hatch LED 2.5 px square.
 * [F] PR-2.5B-2 (B-05 v3.4 / art master DB v4.0, director-confirmed 2026-12-05): unit outline 1.5~2 px, foot dust from 20 px
 *     per tile, job tools from 18 px per tile, ID-hash blink period 3200~5599 ms lasting 125 ms.
 * [T] PR-2.5B-2 (Claude proposal, 1단계): mood emote factor sets (alert: starving / pain, tired: tired / exhausted — the
 *     critical mood band also alerts) and the under-unit facility list ['bed'] (bed y-sort fix).
 * [F] W2-2 (director 2026-12-03 / OQ-126): zone lens, [구역] category (stockpile / growing / erase, auto zone lens),
 *     stockpile presets [전체] [냉동고](조리식·식재료) [야적장](원자재) [주방](식재료·조리식), filter debounce in src/ui.
 * [T] W2-2 (Claude proposal): food days signal yellow < 3 / red < 1 day, 400 ms filter debounce, rest badge < 10,
 *     냉동고 / 주방 share categories and differ by priority (high / normal); stove bill editor default target 5, step 1.
 * [F] W2-1 (director instruction 2026-12-03, UX-04 / UX-07): two lenses (power / temp, one at a time) and the facility
 *     catalog half-sheet sections 전력 · 생활/온도 · 생산/저장; placing a power facility opens the power lens and a
 *     living / temperature facility the temp lens.
 * [F] W2-5 (director W2-5 instruction 2026-12-06, UX-04 / UX-05, docs/spec/world.md WLD-117~119): at most 3 cause
 *     chips; chip causes power · temp · food · mood · injury (normal completions / labor / system never); a tap lights
 *     power -> power lens, temp -> temp lens, food -> zone lens, mood / injury -> no lens (the colonist is selected).
 * [T] W2-5 (Claude proposal 2026-12-06): which problem event kinds become chips and their 3-colour level
 *     (`causeChips.levelByKind`).
 */

import type { ItemCategory } from '../sim/items/types';
import type { BuildingKindId, GrowingCropId, StockpilePriority } from '../sim/map/types';
import type { MoodFactorId } from '../sim/mood/types';
import type { SimConfig, SimEventKind } from '../sim/world/types';

/** Three camera zoom presets: tactical (closest) / base / strategic (overview). */
export type ZoomPresetId = 'tactical' | 'base' | 'strategic';
export const ZOOM_PRESET_IDS: readonly ZoomPresetId[] = ['tactical', 'base', 'strategic'];

/**
 * Zoom of one preset: a fixed number of screen CSS px per tile, or 'fitMapWidth' = viewport width / map width
 * (the whole map width on screen, centred horizontally — no black side bars). Always clamped to [minZoom, maxZoom].
 */
export type ZoomPresetSpec = number | 'fitMapWidth';

/** UX-04 information lenses (one at a time): power net / room temperatures / (W2-2) stockpile + growing zones. */
export type LensId = 'power' | 'temp' | 'zone';
export const LENS_IDS: readonly LensId[] = ['power', 'temp', 'zone'];

/** W2-2 P1a-04 stockpile filter presets (OQ-126), in sheet order: [전체] [냉동고] [야적장] [주방]. */
export type StockpilePresetId = 'all' | 'freezer' | 'yard' | 'kitchen';
export const STOCKPILE_PRESET_IDS: readonly StockpilePresetId[] = ['all', 'freezer', 'yard', 'kitchen'];

export interface StockpilePresetSpec {
  /** allowedCategories written by the preset (deniedItems are cleared). Canonical ITEM_CATEGORIES order. */
  readonly categories: readonly ItemCategory[];
  /** Priority written by the preset; null = keep the zone's current priority. */
  readonly priority: StockpilePriority | null;
}

/** W2-2 P1a-03 [구역] build category tools (UX-07), in tray order. */
export type ZoneToolId = 'stockpile' | 'growing' | 'zoneErase';
export const ZONE_TOOL_IDS: readonly ZoneToolId[] = ['stockpile', 'growing', 'zoneErase'];

/**
 * PR-S S2 [방어 ▸] build category tools (UX-07 방어 섹션), in tray order: 2-thick wood rampart line, 2×2 wood gate
 * stamp, upgrade to the next material tier (WLD-157). Like [구역 ▸], they have no direct tray slot.
 */
export type FortToolId = 'rampart' | 'gate' | 'fortUpgrade';
export const FORT_TOOL_IDS: readonly FortToolId[] = ['rampart', 'gate', 'fortUpgrade'];

/**
 * UX-07 facility catalog sections, in tab order. CoC build UI (director 2026-12-13): the bottom card row shows them as
 * tabs 전력 · 생활/온도 · 생산/저장 · 방어 · 특수 (a section with no kinds yet hides its tab).
 */
export type FacilityCategoryId = 'power' | 'livingTemp' | 'production' | 'defense' | 'special';
export const FACILITY_CATEGORY_IDS: readonly FacilityCategoryId[] = ['power', 'livingTemp', 'production', 'defense', 'special'];

/**
 * CoC build UI (director 2026-12-13): where a building's range circle radius (tiles) is read from. A building listed
 * in ViewConfig.rangeCircles.buildings shows the white range circle while it is placed or selected.
 */
export type BuildingRangeSource = (config: SimConfig) => number;

/** CoC build UI: build-structure kinds edited with the line arrow handles (wall / wire / PR-S S2 rampart tools). */
export type LineHandleStructure = 'wall' | 'wire' | 'rampartWood';

export interface FacilityCategorySpec {
  /** Buildings of the section, in tile order (every BuildingKindId appears in exactly one section). */
  readonly kinds: readonly BuildingKindId[];
  /** Lens opened automatically while placing a building of this section (null = keep the current lens). */
  readonly lens: LensId | null;
}

/**
 * W2-5 P1a-02 cause-chip buckets (UX-05, ARCH-12 causeKey): the problem causes of the field HUD. 'combat' joins in
 * week 3 (P1b); 'labor' / 'system' (normal completions, rejections) never become chips. Order = tie-break order.
 */
export type ChipCauseKey = 'power' | 'temp' | 'food' | 'mood' | 'injury';
export const CHIP_CAUSE_KEYS: readonly ChipCauseKey[] = ['power', 'temp', 'food', 'mood', 'injury'];

/** W2-5 3-colour level of a chip event (ARCH-15 신호등): red = 위험, yellow = 경고, green = 일반. */
export type ChipLevel = 'red' | 'yellow' | 'green';
export const CHIP_LEVELS: readonly ChipLevel[] = ['red', 'yellow', 'green'];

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
   * PR-2.5B-1 / 2.5B-2 in-game art thresholds / on-screen minimums (ART_PIPELINE v4.0 §3, master DB v4.0 B-01 / B-04h /
   * B-05 / B-07).
   * `s` = projection.lengthToScreen(1) = screen CSS px per tile. Every other proportion is a ratio of `s` (or of
   * min(width, height) of a footprint) inside the drawer.
   */
  readonly art: {
    /** Terrain grass / pebble / rock-speck details are drawn only when s >= this (v3.0 완화 지형). */
    readonly terrainDetailMinTilePx: number;
    /** The zone lens dashed outer-edge border is drawn only when s >= this (B-07). */
    readonly zoneBorderMinTilePx: number;
    /** Detailed 1x1 shelter hatch: the 4 o'clock LED radius is max(this, s * 0.055) (B-04h). */
    readonly hatchLedMinRadiusPx: number;
    /** Simplified (strategic) shelter hatch: side of its square LED in px (B-04h Simple LOD). */
    readonly simpleHatchLedPx: number;
    /** PR-2.5B-2 (B-05): the detailed colonist outline (PALETTE.unitOutline) lineWidth stays within [min, max] px. */
    readonly unitOutlineMinPx: number;
    readonly unitOutlineMaxPx: number;
    /** PR-2.5B-2 (B-05): foot dust of a colonist moving on soil only when s >= this. */
    readonly footDustMinTilePx: number;
    /** PR-2.5B-2 (B-05): the job tool of a working colonist only when s >= this. */
    readonly toolMinTilePx: number;
    /** PR-2.5B-2 (B-05): per-colonist blink period range in ms (inclusive integers; ColonistAppearance.blinkPeriodMs). */
    readonly blinkPeriodMs: { readonly min: number; readonly max: number };
    /** PR-2.5B-2 (B-05): how long the eyes stay closed per blink (ms). */
    readonly blinkDurationMs: number;
    /**
     * PR-2.5B-2 (B-05) mood emote of an active colonist (ColonistLook.moodEmote): 'alert' when the mood band is critical
     * or a MOOD-10 factor in alertFactors is active, else 'tired' when one in tiredFactors is, else 'happy' above the base
     * mood, else 'calm'.
     */
    readonly moodEmote: {
      readonly alertFactors: readonly MoodFactorId[];
      readonly tiredFactors: readonly MoodFactorId[];
    };
    /**
     * PR-S S2 (MAP-81 grey box until the S3 art): the rampart's height in tiles (≈1.06 — over the 0.85 wall kit) and
     * the oblique camera angle of the kit art (= the atlas manifest `theta`, pinned equal in fortRender.test.ts). On
     * screen a height h rises h / tan(theta) tiles: the rampart top / gate leaves are drawn that far up and a
     * colonist standing on a rampart tile is lifted by it.
     */
    readonly fortification: {
      readonly rampartHeightTiles: number;
      readonly obliqueThetaDeg: number;
    };
    /**
     * PR-2.5B-2 depth sort: facility kinds a colonist lies / stands ON (low furniture). They are depth-sorted at their
     * footprint's top edge so a colonist on them is drawn over them (VisualRegistry.facility).
     */
    readonly underUnitFacilityKinds: readonly BuildingKindId[];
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
    /**
     * Maximum characters (spaces included) of a target-sheet title (UX-10). Only the natural-object names
     * (`Catalog.objects` labels) use it: they are sheet titles, not menu tiles / tabs (setting sync 2026-12-05,
     * director: '궤도 송전 지점' kept whole).
     */
    readonly sheetTitleMaxChars: number;
  };
  /** UX-07 facility catalog (W2-1; CoC card-row tabs 2026-12-13). */
  readonly facilityCatalog: Readonly<Record<FacilityCategoryId, FacilityCategorySpec>>;
  /**
   * CoC build UI (director 2026-12-13) arrow handles: placement 4-way move arrows and wall / wire line handles.
   * [T] Claude: arrow drawn arrowPx long, hit box hitPx square (>= hud.minTouchTargetPx), gapPx off the footprint edge.
   */
  readonly buildHandles: { readonly arrowPx: number; readonly hitPx: number; readonly gapPx: number };
  /**
   * CoC build UI: the `이름 · 🔋비용` label above the support-aim ring. [T] Claude: bottom edge gapPx above the ring top,
   * kept marginPx inside the viewport.
   */
  readonly aimLabel: { readonly gapPx: number; readonly marginPx: number };
  /**
   * CoC build UI: a catalog card puts the ghost at the centre of the map area left above the bottom card row
   * (viewport height minus reservedBottomPx). [T] Claude: card row + context buttons ≈ 170 px.
   */
  readonly placementSpawn: { readonly reservedBottomPx: number };
  /**
   * CoC build UI card row: card image canvas size (device px, drawn once), margin around the footprint in tiles (2D
   * drawers) and the gl atlas variant a card crops (rotation 0, full battery = the fill-100 frame).
   */
  readonly buildCards: { readonly artPx: number; readonly padTiles: number; readonly atlasFrame: string };
  /**
   * CoC build UI line handles (wall / wire / rampart): structures using them and each one's line thickness in tiles —
   * the drag rectangle outline and the handle extension use it (PR-S S2: rampart 2 = outer firing row + inner walkway).
   */
  readonly lineHandles: {
    readonly structures: readonly LineHandleStructure[];
    readonly thickness: Readonly<Record<LineHandleStructure, number>>;
  };
  /** CoC build UI shared range circles: building kind -> where its radius is read (empty now; the pulse emitter joins later). */
  readonly rangeCircles: { readonly buildings: Readonly<Partial<Record<BuildingKindId, BuildingRangeSource>>> };
  /** 3-colour status signals (green / yellow / red). */
  readonly signals: {
    /** Resource amount: >= yellowBelow green, >= redBelow yellow, otherwise red. */
    readonly resource: { readonly yellowBelow: number; readonly redBelow: number };
    /** W2-2 P1a-01 `[식량 n일]`: days >= yellowBelowDays green, >= redBelowDays yellow, otherwise red. */
    readonly foodDays: { readonly yellowBelowDays: number; readonly redBelowDays: number };
  };
  /** W2-2 P1a-03 [구역] category: the zone lens opens while one of these tools is active. */
  readonly zoneTools: { readonly lens: LensId };
  /** W2-2 P1a-04 stockpile presets (OQ-126). */
  readonly stockpilePresets: Readonly<Record<StockpilePresetId, StockpilePresetSpec>>;
  /** W2-2 OQ-126 보완 ③: stockpile filter edits are sent as one setZoneSettings after this quiet time (ms). */
  readonly zoneFilterDebounceMs: number;
  /** W2-2 P1a-06 roster badges (UX-03): rest badge while rest < restBelow (hunger uses needs.hunger.hungryBelow). */
  readonly rosterBadges: { readonly restBelow: number };
  /**
   * W2-2 P1a-04 stove sheet bill editor: [+지시] adds doX / doUntilX with defaultTarget (forever: 0); the -/+ buttons
   * change the target by step, clamped to [1, food.cooking.maxTarget].
   */
  readonly stoveBills: { readonly defaultTarget: number; readonly step: number };
  /**
   * W2-3 AI-44 settings of a newly painted zone (one helper `defaultZoneSettings` feeds the preview and the [구역]
   * tools): stockpile = { priority, allowedCategories: stockpilePresets[preset].categories, deniedItems: [] };
   * growing = { crop: growingCrop }.
   */
  readonly zoneDefaults: {
    readonly stockpile: { readonly priority: StockpilePriority; readonly preset: StockpilePresetId };
    readonly growingCrop: GrowingCropId;
  };
  /**
   * W2-5 P1a-02 cause chips (UX-04 / UX-05, docs/spec/world.md WLD-117~119), derived from world.eventLog.
   * - maxVisible [F 3]: chips stacked under [렌즈][≡].
   * - levelByKind [T]: the problem / crisis event kinds that count toward a chip and their level. A kind not listed
   *   (recoveries, repairs, weather changes, research, every labor / system kind) never becomes a chip.
   * - lensByCause [F]: the lens a chip tap lights; null = none (mood / injury: the tap selects the colonist).
   */
  readonly causeChips: {
    readonly maxVisible: number;
    readonly levelByKind: Readonly<Partial<Record<SimEventKind, ChipLevel>>>;
    readonly lensByCause: Readonly<Record<ChipCauseKey, LensId | null>>;
  };
  /**
   * Combat screen HUD v4 (UX-12 v4, director 2026-12-13 — message T). Presentation only: no simulation balance.
   * - cardDoubleTapMs [T 250]: a second tap on the same colonist card within this time is a double tap (cover toggle);
   *   a single tap fires once this window has passed (so the first tap of a double never moves the camera).
   * - crisisHpBelow [T 0.5]: a colonist card is in crisis (big cyan cover overlay) when the remaining combat eHP ratio
   *   (CMB-31, pain based) is below this, or while it bleeds at all (director "체력이 낮거나 출혈"; the bleed rate is the
   *   sim's HLT rule). The roster has no health crisis badge (its badges are hunger / rest / temperature), so this is a
   *   new [T] value.
   * - hpBar [T]: 3-colour HP bar — green at or above yellowBelow, yellow at or above redBelow, red below.
   * - portrait [T]: head crop of the atlas unit sprite `unit/<individual>/idle0_r` (path-B otter), a square of
   *   `sizePpt` × atlas ppt page px centred on the sprite's `head` socket moved by (offsetXPpt, offsetYPpt) × ppt.
   * - scarfColours [T]: CSS accent per atlas colonist individual (card tint + top stripe), sampled by eye from the
   *   path-B scarf colours so a card still tells who it is under the cover overlay.
   * - mopUpSpeed [F 3]: the speed the `[3× 자동 소탕]` button sets (UX-12 wording; must be a speedOptions entry).
   * - noticeMs [T 1800]: how long a short combat-screen notice (e.g. "엄폐는 공성 업데이트에서 열려요") stays.
   */
  readonly combatHud: {
    readonly cardDoubleTapMs: number;
    readonly crisisHpBelow: number;
    readonly hpBar: { readonly yellowBelow: number; readonly redBelow: number };
    readonly portrait: { readonly sizePpt: number; readonly offsetXPpt: number; readonly offsetYPpt: number };
    readonly scarfColours: Readonly<Record<string, string>>;
    readonly mopUpSpeed: number;
    readonly noticeMs: number;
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
  art: {
    terrainDetailMinTilePx: 16,
    zoneBorderMinTilePx: 14,
    hatchLedMinRadiusPx: 1.8,
    simpleHatchLedPx: 2.5,
    unitOutlineMinPx: 1.5,
    unitOutlineMaxPx: 2,
    footDustMinTilePx: 20,
    toolMinTilePx: 18,
    blinkPeriodMs: { min: 3200, max: 5599 },
    blinkDurationMs: 125,
    moodEmote: {
      alertFactors: ['starving', 'pain'],
      tiredFactors: ['tired', 'exhausted'],
    },
    fortification: { rampartHeightTiles: 1.06, obliqueThetaDeg: 60 },
    underUnitFacilityKinds: ['bed'],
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
    sheetTitleMaxChars: 10,
  },
  facilityCatalog: {
    power: { kinds: ['powerPanel', 'woodGenerator', 'solarPanel', 'battery'], lens: 'power' },
    livingTemp: { kinds: ['heater', 'cooler', 'vent', 'lamp', 'bed', 'table'], lens: 'temp' },
    production: { kinds: ['electricStove', 'researchBench', 'combatLocker'], lens: null },
    // CoC build UI (2026-12-13): the 방어 tab exists now, so the alarm radar (MAP-58) moves out of 생산. Its auto lens
    // (UX-07 방어 -> 정문 검증) waits for the gate-check lens (P1b), so null for now.
    defense: { kinds: ['alarmRadar'], lens: null },
    // 특수/엔딩: no building yet (tab hidden until one is listed).
    special: { kinds: [], lens: null },
  },
  buildHandles: { arrowPx: 20, hitPx: 44, gapPx: 6 },
  aimLabel: { gapPx: 6, marginPx: 6 },
  placementSpawn: { reservedBottomPx: 170 },
  buildCards: { artPx: 96, padTiles: 0.5, atlasFrame: 'r0_f100' },
  lineHandles: { structures: ['wall', 'wire', 'rampartWood'], thickness: { wall: 1, wire: 1, rampartWood: 2 } },
  rangeCircles: { buildings: {} },
  signals: {
    resource: { yellowBelow: 10, redBelow: 1 },
    foodDays: { yellowBelowDays: 3, redBelowDays: 1 },
  },
  zoneTools: { lens: 'zone' },
  stockpilePresets: {
    // PR-W3-2A: 'all' = every ITEM_CATEGORIES entry, incl. the new equipment category (emergency smoke, OQ-325).
    all: { categories: ['material', 'rawFood', 'cookedMeal', 'preservedFood', 'equipment'], priority: null },
    freezer: { categories: ['rawFood', 'cookedMeal'], priority: 'high' },
    yard: { categories: ['material'], priority: null },
    kitchen: { categories: ['rawFood', 'cookedMeal'], priority: 'normal' },
  },
  zoneFilterDebounceMs: 400,
  rosterBadges: { restBelow: 10 },
  stoveBills: { defaultTarget: 5, step: 1 },
  zoneDefaults: { stockpile: { priority: 'normal', preset: 'all' }, growingCrop: 'rice' },
  causeChips: {
    maxVisible: 3,
    levelByKind: {
      shelterBatteryLow: 'yellow',
      shelterBatteryDepleted: 'red',
      powerShed: 'red',
      generatorOutOfFuel: 'yellow',
      generatorOverheatWarning: 'yellow',
      generatorOverheated: 'red',
      batteryLow: 'yellow',
      batteryShorted: 'red',
      temperatureIllness: 'yellow',
      cropDied: 'yellow',
      foodSpoiled: 'green',
      cookingFailed: 'green',
      moodCritical: 'yellow',
      colonistIncapacitated: 'red',
      colonistDied: 'red',
    },
    lensByCause: { power: 'power', temp: 'temp', food: 'zone', mood: null, injury: null },
  },
  combatHud: {
    cardDoubleTapMs: 250,
    crisisHpBelow: 0.5,
    hpBar: { yellowBelow: 0.6, redBelow: 0.3 },
    portrait: { sizePpt: 0.72, offsetXPpt: -0.04, offsetYPpt: 0.02 },
    scarfColours: {
      otterRed: '#d8383e',
      otterBlue: '#3570e0',
      otterYellow: '#e3bd2c',
      otterWhite: '#e6eaf0',
      otterPurple: '#8b52de',
      otterTeal: '#22b4c8',
      otterPink: '#df5cbf',
      otterLime: '#7ccf3a',
    },
    mopUpSpeed: 3,
    noticeMs: 1800,
  },
};
