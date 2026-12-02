/**
 * Map domain contract (headless). SSOT: `docs/spec/map.md` (MAP-xx).
 *
 * Tile grid (160x120 by default, MAP-01), terrain, natural objects, built structures (walls / doors / floors /
 * roofs / wires), multi-tile buildings (설비·가구, MAP-50~54), zones (MAP-60~61), blueprints, designations,
 * passability / movement multipliers, change flags (MAP-28) and room detection. The map knows nothing about
 * colonists, ground items, reservations or storage (those belong to `sim/world`).
 *
 * Every function is pure: inputs are never mutated. Structural sharing (MAP-29, ARCH-03): only the
 * arrays / records whose contents change are copied; everything else keeps the same reference.
 * All balance numbers come from MapConfig / BuildConfig / MovementConfig (src/data).
 */

import type { ItemCategory, ItemKindId, MaterialItemId } from '../items/types';
import type { RngState } from '../rng/types';

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

/** Row-major tile index `y * width + x` (MAP-01). */
export type TileIndex = number;

export interface TilePos {
  readonly x: number;
  readonly y: number;
}

/**
 * Resources used in week 1 (GDD §3-1) = the material item kinds (WLD-91). The order is the fixed drop / delivery
 * order.
 */
export type ResourceId = MaterialItemId;
export const RESOURCE_IDS: readonly ResourceId[] = ['wood', 'stone', 'steel', 'parts'];

/** Resource counts. A missing key means 0. Values are non-negative integers. */
export type ResourceAmounts = Readonly<Partial<Record<ResourceId, number>>>;

/** MAP-02. */
export type TerrainId = 'soil' | 'rockFloor';
export const TERRAIN_IDS: readonly TerrainId[] = ['soil', 'rockFloor'];

/** MAP-03. Properties live in `MapConfig.objects` (ARCH-18). */
export type MapObjectId =
  | 'rockHill'
  | 'steelVein'
  | 'ruin'
  | 'tree'
  | 'berryBush'
  | 'geyser'
  | 'shelterHatch';
export const MAP_OBJECT_IDS: readonly MapObjectId[] = [
  'rockHill',
  'steelVein',
  'ruin',
  'tree',
  'berryBush',
  'geyser',
  'shelterHatch',
];

/** MAP-20. Properties live in `BuildConfig.structures` (ARCH-18). `wire` = outdoor power wire (MAP-55). */
export type StructureKind = 'wall' | 'door' | 'floor' | 'roof' | 'wire';
export const STRUCTURE_KINDS: readonly StructureKind[] = ['wall', 'door', 'floor', 'roof', 'wire'];

/**
 * Structure layers. The order is the fixed reporting / tie-break order (MAP-22, WLD-42).
 * `building` = walls / doors; buildings (MAP-50) share its occupancy (MAP-21, MAP-53). `wire` coexists with every
 * other layer (MAP-55).
 */
export type StructureLayer = 'building' | 'floor' | 'roof' | 'wire';
export const STRUCTURE_LAYERS: readonly StructureLayer[] = ['building', 'floor', 'roof', 'wire'];

/** MAP-50 buildings (설비·가구, 2주차 메타데이터). Properties live in `BuildConfig.buildings` (ARCH-18). */
export type BuildingKindId =
  | 'powerPanel'
  | 'woodGenerator'
  | 'solarPanel'
  | 'battery'
  | 'cooler'
  | 'heater'
  | 'vent'
  | 'electricStove'
  | 'researchBench'
  | 'lamp'
  | 'bed'
  | 'table';
export const BUILDING_KIND_IDS: readonly BuildingKindId[] = [
  'powerPanel',
  'woodGenerator',
  'solarPanel',
  'battery',
  'cooler',
  'heater',
  'vent',
  'electricStove',
  'researchBench',
  'lamp',
  'bed',
  'table',
];

/** Anything a blueprint can become: a structure (one tile) or a building (its footprint, MAP-51). */
export type BlueprintKind = StructureKind | BuildingKindId;

/**
 * MAP-51 rotation: 0 north, 1 east, 2 south, 3 west (the facing direction). Odd rotations swap the footprint's
 * width and height. Structures always have rotation 0.
 */
export type Rotation = 0 | 1 | 2 | 3;
export const ROTATIONS: readonly Rotation[] = [0, 1, 2, 3];

/** MAP-51 building instance id: `MapState.nextBuildingSeq` at completion (1, 2, 3, ...). */
export type BuildingId = number;

/** MAP-60 zone id: `MapState.nextZoneSeq` at creation (1, 2, 3, ...). */
export type ZoneId = number;

/** MAP-60 stockpile priority (haul destination order is W2-2, OQ-126). */
export type StockpilePriority = 'low' | 'normal' | 'high';
export const STOCKPILE_PRIORITIES: readonly StockpilePriority[] = ['low', 'normal', 'high'];

/** MAP-60 crops a growing zone can be set to (week 2). */
export type GrowingCropId = Extract<ItemKindId, 'rice' | 'sweetPotato'>;
export const GROWING_CROP_IDS: readonly GrowingCropId[] = ['rice', 'sweetPotato'];

/**
 * MAP-28 change flags: which derived caches must be rebuilt (nav = movement graph, room = MAP-40 rooms,
 * power = power grid from W2-1). Map functions only ever turn flags on; the world clears them (WLD-70).
 */
export interface DirtyFlags {
  readonly nav: boolean;
  readonly room: boolean;
  readonly power: boolean;
}

/**
 * MAP-28 flags raised by completing / removing a structure of each layer (structural contract, not balance):
 * building (wall / door) -> nav + room + power, floor -> nav + power, roof -> room, wire -> power.
 */
export const STRUCTURE_LAYER_DIRTY: Readonly<Record<StructureLayer, DirtyFlags>> = {
  building: { nav: true, room: true, power: true },
  floor: { nav: true, room: false, power: true },
  roof: { nav: false, room: true, power: false },
  wire: { nav: false, room: false, power: true },
};

/**
 * MAP-14 concentric zones around the shelter hatch, by Euclidean tile distance d (squared, integer):
 * inner d <= zones.innerRadius, middle innerRadius < d <= zones.middleRadius, outer d > middleRadius.
 * The order is the fixed generation order (MAP-06, MAP-08).
 */
export type MapZoneId = 'inner' | 'middle' | 'outer';
export const MAP_ZONE_IDS: readonly MapZoneId[] = ['inner', 'middle', 'outer'];

/** MAP-24. `mine` / `chop` / `deconstruct` target objects; `demolish` targets built structures. */
export type DesignationKind = 'mine' | 'chop' | 'deconstruct' | 'demolish';
export const DESIGNATION_KINDS: readonly DesignationKind[] = ['mine', 'chop', 'deconstruct', 'demolish'];

/** Designation kinds that target a natural object (`MapObjectSpec.harvest.designation`). */
export type ObjectDesignationKind = Exclude<DesignationKind, 'demolish'>;

/** `"<layer>:<tileIndex>"`, e.g. `"building:1234"` (MAP-21). */
export type BlueprintKey = string;

/** `"<tileIndex>"`, e.g. `"1234"` (MAP-24). Also the key format of `MapState.ruinParts` / `ruinClusterByTile`. */
export type DesignationKey = string;

/** MAP-21 rejection reasons, checked in this order. */
export type PlacementRejectReason = 'outOfBounds' | 'naturalObject' | 'layerOccupied' | 'blueprintExists';

/** MAP-53 building blueprint rejection reasons, checked in this order (first failing reason only). */
export type BuildingPlacementRejectReason =
  | 'invalidRotation'
  | 'outOfBounds'
  | 'naturalObject'
  | 'layerOccupied'
  | 'blueprintExists'
  | 'maxPerBase'
  | 'embedSideBlocked';

/** MAP-61 zone tile rejection reasons, checked in this order. */
export type ZoneTileRejectReason = 'outOfBounds' | 'impassable' | 'notSoil' | 'zoneOccupied';

/** MAP-24 rejection reasons, checked in this order. */
export type DesignationRejectReason = 'outOfBounds' | 'invalidTarget' | 'alreadyDesignated';

// ---------------------------------------------------------------------------
// State (plain JSON, ARCH-13)
// ---------------------------------------------------------------------------

export interface Blueprint {
  readonly kind: BlueprintKind;
  /** Structure: its tile. Building: the anchor = top-left tile of the rotated footprint (MAP-51). */
  readonly tile: TileIndex;
  /** MAP-51. Always 0 for a structure. */
  readonly rotation: Rotation;
  /** Resources already delivered (missing key = 0). */
  readonly delivered: ResourceAmounts;
  /** Accumulated work (work speed 1.0 for 1 tick = 1). */
  readonly workDone: number;
}

export interface Designation {
  readonly kind: DesignationKind;
  /** Target tile. A `demolish` designation of a building is stored on the building's anchor tile (MAP-24). */
  readonly tile: TileIndex;
  readonly workDone: number;
}

/** MAP-40. */
export interface RoomInfo {
  readonly id: number;
  readonly tileCount: number;
  readonly roofedCount: number;
  /** roofedCount / tileCount >= rooms.indoorRoofRatio */
  readonly indoor: boolean;
}

export interface RoomsResult {
  /** Room id per tile; -1 = outdoors or boundary tile. Length width * height (derived cache, MAP-42). */
  readonly roomIdByTile: Readonly<Int32Array>;
  /** Ordered by id (0, 1, 2, ...). */
  readonly rooms: readonly RoomInfo[];
}

/** Flat JSON value of a building's runtime state slot (MAP-51). */
export type BuildingStateValue = number | boolean | string | null;

/** MAP-51 a completed building (설비·가구). Plain JSON (saved). */
export interface BuildingInstance {
  readonly id: BuildingId;
  readonly kind: BuildingKindId;
  /** Top-left tile of the rotated footprint. */
  readonly anchorTile: TileIndex;
  readonly rotation: Rotation;
  /** Switched on (W2-1 power / 절전령 read it). true at completion. */
  readonly enabled: boolean;
  /** Minimal per-building runtime slots owned by later domains (e.g. stored energy). `{}` at completion. */
  readonly state: Readonly<Record<string, BuildingStateValue>>;
}

/** MAP-60 stockpile settings (a flexible filter contract that any OQ-126 outcome can use). */
export interface StockpileSettings {
  readonly kind: 'stockpile';
  readonly priority: StockpilePriority;
  /** Accepted categories, deduplicated, in ITEM_CATEGORIES order. */
  readonly allowedCategories: readonly ItemCategory[];
  /** Item kinds refused even when their category is allowed, deduplicated, in ITEM_KIND_IDS order. */
  readonly deniedItems: readonly ItemKindId[];
}

/** MAP-60 growing zone settings. */
export interface GrowingSettings {
  readonly kind: 'growing';
  readonly crop: GrowingCropId | null;
}

export type ZoneSettings = StockpileSettings | GrowingSettings;
export type ZoneKind = ZoneSettings['kind'];

/** MAP-60 a zone: its settings + id + tiles (ascending, no duplicates, never empty). Plain JSON (saved). */
export type Zone = ZoneSettings & {
  readonly id: ZoneId;
  readonly tiles: readonly TileIndex[];
};

export interface MapState {
  readonly width: number;
  readonly height: number;
  readonly terrain: readonly TerrainId[];
  readonly objects: readonly (MapObjectId | null)[];
  /** Completed structures per layer. building: wall/door, floor: floor, roof: roof, wire: wire (MAP-55). */
  readonly structures: Readonly<Record<StructureLayer, readonly (StructureKind | null)[]>>;
  /** MAP-51 completed buildings by id (JSON key = String(id)). */
  readonly buildingsById: Readonly<Record<BuildingId, BuildingInstance>>;
  /** Id of the next completed building (starts at 1). */
  readonly nextBuildingSeq: number;
  /**
   * MAP-52 derived occupancy cache: building id per tile, -1 = none. Kept up to date by every map function that
   * adds / removes a building; never saved (rebuilt on load with computeBuildingIdByTile). Never mutated in place.
   */
  readonly buildingIdByTile: Readonly<Int32Array>;
  /** MAP-60 zones by id (JSON key = String(id)). */
  readonly zonesById: Readonly<Record<ZoneId, Zone>>;
  /** Id of the next created zone (starts at 1). */
  readonly nextZoneSeq: number;
  readonly blueprints: Readonly<Record<BlueprintKey, Blueprint>>;
  readonly designations: Readonly<Record<DesignationKey, Designation>>;
  /** Pre-rolled parts per ruin tile (only entries > 0), consumed on deconstruction (MAP-08). */
  readonly ruinParts: Readonly<Record<DesignationKey, number>>;
  /**
   * Ruin cluster id per ruin tile (MAP-08, MAP-15). Keys = exactly the tiles whose object is `ruin`;
   * ids are 0, 1, 2, ... in cluster placement order. An entry is removed when that ruin is
   * deconstructed (MAP-26), so a cluster keeps its id while it shrinks.
   */
  readonly ruinClusterByTile: Readonly<Record<DesignationKey, number>>;
  readonly hatchIndex: TileIndex;
  /** Exactly geysers.count entries, in band order near -> mid -> far (MAP-10). */
  readonly geyserIndices: readonly TileIndex[];
  /** Blueprint keys placed by the last placement that placed >= 1 blueprint (MAP-21, MAP-23). */
  readonly lastPlacement: readonly BlueprintKey[];
  /** MAP-28 change flags (replaces the week-1 `gridDirty`). Saved. */
  readonly dirtyFlags: DirtyFlags;
  /** Room cache (MAP-40, MAP-42), valid when dirtyFlags.room === false. Derived, never saved. */
  readonly roomIdByTile: Readonly<Int32Array>;
  readonly rooms: readonly RoomInfo[];
}

// ---------------------------------------------------------------------------
// Config (values live in src/data/mapConfig.ts, buildConfig.ts, movementConfig.ts)
// ---------------------------------------------------------------------------

/** Inclusive integer range. */
export interface IntRange {
  readonly min: number;
  readonly max: number;
}

export interface HarvestSpec {
  readonly designation: ObjectDesignationKind;
  /** Work required (work speed 1.0 for 1 tick = 1), MAP-25. */
  readonly workTicks: number;
  readonly yield: ResourceAmounts;
}

export interface MapObjectSpec {
  readonly passable: boolean;
  /** null = cannot be designated in week 1. */
  readonly harvest: HarvestSpec | null;
}

/** MAP-06 organic rock hills of one zone. */
export interface RockHillZoneSpec {
  readonly count: IntRange;
  /** Main disc radius r0 (integer tiles). min >= 2 so every disc has cut corners. */
  readonly radius: IntRange;
  /** Extra lobe discs per hill (centre inside the main disc, radius in [radius.min, r0]). */
  readonly lobes: IntRange;
}

/** MAP-12 vegetation chances of one zone (outside ruin forests, see `ruins.forestTreeChance`). */
export interface VegetationZoneSpec {
  readonly treeChance: number;
  readonly berryChance: number;
}

export interface MapConfig {
  readonly width: number;
  readonly height: number;
  /** [F 3] MAP-09. */
  readonly minPassageWidth: number;
  /** Random placement attempts per feature / cluster / geyser before giving up (MAP-06 ~ MAP-10). */
  readonly maxPlacementAttempts: number;
  readonly hatch: {
    /** Chebyshev radius around the map centre tile (floor(W/2), floor(H/2)) (MAP-05). */
    readonly centerRadius: number;
    /** Chebyshev radius around the hatch with no other object and only soil (MAP-05, MAP-11). */
    readonly clearRadius: number;
  };
  /** MAP-14 zone boundaries (Euclidean tiles from the hatch). innerRadius < middleRadius. */
  readonly zones: {
    readonly innerRadius: number;
    readonly middleRadius: number;
  };
  /** MAP-06 organic rock hills per zone. */
  readonly rockHills: Readonly<Record<MapZoneId, RockHillZoneSpec>>;
  /** MAP-07 solid rectangles, width and height each drawn from `size`, every tile outside the inner zone. */
  readonly steelVeins: { readonly count: IntRange; readonly size: IntRange };
  /** MAP-08 ruin clusters. */
  readonly ruins: {
    /** Cluster count per zone (cluster centre inside the zone). */
    readonly clusters: Readonly<Record<MapZoneId, IntRange>>;
    /** Pieces per cluster; a cluster that ends with fewer than min pieces is rolled back. */
    readonly piecesPerCluster: IntRange;
    /** Piece rectangle width and height (each drawn). */
    readonly pieceSize: IntRange;
    /** A piece's top-left tile is within this Chebyshev distance of the cluster centre (each axis drawn). */
    readonly clusterRadius: number;
    /** Minimum Chebyshev distance between two cluster centres. */
    readonly clusterSpacing: number;
    /** Placement attempts per piece. */
    readonly pieceAttempts: number;
    /** Tiles within this Euclidean distance of a cluster centre use `forestTreeChance` (MAP-12). */
    readonly forestRadius: number;
    readonly forestTreeChance: number;
    readonly partsChance: number;
    readonly partsAmount: IntRange;
  };
  readonly geysers: {
    /** [F 3] MAP-10. Equals bands.length. */
    readonly count: number;
    /** Minimum Manhattan distance between two geysers. */
    readonly minSpacing: number;
    /**
     * MAP-10: a geyser tile keeps at least this many tiles to every map edge
     * (edgeMargin <= x <= W - 1 - edgeMargin, same for y), in every placement stage including both fallbacks.
     */
    readonly edgeMargin: number;
    /**
     * MAP-10 distance bands (Euclidean tiles from the hatch, inclusive), in order near -> mid -> far.
     * Geyser k is placed in bands[k].
     */
    readonly bands: readonly IntRange[];
  };
  /** MAP-11 rock floor = hill / vein footprints + natural spread around them. */
  readonly rockFloor: {
    readonly targetRatio: number;
    readonly tolerance: number;
  };
  /** MAP-12 per zone. */
  readonly vegetation: Readonly<Record<MapZoneId, VegetationZoneSpec>>;
  readonly objects: Readonly<Record<MapObjectId, MapObjectSpec>>;
  readonly rooms: {
    /** [F 0.75] MAP-40. */
    readonly indoorRoofRatio: number;
  };
}

export interface StructureSpec {
  readonly layer: StructureLayer;
  readonly cost: ResourceAmounts;
  readonly workTicks: number;
  /** Minimum construction skill level to build (WLD-41). */
  readonly skillHurdle: number;
  /** Only meaningful on the building layer (MAP-30). */
  readonly passable: boolean;
  /** MAP-40. */
  readonly roomBoundary: boolean;
  /** OQ-120: walls, floors, doors and wires conduct power to their 4 neighbours; roofs do not (read by W2-1). */
  readonly conductsPower: boolean;
}

/** MAP-50 building registry entry (ARCH-18: logic reads these properties, never the id). */
export interface BuildingSpec {
  /** Footprint at rotation 0, in tiles (integers >= 1). Odd rotations swap w and h (MAP-51). */
  readonly size: { readonly w: number; readonly h: number };
  /** false => only rotation 0 is accepted (MAP-53 invalidRotation). */
  readonly rotatable: boolean;
  /** MAP-30: false => every footprint tile is impassable. */
  readonly passable: boolean;
  /** MAP-40: true => every footprint tile is a room boundary. */
  readonly roomBoundary: boolean;
  /**
   * OQ-122 wall-embedded 1x1 device (cooler, vent): works on its front (facing) and back tiles and doubles as a
   * room boundary. MAP-53: both side tiles must be inside the grid and passable.
   */
  readonly wallEmbedded: boolean;
  /** OQ-120: footprint tiles conduct power to their 4 neighbours (read by W2-1). */
  readonly conductsPower: boolean;
  /** Power per game hour: > 0 generates, < 0 consumes, 0 none (⚡, OQ-108; read by W2-1). */
  readonly powerDelta: number;
  readonly cost: ResourceAmounts;
  /** Work required (work speed 1.0 for 1 tick = 1), MAP-25. */
  readonly workTicks: number;
  /** Minimum construction skill level to build (WLD-41). */
  readonly skillHurdle: number;
  /** Research node that unlocks it (null = tier 0). Metadata only until the research domain exists (W2-4). */
  readonly requiredResearch: string | null;
  /** Built + blueprinted instances allowed per base (null = unlimited), MAP-53 maxPerBase. */
  readonly maxPerBase: number | null;
}

export interface BuildConfig {
  readonly structures: Readonly<Record<StructureKind, StructureSpec>>;
  /** MAP-50. */
  readonly buildings: Readonly<Record<BuildingKindId, BuildingSpec>>;
  readonly demolish: {
    /** demolish work = sum(workTicks of structures on the tile) * workRatio (MAP-25). */
    readonly workRatio: number;
    /** refund per resource = floor(sum(cost) * refundRatio) (MAP-26). */
    readonly refundRatio: number;
  };
}

export interface MovementConfig {
  /** [T 0.25] tiles per tick = 2.5 tiles per real second at 1x (OQ-109, WLD-30). */
  readonly baseTilesPerTick: number;
  readonly terrainSpeed: Readonly<Record<TerrainId, number>>;
  /** Multipliers for structures (missing = 1). Floor layer replaces terrain; building layer multiplies (MAP-31). */
  readonly structureSpeed: Readonly<Partial<Record<StructureKind, number>>>;
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export interface MapGenResult {
  readonly map: MapState;
  /** mapGen stream state after generation (the world keeps drawing from it). */
  readonly rng: RngState;
}

export interface TileRejection<R> {
  readonly tile: TilePos;
  readonly reason: R;
}

export interface PlaceBlueprintsResult {
  readonly map: MapState;
  /** Keys placed, in input order. */
  readonly placed: readonly BlueprintKey[];
  /** In input order. */
  readonly rejected: readonly TileRejection<PlacementRejectReason>[];
}

export interface CancelBlueprintsResult {
  readonly map: MapState;
  /** Removed blueprints (with their delivered resources). Order: see MAP-22 / MAP-23. */
  readonly cancelled: readonly Blueprint[];
}

export interface DesignateResult {
  readonly map: MapState;
  /** Tile indices designated, in input order. */
  readonly added: readonly TileIndex[];
  readonly rejected: readonly TileRejection<DesignationRejectReason>[];
}

export interface CancelDesignationsResult {
  readonly map: MapState;
  /** Tile indices whose designation was removed, in input order. */
  readonly removed: readonly TileIndex[];
}

/** MAP-53. */
export interface PlaceBuildingResult {
  readonly map: MapState;
  /** The new blueprint key (`"building:<anchor>"`), or null when rejected. */
  readonly placed: BlueprintKey | null;
  readonly rejected: BuildingPlacementRejectReason | null;
}

/** MAP-61 createZone. */
export interface CreateZoneResult {
  readonly map: MapState;
  /** The new zone id, or null when no tile was accepted (no zone is created). */
  readonly zoneId: ZoneId | null;
  /** Accepted tile indices, in input order. */
  readonly added: readonly TileIndex[];
  readonly rejected: readonly TileRejection<ZoneTileRejectReason>[];
}

/** MAP-61 addZoneTiles. */
export interface AddZoneTilesResult {
  readonly map: MapState;
  readonly added: readonly TileIndex[];
  readonly rejected: readonly TileRejection<ZoneTileRejectReason>[];
}

/** MAP-61 removeZoneTiles. */
export interface RemoveZoneTilesResult {
  readonly map: MapState;
  /** Tile indices removed from the zone, in input order. */
  readonly removed: readonly TileIndex[];
  /** true when the zone lost its last tile and was deleted. */
  readonly deleted: boolean;
}

export interface HarvestResult {
  readonly map: MapState;
  /** Only resources with amount > 0. */
  readonly yields: ResourceAmounts;
}

// ---------------------------------------------------------------------------
// Public API contract (implemented under ./, re-exported from ./index.ts)
// ---------------------------------------------------------------------------

export interface MapApi {
  /** `y * width + x`. */
  toIndex(width: number, x: number, y: number): TileIndex;
  /** Inverse of toIndex. */
  toTilePos(width: number, index: TileIndex): TilePos;
  /** `"<layer>:<index>"`. A building blueprint uses `blueprintKey('building', anchorTile)` (MAP-53). */
  blueprintKey(layer: StructureLayer, index: TileIndex): BlueprintKey;

  /**
   * MAP-04 ~ MAP-14. Deterministic: same rng + config => deeply equal result.
   * The result has dirtyFlags all true (MAP-28), no blueprints / designations / buildings / zones,
   * lastPlacement [], nextBuildingSeq = nextZoneSeq = 1, every structure layer (wire included) all null,
   * buildingIdByTile and roomIdByTile Int32Arrays filled with -1 and rooms [] (the world computes rooms afterwards).
   */
  generateMap(rng: RngState, config: MapConfig): MapGenResult;

  /** MAP-14. Zone of tile `index` by its squared Euclidean distance to `map.hatchIndex`. */
  getMapZone(map: MapState, index: TileIndex, config: MapConfig): MapZoneId;

  /**
   * MAP-15. Every ruin tile of the cluster that tile `index` belongs to, ascending (includes `index`).
   * `index` without a `ruinClusterByTile` entry (not a ruin, out of range) => []. Used by UX-10
   * "[군락 전체 해체]" together with designate(map, 'deconstruct', tiles).
   */
  getRuinClusterTiles(map: MapState, index: TileIndex): readonly TileIndex[];

  /**
   * MAP-30. Out-of-range index => false. Impassable when the tile has an impassable natural object, an impassable
   * building-layer structure, or is covered by a building whose spec is not passable (buildingIdByTile).
   */
  isTilePassable(map: MapState, index: TileIndex, mapConfig: MapConfig, buildConfig: BuildConfig): boolean;

  /** MAP-31 tile speed multiplier (> 0). Buildings do not change it. */
  getTileSpeed(map: MapState, index: TileIndex, movement: MovementConfig): number;

  /** true when `kind` is a BUILDING_KIND_IDS entry (MAP-50), false for a structure kind. */
  isBuildingKind(kind: BlueprintKind): kind is BuildingKindId;

  /**
   * MAP-51. Footprint tiles of building `kind` anchored (top-left) at `anchor` with `rotation`: rotated size
   * (odd rotation swaps w / h), row-major ascending. null when any footprint tile is outside the grid.
   */
  getBuildingFootprint(
    map: MapState,
    kind: BuildingKindId,
    anchor: TilePos,
    rotation: Rotation,
    buildConfig: BuildConfig,
  ): readonly TileIndex[] | null;

  /**
   * MAP-51 wall-embedded sides of a 1x1 device at `tile` facing `rotation`: front = the neighbour in the facing
   * direction (0 up, 1 right, 2 down, 3 left), back = the opposite neighbour; -1 when outside the grid.
   */
  getEmbedSides(map: MapState, tile: TileIndex, rotation: Rotation): { readonly front: TileIndex; readonly back: TileIndex };

  /** MAP-52. The completed building covering tile `index` (via buildingIdByTile), or null. */
  getBuildingAt(map: MapState, index: TileIndex): BuildingInstance | null;

  /**
   * MAP-52. A fresh occupancy cache built from `map.buildingsById` (used on load). Throws Error('invalidSave') when a
   * building's kind is not in the registry or its footprint leaves the grid or overlaps another building.
   */
  computeBuildingIdByTile(map: MapState, buildConfig: BuildConfig): Int32Array;

  /**
   * MAP-54. Tiles a blueprint occupies: a structure => [tile]; a building => its footprint from (tile, rotation)
   * ([] if it would leave the grid).
   */
  getBlueprintFootprint(map: MapState, blueprint: Blueprint, buildConfig: BuildConfig): readonly TileIndex[];

  /**
   * MAP-54. Tiles a harvest / demolish target occupies: the footprint of the completed building covering `index`
   * (from its anchorTile / rotation / kind), otherwise [index].
   */
  getTargetFootprint(map: MapState, index: TileIndex, buildConfig: BuildConfig): readonly TileIndex[];

  /**
   * MAP-54 work access tiles of a footprint: every passable (MAP-30) in-grid tile 4-adjacent to some footprint tile
   * and not itself in the footprint, ascending, no duplicates. For one tile this equals its passable 4-neighbours
   * in the fixed order up, left, right, down.
   */
  getAccessTiles(
    map: MapState,
    footprint: readonly TileIndex[],
    mapConfig: MapConfig,
    buildConfig: BuildConfig,
  ): readonly TileIndex[];

  /**
   * MAP-21 (+ MAP-55 wire). A `building`-layer structure (wall / door) is also rejected with `layerOccupied` on a
   * tile covered by a completed building and with `blueprintExists` on a tile covered by a building blueprint.
   * Placed blueprints get rotation 0.
   */
  placeBlueprints(
    map: MapState,
    kind: StructureKind,
    tiles: readonly TilePos[],
    mapConfig: MapConfig,
    buildConfig: BuildConfig,
  ): PlaceBlueprintsResult;

  /**
   * MAP-53. One building blueprint anchored at `anchor` (top-left of the rotated footprint). Checks in order:
   * invalidRotation (not an integer 0..3, or != 0 for a non-rotatable kind) -> outOfBounds (any footprint tile) ->
   * naturalObject (any footprint tile has an object) -> layerOccupied (any footprint tile has a building-layer
   * structure or a completed building) -> blueprintExists (any footprint tile is covered by a building-layer
   * blueprint: wall / door blueprint or another building blueprint's footprint) -> maxPerBase (completed + blueprinted
   * buildings of the kind >= maxPerBase) -> embedSideBlocked (wallEmbedded only: front or back side outside the grid or
   * not passable, MAP-30). Accepted: `blueprints["building:<anchor>"] = { kind, tile: anchor, rotation, delivered: {},
   * workDone: 0 }` and lastPlacement = [that key]. Rejected: the same map object. dirtyFlags unchanged.
   */
  placeBuildingBlueprint(
    map: MapState,
    kind: BuildingKindId,
    anchor: TilePos,
    rotation: number,
    mapConfig: MapConfig,
    buildConfig: BuildConfig,
  ): PlaceBuildingResult;

  /**
   * MAP-22: every layer's blueprint on each listed tile (out-of-range tiles ignored); a building blueprint is
   * cancelled from any of its footprint tiles (reported in the `building` layer slot of the first listed tile that
   * covers it, once).
   */
  cancelBlueprints(map: MapState, tiles: readonly TilePos[], buildConfig: BuildConfig): CancelBlueprintsResult;

  /** MAP-23. */
  undoLastPlacement(map: MapState): CancelBlueprintsResult;

  /**
   * MAP-24. `demolish` on a tile covered by a completed building targets that building: the designation is stored on
   * the building's anchor tile (`alreadyDesignated` when the anchor already has one). Otherwise `demolish` needs a
   * completed structure on the tile (wire included).
   */
  designate(
    map: MapState,
    kind: DesignationKind,
    tiles: readonly TilePos[],
    mapConfig: MapConfig,
  ): DesignateResult;

  /** MAP-24 (cancel). Tiles without a designation are ignored. */
  cancelDesignations(map: MapState, tiles: readonly TilePos[]): CancelDesignationsResult;

  /**
   * Missing cost of a blueprint (structure or building spec cost): cost - delivered per resource, only entries > 0.
   * Empty object = fully delivered.
   */
  getMissingCost(blueprint: Blueprint, buildConfig: BuildConfig): ResourceAmounts;

  /** Adds `amount` of `resource` to blueprint `key`'s delivered (unknown key => the same map object). */
  addDelivery(map: MapState, key: BlueprintKey, resource: ResourceId, amount: number): MapState;

  /** workDone += amount on blueprint `key` (unknown key => the same map object). */
  addBlueprintWork(map: MapState, key: BlueprintKey, amount: number): MapState;

  /** workDone += amount on the designation at `index` (none => the same map object). */
  addDesignationWork(map: MapState, index: TileIndex, amount: number): MapState;

  /**
   * MAP-25 work required by the designation at `index` (none => 0). Demolish of a tile covered by a building =
   * building workTicks x workRatio; otherwise the sum over the tile's structures x workRatio.
   */
  getDesignationWork(map: MapState, index: TileIndex, mapConfig: MapConfig, buildConfig: BuildConfig): number;

  /** MAP-25 work required by a blueprint = the structure's or building's workTicks. */
  getBlueprintWork(blueprint: Blueprint, buildConfig: BuildConfig): number;

  /** Minimum construction skill level of a blueprint = the structure's or building's skillHurdle (WLD-41). */
  getBlueprintSkillHurdle(blueprint: Blueprint, buildConfig: BuildConfig): number;

  /**
   * MAP-26. No designation at `index` => { map: the same map object, yields: {} }.
   * A ruin also loses its `ruinParts` and `ruinClusterByTile` entries (records copied only when they change).
   * Object removal raises all three dirty flags (MAP-28).
   * Demolish of a tile covered by a building removes that building (buildingsById entry + its buildingIdByTile
   * cells, other tiles' structures untouched), yields floor(cost x refundRatio) per resource and raises the building
   * flags (MAP-28); otherwise it removes every structure on the tile and raises the OR of their layers' flags.
   */
  completeHarvest(map: MapState, index: TileIndex, mapConfig: MapConfig, buildConfig: BuildConfig): HarvestResult;

  /**
   * MAP-27. Unknown key => the same map object. Does not change lastPlacement.
   * Structure: writes its layer and ORs STRUCTURE_LAYER_DIRTY[layer] into dirtyFlags.
   * Building: adds `{ id: nextBuildingSeq, kind, anchorTile: tile, rotation, enabled: true, state: {} }` to
   * buildingsById, nextBuildingSeq + 1, a new buildingIdByTile with the footprint set to the id, and ORs the building
   * flags (MAP-28): nav = !passable, room = !passable || roomBoundary, power = !passable || conductsPower.
   */
  completeBlueprint(map: MapState, key: BlueprintKey, buildConfig: BuildConfig): MapState;

  /**
   * MAP-40. Boundary = building-layer structure with roomBoundary, impassable natural object, or a tile covered by a
   * building whose spec has roomBoundary. Does not read or change dirtyFlags. roomIdByTile is a new Int32Array.
   */
  computeRooms(map: MapState, mapConfig: MapConfig, buildConfig: BuildConfig): RoomsResult;

  /** MAP-28. Field-wise OR (returns `a` itself when `b` adds nothing). */
  mergeDirtyFlags(a: DirtyFlags, b: DirtyFlags): DirtyFlags;

  /**
   * MAP-60 settings validation: kind is 'stockpile' or 'growing'; stockpile priority in STOCKPILE_PRIORITIES, every
   * allowedCategories entry in ITEM_CATEGORIES and every deniedItems entry in ITEM_KIND_IDS (arrays); growing crop in
   * GROWING_CROP_IDS or null.
   */
  isValidZoneSettings(settings: unknown): settings is ZoneSettings;

  /**
   * MAP-61. Creates zone `nextZoneSeq` from valid `settings` (normalized: stockpile arrays deduplicated and sorted in
   * registry order) with the accepted tiles, ascending. Tile checks in order: outOfBounds -> impassable (MAP-30) ->
   * notSoil (growing only: terrain !== 'soil') -> zoneOccupied (already in any zone, or repeated in this call).
   * No accepted tile => no zone (`zoneId: null`, the same map object). dirtyFlags unchanged.
   */
  createZone(
    map: MapState,
    settings: ZoneSettings,
    tiles: readonly TilePos[],
    mapConfig: MapConfig,
    buildConfig: BuildConfig,
  ): CreateZoneResult;

  /** MAP-61. Same tile checks with the zone's own kind; unknown zone => the same map, nothing added or rejected. */
  addZoneTiles(
    map: MapState,
    zoneId: ZoneId,
    tiles: readonly TilePos[],
    mapConfig: MapConfig,
    buildConfig: BuildConfig,
  ): AddZoneTilesResult;

  /**
   * MAP-61. Removes the listed tiles that belong to the zone (others ignored). A zone left with no tile is deleted.
   * Nothing removed / unknown zone => the same map object.
   */
  removeZoneTiles(map: MapState, zoneId: ZoneId, tiles: readonly TilePos[]): RemoveZoneTilesResult;

  /** MAP-61. Unknown zone => the same map object. */
  deleteZone(map: MapState, zoneId: ZoneId): MapState;
}
