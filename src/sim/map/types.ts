/**
 * Map domain contract (headless). SSOT: `docs/spec/map.md` (MAP-xx).
 *
 * Tile grid (56x56 by default), terrain, natural objects, built structures, blueprints, designations,
 * passability / movement multipliers and room detection. The map knows nothing about colonists,
 * ground items, reservations or storage (those belong to `sim/world`).
 *
 * Every function is pure: inputs are never mutated. Structural sharing (MAP-29, ARCH-03): only the
 * arrays / records whose contents change are copied; everything else keeps the same reference.
 * All balance numbers come from MapConfig / BuildConfig / MovementConfig (src/data).
 */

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

/** Resources used in week 1 (GDD §3-1). The order is the fixed drop / delivery order. */
export type ResourceId = 'wood' | 'stone' | 'steel' | 'parts';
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

/** MAP-20. Properties live in `BuildConfig.structures` (ARCH-18). */
export type StructureKind = 'wall' | 'door' | 'floor' | 'roof';
export const STRUCTURE_KINDS: readonly StructureKind[] = ['wall', 'door', 'floor', 'roof'];

/** Structure layers. The order is the fixed reporting / tie-break order (MAP-22, WLD-42). */
export type StructureLayer = 'building' | 'floor' | 'roof';
export const STRUCTURE_LAYERS: readonly StructureLayer[] = ['building', 'floor', 'roof'];

/** MAP-24. `mine` / `chop` / `deconstruct` target objects; `demolish` targets built structures. */
export type DesignationKind = 'mine' | 'chop' | 'deconstruct' | 'demolish';
export const DESIGNATION_KINDS: readonly DesignationKind[] = ['mine', 'chop', 'deconstruct', 'demolish'];

/** Designation kinds that target a natural object (`MapObjectSpec.harvest.designation`). */
export type ObjectDesignationKind = Exclude<DesignationKind, 'demolish'>;

/** `"<layer>:<tileIndex>"`, e.g. `"building:1234"` (MAP-21). */
export type BlueprintKey = string;

/** `"<tileIndex>"`, e.g. `"1234"` (MAP-24). Also the key format of `MapState.ruinParts`. */
export type DesignationKey = string;

/** MAP-21 rejection reasons, checked in this order. */
export type PlacementRejectReason = 'outOfBounds' | 'naturalObject' | 'layerOccupied' | 'blueprintExists';

/** MAP-24 rejection reasons, checked in this order. */
export type DesignationRejectReason = 'outOfBounds' | 'invalidTarget' | 'alreadyDesignated';

// ---------------------------------------------------------------------------
// State (plain JSON, ARCH-13)
// ---------------------------------------------------------------------------

export interface Blueprint {
  readonly kind: StructureKind;
  readonly tile: TileIndex;
  /** Resources already delivered (missing key = 0). */
  readonly delivered: ResourceAmounts;
  /** Accumulated work (work speed 1.0 for 1 tick = 1). */
  readonly workDone: number;
}

export interface Designation {
  readonly kind: DesignationKind;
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
  /** Room id per tile; -1 = outdoors or boundary tile. Length width * height. */
  readonly roomIdByTile: readonly number[];
  /** Ordered by id (0, 1, 2, ...). */
  readonly rooms: readonly RoomInfo[];
}

export interface MapState {
  readonly width: number;
  readonly height: number;
  readonly terrain: readonly TerrainId[];
  readonly objects: readonly (MapObjectId | null)[];
  /** Completed structures per layer. building: wall/door, floor: floor, roof: roof. */
  readonly structures: Readonly<Record<StructureLayer, readonly (StructureKind | null)[]>>;
  readonly blueprints: Readonly<Record<BlueprintKey, Blueprint>>;
  readonly designations: Readonly<Record<DesignationKey, Designation>>;
  /** Pre-rolled parts per ruin tile (only entries > 0), consumed on deconstruction (MAP-08). */
  readonly ruinParts: Readonly<Record<DesignationKey, number>>;
  readonly hatchIndex: TileIndex;
  /** Exactly geysers.count entries, in placement order. */
  readonly geyserIndices: readonly TileIndex[];
  /** Blueprint keys placed by the last placement that placed >= 1 blueprint (MAP-21, MAP-23). */
  readonly lastPlacement: readonly BlueprintKey[];
  /** True after any terrain / object / structure change until the world recomputes caches (MAP-41). */
  readonly gridDirty: boolean;
  /** Room cache (MAP-40), valid when gridDirty === false. */
  readonly roomIdByTile: readonly number[];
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

export interface MapConfig {
  readonly width: number;
  readonly height: number;
  /** [F 3] MAP-09. */
  readonly minPassageWidth: number;
  /** Random placement attempts per feature / geyser before giving up (MAP-06, MAP-10). */
  readonly maxPlacementAttempts: number;
  readonly hatch: {
    /** Chebyshev radius around the map centre tile (floor(W/2), floor(H/2)) (MAP-05). */
    readonly centerRadius: number;
    /** Chebyshev radius around the hatch with no other object (MAP-05). */
    readonly clearRadius: number;
  };
  /** Solid rectangles, width and height each drawn from `size` (MAP-06). */
  readonly rockHills: { readonly count: IntRange; readonly size: IntRange };
  readonly steelVeins: { readonly count: IntRange; readonly size: IntRange };
  readonly ruins: {
    readonly count: IntRange;
    readonly size: IntRange;
    readonly partsChance: number;
    readonly partsAmount: IntRange;
  };
  readonly geysers: {
    /** [F 3] MAP-10. */
    readonly count: number;
    /** Minimum Manhattan distance between two geysers. */
    readonly minSpacing: number;
  };
  readonly rockFloor: {
    readonly targetRatio: number;
    readonly tolerance: number;
    readonly patchSize: IntRange;
  };
  readonly vegetation: {
    readonly treeChance: number;
    readonly berryChance: number;
  };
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
}

export interface BuildConfig {
  readonly structures: Readonly<Record<StructureKind, StructureSpec>>;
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
  /** `"<layer>:<index>"`. */
  blueprintKey(layer: StructureLayer, index: TileIndex): BlueprintKey;

  /**
   * MAP-04 ~ MAP-13. Deterministic: same rng + config => deeply equal result.
   * The result has gridDirty === true, no blueprints / designations, lastPlacement [], and
   * roomIdByTile filled with -1 / rooms [] (the world computes rooms afterwards).
   */
  generateMap(rng: RngState, config: MapConfig): MapGenResult;

  /** MAP-30. Out-of-range index => false. */
  isTilePassable(map: MapState, index: TileIndex, mapConfig: MapConfig, buildConfig: BuildConfig): boolean;

  /** MAP-31 tile speed multiplier (> 0). */
  getTileSpeed(map: MapState, index: TileIndex, movement: MovementConfig): number;

  /** MAP-21. */
  placeBlueprints(
    map: MapState,
    kind: StructureKind,
    tiles: readonly TilePos[],
    mapConfig: MapConfig,
    buildConfig: BuildConfig,
  ): PlaceBlueprintsResult;

  /** MAP-22: every layer's blueprint on each listed tile (out-of-range tiles ignored). */
  cancelBlueprints(map: MapState, tiles: readonly TilePos[]): CancelBlueprintsResult;

  /** MAP-23. */
  undoLastPlacement(map: MapState): CancelBlueprintsResult;

  /** MAP-24. */
  designate(
    map: MapState,
    kind: DesignationKind,
    tiles: readonly TilePos[],
    mapConfig: MapConfig,
  ): DesignateResult;

  /** MAP-24 (cancel). Tiles without a designation are ignored. */
  cancelDesignations(map: MapState, tiles: readonly TilePos[]): CancelDesignationsResult;

  /**
   * Missing cost of a blueprint: cost - delivered per resource, only entries > 0 (RESOURCE_IDS order of
   * keys is irrelevant). Empty object = fully delivered.
   */
  getMissingCost(blueprint: Blueprint, buildConfig: BuildConfig): ResourceAmounts;

  /** Adds `amount` of `resource` to blueprint `key`'s delivered (unknown key => the same map object). */
  addDelivery(map: MapState, key: BlueprintKey, resource: ResourceId, amount: number): MapState;

  /** workDone += amount on blueprint `key` (unknown key => the same map object). */
  addBlueprintWork(map: MapState, key: BlueprintKey, amount: number): MapState;

  /** workDone += amount on the designation at `index` (none => the same map object). */
  addDesignationWork(map: MapState, index: TileIndex, amount: number): MapState;

  /** MAP-25 work required by the designation at `index` (none => 0). */
  getDesignationWork(map: MapState, index: TileIndex, mapConfig: MapConfig, buildConfig: BuildConfig): number;

  /** MAP-25 work required by a blueprint = structures[kind].workTicks. */
  getBlueprintWork(blueprint: Blueprint, buildConfig: BuildConfig): number;

  /** MAP-26. No designation at `index` => { map: the same map object, yields: {} }. */
  completeHarvest(map: MapState, index: TileIndex, mapConfig: MapConfig, buildConfig: BuildConfig): HarvestResult;

  /** MAP-27. Unknown key => the same map object. Does not change lastPlacement. */
  completeBlueprint(map: MapState, key: BlueprintKey, buildConfig: BuildConfig): MapState;

  /** MAP-40. Does not read or change gridDirty. */
  computeRooms(map: MapState, mapConfig: MapConfig, buildConfig: BuildConfig): RoomsResult;
}
