/**
 * 개편 R5 hubs (MAP-120~126): invulnerable / relocatableOnly buildings, atomic `[이설]`, combat locker tiers.
 * SSOT: docs/spec/map.md §4-13. Contract: MapHubApi (./types/api.ts).
 *
 * TODO(R5 stage 2): 1B compile stubs — every function returns its "nothing happened" value. Replace the bodies.
 */

import type {
  BlueprintKey,
  BuildConfig,
  BuildingId,
  BuildingInstance,
  HubCompletionResult,
  HubUpgradeRejectReason,
  MapConfig,
  MapState,
  PlaceHubBlueprintResult,
  RelocationRejectReason,
  TilePos,
} from './types';

/** MAP-125. TODO(R5 stage 2): stub — always 1. */
export function getHubTier(_building: BuildingInstance): number {
  return 1;
}

/** MAP-123 / 125. TODO(R5 stage 2): stub — always null. */
export function findHubBlueprintKey(_map: MapState, _buildingId: BuildingId): BlueprintKey | null {
  return null;
}

/** MAP-123. TODO(R5 stage 2): stub — always rejected. */
export function placeRelocationBlueprint(
  map: MapState,
  _buildingId: BuildingId,
  _anchor: TilePos,
  _rotation: number,
  _mapConfig: MapConfig,
  _buildConfig: BuildConfig,
): PlaceHubBlueprintResult<RelocationRejectReason> {
  return { map, placed: null, rejected: 'notRelocatable' };
}

/** MAP-125. TODO(R5 stage 2): stub — always rejected. */
export function placeHubUpgradeBlueprint(
  map: MapState,
  _buildingId: BuildingId,
  _ctx: { readonly powerPanelCompleted: boolean },
  _buildConfig: BuildConfig,
): PlaceHubBlueprintResult<HubUpgradeRejectReason> {
  return { map, placed: null, rejected: 'notUpgradable' };
}

/** MAP-124 / 125. TODO(R5 stage 2): stub — nothing happens. */
export function completeHubBlueprint(map: MapState, _key: BlueprintKey, _buildConfig: BuildConfig): HubCompletionResult {
  return { map, relocated: null, upgraded: null };
}
