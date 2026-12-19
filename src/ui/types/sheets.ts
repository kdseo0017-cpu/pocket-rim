import type {
  BuildingId,
  GrowingCropId,
  MapObjectId,
  ObjectDesignationKind,
  ResourceAmounts,
  StructureKind,
  TileIndex,
  TilePos,
} from '../../sim/map/types';
import type { ColonistId } from '../../sim/world/types';

// ---------------------------------------------------------------------------
// Field targets & bottom slim sheet (UX-09, UX-10)
// ---------------------------------------------------------------------------

/**
 * What the bottom slim sheet shows: a colonist (roster / field tap), a natural object, a completed building
 * (W2-1: generator / device / battery sheet) or an indoor room (W2-1 room sheet).
 */
export type TargetRef =
  | { readonly kind: 'colonist'; readonly id: ColonistId }
  | { readonly kind: 'object'; readonly tile: TileIndex }
  | { readonly kind: 'building'; readonly id: BuildingId }
  | { readonly kind: 'room'; readonly roomId: number }
  /** Overhaul R3 (MAP-110): a 1×1 field / rack tile (tileSheetModel !== null). */
  | { readonly kind: 'tile'; readonly tile: TileIndex };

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

/**
 * 개편 R8 WRP-14 (SSOT Q9-1) the orbital beam node's info-only sheet (no verbs — the node has no harvest): tap any of
 * its tiles → title + during act 1 (relay not completed) the 1-line tip "2막 해금: 궤도 에너지 수신기 거점".
 */
export interface BeamNodeSheetModel {
  readonly tile: TileIndex;
  /** True while act 1 runs (`world.relay.completedTick === null`) — the act-1 tip line shows. */
  readonly act1: boolean;
}

/**
 * Overhaul R3 field / rack tile sheet (foodLogistics.md "UI 최소 틀"): a tile whose building-layer structure has
 * `fieldSite`, `crop`, `tilePower` or `shelf` (ARCH-18 — properties, never ids).
 */
export interface TileSheetModel {
  readonly tile: TileIndex;
  readonly kind: StructureKind;
  /** MAP-111 fieldSite: the crops of every fieldSite kind (STRUCTURE_KINDS order) — the [벼] [고구마] buttons; else []. */
  readonly fieldCrops: readonly GrowingCropId[];
  /** The structure's `crop` (field / mushroom rack), else null. */
  readonly crop: GrowingCropId | null;
  /** floor(100 × cropsByTile growth) when planted, null when empty or not a crop tile. */
  readonly growthPct: number | null;
  /**
   * PWR-60 tilePower: powered = tileModulePower[tile].powered (no entry = false); enabled = not in
   * map.disabledTileModules; manualToggle = the [켜기] [끄기] buttons. null without tilePower.
   */
  readonly power: { readonly powered: boolean; readonly enabled: boolean; readonly manualToggle: boolean } | null;
  /** FOOD-53 shelf.cooling: floor(100 × coolingBuffer[tile]), else null. */
  readonly coolingPct: number | null;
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
  | { readonly kind: 'openTile'; readonly tile: TileIndex }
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
  /** Overhaul R3: index of the tapped tile when tileSheetModel !== null (field / rack), else null. */
  readonly structureTile: TileIndex | null;
  /** Current sheet target. */
  readonly target: TargetRef | null;
}
