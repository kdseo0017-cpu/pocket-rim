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
 * PR-W3-2A MAP-56 defence structures on the `building` layer (overhaul R0 deletes `sandbag`):
 * `barricade` 강화 방호벽 (impassable cover, enemies break it — PR-R MAP-74).
 * PR-S S2 (OQ-336 decision 8): the firing platform `firingPlatform` is removed (the rampart top replaces it, CMB-12).
 * PR-S S2 MAP-75 (OQ-336 decisions 6 · 7): ramparts 방벽 and gates 성문, one kind per material tier (wood → wood +
 * stone → stone + steel) on the `building` layer. Logic reads `StructureSpec.fortification` / `upgradeOf`, never the
 * id (ARCH-18).
 * Overhaul R3 MAP-110: 1×1 module tiles on the `building` layer — fields `riceField` 벼 밭 · `sweetPotatoField` 고구마 밭
 * (`fieldSite`, no HP, placed instantly) and racks `storageRack` 자재 보관 랙 · `freezerRack` 냉동 보관 랙 ·
 * `mushroomRack` 버섯 배양 랙. Logic reads `StructureSpec.crop` / `fieldSite` / `shelf` / `tilePower` / `roomFixture`.
 */
export type StructureKind =
  | 'wall'
  | 'door'
  | 'floor'
  | 'roof'
  | 'wire'
  | 'barricade'
  | 'rampartWood'
  | 'rampartStone'
  | 'rampartSteel'
  | 'gateWood'
  | 'gateStone'
  | 'gateSteel'
  | 'riceField'
  | 'sweetPotatoField'
  | 'storageRack'
  | 'freezerRack'
  | 'mushroomRack';
export const STRUCTURE_KINDS: readonly StructureKind[] = [
  'wall',
  'door',
  'floor',
  'roof',
  'wire',
  'barricade',
  'rampartWood',
  'rampartStone',
  'rampartSteel',
  'gateWood',
  'gateStone',
  'gateSteel',
  'riceField',
  'sweetPotatoField',
  'storageRack',
  'freezerRack',
  'mushroomRack',
];

/**
 * PR-S S2 MAP-75 fortification role of a structure (`StructureSpec.fortification`): `rampart` 방벽 = a raised tile
 * colonists stand on (two-tile thick line — outer row = firing step, inner row = walkway); `gate` 성문 = a ground tile
 * colonists walk through both ways (2x2 stamp). Enemies must break both (MAP-74 `breakable`).
 */
export type FortificationRole = 'rampart' | 'gate';
export const FORTIFICATION_ROLES: readonly FortificationRole[] = ['rampart', 'gate'];

/** PR-S S2 MAP-76 / 77 / 81 the four sides of a tile. */
export type CardinalDir = 'north' | 'east' | 'south' | 'west';
export const CARDINAL_DIRS: readonly CardinalDir[] = ['north', 'east', 'south', 'west'];

/**
 * PR-S S2 MAP-76 outward-mask bit of each side (structural, not balance): N(y−1) 1 · E(x+1) 2 · S(y+1) 4 · W(x−1) 8 —
 * the same bit order as the `kit/wall` connection mask (MAP-81 `connect`). NOT the PTH-09 `exitBlocked` order
 * (up 0 · left 1 · right 2 · down 3); MAP-100 converts.
 */
export const CARDINAL_BIT: Readonly<Record<CardinalDir, number>> = { north: 1, east: 2, south: 4, west: 8 };

/** PR-S S2 MAP-77 outward choice of a fortification placement: `auto` (enclosure flood / hatch) or an arrow. */
export type OutwardChoice = 'auto' | CardinalDir;
export const OUTWARD_CHOICES: readonly OutwardChoice[] = ['auto', 'north', 'east', 'south', 'west'];

/**
 * PR-S S2 MAP-79 boundary between two 4-adjacent tiles for a colonist (2026-12-14 correction, revamp spec Q8-1):
 * `level` (no change of height — ground ↔ ground, rampart ↔ rampart), `climb` (inner ground → rampart top through a
 * non-outward face, WLD-154 climbTicks), `descend` (rampart top → inner ground through a non-outward face, WLD-154
 * descendTicks), `blocked` (any edge through an outward face, both ways — nobody climbs from outside and nobody jumps
 * down to the outside; the gate is the way out).
 */
export type FortEdge = 'level' | 'climb' | 'descend' | 'blocked';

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
  readonly hvac: boolean;
  readonly safeZone: boolean;
}

/**
 * MAP-28 flags raised by completing / removing a structure of each layer (structural contract, not balance):
 * building (wall / door) -> nav + room + power, floor -> nav + power, roof -> room, wire -> power.
 */
export const STRUCTURE_LAYER_DIRTY: Readonly<Record<StructureLayer, DirtyFlags>> = {
  building: { nav: true, room: true, power: true, hvac: true, safeZone: true },
  floor: { nav: true, room: false, power: true, hvac: true, safeZone: false },
  roof: { nav: false, room: true, power: false, hvac: true, safeZone: false },
  wire: { nav: false, room: false, power: true, hvac: true, safeZone: false },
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
 * PR-S S2 MAP-78 upgrade placement (`placeUpgradeBlueprints`) order: outOfBounds -> notUpgradable (no completed
 * building-layer structure, or it has no next tier) -> blueprintExists (a building-layer blueprint on the tile) ->
 * alreadyDesignated (a designation on the tile — exclusive with demolish, MAP-24).
 * Overhaul R3 MAP-111 `fieldSiteInvalid` (checked right after `naturalObject`): a `fieldSite` structure on a tile whose
 * terrain is not `soil` or that has a floor / roof (built or blueprinted), or a floor / roof blueprint on a field tile.
 */
export type PlacementRejectReason =
  | 'outOfBounds'
  | 'naturalObject'
  | 'fieldSiteInvalid'
  | 'layerOccupied'
  | 'blueprintExists'
  | 'roofUnsupported'
  | 'notUpgradable'
  | 'alreadyDesignated';

/**
 * MAP-24 rejection reasons, checked in this order. `regrowing` (W2-2, FOOD-20) is added by the world after the map's
 * own checks pass: a `forage` designation on a bush whose berryRegrowByTile tick has not passed yet.
 * 개편 R5 MAP-122 `relocateOnly`: a `demolish` tile covered by a completed building whose spec has `relocatableOnly`
 * (checked right after outOfBounds — before invalidTarget / alreadyDesignated; other tiles are unaffected).
 */
export type DesignationRejectReason = 'outOfBounds' | 'relocateOnly' | 'invalidTarget' | 'alreadyDesignated' | 'regrowing';

// ---------------------------------------------------------------------------
// Designations & Rooms
// ---------------------------------------------------------------------------

export interface Designation {
  readonly kind: DesignationKind;
  /** Target tile. A `demolish` designation of a building is stored on the building's anchor tile (MAP-24). */
  readonly tile: TileIndex;
  readonly workDone: number;
  /**
   * PR-AC MAP-82: true = issued automatically because a blueprint covers a `clearForBuild` object (tree / berry bush).
   * Missing = a designation the player gave (`designate` never writes it). An autoClear `forage` removes the bush on
   * completion (MAP-26); cancelling / undoing the blueprint withdraws autoClear designations on tiles no remaining
   * blueprint covers (MAP-22 / 23). Saved as-is (v13, WLD-98 — any value other than `true` is invalidSave).
   */
  readonly autoClear?: true;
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
  /** Doors without an outside neighbour, derived during the outside flood fill. */
  readonly enclosedDoors: readonly number[];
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

/** MAP-100. Derived only. Medical beds are classifier inputs until R4. */
export type FunctionalRoomRole = 'none' | 'kitchen' | 'bedroom' | 'infirmary' | 'lab';
export type RoomFixture = 'electricStove' | 'bed' | 'medicalBed' | 'researchBench' | 'hvac' | 'freezerRack' | 'other';
export interface DerivedRoomMeta extends Pick<RoomInfo, 'indoor' | 'tileCount'> {
  readonly roomId: number;
  readonly firstTile: TileIndex;
  readonly hasFullFloor: boolean;
  readonly role: FunctionalRoomRole;
  readonly lampCount: number;
  readonly lightPowerDraw: number;
  /** -1 if disconnected. */
  readonly powerNetId: number;
}
export type FunctionalRoomCache = Readonly<Record<number, DerivedRoomMeta>>;
