import type { Blueprint, BuildingId, BuildingInstance } from './buildings';
import type {
  BlueprintKey,
  Designation,
  DesignationKey,
  DirtyFlags,
  MapObjectId,
  RoomInfo,
  StructureKind,
  StructureLayer,
  TerrainId,
  TileIndex,
} from './structures';

// ---------------------------------------------------------------------------
// State (plain JSON, ARCH-13)
// ---------------------------------------------------------------------------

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
  readonly blueprints: Readonly<Record<BlueprintKey, Blueprint>>;
  readonly designations: Readonly<Record<DesignationKey, Designation>>;
  /** Pre-rolled parts per ruin tile (only entries > 0), consumed on deconstruction (MAP-08). */
  readonly ruinParts: Readonly<Record<DesignationKey, number>>;
  /**
   * Overhaul R0 MAP-93: pre-rolled textile per ruin tile (only entries > 0, sum = the generation budget), consumed on
   * deconstruction (MAP-26) like `ruinParts`.
   */
  readonly ruinTextile: Readonly<Record<DesignationKey, number>>;
  /**
   * Ruin cluster id per ruin tile (MAP-08, MAP-15). Keys = exactly the tiles whose object is `ruin`;
   * ids are 0, 1, 2, ... in cluster placement order. An entry is removed when that ruin is
   * deconstructed (MAP-26), so a cluster keeps its id while it shrinks.
   */
  readonly ruinClusterByTile: Readonly<Record<DesignationKey, number>>;
  readonly hatchIndex: TileIndex;
  /**
   * MAP-10 / overhaul R0 MAP-92 top-left anchor tile of each orbital beam node: exactly orbitalBeamNodes.count (2)
   * entries, in draw order. Footprint tiles are not listed (read them with getOrbitalBeamNodeFootprints, MAP-16).
   */
  readonly orbitalBeamNodeAnchors: readonly TileIndex[];
  /** Blueprint keys placed by the last placement that placed >= 1 blueprint (MAP-21, MAP-23). */
  readonly lastPlacement: readonly BlueprintKey[];
  /** MAP-28 change flags (replaces the week-1 `gridDirty`). Saved. */
  readonly dirtyFlags: DirtyFlags;
  /**
   * PR-R MAP-70 current HP of DAMAGED features only (sparse): key = `String(tile)` of a building-layer structure, or
   * `String(anchorTile)` of a completed building (the two never share a tile — MAP-21). Invariant 0 < hp < maxHp
   * (BuildConfig maxHp); a missing entry = full HP. Completion never adds an entry; demolition (MAP-26), destruction
   * (MAP-71) and a full repair remove it. HP changes alone raise no dirty flag. Saved (v12~, WLD-97). Values may be
   * fractional (repair, MAP-70).
   */
  readonly structureHp: Readonly<Record<DesignationKey, number>>;
  /**
   * PR-S S2 MAP-76 outward mask of every completed fortification tile (rampart · gate): key = `String(tile)`, value =
   * bits N 1 · E 2 · S 4 · W 8 (CARDINAL_BIT) of the faces that look OUTSIDE. Rampart 0..4 bits, gate exactly one
   * (the side it opens to). Keys = exactly the building-layer tiles holding a fortification structure. Written on
   * completion from the blueprint's `facing` (MAP-27), kept by an upgrade (MAP-78), deleted by demolition (MAP-26) /
   * destruction (MAP-71). Saved (v13~, WLD-98).
   */
  readonly facingByTile: Readonly<Record<DesignationKey, number>>;
  /**
   * Overhaul R3 PWR-60 tile modules the player switched OFF (`setTileModuleEnabled`, only `tilePower.manualToggle`
   * kinds): key = `String(tile)`, value always `true` (missing = ON). Removed with the structure. Saved (WLD-195 —
   * any other value is invalidSave).
   */
  readonly disabledTileModules: Readonly<Record<DesignationKey, true>>;
  /** Room cache (MAP-40, MAP-42), valid when dirtyFlags.room === false. Derived, never saved. */
  readonly roomIdByTile: Readonly<Int32Array>;
  /** Doors without an outside neighbour, derived during the outside flood fill. */
  readonly enclosedDoors: readonly number[];
  readonly rooms: readonly RoomInfo[];
}
