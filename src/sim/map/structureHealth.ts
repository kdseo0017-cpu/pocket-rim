/**
 * PR-R structure health · roof support · faction traversal (MAP-70~74). SSOT: `docs/spec/map.md` §4-9.
 *
 * 1B compile stubs (phase 2 implements the spec): no feature has HP, damage / repair / collapse change nothing, every
 * tile counts as roof-supported and both factions see the MAP-30 colonist passability.
 */

import { isTilePassable } from './tiles';
import type {
  BuildConfig,
  CollapseRoofsResult,
  DamageStructureResult,
  DesignationKey,
  MapConfig,
  MapState,
  NavFaction,
  StructureHealth,
  TileIndex,
  TileTraversal,
} from './types';

export function getStructureHealthAt(_map: MapState, _tile: TileIndex, _buildConfig: BuildConfig): StructureHealth | null {
  return null;
}

export function damageStructureAt(
  map: MapState,
  _tile: TileIndex,
  _amount: number,
  _mapConfig: MapConfig,
  _buildConfig: BuildConfig,
): DamageStructureResult {
  return { map, applied: 0, destroyed: null };
}

export function repairStructureAt(map: MapState, _key: DesignationKey, _amount: number, _buildConfig: BuildConfig): MapState {
  return map;
}

export function computeRoofSupportMask(map: MapState, _mapConfig: MapConfig, _buildConfig: BuildConfig): Uint8Array {
  return new Uint8Array(map.width * map.height).fill(1);
}

export function isRoofSupported(mask: ArrayLike<number>, tile: TileIndex): boolean {
  return mask[tile] === 1;
}

export function collapseUnsupportedRoofs(map: MapState, _mapConfig: MapConfig, _buildConfig: BuildConfig): CollapseRoofsResult {
  return { map, collapsedTiles: [], cancelledRoofBlueprints: [] };
}

export function getTileTraversal(
  map: MapState,
  tile: TileIndex,
  _faction: NavFaction,
  mapConfig: MapConfig,
  buildConfig: BuildConfig,
): TileTraversal {
  return isTilePassable(map, tile, mapConfig, buildConfig) ? 'open' : 'blocked';
}
