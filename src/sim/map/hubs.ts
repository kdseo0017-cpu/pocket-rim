/**
 * 개편 R5 hubs (MAP-120~126): invulnerable / relocatableOnly buildings, atomic `[이설]`, combat locker tiers.
 * SSOT: docs/spec/map.md §4-13. Contract: MapHubApi (./types/api.ts).
 */

import type {
  Blueprint,
  BlueprintKey,
  BuildConfig,
  BuildingId,
  BuildingInstance,
  Designation,
  DesignationKey,
  HubCompletionResult,
  HubUpgradeRejectReason,
  MapConfig,
  MapState,
  PlaceHubBlueprintResult,
  RelocationRejectReason,
  Rotation,
  TilePos,
} from './types';
import { blueprintKey, toIndex, toTilePos } from './tiles';
import {
  getBuildingDirtyFlags,
  getBuildingFootprint,
  isTileCoveredByBuildingBlueprint,
  mergeDirtyFlags,
} from './buildings';
import { blocksBlueprint, issueAutoClearDesignations } from './autoClear';

/** MAP-125 tier of a tiered hub: state.tier when an integer 1..3, else 1. */
export function getHubTier(building: BuildingInstance): number {
  const tier = building.state.tier;
  return typeof tier === 'number' && Number.isInteger(tier) && tier >= 1 && tier <= 3 ? tier : 1;
}

/** MAP-123 / 125 key of the relocation or upgrade blueprint pointing at `buildingId`, or null. */
export function findHubBlueprintKey(map: MapState, buildingId: BuildingId): BlueprintKey | null {
  for (const [key, blueprint] of Object.entries(map.blueprints)) {
    if (blueprint.relocateFromBuildingId === buildingId || blueprint.upgradeBuildingId === buildingId) return key;
  }
  return null;
}

/** MAP-123 `[이설]` blueprint placement. */
export function placeRelocationBlueprint(
  map: MapState,
  buildingId: BuildingId,
  anchor: TilePos,
  rotation: number,
  mapConfig: MapConfig,
  buildConfig: BuildConfig,
): PlaceHubBlueprintResult<RelocationRejectReason> {
  const reject = (reason: RelocationRejectReason): PlaceHubBlueprintResult<RelocationRejectReason> => ({
    map,
    placed: null,
    rejected: reason,
  });

  const building = map.buildingsById[buildingId];
  if (building === undefined) return reject('notRelocatable');
  const spec = buildConfig.buildings[building.kind];
  if (spec.relocatableOnly !== true) return reject('notRelocatable');
  if (findHubBlueprintKey(map, buildingId) !== null) return reject('hubBusy');
  if (!Number.isInteger(rotation) || rotation < 0 || rotation > 3 || (!spec.rotatable && rotation !== 0)) {
    return reject('invalidRotation');
  }
  const rot = rotation as Rotation;

  const footprint = getBuildingFootprint(map, building.kind, anchor, rot, buildConfig);
  if (footprint === null) return reject('outOfBounds');

  const oldFootprint =
    getBuildingFootprint(map, building.kind, toTilePos(map.width, building.anchorTile), building.rotation, buildConfig) ?? [];
  const oldSet = new Set(oldFootprint);
  if (footprint.some((tile) => oldSet.has(tile))) return reject('overlapsSource');

  for (const tile of footprint) {
    if (blocksBlueprint(map, tile, mapConfig)) return reject('naturalObject');
  }
  for (const tile of footprint) {
    if ((map.structures.building[tile] ?? null) !== null || (map.buildingIdByTile[tile] ?? -1) >= 0) {
      return reject('layerOccupied');
    }
  }
  for (const tile of footprint) {
    if (isTileCoveredByBuildingBlueprint(map, tile, buildConfig)) return reject('blueprintExists');
  }
  if (spec.requiresIndoorFloor) {
    const t = toIndex(map.width, anchor.x, anchor.y);
    if (!map.rooms[map.roomIdByTile[t]!]?.indoor || !map.structures.floor[t]) return reject('requiresIndoorFloor');
  }

  const anchorIndex = toIndex(map.width, anchor.x, anchor.y);
  const key = blueprintKey('building', anchorIndex);
  const blueprint: Blueprint = {
    kind: building.kind,
    tile: anchorIndex,
    rotation: rot,
    delivered: {},
    workDone: 0,
    relocateFromBuildingId: buildingId,
  };
  return {
    map: {
      ...map,
      blueprints: { ...map.blueprints, [key]: blueprint },
      designations: issueAutoClearDesignations(map, footprint, mapConfig),
      lastPlacement: [key],
    },
    placed: key,
    rejected: null,
  };
}

/** MAP-125 hub upgrade blueprint placement. */
export function placeHubUpgradeBlueprint(
  map: MapState,
  buildingId: BuildingId,
  ctx: { readonly powerPanelCompleted: boolean },
  buildConfig: BuildConfig,
): PlaceHubBlueprintResult<HubUpgradeRejectReason> {
  const reject = (reason: HubUpgradeRejectReason): PlaceHubBlueprintResult<HubUpgradeRejectReason> => ({
    map,
    placed: null,
    rejected: reason,
  });

  const building = map.buildingsById[buildingId];
  if (building === undefined || !buildConfig.lockerTiers.kinds.includes(building.kind)) return reject('notUpgradable');
  if (findHubBlueprintKey(map, buildingId) !== null) return reject('hubBusy');
  const tier = getHubTier(building);
  if (tier >= buildConfig.lockerTiers.maxTierAct1) return reject('tierMax');
  const nextTier = tier + 1;
  if (buildConfig.lockerTiers.requiresPowerPanelTiers.includes(nextTier) && !ctx.powerPanelCompleted) {
    return reject('requiresPowerPanel');
  }

  const key = blueprintKey('building', building.anchorTile);
  const blueprint: Blueprint = {
    kind: building.kind,
    tile: building.anchorTile,
    rotation: building.rotation,
    delivered: {},
    workDone: 0,
    upgradeBuildingId: buildingId,
    upgradeTier: nextTier,
  };
  return {
    map: { ...map, blueprints: { ...map.blueprints, [key]: blueprint }, lastPlacement: [key] },
    placed: key,
    rejected: null,
  };
}

/** MAP-124 / 125 completion of a hub blueprint. */
export function completeHubBlueprint(map: MapState, key: BlueprintKey, buildConfig: BuildConfig): HubCompletionResult {
  const blueprint = map.blueprints[key];
  if (blueprint === undefined) return { map, relocated: null, upgraded: null };
  if (blueprint.relocateFromBuildingId === undefined && blueprint.upgradeBuildingId === undefined) {
    return { map, relocated: null, upgraded: null };
  }

  const blueprints: Record<BlueprintKey, Blueprint> = { ...map.blueprints };
  delete blueprints[key];

  if (blueprint.relocateFromBuildingId !== undefined) {
    const buildingId = blueprint.relocateFromBuildingId;
    const building = map.buildingsById[buildingId];
    if (building === undefined) {
      return { map: { ...map, blueprints }, relocated: null, upgraded: null };
    }
    const fromTile = building.anchorTile;
    const newFootprint =
      getBuildingFootprint(map, building.kind, toTilePos(map.width, blueprint.tile), blueprint.rotation, buildConfig) ?? [];
    const oldFootprint =
      getBuildingFootprint(map, building.kind, toTilePos(map.width, building.anchorTile), building.rotation, buildConfig) ?? [];
    const buildingIdByTile = new Int32Array(map.buildingIdByTile);
    for (const tile of oldFootprint) buildingIdByTile[tile] = -1;
    for (const tile of newFootprint) buildingIdByTile[tile] = buildingId;

    let structureHp = map.structureHp;
    const oldHpKey = String(building.anchorTile);
    if (structureHp[oldHpKey] !== undefined) {
      const copy = { ...structureHp };
      delete copy[oldHpKey];
      structureHp = copy;
    }

    const moved: BuildingInstance = {
      ...building,
      anchorTile: blueprint.tile,
      rotation: blueprint.rotation,
    };
    const newTiles = new Set(newFootprint);
    let designations = map.designations;
    let designationsChanged = false;
    const cleaned: Record<DesignationKey, Designation> = {};
    for (const [key, designation] of Object.entries(map.designations)) {
      const tile = Number(key);
      if (designation.kind === 'demolish' && newTiles.has(tile)) {
        designationsChanged = true;
        continue;
      }
      cleaned[key] = designation;
    }
    if (designationsChanged) designations = cleaned;
    const spec = buildConfig.buildings[building.kind];
    return {
      map: {
        ...map,
        buildingsById: { ...map.buildingsById, [buildingId]: moved },
        buildingIdByTile,
        structureHp,
        blueprints,
        designations,
        dirtyFlags: mergeDirtyFlags(map.dirtyFlags, getBuildingDirtyFlags(spec)),
      },
      relocated: { buildingId, fromTile, toTile: blueprint.tile },
      upgraded: null,
    };
  }

  const buildingId = blueprint.upgradeBuildingId!;
  const building = map.buildingsById[buildingId];
  if (building === undefined) {
    return { map: { ...map, blueprints }, relocated: null, upgraded: null };
  }
  const tier = blueprint.upgradeTier ?? getHubTier(building) + 1;
  const upgraded: BuildingInstance = {
    ...building,
    state: { ...building.state, tier },
  };
  return {
    map: {
      ...map,
      buildingsById: { ...map.buildingsById, [buildingId]: upgraded },
      blueprints,
      dirtyFlags: mergeDirtyFlags(map.dirtyFlags, {
        nav: false,
        room: false,
        power: true,
        hvac: false,
        safeZone: false,
      }),
    },
    relocated: null,
    upgraded: { buildingId, tier },
  };
}
