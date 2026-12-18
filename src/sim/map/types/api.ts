import type { RngState } from '../../rng/types';
import type {
  Blueprint,
  BlueprintKind,
  BuildingInstance,
  BuildingKindId,
  BuildingId,
  BuildingPlacementRejectReason,
  HubUpgradeRejectReason,
  RelocationRejectReason,
  Rotation,
} from './buildings';
import type { BuildConfig, MapConfig, MovementConfig } from './config';
import type { MapState } from './state';
import type {
  BlueprintKey,
  CardinalDir,
  DesignationKey,
  DesignationKind,
  DesignationRejectReason,
  DirtyFlags,
  FortEdge,
  FortificationRole,
  MapZoneId,
  NavFaction,
  OutwardChoice,
  PlacementRejectReason,
  ResourceAmounts,
  ResourceId,
  RoomsResult,
  StructureKind,
  StructureLayer,
  TileIndex,
  TilePos,
  TileTraversal,
} from './structures';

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
  /**
   * PR-AC MAP-82 ⑤: tiles whose `autoClear` designation was withdrawn because no remaining blueprint covers them,
   * ascending, no duplicates ([] when none). The world cancels the job holding `designation:<tile>` (WLD-158 ③).
   */
  readonly withdrawn: readonly TileIndex[];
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

/** MAP-16 one orbital beam node as drawn / queried: top-left anchor tile and footprint size in tiles. */
export interface OrbitalBeamNodeFootprint {
  readonly anchor: TileIndex;
  readonly w: number;
  readonly h: number;
}

export interface HarvestResult {
  readonly map: MapState;
  /** Only resources with amount > 0. */
  readonly yields: ResourceAmounts;
}

/** PR-R MAP-70 HP of the feature that holds tile `tile` (a building-layer structure, else the covering building). */
export interface StructureHealth {
  /** `String(tile)` of the structure, or `String(anchorTile)` of the building (MapState.structureHp key). */
  readonly key: DesignationKey;
  /** Current HP: structureHp[key] when present, else maxHp. */
  readonly hp: number;
  readonly maxHp: number;
}

/** PR-R MAP-71 a feature destroyed at 0 HP. */
export interface DestroyedStructure {
  readonly key: DesignationKey;
  /** The structure kind or the building kind. */
  readonly kind: BlueprintKind;
  /** Every tile the feature occupied (structure = 1 tile, building = its footprint), row-major ascending — now debris. */
  readonly tiles: readonly TileIndex[];
}

/** PR-R MAP-71 damageStructureAt. */
export interface DamageStructureResult {
  readonly map: MapState;
  /** HP actually removed: `amount` when the feature survives, its remaining HP when destroyed, 0 when nothing hit. */
  readonly applied: number;
  readonly destroyed: DestroyedStructure | null;
  /**
   * PR-S S2 MAP-71: building-layer blueprints (= upgrade blueprints, MAP-78) on the destroyed tiles, cancelled
   * (MAP-22 result format, row-major by tile). [] when none / not destroyed. Refund + job cancel = world (WLD-71 / 51).
   */
  readonly cancelledBlueprints: readonly Blueprint[];
}

/**
 * PR-S S2 MAP-81 what the renderer needs to draw one fortification tile (S3 connects the real art to it).
 * `connect` = same-family 4-neighbour mask (CARDINAL_BIT, the `kit/wall` bits), `outward` = MapState.facingByTile,
 * `gateDir` = the side a gate opens to (its single outward bit), null for a rampart.
 */
export interface FortTileInfo {
  readonly family: FortificationRole;
  readonly kind: StructureKind;
  /** MAP-75 material tier 1 (wood) · 2 (wood + stone) · 3 (stone + steel). */
  readonly tier: number;
  readonly connect: number;
  readonly outward: number;
  readonly gateDir: CardinalDir | null;
}

/** PR-R MAP-73 collapseUnsupportedRoofs. */
export interface CollapseRoofsResult {
  readonly map: MapState;
  /** Completed roof tiles removed (row-major ascending). */
  readonly collapsedTiles: readonly TileIndex[];
  /** Roof blueprints cancelled (MAP-22 result format, row-major by tile) — refunds are the world's (WLD-71). */
  readonly cancelledRoofBlueprints: readonly Blueprint[];
  /**
   * PR-AC MAP-82 ⑤ (review fix 2026-12-15): autoClear designations withdrawn on the cancelled roof blueprints' tiles
   * that no remaining blueprint covers (ascending, unique — like CancelBlueprintsResult.withdrawn). The world cancels
   * the jobs holding `designation:<tile>` (WLD-152).
   */
  readonly withdrawn: readonly TileIndex[];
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
   * MAP-04 ~ MAP-19. Deterministic: same rng + config => deeply equal result.
   * PR-W3-0: always the `mountainEast` canyon map in the 13 fixed stages of MAP-04 (outer bedrock band -> east canyon ->
   * slope -> hatch -> outpost ruins -> hills -> veins -> zone ruins -> orbital beam nodes -> rock floor spread ->
   * vegetation -> ruin parts); `layout = 'mountainEast'`, `canyon` = the MAP-19 F meta.
   * The result has dirtyFlags all true (MAP-28), no blueprints / designations / buildings,
   * lastPlacement [], nextBuildingSeq = 1, every structure layer (wire included) all null,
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
   * MAP-16. One footprint per `map.orbitalBeamNodeAnchors` entry, in the same order: `config.orbitalBeamNodes.size`
   * when that rectangle from the anchor lies inside the grid and every one of its tiles holds 'orbitalBeamNode';
   * otherwise 1x1 (a legacy single-tile node migrated from a v7 save, WLD-88). Pure; never mutates `map`.
   * The renderer draws each node exactly once from this list (ARCH-16).
   */
  getOrbitalBeamNodeFootprints(map: MapState, config: MapConfig): readonly OrbitalBeamNodeFootprint[];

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
   * Placed blueprints get rotation 0. PR-R MAP-73: a `roof` tile that is not supported (MAP-72, completed supports
   * only) is rejected with `roofUnsupported` (checked last).
   * PR-S S2 MAP-21: a fortification kind (spec.fortification) also gets `facing` = computeOutwardMasks(map, kind,
   * accepted tiles, outward ?? 'auto') (MAP-77) — computed once over the tiles that pass the checks. Other kinds
   * ignore `outward` and never get `facing`. Rejections are unchanged (a completed rampart blocks another one with
   * layerOccupied — upgrades go through placeUpgradeBlueprints). An upgrade tier (spec.upgradeOf set) is never placed
   * here: every in-grid tile is rejected with `notUpgradable` (after outOfBounds, before every other reason).
   * PR-AC MAP-82: `naturalObject` only for an object without `clearForBuild`. For every placed tile holding a
   * clearForBuild object (input order): no designation -> `{ kind: harvest.designation, tile, workDone: 0,
   * autoClear: true }`; an autoClear designation or a player designation of another kind (chop) -> kept as is; a
   * player `forage` -> the same designation with `autoClear: true` added (kind / workDone kept). Rejected tiles get
   * nothing. No change -> the same `designations` reference (MAP-29). dirtyFlags unchanged.
   */
  placeBlueprints(
    map: MapState,
    kind: StructureKind,
    tiles: readonly TilePos[],
    mapConfig: MapConfig,
    buildConfig: BuildConfig,
    outward?: OutwardChoice,
  ): PlaceBlueprintsResult;

  /**
   * MAP-53. One building blueprint anchored at `anchor` (top-left of the rotated footprint). Checks in order:
   * invalidRotation (not an integer 0..3, or != 0 for a non-rotatable kind) -> outOfBounds (any footprint tile) ->
   * naturalObject (any footprint tile has an object) -> layerOccupied (any footprint tile has a building-layer
   * structure or a completed building) -> blueprintExists (any footprint tile is covered by a building-layer
   * blueprint: wall / door blueprint or another building blueprint's footprint) -> maxPerBase (completed + blueprinted
   * buildings of the kind >= maxPerBase) -> requiresIndoorFloor (hvac outside or missing floor). Accepted: `blueprints["building:<anchor>"] = { kind, tile: anchor, rotation, delivered: {},
   * workDone: 0 }` and lastPlacement = [that key]. Rejected: the same map object. dirtyFlags unchanged.
   * PR-AC MAP-82: `naturalObject` only for a footprint object without `clearForBuild`; an accepted placement applies
   * the placeBlueprints auto-clear rule to every footprint tile (row-major).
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
   * PR-AC MAP-82 ⑤: afterwards, every footprint tile (MAP-54) of a cancelled blueprint whose designation has
   * `autoClear` and that no remaining blueprint covers (no `"<layer>:<tile>"` key, inside no building blueprint
   * footprint) loses that designation (reported in `withdrawn`). Player designations stay. Nothing withdrawn -> the same
   * `designations` reference.
   */
  cancelBlueprints(map: MapState, tiles: readonly TilePos[], buildConfig: BuildConfig): CancelBlueprintsResult;

  /** MAP-23. PR-AC: takes buildConfig (building footprints) and withdraws autoClear designations like MAP-22. */
  undoLastPlacement(map: MapState, buildConfig: BuildConfig): CancelBlueprintsResult;

  /**
   * PR-AC MAP-82 ⑥: true when some footprint tile (MAP-54) of the blueprint holds a `clearForBuild` object. The world
   * makes no `build` candidate for it (WLD-158 ①).
   */
  isBlueprintAwaitingClear(
    map: MapState,
    blueprint: Blueprint,
    mapConfig: MapConfig,
    buildConfig: BuildConfig,
  ): boolean;

  /**
   * PR-AC MAP-82 ⑤ / ⑦ (review fix 2026-12-15): true when some blueprint covers the tile — a `"<layer>:<tile>"`
   * blueprint of any layer or a building blueprint whose footprint (MAP-54) holds it. The withdrawal rule (⑤) and the
   * object sheet [취소] (⑦, UX-10) use it. Out-of-range tiles -> false.
   */
  isTileUnderBlueprint(map: MapState, tile: TileIndex, buildConfig: BuildConfig): boolean;

  /**
   * MAP-24. `demolish` on a tile covered by a completed building targets that building: the designation is stored on
   * the building's anchor tile (`alreadyDesignated` when the anchor already has one). Otherwise `demolish` needs a
   * completed structure on the tile (wire included).
   * 개편 R5 MAP-122: `demolish` on a tile covered by a building whose spec (`buildConfig.buildings[kind]`) has
   * `relocatableOnly` => `relocateOnly` (checked right after outOfBounds). `buildConfig` is optional only so the many
   * pre-R5 map tests keep compiling: omitted => no relocateOnly check. Every production caller (world commandMap,
   * ui selection preview) passes it.
   */
  designate(
    map: MapState,
    kind: DesignationKind,
    tiles: readonly TilePos[],
    mapConfig: MapConfig,
    buildConfig?: BuildConfig,
  ): DesignateResult;

  /** MAP-24 (cancel). Tiles without a designation are ignored. */
  cancelDesignations(map: MapState, tiles: readonly TilePos[]): CancelDesignationsResult;

  /**
   * Missing cost of a blueprint (structure or building spec cost): cost - delivered per resource, only entries > 0.
   * Empty object = fully delivered.
   * 개편 R5: a relocation blueprint (relocateFromBuildingId) costs {} (MAP-123); an upgrade blueprint (upgradeTier)
   * costs buildConfig.lockerTiers.tiers[upgradeTier].cost (MAP-125).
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

  /**
   * MAP-25 work required by a blueprint = the structure's or building's workTicks.
   * 개편 R5: relocation = spec.workTicks × buildConfig.relocation.workRatio (MAP-123); upgrade =
   * buildConfig.lockerTiers.tiers[upgradeTier].workTicks (MAP-125).
   */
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
   * W2-2 (FOOD-20): a `forage` designation only removes the designation — the object stays, yields = {} and no dirty
   * flag changes (the world drops FoodConfig.forage and records berryRegrowByTile).
   * PR-AC MAP-82 ④: an `autoClear` forage is NOT that case — it removes the bush like any object harvest (object null,
   * yields = harvest.yield, all three dirty flags; the world handles ripe berries / berryRegrowByTile, WLD-158 ②).
   * PR-R MAP-70: demolishing a damaged structure / building also deletes its structureHp entry (refund unchanged —
   * never scaled by HP, MAP-26 / CMB-48).
   */
  completeHarvest(map: MapState, index: TileIndex, mapConfig: MapConfig, buildConfig: BuildConfig): HarvestResult;

  /**
   * MAP-27. Unknown key => the same map object. Does not change lastPlacement.
   * Structure: writes its layer and ORs STRUCTURE_LAYER_DIRTY[layer] into dirtyFlags.
   * Building: adds `{ id: nextBuildingSeq, kind, anchorTile: tile, rotation, enabled: true, state: {} }` to
   * buildingsById, nextBuildingSeq + 1, a new buildingIdByTile with the footprint set to the id, and ORs the building
   * flags (MAP-28): nav = !passable, room = !passable || roomBoundary, power = !passable || conductsPower.
   * PR-R MAP-70: never adds a structureHp entry (a new feature starts at full HP).
   * 개편 R5: a new building's state = a shallow copy of spec.initialState ({} when absent, MAP-125 / WLD-201). A hub
   * blueprint (relocateFromBuildingId / upgradeBuildingId) = completeHubBlueprint(map, key, buildConfig).map (MAP-124).
   */
  completeBlueprint(map: MapState, key: BlueprintKey, buildConfig: BuildConfig): MapState;

  /**
   * MAP-40. Boundary = building-layer structure with roomBoundary, impassable natural object, or a tile covered by a
   * building whose spec has roomBoundary. Does not read or change dirtyFlags. roomIdByTile is a new Int32Array.
   */
  computeRooms(map: MapState, mapConfig: MapConfig, buildConfig: BuildConfig): RoomsResult;

  /** MAP-28. Field-wise OR (returns `a` itself when `b` adds nothing). */
  mergeDirtyFlags(a: DirtyFlags, b: DirtyFlags): DirtyFlags;
}

/**
 * PR-R structure health · roof support · faction traversal (MAP-70~74). A separate interface so the MapApi conformance
 * check keeps compiling until phase 2 implements it; `index.ts` re-exports the implementation. Every function is pure:
 * inputs are never mutated, unchanged records keep their reference (MAP-29), numbers come from the configs.
 */
export interface MapStructureHealthApi {
  /**
   * MAP-70. The HP feature of `tile`: its building-layer structure when that structure has `maxHp`, else the
   * completed building covering it. None (no such feature, floor / roof / wire / object only, out of range) => null.
   * 개편 R5 MAP-121: a building whose spec has `invulnerable` is never an HP feature (null).
   */
  getStructureHealthAt(map: MapState, tile: TileIndex, buildConfig: BuildConfig): StructureHealth | null;

  /**
   * MAP-71. `amount` must be a finite number > 0, else { map: the same map, applied: 0, destroyed: null }; no HP
   * feature on `tile` => the same. hp − amount > 0 => structureHp[key] = hp − amount, applied = amount, no dirty flag.
   * Otherwise the feature is DESTROYED: applied = hp; the structure (building layer) or the building (buildingsById
   * entry + its buildingIdByTile cells) is removed with no refund; every tile it occupied gets the `debris` object
   * (MAP-57); the designations and structureHp entries of those tiles are deleted; floor / roof / wire layers and
   * other blueprints stay; dirtyFlags |= nav + room + power. Roofs are NOT collapsed here (MAP-73 / WLD-152).
   * 개편 R5 MAP-121: an `invulnerable` building has no HP feature, so a hit on it = the same map, applied 0, destroyed null.
   */
  damageStructureAt(
    map: MapState,
    tile: TileIndex,
    amount: number,
    mapConfig: MapConfig,
    buildConfig: BuildConfig,
  ): DamageStructureResult;

  /**
   * MAP-70 repair: `amount > 0` and structureHp[key] present => hp + amount, the entry deleted once >= maxHp (full).
   * Unknown key, no feature behind it, an undamaged feature or amount <= 0 => the same map object. No dirty flag.
   */
  repairStructureAt(map: MapState, key: DesignationKey, amount: number, buildConfig: BuildConfig): MapState;

  /**
   * MAP-72. 1 = supported: some support tile s (① building-layer structure with roofSupport ② completed building with
   * roofSupport — its footprint ③ object with mapConfig.objects[id].roofSupport; blueprints never count) lies within
   * buildConfig.roofSupport.rangeTiles of the tile (Euclidean between tile centres, inclusive). Support tiles are
   * supported. Length width * height, a new Uint8Array per call. Derived, never saved.
   */
  computeRoofSupportMask(map: MapState, mapConfig: MapConfig, buildConfig: BuildConfig): Uint8Array;

  /** MAP-72 mask[tile] === 1 (out of range => false). */
  isRoofSupported(mask: ArrayLike<number>, tile: TileIndex): boolean;

  /**
   * MAP-73. Removes every unsupported completed roof (no refund — roof cost {}) and cancels every unsupported roof
   * blueprint. room flag on when >= 1 completed roof was removed. Nobody is hurt; no other layer changes. Nothing to
   * remove => the same map object, [] and [].
   */
  collapseUnsupportedRoofs(map: MapState, mapConfig: MapConfig, buildConfig: BuildConfig): CollapseRoofsResult;

  /**
   * MAP-74. colonist: MAP-30 passable => 'open', else 'blocked'. enemy: the tile's single feature (object ·
   * building-layer structure · covering completed building) that an enemy cannot simply walk through (object
   * passable false; structure / building enemyPassable ?? passable false) — none => 'open'; a player feature with HP
   * (MAP-70) => 'breakable'; a natural object => 'blocked'. Out of range => 'blocked'.
   * 개편 R5 MAP-121: an impassable `invulnerable` building => 'blocked' (never 'breakable').
   */
  getTileTraversal(
    map: MapState,
    tile: TileIndex,
    faction: NavFaction,
    mapConfig: MapConfig,
    buildConfig: BuildConfig,
  ): TileTraversal;
}

/**
 * PR-S S2 ramparts · gates · climbing (MAP-75~81). A separate interface so the MapApi conformance check keeps compiling
 * until phase 2 implements it; `index.ts` re-exports the implementation. Every function is pure (inputs never mutated,
 * structural sharing MAP-29) and reads only spec properties (`fortification`, `upgradeOf` — ARCH-18).
 */
export interface MapFortificationApi {
  /** MAP-75 material tier = 1 + length of the `upgradeOf` chain (wood 1 · stone 2 · steel 3); ordinary kinds = 1. */
  getFortificationTier(kind: StructureKind, buildConfig: BuildConfig): number;

  /** MAP-78 the unique kind whose `upgradeOf` is `kind`, or null (top tier / ordinary structure). */
  getUpgradeTarget(kind: StructureKind, buildConfig: BuildConfig): StructureKind | null;

  /** MAP-78 cumulative cost along the `upgradeOf` chain (own cost when there is no chain). Only entries > 0. */
  getStructureTotalCost(kind: StructureKind, buildConfig: BuildConfig): ResourceAmounts;

  /** MAP-78 cumulative workTicks along the `upgradeOf` chain (own workTicks when there is no chain). */
  getStructureTotalWork(kind: StructureKind, buildConfig: BuildConfig): number;

  /**
   * MAP-77 outward mask per in-grid input tile (out-of-grid tiles are omitted; a non-fortification kind => {}).
   * Barrier B = the input tiles ∪ existing fortifications (completed + fortification blueprints) 4-connected to them
   * through a chain. `auto`: outside = flood fill from the non-B grid-edge tiles through non-B tiles (nothing else
   * blocks); if some input tile has a non-B 4-neighbour that is NOT outside => enclosure: bits = non-B neighbours that
   * are outside, or off the grid; otherwise (open line) bits = non-B / off-grid neighbours in direction d with
   * d · (tile − hatch) > 0. An arrow: bit of that side when that neighbour is not in B (or off the grid). A gate: every
   * input tile gets the same single bit — the direction with the most bits among the per-tile masks (ties N, E, S, W),
   * none => the major axis of (input centroid − hatch) (ties: horizontal; zero: north); an arrow => that side.
   */
  computeOutwardMasks(
    map: MapState,
    kind: StructureKind,
    tiles: readonly TileIndex[],
    outward: OutwardChoice,
    buildConfig: BuildConfig,
  ): Readonly<Record<TileIndex, number>>;

  /**
   * MAP-78 upgrade blueprints. Per tile, in order: outOfBounds -> notUpgradable (no completed building-layer structure
   * or getUpgradeTarget null) -> blueprintExists (a building-layer blueprint on the tile) -> alreadyDesignated (a
   * designation on the tile). Accepted: blueprints["building:<i>"] = { kind: next tier, tile: i, rotation: 0,
   * delivered: {}, workDone: 0 } (no `facing`). >= 1 placed => lastPlacement = placed keys; dirtyFlags unchanged.
   * Completion (completeBlueprint, MAP-27) replaces the kind only: facingByTile kept, structureHp entry h (if any) ->
   * h + (new maxHp − old maxHp), building-layer flags raised.
   */
  placeUpgradeBlueprints(map: MapState, tiles: readonly TilePos[], buildConfig: BuildConfig): PlaceBlueprintsResult;

  /**
   * MAP-79. `from`/`to` must be 4-adjacent (otherwise 'level'). Rampart tiles are raised; gates and everything else are
   * ground. ground↔ground / rampart↔rampart => 'level'; ground → rampart through the rampart's outward face =>
   * 'blocked', through any other face => 'climb'; rampart → ground through the rampart's outward face => 'blocked'
   * (2026-12-14 correction, revamp spec Q8-1 — no jumping down to the outside), through any other face => 'descend'.
   * Passability is not checked here.
   */
  classifyFortEdge(map: MapState, from: TileIndex, to: TileIndex, buildConfig: BuildConfig): FortEdge;

  /**
   * MAP-80 colonist PTH-09 exit-blocked bits (up 0 · left 1 · right 2 · down 3): bit k of tile i is set iff the edge
   * i → neighbour k is 'blocked' (MAP-79). A new Uint8Array of width * height (all 0 when there is no rampart).
   */
  computeColonistExitBlocked(map: MapState, buildConfig: BuildConfig): Uint8Array;

  /** MAP-81 render info of a fortification tile; null when the tile holds no fortification (or is out of range). */
  getFortTileInfo(map: MapState, tile: TileIndex, buildConfig: BuildConfig): FortTileInfo | null;
}

export interface FunctionalRoomApi {
  classifyFunctionalRoom(indoor: boolean, hasFullFloor: boolean,
    fixtures: readonly { readonly kind: import('./structures').RoomFixture; readonly protected: boolean }[]
  ): import('./structures').FunctionalRoomRole;
  computeFunctionalRooms(map: MapState, thermalValues: Readonly<Float32Array>, netByTile: Readonly<Int32Array>,
    lighting: { readonly tilesPerLamp: number; readonly powerPerLamp: number }, build: BuildConfig
  ): import('./structures').FunctionalRoomCache;
}

// ---------------------------------------------------------------------------
// 개편 R5 hubs (MAP-120~126): invulnerable / relocatableOnly buildings, atomic `[이설]`, locker tiers.
// A separate interface (like MapFortificationApi) so the MapApi conformance keeps compiling; implemented in ./hubs.ts
// and re-exported from ./index.ts. Every function is pure (inputs never mutated, unchanged records keep their reference
// — MAP-29) and reads only spec properties (`invulnerable`, `relocatableOnly`, `initialState`, buildConfig.relocation,
// buildConfig.lockerTiers — ARCH-18), never a kind name.
// ---------------------------------------------------------------------------

/** MAP-123 / MAP-125 result of placing a hub blueprint. Rejected => the same map object, placed null. */
export interface PlaceHubBlueprintResult<R> {
  readonly map: MapState;
  /** The new blueprint key (`"building:<anchor>"`), or null when rejected. */
  readonly placed: BlueprintKey | null;
  readonly rejected: R | null;
}

/** MAP-124 what a relocation completion moved. */
export interface HubRelocation {
  readonly buildingId: BuildingId;
  /** Old anchor tile. */
  readonly fromTile: TileIndex;
  /** New anchor tile. */
  readonly toTile: TileIndex;
}

/** MAP-124 / MAP-125 completeHubBlueprint. Exactly one of relocated / upgraded is non-null unless nothing happened. */
export interface HubCompletionResult {
  readonly map: MapState;
  readonly relocated: HubRelocation | null;
  readonly upgraded: { readonly buildingId: BuildingId; readonly tier: number } | null;
}

export interface MapHubApi {
  /**
   * MAP-125 tier of a tiered hub: `state.tier` when it is an integer 1..3, else 1. (Non-hub buildings also read 1 —
   * callers check lockerTiers.kinds.)
   */
  getHubTier(building: BuildingInstance): number;

  /**
   * MAP-123 / 125 key of the relocation or upgrade blueprint that points at `buildingId` (relocateFromBuildingId or
   * upgradeBuildingId equal), or null. At most one exists (hubBusy).
   */
  findHubBlueprintKey(map: MapState, buildingId: BuildingId): BlueprintKey | null;

  /**
   * MAP-123 `[이설]` blueprint. Reasons in RelocationRejectReason order. Accepted: adds
   * `{ kind: building.kind, tile: anchor index, rotation, delivered: {}, workDone: 0, relocateFromBuildingId: buildingId }`
   * at `"building:<anchor>"`, lastPlacement = [that key], dirtyFlags unchanged; the MAP-82 auto-clear rule of
   * placeBuildingBlueprint applies to the new footprint. The building itself is untouched (it keeps working, MAP-124).
   */
  placeRelocationBlueprint(
    map: MapState,
    buildingId: BuildingId,
    anchor: TilePos,
    rotation: number,
    mapConfig: MapConfig,
    buildConfig: BuildConfig,
  ): PlaceHubBlueprintResult<RelocationRejectReason>;

  /**
   * MAP-125 hub upgrade blueprint. Reasons in HubUpgradeRejectReason order. Accepted: adds
   * `{ kind: building.kind, tile: building.anchorTile, rotation: building.rotation, delivered: {}, workDone: 0,
   * upgradeBuildingId: buildingId, upgradeTier: tier + 1 }` at `"building:<anchorTile>"`, lastPlacement = [that key],
   * dirtyFlags unchanged.
   */
  placeHubUpgradeBlueprint(
    map: MapState,
    buildingId: BuildingId,
    ctx: { readonly powerPanelCompleted: boolean },
    buildConfig: BuildConfig,
  ): PlaceHubBlueprintResult<HubUpgradeRejectReason>;

  /**
   * MAP-124 / MAP-125 completion of a hub blueprint at `key` (the caller already checked the work). Does not change
   * lastPlacement or nextBuildingSeq.
   * - relocateFromBuildingId: the building keeps id · kind · enabled · state and gets anchorTile = blueprint.tile,
   *   rotation = blueprint.rotation; buildingIdByTile: old footprint cells -1, new footprint cells = id (a new array);
   *   its structureHp entry (if any) is dropped; dirtyFlags.nav / room / power = true; blueprint removed;
   *   relocated = { buildingId, fromTile, toTile }.
   * - upgradeBuildingId: state.tier = upgradeTier (everything else kept), blueprint removed, dirtyFlags.power = true,
   *   upgraded = { buildingId, tier }.
   * - The pointed building is missing (abnormal): the blueprint is removed only (both results null).
   * - Unknown key or a blueprint with neither field: the same map object, both null.
   * completeBlueprint(map, key, cfg) on a hub blueprint returns completeHubBlueprint(map, key, cfg).map.
   */
  completeHubBlueprint(map: MapState, key: BlueprintKey, buildConfig: BuildConfig): HubCompletionResult;
}
