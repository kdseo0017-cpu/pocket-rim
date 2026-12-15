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
import type { Zone, ZoneId } from './zones';

// ---------------------------------------------------------------------------
// Map layout meta (PR-W3-0, MAP-01 / MAP-19, Save v10 = WLD-95)
// ---------------------------------------------------------------------------

/**
 * MAP-01. `mountainEast` = the PR-W3-0 canyon map (`mountain` x enemy entry `east`) — every new game.
 * `legacy` = a flat map loaded from a v1~v9 save (WLD-95). Map functions never read it (ARCH-18); it is a record
 * for the UI and the week-3 domains.
 */
export type MapLayout = 'mountainEast' | 'legacy';
export const MAP_LAYOUTS: readonly MapLayout[] = ['mountainEast', 'legacy'];

/** MAP-19 enemy entry direction of the canyon (PR-W3-0: east only). */
export type CanyonEntry = 'east';

/**
 * MAP-19 F canyon meta (plain JSON: integers / integer arrays only, ARCH-13). Corridor = the inclusive rectangle
 * x0 <= x <= x1, y0 <= y <= y1 with x0 = W - canyon.length, x1 = W - 1, y0 = yc - floor((canyon.width - 1) / 2),
 * y1 = y0 + canyon.width - 1. Protrusions / walls are not stored (they are in `objects`).
 */
export interface CanyonMeta {
  readonly entry: CanyonEntry;
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
  /**
   * Mouth reference tile index(x0, yc) where the canyon opens onto the plain. The outpost ruin cluster is centred
   * floor(canyon.apron / 2) tiles further west, at (x0 - floor(apron / 2), yc) (MAP-19 D, 1B correction).
   */
  readonly mouthTile: TileIndex;
  /**
   * Corridor tiles of the map edge column x = W - 1 (y0..y1), ascending: the MAP-40 outdoor flood entry and the week-3
   * enemy entry tiles.
   */
  readonly entranceTiles: readonly TileIndex[];
}

// ---------------------------------------------------------------------------
// State (plain JSON, ARCH-13)
// ---------------------------------------------------------------------------

export interface MapState {
  readonly width: number;
  readonly height: number;
  /** PR-W3-0 MAP-01: 'mountainEast' for every generated map, 'legacy' for maps migrated from v1~v9 saves. Saved (v10~). */
  readonly layout: MapLayout;
  /** PR-W3-0 MAP-19 F: canyon meta of a 'mountainEast' map; null for 'legacy'. Saved (v10~). */
  readonly canyon: CanyonMeta | null;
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
  /**
   * MAP-10 top-left anchor tile of each orbital beam node: exactly orbitalBeamNodes.count entries, in band order
   * near -> mid -> far. Footprint tiles are not listed (read them with getOrbitalBeamNodeFootprints, MAP-16).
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
  /** Room cache (MAP-40, MAP-42), valid when dirtyFlags.room === false. Derived, never saved. */
  readonly roomIdByTile: Readonly<Int32Array>;
  readonly rooms: readonly RoomInfo[];
}
