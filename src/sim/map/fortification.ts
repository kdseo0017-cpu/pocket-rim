/**
 * PR-S S2 ramparts · gates · climbing (docs/spec/map.md §4-10 MAP-75 ~ MAP-81).
 *
 * 1B compile stub: the signatures follow `MapFortificationApi` (types/api.ts); the bodies are written in phase 2.
 * Every stub returns a neutral value that changes no existing behaviour.
 */
import type {
  BuildConfig,
  FortEdge,
  FortTileInfo,
  MapState,
  OutwardChoice,
  PlaceBlueprintsResult,
  ResourceAmounts,
  StructureKind,
  TileIndex,
  TilePos,
} from './types';

/** MAP-75 material tier. */
export function getFortificationTier(_kind: StructureKind, _buildConfig: BuildConfig): number {
  return 1;
}

/** MAP-78 next tier. */
export function getUpgradeTarget(_kind: StructureKind, _buildConfig: BuildConfig): StructureKind | null {
  return null;
}

/** MAP-78 cumulative cost. */
export function getStructureTotalCost(kind: StructureKind, buildConfig: BuildConfig): ResourceAmounts {
  return buildConfig.structures[kind].cost;
}

/** MAP-78 cumulative work. */
export function getStructureTotalWork(kind: StructureKind, buildConfig: BuildConfig): number {
  return buildConfig.structures[kind].workTicks;
}

/** MAP-77 outward masks. */
export function computeOutwardMasks(
  _map: MapState,
  _kind: StructureKind,
  _tiles: readonly TileIndex[],
  _outward: OutwardChoice,
  _buildConfig: BuildConfig,
): Readonly<Record<TileIndex, number>> {
  return {};
}

/** MAP-78 upgrade blueprints. */
export function placeUpgradeBlueprints(map: MapState, _tiles: readonly TilePos[], _buildConfig: BuildConfig): PlaceBlueprintsResult {
  return { map, placed: [], rejected: [] };
}

/** MAP-79 edge class. */
export function classifyFortEdge(_map: MapState, _from: TileIndex, _to: TileIndex, _buildConfig: BuildConfig): FortEdge {
  return 'level';
}

/** MAP-80 colonist exit-blocked bits. */
export function computeColonistExitBlocked(map: MapState, _buildConfig: BuildConfig): Uint8Array {
  return new Uint8Array(map.width * map.height);
}

/** MAP-81 render info. */
export function getFortTileInfo(_map: MapState, _tile: TileIndex, _buildConfig: BuildConfig): FortTileInfo | null {
  return null;
}
