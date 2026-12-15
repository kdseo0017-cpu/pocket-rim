import type {
  BuildingId,
  MapObjectId,
  ObjectDesignationKind,
  ResourceAmounts,
  TileIndex,
  TilePos,
  ZoneId,
} from '../../sim/map/types';
import type { ColonistId } from '../../sim/world/types';

// ---------------------------------------------------------------------------
// Field targets & bottom slim sheet (UX-09, UX-10)
// ---------------------------------------------------------------------------

/**
 * What the bottom slim sheet shows: a colonist (roster / field tap), a natural object, a completed building
 * (W2-1: generator / device / battery / vent sheet) or an indoor room (W2-1 room sheet).
 */
export type TargetRef =
  | { readonly kind: 'colonist'; readonly id: ColonistId }
  | { readonly kind: 'object'; readonly tile: TileIndex }
  | { readonly kind: 'building'; readonly id: BuildingId }
  | { readonly kind: 'room'; readonly roomId: number }
  /** W2-2 P1a-04: a stockpile / growing zone sheet. */
  | { readonly kind: 'zone'; readonly id: ZoneId };

/** Slim sheet height: half open (summary + verbs) / full open (details). */
export type SheetDetent = 'half' | 'full';
export const SHEET_DETENTS: readonly SheetDetent[] = ['half', 'full'];

/**
 * Object sheet (P0-08): a natural object that takes a 1-tap designation (its MapObjectSpec has a harvest).
 */
export interface ObjectSheetModel {
  readonly tile: TileIndex;
  readonly object: MapObjectId;
  /** config.map.objects[object].harvest.designation. */
  readonly designation: ObjectDesignationKind;
  /** A designation already exists on the tile. */
  readonly designated: boolean;
  /** Ruins: every tile of the ruin cluster (getRuinClusterTiles, ascending). Other objects: []. */
  readonly clusterTiles: readonly TileIndex[];
  /** Cluster tiles without a designation yet, ascending (what [군락 전체 해체] designates; its badge count). */
  readonly clusterOpenTiles: readonly TileIndex[];
  /** config.map.objects[object].harvest.yield. */
  readonly yield: ResourceAmounts;
  /**
   * PR-AC MAP-82 ⑦ (review fix 2026-12-15): the object is `clearForBuild` and a blueprint covers the tile
   * (isTileUnderBlueprint) — the blueprint waits for this plant. [취소] then also cancels the tile's blueprints (like the
   * tray [취소] tool), so no blueprint is left waiting for a plant nobody will clear.
   */
  readonly awaitedByBlueprint: boolean;
}

/** Verbs of the object sheet: designate this tile / designate the whole ruin cluster / cancel the designation. */
export type ObjectSheetAction = 'designate' | 'designateCluster' | 'cancel';

/**
 * Decision of a tap in the default view / select state (src/ui/targets.ts `viewTap`). OQ-124 (W2-1): the
 * transitional "selected colonist + ground tap = move" is gone; a target tap switches the sheet, an empty tap closes it.
 */
export type ViewTapResult =
  | { readonly kind: 'selectColonist'; readonly id: ColonistId }
  | { readonly kind: 'openObject'; readonly tile: TileIndex }
  | { readonly kind: 'openBuilding'; readonly id: BuildingId }
  | { readonly kind: 'openRoom'; readonly roomId: number }
  /**
   * W2-2: the tapped tile belongs to a zone. Order: colonist -> building -> object -> zone -> room (a zone is ground
   * paint, so anything standing on it wins; it still wins over the room around it). Same zone again -> deselect.
   */
  | { readonly kind: 'openZone'; readonly id: ZoneId }
  | { readonly kind: 'deselect' }
  | { readonly kind: 'none' };

export interface ViewTapInput {
  /** pickColonist at the tapped point (null = no colonist within the pick radius). */
  readonly picked: ColonistId | null;
  /** Tapped tile, null outside the map. */
  readonly tile: TilePos | null;
  /** Index of the tapped tile when it holds an object with a sheet (objectSheetModel !== null), else null. */
  readonly objectTile: TileIndex | null;
  /** Completed building covering the tapped tile (getBuildingAt), else null. */
  readonly buildingId: BuildingId | null;
  /** Indoor room of the tapped tile (roomIdByTile >= 0 and rooms[id].indoor), else null. */
  readonly roomId: number | null;
  /** W2-2: zone holding the tapped tile, else null. Absent = null (callers before W2-2). */
  readonly zoneId?: ZoneId | null;
  /** Current sheet target. */
  readonly target: TargetRef | null;
}
