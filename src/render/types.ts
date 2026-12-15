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
import type { OccupationBucketId } from '../sim/ai/types';
import type { ItemKindId } from '../sim/items/types';
import type {
  BlueprintKind,
  BuildingId,
  BuildingKindId,
  DesignationKind,
  FortTileInfo,
  GrowingCropId,
  MapObjectId,
  MapState,
  Rotation,
  StockpilePriority,
  StructureKind,
  TerrainId,
  TileIndex,
  TilePos,
  ZoneId,
  ZoneKind,
} from '../sim/map/types';
import { MAP_OBJECT_IDS } from '../sim/map/types';
import type { RoomTempStatus } from '../sim/temp/types';
import type { BaseSupportKind, EnemyKindId } from '../sim/combat/types';
import type { ColonistId, EnemyId, LifeState, SimConfig, Vec2, WorldState } from '../sim/world/types';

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

// ---------------------------------------------------------------------------
// PR-2.5B-2 (B-05 v3.4, art master DB v4.0) composite colonist: 5 body types x 16 shirt colours x 9 outfits x
// 12 hair / hats + accessories / traits / job tools. Ids and the design tables below are the director-confirmed DB
// values (2026-12-05); every colour lives in src/render/visuals/palette.ts.
// ---------------------------------------------------------------------------

/** B-05 five body types (덩치형 · 기본형 · 키큰형 · 마른형 · 아담형). */
export type BodyTypeId = 'bulky' | 'standard' | 'tall' | 'slim' | 'petite';
export const BODY_TYPE_IDS: readonly BodyTypeId[] = ['bulky', 'standard', 'tall', 'slim', 'petite'];

/** B-05 nine outfits. */
export type OutfitId = 'overalls' | 'vest' | 'workshirt' | 'crewneck' | 'henley' | 'pocket' | 'cardigan' | 'collar' | 'apron';
export const OUTFIT_IDS: readonly OutfitId[] = [
  'overalls',
  'vest',
  'workshirt',
  'crewneck',
  'henley',
  'pocket',
  'cardigan',
  'collar',
  'apron',
];

/** B-05 twelve hairstyles / hats / eyewear (one per colonist). */
export type HeadgearId =
  | 'beanie'
  | 'cap'
  | 'bandana'
  | 'buzz'
  | 'hardhat'
  | 'goggles'
  | 'ponytail'
  | 'short'
  | 'headset'
  | 'bob'
  | 'bun'
  | 'glasses';
export const HEADGEAR_IDS: readonly HeadgearId[] = [
  'beanie',
  'cap',
  'bandana',
  'buzz',
  'hardhat',
  'goggles',
  'ponytail',
  'short',
  'headset',
  'bob',
  'bun',
  'glasses',
];

/**
 * B-05 headgear painted in the colonist's hat colour (DB: 모자색 8종 — beanie · cap · bandana · goggles · hardhat). The
 * other seven are hairstyles / a headset / glasses over hair in the colonist's hair colour.
 */
export const HAT_HEADGEAR_IDS: readonly HeadgearId[] = ['beanie', 'cap', 'bandana', 'goggles', 'hardhat'];

/** B-05 three accessories (null = none). */
export type ColonistAccessoryId = 'toolbelt' | 'sling' | 'patch';
export const COLONIST_ACCESSORY_IDS: readonly ColonistAccessoryId[] = ['toolbelt', 'sling', 'patch'];

/** B-05 four personal traits (null = none). */
export type ColonistTraitId = 'beard' | 'bandaid' | 'scarf' | 'freckles';
export const COLONIST_TRAIT_IDS: readonly ColonistTraitId[] = ['beard', 'bandaid', 'scarf', 'freckles'];

/** B-05 job tools shown while working (s >= ViewConfig.art.toolMinTilePx). */
export type ColonistToolId = 'hammer' | 'pickaxe' | 'wrench' | 'watercan';
export const COLONIST_TOOL_IDS: readonly ColonistToolId[] = ['hammer', 'pickaxe', 'wrench', 'watercan'];

/** B-05 ROLE_RULES job groups: brawn (건설·기계) · scout (사냥·정찰) · brain (연구·의료) · farm (원예·조리). */
export type ColonistRoleId = 'brawn' | 'scout' | 'brain' | 'farm';
export const COLONIST_ROLE_IDS: readonly ColonistRoleId[] = ['brawn', 'scout', 'brain', 'farm'];

/** B-05 four moods drawn as pure vector emotes (ARCH-15: never text). */
export type MoodEmote = 'calm' | 'happy' | 'tired' | 'alert';
export const MOOD_EMOTES: readonly MoodEmote[] = ['calm', 'happy', 'tired', 'alert'];

/**
 * B-05 body type proportions: every length is a multiple of the tile size s = projection.lengthToScreen(1), measured
 * from the colonist position p = tileToScreen(pos) (x to the right, y down). DB Block 2 values (fixed).
 * - head: circle of radius headR, centre (p.x, p.y + headY)
 * - torso: width bodyW (centred on p.x), top at p.y + bodyTop, height bodyH
 * - arms: armW x armH each, one on each side of the torso; legs: legW x legH each, legGap apart, below the torso
 * - shadowRx: x radius of the Layer 3 colonist shadow ellipse (`VisualRegistry.shadow.colonist`)
 * - simpleR: radius of the strategic-LOD body circle (`VISUALS_SIMPLE.colonist`, B-05 Simple LOD column:
 *   bulky 0.5 / standard · tall 0.44 / slim · petite 0.37), floored at ViewConfig.lod.unitMinRadiusPx
 * - outfits / headgear: what this body type may wear (DB Block 2 "허용 복장 / 헤어·모자")
 */
export interface BodyTypeSpec {
  readonly headR: number;
  readonly headY: number;
  readonly bodyW: number;
  readonly bodyH: number;
  readonly bodyTop: number;
  readonly armW: number;
  readonly armH: number;
  readonly legW: number;
  readonly legH: number;
  readonly legGap: number;
  readonly shadowRx: number;
  readonly simpleR: number;
  readonly outfits: readonly OutfitId[];
  readonly headgear: readonly HeadgearId[];
}

export const BODY_TYPES: Readonly<Record<BodyTypeId, BodyTypeSpec>> = {
  bulky: {
    headR: 0.21,
    headY: -0.25,
    bodyW: 0.52,
    bodyH: 0.34,
    bodyTop: -0.085,
    armW: 0.132,
    armH: 0.2,
    legW: 0.165,
    legH: 0.195,
    legGap: 0.045,
    shadowRx: 0.36,
    simpleR: 0.5,
    outfits: ['overalls', 'vest', 'workshirt'],
    headgear: ['beanie', 'cap', 'bandana', 'buzz', 'hardhat'],
  },
  standard: {
    headR: 0.215,
    headY: -0.215,
    bodyW: 0.4,
    bodyH: 0.3,
    bodyTop: -0.05,
    armW: 0.105,
    armH: 0.185,
    legW: 0.135,
    legH: 0.19,
    legGap: 0.04,
    shadowRx: 0.29,
    simpleR: 0.44,
    outfits: ['crewneck', 'henley', 'pocket'],
    headgear: ['goggles', 'beanie', 'ponytail', 'cap', 'short', 'headset'],
  },
  tall: {
    headR: 0.198,
    headY: -0.285,
    bodyW: 0.37,
    bodyH: 0.33,
    bodyTop: -0.115,
    armW: 0.095,
    armH: 0.21,
    legW: 0.122,
    legH: 0.23,
    legGap: 0.038,
    shadowRx: 0.27,
    simpleR: 0.44,
    outfits: ['henley', 'vest', 'workshirt', 'cardigan'],
    headgear: ['cap', 'goggles', 'headset', 'short', 'ponytail', 'hardhat'],
  },
  slim: {
    headR: 0.208,
    headY: -0.215,
    bodyW: 0.3,
    bodyH: 0.29,
    bodyTop: -0.045,
    armW: 0.08,
    armH: 0.175,
    legW: 0.105,
    legH: 0.195,
    legGap: 0.036,
    shadowRx: 0.23,
    simpleR: 0.37,
    outfits: ['cardigan', 'collar', 'apron'],
    headgear: ['bob', 'bun', 'glasses', 'ponytail', 'goggles', 'headset'],
  },
  petite: {
    headR: 0.212,
    headY: -0.155,
    bodyW: 0.34,
    bodyH: 0.25,
    bodyTop: 0.01,
    armW: 0.088,
    armH: 0.155,
    legW: 0.115,
    legH: 0.155,
    legGap: 0.034,
    shadowRx: 0.24,
    simpleR: 0.37,
    outfits: ['crewneck', 'apron', 'cardigan', 'overalls'],
    headgear: ['bob', 'bun', 'beanie', 'ponytail', 'bandana'],
  },
};

/** B-05 ROLE_RULES entry (DB Block 3): what a colonist of the job group may get. */
export interface RoleRule {
  readonly bodyTypes: readonly BodyTypeId[];
  readonly outfits: readonly OutfitId[];
  readonly tools: readonly ColonistToolId[];
}

export const ROLE_RULES: Readonly<Record<ColonistRoleId, RoleRule>> = {
  brawn: {
    bodyTypes: ['bulky', 'standard', 'tall'],
    outfits: ['overalls', 'vest', 'workshirt', 'crewneck'],
    tools: ['hammer', 'pickaxe', 'wrench'],
  },
  scout: {
    bodyTypes: ['tall', 'standard', 'slim', 'petite'],
    outfits: ['henley', 'pocket', 'vest', 'cardigan'],
    tools: ['wrench', 'hammer'],
  },
  brain: {
    bodyTypes: ['standard', 'slim', 'tall', 'petite'],
    outfits: ['cardigan', 'collar', 'henley', 'pocket'],
    tools: ['wrench'],
  },
  farm: {
    bodyTypes: ['bulky', 'standard', 'slim', 'petite'],
    outfits: ['apron', 'overalls', 'crewneck', 'collar'],
    tools: ['watercan'],
  },
};

/**
 * PR-2.5B-2 interpretation (Claude, 1단계): the AI-31 occupation bucket -> ROLE_RULES group, by the bucket's MAIN skill
 * (`AiConfig.generation.buckets[id].main`): construction / crafting -> brawn, research / medicine -> brain,
 * shooting -> scout, cooking / plants -> farm. The prodigy bucket has no group (null = every body type / outfit / tool).
 */
export const ROLE_BY_OCCUPATION_BUCKET: Readonly<Record<OccupationBucketId, ColonistRoleId | null>> = {
  constCraft: 'brawn',
  craftRes: 'brawn',
  resMed: 'brain',
  medShoot: 'brain',
  shootCook: 'scout',
  cookPlant: 'farm',
  plantConst: 'farm',
  prodigy: null,
};

/** A two-step cell-shading tone pair of one palette colour: the lit face and the darker side. */
export interface UnitTone {
  readonly base: string;
  readonly shade: string;
}

/**
 * PR-2.5B-2 (B-05 v3.4) a colonist's fixed outfit, derived by `colonistAppearances` (src/render/look.ts). NEVER saved
 * (Save v9 unchanged): a pure function of `world.seed`, the colonist id, `world.profileById[id]` and — for the shirt
 * colour only — the order of `world.colonistIds`. Tick, position, job, needs, health and the world rng streams never
 * change it (the rng state is never read or advanced).
 *
 * Derivation (each pick = a deterministic choice from the listed candidates by a pure 32-bit string hash of
 * (world.seed, colonist id, field name) — e.g. FNV-1a + an fmix32 finalizer; no Math.random, no Date.now):
 * - role = ROLE_BY_OCCUPATION_BUCKET[profile.bucketId]; null when the profile is null (old saves) or a prodigy.
 * - bodyType from ROLE_RULES[role].bodyTypes (role null: BODY_TYPE_IDS).
 * - outfit from ROLE_RULES[role].outfits ∩ BODY_TYPES[bodyType].outfits, in BODY_TYPES order (role null:
 *   BODY_TYPES[bodyType].outfits). The intersection is never empty for an allowed body type.
 * - headgear from BODY_TYPES[bodyType].headgear.
 * - tool from ROLE_RULES[role].tools (role null: COLONIST_TOOL_IDS).
 * - accessory from [null, ...COLONIST_ACCESSORY_IDS]; trait from [null, ...COLONIST_TRAIT_IDS].
 * - pants / skin / hair / hat colours: one entry of PANTS_PALETTES / SKIN_PALETTES / HAIR_PALETTES / HAT_PALETTES
 *   (base + shade of the same entry).
 * - shirt colour (colour and job fully separate, DB Block 3): squad assignment over `world.colonistIds` in order — each
 *   colonist takes the first SHIRT_PALETTES index not yet taken, scanning (wrapping) from its own hashed preferred
 *   index; once all 16 are taken the taken set is cleared (the 17th colonist onward may repeat a colour). So a squad of
 *   <= 16 never shares a shirt colour, and a colonist added at the end of colonistIds never changes the shirt of an
 *   earlier colonist.
 * - blinkPeriodMs: an integer in [art.blinkPeriodMs.min, art.blinkPeriodMs.max]; blinkOffsetMs: an integer in
 *   [0, blinkPeriodMs). The detailed drawer closes the eyes while
 *   ((timeMs + blinkOffsetMs) mod blinkPeriodMs) < art.blinkDurationMs.
 */
export interface ColonistAppearance {
  readonly role: ColonistRoleId | null;
  readonly bodyType: BodyTypeId;
  readonly outfit: OutfitId;
  readonly headgear: HeadgearId;
  readonly accessory: ColonistAccessoryId | null;
  readonly trait: ColonistTraitId | null;
  /** The job tool held while working (see ColonistLook.tool). */
  readonly tool: ColonistToolId;
  /** SHIRT_PALETTES[i].base / .shade of one index i (the roster portrait colour, UX-03). */
  readonly shirtColour: string;
  readonly shirtShade: string;
  readonly pantsColour: string;
  readonly pantsShade: string;
  readonly skinColour: string;
  readonly skinShade: string;
  readonly hairColour: string;
  readonly hairShade: string;
  /** Colour of a HAT_HEADGEAR_IDS headgear (and of the cold-weather scarf). */
  readonly hatColour: string;
  readonly hatShade: string;
  readonly blinkPeriodMs: number;
  readonly blinkOffsetMs: number;
}

/**
 * Configs `colonistLooks` reads: the mood factors of a colonist come from the world query `getColonistMoodFactors`,
 * which takes the full SimConfig (temp / weather / calendar for the felt temperature, needs / health / mood / ai).
 */
export type ColonistLookConfig = SimConfig;

export interface ColonistLook {
  readonly id: ColonistId;
  /** Index in world.colonistIds (spawn order). */
  readonly index: number;
  readonly activity: ColonistActivity;
  /** Resource carried right now, or null. */
  readonly carrying: ItemKindId | null;
  readonly life: LifeState;
  readonly selected: boolean;
  /** PR-2.5B-2: colonistAppearances(world)[id]. */
  readonly appearance: ColonistAppearance;
  /**
   * PR-2.5B-2 left / right mirror of the figure (drawn by the sign of x offsets — never ctx.scale): the sign of
   * (centre x of the first tile of movementById[id].path whose centre x differs from positionById[id].x) - position x;
   * 1 (facing right) when there is no such tile (no path, or a purely vertical path).
   */
  readonly facing: -1 | 1;
  /**
   * PR-2.5B-2: the colonist's tile (getColonistTile) has soil terrain and no completed floor. The detailed drawer adds
   * foot dust while moving on it when s >= ViewConfig.art.footDustMinTilePx.
   */
  readonly onSoil: boolean;
  /**
   * PR-2.5B-2 felt temperature (MOOD-13 getTemperatureFeel of temperatureAt(colonist tile) — the same input as the mood
   * factor): 'cold' / 'comfort' (comfortable, boundaries included) / 'hot'. Always 'comfort' for a dead colonist.
   * Detailed drawer: cold = shiver + breath + blush + scarf, hot = sweat drops.
   */
  readonly thermal: TempBand;
  /**
   * PR-2.5B-2 mood emote, first match (life 'active' only; incapacitated / dead = 'calm'):
   * 1. 'alert' — getMoodBand(moodById[id].mood) is 'critical', or getColonistMoodFactors has a factor in
   *    ViewConfig.art.moodEmote.alertFactors;
   * 2. 'tired' — a factor in ViewConfig.art.moodEmote.tiredFactors;
   * 3. 'happy' — moodById[id].mood > config.mood.baseMood;
   * 4. 'calm'.
   */
  readonly moodEmote: MoodEmote;
  /** PR-2.5B-2: appearance.tool while life is 'active' and activity is 'working'; otherwise null. */
  readonly tool: ColonistToolId | null;
}

/**
 * PR-2.5B-1 (ART_PIPELINE v4.0, master DB B-01~B-03) read-only state snapshot of one completed building, derived by
 * `facilityLook` (src/render/look.ts) from `BuildingInstance` + its PWR slots (`readPowerSlots`) + the colonists' jobs.
 * The drawer reads only this snapshot: it never reads WorldState, slots or configs itself (ARCH-16).
 */
export interface FacilityLook {
  /** `BuildingInstance.rotation` (MAP-51: 0 north, 1 east, 2 south, 3 west — the facing direction). */
  readonly rotation: Rotation;
  /** `BuildingInstance.enabled`: switched on (a vent: open). */
  readonly enabled: boolean;
  /**
   * Power consumer (PWR-04 role 'consumer'): its `powered` slot (received power at the last hourly balance).
   * Every other role (producers, batteries, unpowered furniture): always true.
   */
  readonly powered: boolean;
  /** Power consumer: its `shed` slot (cut off by load shedding). Every other role: always false. */
  readonly shed: boolean;
  /** Its `broken` slot (PWR-14 generator overheat / PWR-30 battery rain short, until repaired), any role. */
  readonly broken: boolean;
  /**
   * Fuel generator (PWR-04 role 'fuelGenerator') in the overdrive / warning state: its `overdrive` toggle is on, or its
   * `heat` slot >= the generator spec's `heatWarnRatio` (PWR-14 warning). Every other role: always false.
   */
  readonly overdrive: boolean;
  /**
   * Fuel generator: fuel / spec.fuelCapacity; battery (role 'battery'): stored / spec.capacity; both clamped to [0, 1].
   * Every other role: null. (B-01b: the log count of the wood generator; B-01d: the 4-cell charge gauge.)
   */
  readonly fillRatio: number | null;
  /**
   * A colonist is working AT this building right now: a cook job (WLD, FOOD) with `buildingId` = this id in its 'work'
   * stage, or a research job (WLD-114) with `benchId` = this id in its 'work' stage. Travel / fetch stages do not count.
   */
  readonly working: boolean;
}

/** Configs `facilityLook` reads (minimal contract: a full SimConfig fits). */
export type FacilityLookConfig = Pick<SimConfig, 'power' | 'build'>;

/**
 * ART_PIPELINE v4.0 §3.5 four-signal facility state (`facilityVisualState`), in priority order:
 * - 'broken'    : look.broken (red warning mark: PALETTE.facBroken)
 * - 'off'       : !enabled || !powered || shed (blackout tint PALETTE.facOffTint, indicators dark)
 * - 'overdrive' : look.overdrive (orange accent PALETTE.facWarn, pulsing with env.timeMs)
 * - 'running'   : otherwise (the facility's own accent / warm glow)
 */
export type FacilityVisualState = 'running' | 'off' | 'overdrive' | 'broken';
export const FACILITY_VISUAL_STATES: readonly FacilityVisualState[] = ['running', 'off', 'overdrive', 'broken'];

/**
 * PR-W3-3A read-only snapshot of one raider (WLD-130 WorldEnemy), derived by `enemyLooks` (src/render/look.ts). The
 * drawer reads only this: it never reads WorldState, health or configs itself (ARCH-16). Draw ids, never kinds' logic.
 */
export interface EnemyLook {
  readonly id: EnemyId;
  readonly kind: EnemyKindId;
  /** CMB-30 roster line (the body silhouette: assault plate, shooter long gun, support pack). */
  readonly line: 'assault' | 'shooter' | 'support';
  /** CMB-33 support-variant commander (antenna + blinking red beacon, the HP bar's gold rim). */
  readonly commander: boolean;
  /** CMB-31 remaining eHP / baseEhp, clamped to [0, 1] (the HP bar fill). */
  readonly hpRatio: number;
  /** CMB-22 EMP disruption: world.tick < disruptedUntilTick (cyan crackle). */
  readonly disrupted: boolean;
  /** CMB-32 retreating (aiState 'retreat'). */
  readonly retreating: boolean;
  /** Moving between tiles this tick (moveProgress > 0 or a next tile is being entered). */
  readonly moving: boolean;
  /**
   * Left / right mirror (sign of x offsets, never ctx.scale): sign of (next tile centre x − tile centre x) when they
   * differ; otherwise -1 (raiders come from the east and face west, toward the base).
   */
  readonly facing: -1 | 1;
}

/** Configs `enemyLooks` reads (minimal contract: a full SimConfig fits). */
export type EnemyLookConfig = Pick<SimConfig, 'combat' | 'health'>;

/**
 * B-06 ground resource visual groups: the 10 ItemKindIds are drawn as 6 stack shapes (wood logs x3, stone pile,
 * steel bars, rawFood basket, meal tray, parts gears / coil). Simplified LOD: one s/2 square marker per group colour.
 */
export type GroundResourceGroup = 'wood' | 'stone' | 'steel' | 'rawFood' | 'meal' | 'parts';
export const GROUND_RESOURCE_GROUPS: readonly GroundResourceGroup[] = ['wood', 'stone', 'steel', 'rawFood', 'meal', 'parts'];
/** B-06 confirmed mapping (master DB v4.0). */
export const GROUND_RESOURCE_GROUP_BY_ITEM: Readonly<Record<ItemKindId, GroundResourceGroup>> = {
  wood: 'wood',
  stone: 'stone',
  steel: 'steel',
  parts: 'parts',
  // PHASE-1 COMPILE STUB (PR-W3-2A): textile / emergency smoke borrow the parts stack until their own art (visual pass).
  textile: 'parts',
  rice: 'rawFood',
  sweetPotato: 'rawFood',
  wildBerry: 'rawFood',
  simpleMeal: 'meal',
  fineMeal: 'meal',
  preservedMeal: 'meal',
  emergencySmoke: 'parts',
};

/**
 * B-07 zone lens: which sides of one zone tile are the zone's OUTER boundary. A side is outer when the neighbouring
 * tile in that direction lies outside the map or is not a tile of the same zone (same `ZoneLensMark.zoneId`) in the
 * zone lens overlay — a neighbouring tile of another zone, even of the same kind, is outer. Never wraps across rows.
 */
export interface ZoneEdgeMask {
  /** Neighbour (x, y - 1). */
  readonly top: boolean;
  /** Neighbour (x + 1, y). */
  readonly right: boolean;
  /** Neighbour (x, y + 1). */
  readonly bottom: boolean;
  /** Neighbour (x - 1, y). */
  readonly left: boolean;
}

export interface DrawEnv {
  readonly ctx: CanvasRenderingContext2D;
  readonly projection: Projection;
  /** Animation clock (ms). */
  readonly timeMs: number;
}

/**
 * Draws something that occupies tile (x, y). Optional trailing parameters supply a 4-way neighbor bitmask
 * (N=1, E=2, S=4, W=8) and per-tile state flags (e.g. bit 0 = combat repair-locked) when called by renderer.ts;
 * drawers and tests that omit them default to 0.
 * PR-S S2 fortification kinds (rampart* / gate*, MAP-81): `mask` = FortRenderInfo.connect and `flags` packs
 * bit 0 = repair-locked, bits 1-4 = FortRenderInfo.outward (N=1 E=2 S=4 W=8, shifted left by 1), bit 5 = gate open
 * (fortRender.ts `fortDrawFlags`); the material tier is the kind itself.
 */
export type TileDrawer = (env: DrawEnv, x: number, y: number, mask?: number, flags?: number) => void;

/**
 * PR-S S2 MAP-81 render wrapper (`src/render/fortRender.ts getFortRenderInfo`): the map's FortTileInfo (tier · connect
 * mask · outward edges · gate direction) plus `gateOpen` = a colonist stands on the gate's 4-connected group of gate
 * tiles (drawing only — no sim rule). False for a rampart.
 */
export interface FortRenderInfo extends FortTileInfo {
  readonly gateOpen: boolean;
}

/**
 * MAP-03 natural objects drawn per tile (layer 4). The 2x2 orbital beam node (MAP-10) is the one multi-tile object: it
 * is drawn once per footprint through `VisualRegistry.orbitalBeamNode` (MAP-16), never per tile.
 * PR-W3-0: includes `bedrock` (outer band, canyon walls, east protrusion — MAP-18 / MAP-19), drawn per tile through
 * `VisualRegistry.objects.bedrock` like every other tile object (with the object shadow, no id checks — ARCH-18).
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
  /**
   * Layer 1 — ground. PR-2.5B-1 (ART_PIPELINE v4.0 §3.2): low-contrast checker (soil / soilAlt, rockFloor /
   * rockFloorAlt by (x + y) parity); when s >= ViewConfig.art.terrainDetailMinTilePx, deterministic per-tile details
   * from a hash of (x, y) only (soil: grass tufts PALETTE.soilGrass + pebbles PALETTE.soilPebble; rockFloor: fine rock
   * specks) — same tile, same drawing, at any time; no Math.random.
   */
  readonly terrain: Readonly<Record<TerrainId, TileDrawer>>;
  /**
   * Optional Layer 1 detail pass (PR-W3-3V, detailed LOD only): organic soil-to-rock biome edge transitions,
   * bedrock cliff ambient occlusion shadows, and canyon approach trail weathering.
   */
  readonly terrainOverlay?: (
    env: DrawEnv,
    x: number,
    y: number,
    soilEdgeMask: number,
    cliffMask: number,
    trailFactor: number,
  ) => void;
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
   * footprint tile); node tiles get no object drawer and no object shadow. PR-2.5B-1 (B-04i): an abandoned concrete
   * rectifier pad (PALETTE.beam* concrete / grid / copper / verdigris tokens + amber beacon), inside the footprint.
   */
  readonly orbitalBeamNode: FootprintDrawer;
  /** Layer 3 — shadows. */
  readonly shadow: {
    readonly object: TileDrawer;
    readonly building: TileDrawer;
    /**
     * PR-2.5B-2 (B-05): the ONE shadow of a colonist (the colonist drawer never draws its own — no double shadow),
     * called for every look, any life state. Detailed: exactly one filled ellipse of PALETTE.shadow with x radius
     * BODY_TYPES[look.appearance.bodyType].shadowRx * s and a smaller y radius (0 < ry < rx), under the feet.
     * The simplified registry draws nothing.
     */
    readonly colonist: (env: DrawEnv, pos: Vec2, look: ColonistLook) => void;
    /** PR-W3-3A: the one shadow of a raider (same rule as `colonist`; the simplified registry draws nothing). */
    readonly enemy: (env: DrawEnv, pos: Vec2, look: EnemyLook) => void;
  };
  /**
   * PR-W3-3A Layer 3 (after the shadows) — small blood dots under a bleeding colonist (health bleed rate > 0).
   * `intensity` in (0, 1] grows with the bleed rate; dots are placed by a hash of `seed` (deterministic, no animation).
   */
  readonly bleed: (env: DrawEnv, pos: Vec2, intensity: number, seed: number) => void;
  /**
   * Layer 4 (depth sorted) — the per-tile natural / map objects (every MapObjectId but the orbital beam node).
   * PR-2.5B-1 (B-04a~e, B-04h): no-outline 2.5D inside the tile; the 1x1 shelter hatch = 4 concentric circles + a
   * 4 o'clock amber LED and no shadow of its own (Layer 3 casts the object shadow).
   */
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
   * tiles from its anchor (x, y) (rotated size), with its read-only state snapshot `look` (= facilityLook of the
   * current world). PR-2.5B-1 (B-01~B-03, ART_PIPELINE v4.0 §3): one no-outline 2.5D vector per kind; the six kinds
   * marked "회전" in the master DB (battery, cooler, vent, bed, electricStove, researchBench) face `look.rotation`, the
   * six "고정" kinds (all square footprints) look the same for every rotation; `facilityVisualState(look)` selects the
   * four-signal state; never text (ARCH-15), never a shadow (Layer 3 draws it), only PALETTE colours.
   * The power panel is drawn here; outdoor wires (MAP-55) only through `wire` (B-01a / B-08).
   * PR-2.5B-2 depth: a kind listed in ViewConfig.art.underUnitFacilityKinds (low furniture a colonist lies / stands on:
   * the bed) is depth-sorted at its footprint's TOP edge (anchor y, rank 0) instead of its bottom row, so every colonist
   * on it (y >= anchor y) is drawn after (over) it; every other kind keeps the bottom-row depth.
   */
  readonly facility: (
    env: DrawEnv,
    x: number,
    y: number,
    w: number,
    h: number,
    kind: BuildingKindId,
    look: FacilityLook,
  ) => void;
  /** Layer 4 (depth sorted) — ground item stack, drawn by its GROUND_RESOURCE_GROUP_BY_ITEM group (B-06). */
  readonly groundItem: (env: DrawEnv, x: number, y: number, itemKind: ItemKindId, amount: number) => void;
  /**
   * Layer 4 (depth sorted) — colonist at its interpolated position.
   *
   * PR-2.5B-2 detailed (B-05 v3.4, ART_PIPELINE v4.0 §3 이원화 외곽선: units are the ONLY outlined art). With
   * p = tileToScreen(pos), s = lengthToScreen(1), body = BODY_TYPES[look.appearance.bodyType]:
   * - figure: head circle in appearance.skinColour of radius body.headR * s centred at (p.x + dx, p.y + body.headY * s),
   *   torso (bodyW x bodyH from bodyTop) in shirtColour / shirtShade (two-step cell shading, the outfit drawn on it),
   *   arms (armW x armH), legs (legW x legH, legGap apart) in pantsColour / pantsShade, headgear in hatColour (a
   *   HAT_HEADGEAR_IDS entry) or hairColour, accessory and trait. dx = 0 except the cold shiver (thermal 'cold').
   * - outline: PALETTE.unitOutline strokes, lineWidth in [art.unitOutlineMinPx, art.unitOutlineMaxPx].
   * - eyes: dot eyes, no ears — two filled PALETTE.unitEye dots while open; while blinking
   *   (((timeMs + blinkOffsetMs) mod blinkPeriodMs) < art.blinkDurationMs, life 'active') two short PALETTE.unitEye
   *   strokes and no unitEye fill.
   * - facing: look.facing mirrors every x offset about p.x (sign of the offsets, never ctx.scale / transforms).
   * - life: 'incapacitated' paints the torso PALETTE.incapacitated (never shirtColour) + a '+' of two PALETTE.downMark
   *   strokes; 'dead' paints the torso PALETTE.dead (never shirtColour) + an 'x' of two PALETTE.hazardBlack strokes.
   *   Neither shows an emote, a tool or a thermal effect.
   * - hauling: activity 'hauling' with carrying !== null -> a filled square of RESOURCE_COLOURS[carrying] wholly above
   *   the top of the head (kept from week 1).
   * - working: activity 'working' -> the spinning PALETTE.workingArc stroke arc (env.timeMs, kept from week 1); plus the
   *   job tool look.tool when it is not null and s >= art.toolMinTilePx, painted only with the PALETTE.tool* tokens
   *   (which nothing else uses).
   * - foot dust: activity 'moving' && look.onSoil && s >= art.footDustMinTilePx -> PALETTE.unitDust puffs (env.timeMs).
   * - thermal: 'cold' -> shiver (dx varies with env.timeMs), PALETTE.unitBreath breath, PALETTE.unitBlush cheeks and a
   *   scarf in hatColour; 'hot' -> PALETTE.unitSweat drops; 'comfort' -> none of breath / blush / sweat and no shiver.
   *   Breath / sweat may pulse with env.timeMs but show at least once in every 4000 ms.
   * - mood emote (life 'active'): 'happy' / 'tired' / 'alert' -> a pure vector emote (optional PALETTE.emoteBubble
   *   backing + PALETTE.emoteHappy / emoteTired / emoteAlert mark) above the head, at least once in every 4000 ms
   *   (it may pulse); 'calm' -> no emote token at all.
   * - never: text, images, gradients, canvas transforms, shadowBlur, PALETTE.shadow (Layer 3 draws the one shadow) or
   *   the legacy PALETTE.colonist / colonistOutline / lifeMark tokens. Everything stays within
   *   [p.x - 0.8s, p.x + 0.8s] x [p.y - 1.3s, p.y + 0.7s].
   *
   * Simplified (strategic LOD): life 'active' -> a body circle of appearance.shirtColour centred at p with radius
   * max(body.simpleR * s, ViewConfig.lod.unitMinRadiusPx) + a two-tone head circle (appearance.skinColour + hatColour
   * for a HAT_HEADGEAR_IDS headgear, else hairColour) inside it; 'incapacitated' -> one circle of PALETTE.incapacitated
   * of the same radius; 'dead' -> one circle of PALETTE.dead of the same radius (the death mark kept from week 1);
   * look.selected adds the selection ring (radius x 2).
   */
  readonly colonist: (env: DrawEnv, pos: Vec2, look: ColonistLook) => void;
  /**
   * PR-W3-3A Layer 4 (depth sorted, rank 2 like colonists) — one raider at its interpolated position. Detailed: a unit
   * (PALETTE.unitOutline outline, two-step cell shading, dot eyes in a balaclava eye band, the hostile armband) whose
   * silhouette follows `look.line` (assault plate + visor, shooter long gun, support backpack), the commander adds an
   * antenna and a red beacon blinking with env.timeMs; a small HP bar above the head (gold rim for the commander);
   * `disrupted` adds the cyan EMP crackle (env.timeMs). Mirrored by `look.facing` (never transforms), never text.
   * Simplified: one body circle (enemySimple / enemyCommanderSimple) + the HP bar.
   */
  readonly enemy: (env: DrawEnv, pos: Vec2, look: EnemyLook) => void;
  /** Layer 5 — completed roof (drawn faintly over everything). */
  readonly roof: TileDrawer;
  /**
   * Layer 5 — blueprint on one tile; progress = workDone / required work, 0..1. A building blueprint is drawn on every
   * tile of its footprint.
   */
  readonly blueprint: (env: DrawEnv, x: number, y: number, kind: BlueprintKind, progress: number) => void;
  /** Layer 5 — harvest / demolish designation marker. */
  readonly designation: Readonly<Record<DesignationKind, TileDrawer>>;
  /**
   * Layer 5 — two-step paint-tool preview (CoC build UI 2026-12-13: cyan = valid, red = invalid). PR-S S2: `outward`
   * (CARDINAL_BIT N=1 E=2 S=4 W=8, 0 = none) = the rampart / gate tile's outward edges, drawn as a band on those edges.
   */
  readonly preview: (env: DrawEnv, x: number, y: number, valid: boolean, outward?: number) => void;
  /** Layer 5 — selection ring around the selected colonist. */
  readonly selection: (env: DrawEnv, pos: Vec2) => void;
  /** Layer 5 — remaining path of the selected colonist (first point = its interpolated position). */
  readonly path: (env: DrawEnv, points: readonly Vec2[]) => void;
  /**
   * PR-W3-3A Layer 5 (after roofs) — one CMB-53 smoke area: soft puffs inside `radius` tiles around the continuous
   * centre, drifting with env.timeMs; `fade` in [0, 1] = 1 while fresh, falling to 0 at expiry.
   */
  readonly smoke: (env: DrawEnv, center: Vec2, radius: number, fade: number) => void;
  /** PR-W3-3A Layer 5 — an ORD-30 formation slot marker on tile (x, y); `occupied` = its colonist stands there. */
  readonly formationSlot: (env: DrawEnv, x: number, y: number, occupied: boolean) => void;
  /**
   * PR-W3-3A Layer 5 — the CMB-51 base-support aim circle (radius in tiles); `valid` false = cannot fire now.
   * CoC build UI (director 2026-12-13): a hollow glowing ring (interior alpha <= 0.06, crisp 2~3 CSS px line + a wide
   * faint outer glow, slow ~1.2 s breathing from env.timeMs, no dashes) with a small centre dot; red when not valid.
   * The `이름 · 🔋비용` label above it is a DOM overlay (app layer, `placeAimLabel`), not canvas text (ARCH-15).
   */
  readonly supportAim: (env: DrawEnv, center: Vec2, radius: number, kind: BaseSupportKind, valid: boolean) => void;
  /**
   * CoC build UI (director 2026-12-13) shared range circle (radius in tiles): faint white interior (alpha ~0.12) and a
   * crisp white line, no glow (told apart from the cyan glowing support-aim ring). First user: the weapon range of the
   * colonist selected in combat; buildings join through ViewConfig.rangeCircles.buildings.
   */
  readonly rangeCircle: (env: DrawEnv, center: Vec2, radius: number) => void;
  /**
   * CoC build UI (director 2026-12-13): one floor tile of a facility being placed — deep green (valid) / deep red
   * (invalid), fill alpha ~0.5 + a crisp border.
   */
  /**
   * One tile of the placement ghost floor (deep green / red); `edges` = the footprint's outer sides on this tile
   * (N=1 E=2 S=4 W=8), where a rim band is drawn just outside the footprint.
   */
  readonly placementTile: (env: DrawEnv, x: number, y: number, valid: boolean, edges: number) => void;
  /**
   * CoC build UI (director 2026-12-13): the translucent (~60%) art of the facility being placed over its rotated
   * footprint (top-left x, y; size w x h). Always the 2D facility art, so it also shows in front of the WebGL world.
   */
  readonly placementGhost: (
    env: DrawEnv,
    x: number,
    y: number,
    w: number,
    h: number,
    kind: BuildingKindId,
    rotation: Rotation,
  ) => void;
  /**
   * CoC build UI (director 2026-12-13): a screen-fixed arrow handle centred at (sx, sy) pointing `dir`, `sizePx` long.
   * tone 'move' = green 4-way move arrows of a placement ghost; 'extend' = cyan wall / wire line handles.
   */
  readonly handleArrow: (env: DrawEnv, sx: number, sy: number, dir: Dir4, sizePx: number, tone: HandleTone) => void;
  /** CoC build UI (director 2026-12-13): one tile of the [줄 선택] picked line. */
  readonly lineHighlight: (env: DrawEnv, x: number, y: number) => void;
  /**
   * PR-W3-3A combat juice (render-only, never a simulation input): drawn after the overlays of Layer 5, before the
   * lens. `t` = age / duration in [0, 1). Both registries share these drawers.
   */
  readonly juice: {
    readonly tracer: (env: DrawEnv, from: Vec2, to: Vec2, side: 'colonist' | 'enemy', t: number) => void;
    readonly muzzleFlash: (env: DrawEnv, at: Vec2, toward: Vec2, t: number) => void;
    readonly impact: (env: DrawEnv, at: Vec2, hit: boolean, seed: number, t: number) => void;
    /** White hit flash over a unit (ARCH-16 effects: drawn over the unit's body box). */
    readonly hitFlash: (env: DrawEnv, at: Vec2, t: number) => void;
    readonly empRing: (env: DrawEnv, center: Vec2, radius: number, strong: boolean, t: number) => void;
    readonly burst: (env: DrawEnv, at: Vec2, kind: 'breach' | 'kill' | 'commander', seed: number, t: number) => void;
  };
  /**
   * Layer 5 — W2-1 lens overlays (UX-04), drawn after `preview` / `selection` / `path`. The simplified (strategic)
   * registry draws colour only: its `roomLabel` draws nothing. (The wall-embedded front / back arrows were removed by
   * the director's "direction by shape" rule, 2026-12-13: the cooler / vent art shows its sides itself.)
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
     * PR-2.5B-1 (B-07): `edges` = the tile's outer zone boundary sides. The detailed registry keeps the face fill and,
     * when s = lengthToScreen(1) >= ViewConfig.art.zoneBorderMinTilePx, adds a dashed line along each outer side only
     * (stockpile PALETTE.zoneStockpileBorder, growing PALETTE.zoneGrowingBorder); the simplified registry draws the face
     * fill only.
     */
    readonly zoneTile: (
      env: DrawEnv,
      x: number,
      y: number,
      zone: ZoneKind,
      priority: StockpilePriority | null,
      crop: GrowingCropId | null,
      edges: ZoneEdgeMask,
    ) => void;
  };
}

// ---------------------------------------------------------------------------
// Renderer (src/render/renderer.ts)
// ---------------------------------------------------------------------------

export interface PreviewMark {
  readonly x: number;
  readonly y: number;
  readonly valid: boolean;
  /** PR-S S2: outward edges (CARDINAL_BIT) of a valid rampart / gate preview tile (MAP-77); absent = none. */
  readonly outward?: number;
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
  /** PR-2.5B-1 (B-07): the zone the tile belongs to — outer edges are computed per zone (ZoneEdgeMask). */
  readonly zoneId: ZoneId;
  readonly kind: ZoneKind;
  /** Stockpile priority, null for a growing zone. */
  readonly priority: StockpilePriority | null;
  /** Growing crop (null = fallow), null for a stockpile. */
  readonly crop: GrowingCropId | null;
}

/**
 * UX-04 zone lens (W2-2): every listed tile drawn through registry.lens.zoneTile when visible, with its ZoneEdgeMask
 * computed from ALL listed tiles (culled neighbours still count as same-zone tiles).
 */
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
  /** CoC build UI (director 2026-12-13): the facility being placed (ghost + floor + 4-way move arrows); null = none. */
  readonly placement: PlacementMark | null;
  /** CoC build UI: tile carrying the wall / wire line arrow handles (end of the last segment); null = none. */
  readonly lineHandle: TilePos | null;
  /** CoC build UI: the [줄 선택] picked line (highlighted tiles); empty = none. */
  readonly lineHighlight: readonly TilePos[];
  /** CoC build UI: shared white range circles (building range table, combat weapon range); absent or empty = none. */
  readonly rangeCircles?: readonly RangeCircleMark[];
  /** PR-W3-3A ORD-30 formation slot markers (muster / raid preset); absent or empty = none. */
  readonly formationSlots?: readonly FormationSlotMark[];
  /** PR-W3-3A CMB-51 base-support aim preview; absent or null = none. */
  readonly supportAim?: SupportAimMark | null;
}

/** CoC build UI (director 2026-12-13): screen direction of an arrow handle (the grid is screen-aligned). */
export type Dir4 = 'up' | 'right' | 'down' | 'left';
export const DIR4: readonly Dir4[] = ['up', 'right', 'down', 'left'];

/** Arrow handle colour family: 'move' = placement move arrows (green), 'extend' = wall / wire line handles (cyan). */
export type HandleTone = 'move' | 'extend';

/** CoC build UI: the facility being placed (rotated footprint, top-left anchor). */
export interface PlacementMark {
  readonly kind: BuildingKindId;
  readonly x: number;
  readonly y: number;
  /** Rotated footprint size in tiles. */
  readonly w: number;
  readonly h: number;
  readonly rotation: Rotation;
  /** placeBuildingBlueprint dry run accepted the spot. */
  readonly valid: boolean;
}

/** CoC build UI shared range circle: around a fixed point, or around a colonist's interpolated position. */
export type RangeCircleMark =
  | { readonly at: 'point'; readonly center: Vec2; readonly radius: number }
  | { readonly at: 'colonist'; readonly id: ColonistId; readonly radius: number };

/** CoC build UI: what a press landed on (app input routes a drag / tap there instead of panning / painting). */
export type HandleHit =
  | { readonly kind: 'placementBody' }
  | { readonly kind: 'placementArrow'; readonly dir: Dir4 }
  | { readonly kind: 'lineArrow'; readonly dir: Dir4 };

/** CoC build UI: screen size of the arrow handles (ViewConfig.buildHandles). */
export interface HandleSpec {
  /** Drawn arrow length (CSS px, zoom independent). */
  readonly arrowPx: number;
  /** Square hit box side (CSS px, >= the 44 px touch target). */
  readonly hitPx: number;
  /** Gap between the footprint edge and the arrow's near end (CSS px). */
  readonly gapPx: number;
}

/** One arrow handle on screen. */
export interface ScreenArrow {
  readonly dir: Dir4;
  readonly sx: number;
  readonly sy: number;
}

/** PR-W3-3A one formation slot marker. */
export interface FormationSlotMark {
  readonly x: number;
  readonly y: number;
  readonly occupied: boolean;
}

/** PR-W3-3A base-support aim preview (continuous tile centre, radius in tiles). */
export interface SupportAimMark {
  readonly center: Vec2;
  readonly radius: number;
  readonly kind: BaseSupportKind;
  readonly valid: boolean;
}

// ---------------------------------------------------------------------------
// PR-W3-3A combat juice (src/render/juice.ts) — render / host only, never a simulation input
// ---------------------------------------------------------------------------

/** One live effect. Positions are continuous tile points captured when its SimEvent arrived. */
export type JuiceEffect =
  | {
      readonly kind: 'shot';
      readonly startMs: number;
      readonly from: Vec2;
      readonly to: Vec2;
      readonly side: 'colonist' | 'enemy';
      readonly hit: boolean;
      readonly seed: number;
    }
  | { readonly kind: 'hitFlash'; readonly startMs: number; readonly targetId: string }
  | { readonly kind: 'empRing'; readonly startMs: number; readonly center: Vec2; readonly radius: number; readonly strong: boolean }
  | {
      readonly kind: 'burst';
      readonly startMs: number;
      readonly at: Vec2;
      readonly burst: 'breach' | 'kill' | 'commander';
      readonly seed: number;
    };

/**
 * Juice state (immutable): live effects (oldest first, capped) + camera trauma in [0, 1] at `traumaAtMs` (it decays
 * linearly from there). Pure functions in src/render/juice.ts advance it from SimEvents and the frame clock.
 */
export interface JuiceState {
  readonly effects: readonly JuiceEffect[];
  readonly trauma: number;
  readonly traumaAtMs: number;
}

/** What one batch of SimEvents asks the host / platform for (src/render/juice.ts `applyJuiceEvents`). */
export interface JuiceReaction {
  readonly state: JuiceState;
  /** Longest hitstop asked for by the batch (ms, 0 = none) — handed to GameRuntime.hitStop. */
  readonly hitStopMs: number;
  /** Haptic cues of the batch, strongest first, no duplicates. */
  readonly haptics: readonly JuiceHaptic[];
}

/** Haptic cue ids (mapped to platform HapticPatternId by the app). */
export type JuiceHaptic = 'impactHeavy' | 'impactLight' | 'success' | 'warning';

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
  /** PR-W3-3A combat juice to draw this frame; absent / null = none. */
  readonly juice?: JuiceState | null;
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
