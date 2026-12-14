import type { MaterialItemId } from '../../items/types';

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
export const RESOURCE_IDS: readonly ResourceId[] = ['wood', 'stone', 'steel', 'parts', 'textile'];

/** Resource counts. A missing key means 0. Values are non-negative integers. */
export type ResourceAmounts = Readonly<Partial<Record<ResourceId, number>>>;

/** MAP-02. */
export type TerrainId = 'soil' | 'rockFloor';
export const TERRAIN_IDS: readonly TerrainId[] = ['soil', 'rockFloor'];

/**
 * MAP-03. Properties live in `MapConfig.objects` (ARCH-18). `orbitalBeamNode` is the only multi-tile object: every tile
 * of its 2x2 footprint holds the id (MAP-10); position / size come from `MapState.orbitalBeamNodeAnchors` (MAP-16).
 * PR-W3-0: `bedrock` = the indestructible outer rock (MAP-18 band, MAP-19 canyon walls / east protrusion), always on
 * `rockFloor`, `passable: false` / `harvest: null` — every rule (no passage, no designation, naturalObject for
 * blueprints, impassable for zones, room boundary, save RLE value) follows from those properties, never from the id.
 * PR-W3-2A: `debris` = combat debris (MAP-57, CMB-43) — never generated; PR-R: placed on every tile of a structure /
 * building destroyed at 0 HP (MAP-71; the PR-W3-2A contact breach is abolished). Director 2026-12-09
 * (OQ-317): it stays after the raid; `passable: true` / `harvest: deconstruct, yield {}` -> walkable, cleared by hand
 * with no refund, and the world never works it while a raid is active (WLD-131).
 */
export type MapObjectId =
  | 'rockHill'
  | 'steelVein'
  | 'ruin'
  | 'tree'
  | 'berryBush'
  | 'orbitalBeamNode'
  | 'shelterHatch'
  | 'bedrock'
  | 'debris';
export const MAP_OBJECT_IDS: readonly MapObjectId[] = [
  'rockHill',
  'steelVein',
  'ruin',
  'tree',
  'berryBush',
  'orbitalBeamNode',
  'shelterHatch',
  'bedrock',
  'debris',
];

/**
 * MAP-20. Properties live in `BuildConfig.structures` (ARCH-18). `wire` = outdoor power wire (MAP-55).
 * PR-W3-2A MAP-56 defence structures on the `building` layer: `sandbag` 방호 토낭 (passable cover),
 * `barricade` 강화 방호벽 (impassable cover, enemies break it — PR-R MAP-74), `firingPlatform` 사격 단상 (passable stand cover).
 */
export type StructureKind = 'wall' | 'door' | 'floor' | 'roof' | 'wire' | 'sandbag' | 'barricade' | 'firingPlatform';
export const STRUCTURE_KINDS: readonly StructureKind[] = [
  'wall',
  'door',
  'floor',
  'roof',
  'wire',
  'sandbag',
  'barricade',
  'firingPlatform',
];

/**
 * Structure layers. The order is the fixed reporting / tie-break order (MAP-22, WLD-42).
 * `building` = walls / doors; buildings (MAP-50) share its occupancy (MAP-21, MAP-53). `wire` coexists with every
 * other layer (MAP-55).
 */
export type StructureLayer = 'building' | 'floor' | 'roof' | 'wire';
export const STRUCTURE_LAYERS: readonly StructureLayer[] = ['building', 'floor', 'roof', 'wire'];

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

/**
 * MAP-24. `mine` / `chop` / `deconstruct` / `forage` (W2-2 [채집], FOOD-20) target objects; `demolish` targets built
 * structures. A `forage` harvest keeps its object (the bush regrows, FOOD-20) — the world reads FoodConfig.forage.
 */
export type DesignationKind = 'mine' | 'chop' | 'deconstruct' | 'demolish' | 'forage';
export const DESIGNATION_KINDS: readonly DesignationKind[] = ['mine', 'chop', 'deconstruct', 'demolish', 'forage'];

/** Designation kinds that target a natural object (`MapObjectSpec.harvest.designation`). */
export type ObjectDesignationKind = Exclude<DesignationKind, 'demolish'>;

/** `"<layer>:<tileIndex>"`, e.g. `"building:1234"` (MAP-21). */
export type BlueprintKey = string;

/** `"<tileIndex>"`, e.g. `"1234"` (MAP-24). Also the key format of `MapState.ruinParts` / `ruinClusterByTile`. */
export type DesignationKey = string;

/**
 * MAP-21 rejection reasons, checked in this order. PR-R MAP-73: `roofUnsupported` (roof only, last) = the tile is not
 * within buildConfig.roofSupport.rangeTiles of a completed roof support (MAP-72).
 */
export type PlacementRejectReason =
  | 'outOfBounds'
  | 'naturalObject'
  | 'layerOccupied'
  | 'blueprintExists'
  | 'roofUnsupported';

/**
 * MAP-24 rejection reasons, checked in this order. `regrowing` (W2-2, FOOD-20) is added by the world after the map's
 * own checks pass: a `forage` designation on a bush whose berryRegrowByTile tick has not passed yet.
 */
export type DesignationRejectReason = 'outOfBounds' | 'invalidTarget' | 'alreadyDesignated' | 'regrowing';

// ---------------------------------------------------------------------------
// Designations & Rooms
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// PR-R structure health · faction traversal (MAP-70~74)
// ---------------------------------------------------------------------------

/**
 * PR-R MAP-74 / PTH-12 navigation factions. The pathfinding domain never sees them (it only takes a PathGrid); the map
 * classifies each tile per faction and each faction builds its own grid.
 */
export type NavFaction = 'colonist' | 'enemy';
export const NAV_FACTIONS: readonly NavFaction[] = ['colonist', 'enemy'];

/**
 * PR-R MAP-74 traversal class of one tile for one faction: `open` = walk through, `breakable` = an enemy must destroy
 * the feature first (a player feature with HP, MAP-70), `blocked` = never (natural rock; colonists never break their
 * own structures — CMB-48).
 */
export type TileTraversal = 'open' | 'breakable' | 'blocked';
export const TILE_TRAVERSALS: readonly TileTraversal[] = ['open', 'breakable', 'blocked'];
