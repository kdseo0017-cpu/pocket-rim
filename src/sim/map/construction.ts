import { RESOURCE_IDS, STRUCTURE_LAYERS } from './types';
import type {
  Blueprint,
  BlueprintKey,
  BuildConfig,
  CancelBlueprintsResult,
  CancelDesignationsResult,
  DesignateResult,
  Designation,
  DesignationKey,
  DesignationKind,
  DesignationRejectReason,
  HarvestResult,
  MapConfig,
  MapState,
  PlaceBlueprintsResult,
  PlacementRejectReason,
  ResourceAmounts,
  ResourceId,
  StructureKind,
  StructureLayer,
  TilePos,
  TileRejection,
} from './types';
import { blueprintKey } from './tiles';

function tileIndex(map: MapState, tile: TilePos): number | null {
  if (tile.x < 0 || tile.y < 0 || tile.x >= map.width || tile.y >= map.height) return null;
  return tile.y * map.width + tile.x;
}

/** MAP-21 blueprint placement. */
export function placeBlueprints(
  map: MapState,
  kind: StructureKind,
  tiles: readonly TilePos[],
  _mapConfig: MapConfig,
  buildConfig: BuildConfig,
): PlaceBlueprintsResult {
  const layer: StructureLayer = buildConfig.structures[kind].layer;
  const layerArray = map.structures[layer];
  const blueprints: Record<BlueprintKey, Blueprint> = { ...map.blueprints };
  const placed: BlueprintKey[] = [];
  const rejected: TileRejection<PlacementRejectReason>[] = [];

  for (const tile of tiles) {
    const index = tileIndex(map, tile);
    if (index === null) {
      rejected.push({ tile, reason: 'outOfBounds' });
      continue;
    }
    if ((map.objects[index] ?? null) !== null) {
      rejected.push({ tile, reason: 'naturalObject' });
      continue;
    }
    if ((layerArray[index] ?? null) !== null) {
      rejected.push({ tile, reason: 'layerOccupied' });
      continue;
    }
    const key = blueprintKey(layer, index);
    if (blueprints[key] !== undefined) {
      rejected.push({ tile, reason: 'blueprintExists' });
      continue;
    }
    blueprints[key] = { kind, tile: index, delivered: {}, workDone: 0 };
    placed.push(key);
  }

  if (placed.length === 0) return { map, placed, rejected };
  return { map: { ...map, blueprints, lastPlacement: placed }, placed, rejected };
}

/** MAP-22 cancel every layer's blueprint on the listed tiles. */
export function cancelBlueprints(
  map: MapState,
  tiles: readonly TilePos[],
): CancelBlueprintsResult {
  const blueprints: Record<BlueprintKey, Blueprint> = { ...map.blueprints };
  const cancelled: Blueprint[] = [];
  const seen = new Set<number>();

  for (const tile of tiles) {
    const index = tileIndex(map, tile);
    if (index === null || seen.has(index)) continue;
    seen.add(index);
    for (const layer of STRUCTURE_LAYERS) {
      const key = blueprintKey(layer, index);
      const blueprint = blueprints[key];
      if (blueprint !== undefined) {
        cancelled.push(blueprint);
        delete blueprints[key];
      }
    }
  }

  if (cancelled.length === 0) return { map, cancelled };
  return { map: { ...map, blueprints }, cancelled };
}

/** MAP-23 undo the last placement. */
export function undoLastPlacement(map: MapState): CancelBlueprintsResult {
  const blueprints: Record<BlueprintKey, Blueprint> = { ...map.blueprints };
  const cancelled: Blueprint[] = [];

  for (const key of map.lastPlacement) {
    const blueprint = blueprints[key];
    if (blueprint !== undefined) {
      cancelled.push(blueprint);
      delete blueprints[key];
    }
  }

  if (cancelled.length === 0) {
    if (map.lastPlacement.length === 0) return { map, cancelled };
    return { map: { ...map, lastPlacement: [] }, cancelled };
  }
  return { map: { ...map, blueprints, lastPlacement: [] }, cancelled };
}

/** Missing construction cost (cost - delivered, only entries > 0). */
export function getMissingCost(
  blueprint: Blueprint,
  buildConfig: BuildConfig,
): ResourceAmounts {
  const cost = buildConfig.structures[blueprint.kind].cost;
  const missing: Partial<Record<ResourceId, number>> = {};
  for (const resource of RESOURCE_IDS) {
    const amount = (cost[resource] ?? 0) - (blueprint.delivered[resource] ?? 0);
    if (amount > 0) missing[resource] = amount;
  }
  return missing;
}

/** Add delivered resources to a blueprint. */
export function addDelivery(
  map: MapState,
  key: BlueprintKey,
  resource: ResourceId,
  amount: number,
): MapState {
  const blueprint = map.blueprints[key];
  if (blueprint === undefined) return map;

  const delivered: Partial<Record<ResourceId, number>> = {
    ...blueprint.delivered,
    [resource]: (blueprint.delivered[resource] ?? 0) + amount,
  };
  const blueprints: Record<BlueprintKey, Blueprint> = {
    ...map.blueprints,
    [key]: { ...blueprint, delivered },
  };
  return { ...map, blueprints };
}

/** Add construction work to a blueprint. */
export function addBlueprintWork(map: MapState, key: BlueprintKey, amount: number): MapState {
  const blueprint = map.blueprints[key];
  if (blueprint === undefined) return map;

  const blueprints: Record<BlueprintKey, Blueprint> = {
    ...map.blueprints,
    [key]: { ...blueprint, workDone: blueprint.workDone + amount },
  };
  return { ...map, blueprints };
}

/** MAP-25 work required by a blueprint. */
export function getBlueprintWork(blueprint: Blueprint, buildConfig: BuildConfig): number {
  return buildConfig.structures[blueprint.kind].workTicks;
}

/** MAP-27 complete a blueprint into a built structure. */
export function completeBlueprint(
  map: MapState,
  key: BlueprintKey,
  buildConfig: BuildConfig,
): MapState {
  const blueprint = map.blueprints[key];
  if (blueprint === undefined) return map;

  const layer = buildConfig.structures[blueprint.kind].layer;
  const layerArray = [...map.structures[layer]];
  layerArray[blueprint.tile] = blueprint.kind;
  const blueprints: Record<BlueprintKey, Blueprint> = { ...map.blueprints };
  delete blueprints[key];

  return {
    ...map,
    structures: { ...map.structures, [layer]: layerArray },
    blueprints,
    gridDirty: true,
  };
}

function isValidDesignationTarget(
  map: MapState,
  index: number,
  kind: DesignationKind,
  mapConfig: MapConfig,
): boolean {
  if (kind === 'demolish') {
    return STRUCTURE_LAYERS.some((layer) => (map.structures[layer][index] ?? null) !== null);
  }
  const object = map.objects[index] ?? null;
  if (object === null) return false;
  return mapConfig.objects[object].harvest?.designation === kind;
}

/** MAP-24 designate natural objects / structures. */
export function designate(
  map: MapState,
  kind: DesignationKind,
  tiles: readonly TilePos[],
  mapConfig: MapConfig,
): DesignateResult {
  const designations: Record<DesignationKey, Designation> = { ...map.designations };
  const added: number[] = [];
  const rejected: TileRejection<DesignationRejectReason>[] = [];

  for (const tile of tiles) {
    const index = tileIndex(map, tile);
    if (index === null) {
      rejected.push({ tile, reason: 'outOfBounds' });
      continue;
    }
    if (!isValidDesignationTarget(map, index, kind, mapConfig)) {
      rejected.push({ tile, reason: 'invalidTarget' });
      continue;
    }
    const key = String(index);
    if (designations[key] !== undefined) {
      rejected.push({ tile, reason: 'alreadyDesignated' });
      continue;
    }
    designations[key] = { kind, tile: index, workDone: 0 };
    added.push(index);
  }

  if (added.length === 0) return { map, added, rejected };
  return { map: { ...map, designations }, added, rejected };
}

/** MAP-24 cancel designations. */
export function cancelDesignations(
  map: MapState,
  tiles: readonly TilePos[],
): CancelDesignationsResult {
  const designations: Record<DesignationKey, Designation> = { ...map.designations };
  const removed: number[] = [];

  for (const tile of tiles) {
    const index = tileIndex(map, tile);
    if (index === null) continue;
    const key = String(index);
    if (designations[key] !== undefined) {
      delete designations[key];
      removed.push(index);
    }
  }

  if (removed.length === 0) return { map, removed };
  return { map: { ...map, designations }, removed };
}

/** MAP-25 add work progress to a designation. */
export function addDesignationWork(map: MapState, index: number, amount: number): MapState {
  const key = String(index);
  const designation = map.designations[key];
  if (designation === undefined) return map;

  const designations: Record<DesignationKey, Designation> = {
    ...map.designations,
    [key]: { ...designation, workDone: designation.workDone + amount },
  };
  return { ...map, designations };
}

/** MAP-25 work required by the designation at `index` (none => 0). */
export function getDesignationWork(
  map: MapState,
  index: number,
  mapConfig: MapConfig,
  buildConfig: BuildConfig,
): number {
  const designation = map.designations[String(index)];
  if (designation === undefined) return 0;

  if (designation.kind === 'demolish') {
    let total = 0;
    for (const layer of STRUCTURE_LAYERS) {
      const structure = map.structures[layer][index] ?? null;
      if (structure !== null) total += buildConfig.structures[structure].workTicks;
    }
    return total * buildConfig.demolish.workRatio;
  }

  const object = map.objects[index] ?? null;
  if (object === null) return 0;
  const harvest = mapConfig.objects[object].harvest;
  return harvest !== null ? harvest.workTicks : 0;
}

/** MAP-26 complete a harvest / demolish designation. */
export function completeHarvest(
  map: MapState,
  index: number,
  mapConfig: MapConfig,
  buildConfig: BuildConfig,
): HarvestResult {
  const key = String(index);
  const designation = map.designations[key];
  if (designation === undefined) return { map, yields: {} };

  const designations: Record<DesignationKey, Designation> = { ...map.designations };
  delete designations[key];

  if (designation.kind === 'demolish') {
    const sums: Partial<Record<ResourceId, number>> = {};
    let structures = map.structures;

    for (const layer of STRUCTURE_LAYERS) {
      const structure = structures[layer][index] ?? null;
      if (structure === null) continue;
      const cost = buildConfig.structures[structure].cost;
      for (const resource of RESOURCE_IDS) {
        sums[resource] = (sums[resource] ?? 0) + (cost[resource] ?? 0);
      }
      const layerArray = [...structures[layer]];
      layerArray[index] = null;
      structures = { ...structures, [layer]: layerArray };
    }

    const yields: Partial<Record<ResourceId, number>> = {};
    for (const resource of RESOURCE_IDS) {
      const amount = Math.floor((sums[resource] ?? 0) * buildConfig.demolish.refundRatio);
      if (amount > 0) yields[resource] = amount;
    }

    return { map: { ...map, structures, designations, gridDirty: true }, yields };
  }

  const yields: Partial<Record<ResourceId, number>> = {};
  let objects = map.objects;

  const object = map.objects[index] ?? null;
  if (object !== null) {
    const harvest = mapConfig.objects[object].harvest;
    if (harvest !== null) {
      for (const resource of RESOURCE_IDS) {
        const amount = harvest.yield[resource] ?? 0;
        if (amount > 0) yields[resource] = amount;
      }
    }
    const objectArray = [...objects];
    objectArray[index] = null;
    objects = objectArray;
  }

  let ruinParts = map.ruinParts;
  const parts = map.ruinParts[key];
  if (parts !== undefined) {
    yields.parts = (yields.parts ?? 0) + parts;
    const ruinPartsCopy: Record<string, number> = { ...map.ruinParts };
    delete ruinPartsCopy[key];
    ruinParts = ruinPartsCopy;
  }

  let ruinClusterByTile = map.ruinClusterByTile;
  if (map.ruinClusterByTile[key] !== undefined) {
    const ruinClusterCopy: Record<string, number> = { ...map.ruinClusterByTile };
    delete ruinClusterCopy[key];
    ruinClusterByTile = ruinClusterCopy;
  }

  return {
    map: { ...map, objects, ruinParts, ruinClusterByTile, designations, gridDirty: true },
    yields,
  };
}
