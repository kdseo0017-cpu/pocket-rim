import { RESOURCE_IDS, STRUCTURE_LAYER_DIRTY, STRUCTURE_LAYERS } from './types';
import type {
  Blueprint,
  BlueprintKey,
  BuildingInstance,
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
  OutwardChoice,
  PlaceBlueprintsResult,
  PlacementRejectReason,
  ResourceAmounts,
  ResourceId,
  StructureKind,
  StructureLayer,
  TilePos,
  TileRejection,
} from './types';
import { blueprintKey, toTilePos } from './tiles';
import {
  getBuildingAt,
  getBuildingDirtyFlags,
  getBuildingFootprint,
  getBlueprintFootprint,
  isBuildingKind,
  isTileCoveredByBuildingBlueprint,
  mergeDirtyFlags,
} from './buildings';
import { computeRoofSupportMask, isRoofSupported } from './structureHealth';
import { computeOutwardMasks, getStructureTotalCost, getStructureTotalWork } from './fortification';
import { blocksBlueprint, isClearForBuildTile, issueAutoClearDesignations } from './autoClear';
import { withdrawAutoClear } from './autoClearWithdraw';
import { completeHubBlueprint } from './hubs';

function tileIndex(map: MapState, tile: TilePos): number | null {
  if (tile.x < 0 || tile.y < 0 || tile.x >= map.width || tile.y >= map.height) return null;
  return tile.y * map.width + tile.x;
}

/**
 * Overhaul R3 MAP-111 `fieldSiteInvalid`: a field on non-soil terrain or under a floor / roof (built or blueprinted), or
 * a floor / roof blueprint over a field tile.
 */
function isFieldSiteInvalid(
  map: MapState,
  kind: StructureKind,
  index: number,
  blueprints: Readonly<Record<BlueprintKey, Blueprint>>,
  buildConfig: BuildConfig,
): boolean {
  const spec = buildConfig.structures[kind];
  if (spec.fieldSite === true) {
    if (map.terrain[index] !== 'soil') return true;
    return (['floor', 'roof'] as const).some(
      (layer) => (map.structures[layer][index] ?? null) !== null || blueprints[blueprintKey(layer, index)] !== undefined,
    );
  }
  if (spec.layer !== 'floor' && spec.layer !== 'roof') return false;
  const here = map.structures.building[index] ?? null;
  return here !== null && buildConfig.structures[here].fieldSite === true;
}

/** MAP-21 blueprint placement. */
export function placeBlueprints(
  map: MapState,
  kind: StructureKind,
  tiles: readonly TilePos[],
  mapConfig: MapConfig,
  buildConfig: BuildConfig,
  outward?: OutwardChoice,
): PlaceBlueprintsResult {
  const roofMask = kind === 'roof' ? computeRoofSupportMask(map, mapConfig, buildConfig) : null;
  const layer: StructureLayer = buildConfig.structures[kind].layer;
  const layerArray = map.structures[layer];
  const blueprints: Record<BlueprintKey, Blueprint> = { ...map.blueprints };
  const placed: BlueprintKey[] = [];
  const rejected: TileRejection<PlacementRejectReason>[] = [];
  const upgradeTier = buildConfig.structures[kind].upgradeOf !== undefined;
  const isFortification = buildConfig.structures[kind].fortification !== undefined;
  const fieldSite = buildConfig.structures[kind].fieldSite === true;
  const acceptedTiles: number[] = [];

  for (const tile of tiles) {
    const index = tileIndex(map, tile);
    if (index === null) {
      rejected.push({ tile, reason: 'outOfBounds' });
      continue;
    }
    if (upgradeTier) {
      rejected.push({ tile, reason: 'notUpgradable' });
      continue;
    }
    // MAP-82 ①: a clearForBuild object (tree / berry bush) passes on — it gets an auto clear designation below.
    // Overhaul R3 MAP-111: a field has no blueprint, so any object rejects it (no automatic clearing).
    if (blocksBlueprint(map, index, mapConfig) || (fieldSite && (map.objects[index] ?? null) !== null)) {
      rejected.push({ tile, reason: 'naturalObject' });
      continue;
    }
    if (isFieldSiteInvalid(map, kind, index, blueprints, buildConfig)) {
      rejected.push({ tile, reason: 'fieldSiteInvalid' });
      continue;
    }
    if ((layerArray[index] ?? null) !== null) {
      rejected.push({ tile, reason: 'layerOccupied' });
      continue;
    }
    if (layer === 'building' && (map.buildingIdByTile[index] ?? -1) >= 0) {
      rejected.push({ tile, reason: 'layerOccupied' });
      continue;
    }
    const key = blueprintKey(layer, index);
    if (blueprints[key] !== undefined) {
      rejected.push({ tile, reason: 'blueprintExists' });
      continue;
    }
    if (layer === 'building' && isTileCoveredByBuildingBlueprint(map, index, buildConfig)) {
      rejected.push({ tile, reason: 'blueprintExists' });
      continue;
    }
    if (roofMask !== null && !isRoofSupported(roofMask, index)) {
      rejected.push({ tile, reason: 'roofUnsupported' });
      continue;
    }
    if (!fieldSite) blueprints[key] = { kind, tile: index, rotation: 0, delivered: {}, workDone: 0 };
    placed.push(key);
    acceptedTiles.push(index);
  }

  if (placed.length === 0) return { map, placed, rejected };
  if (fieldSite) {
    // Overhaul R3 MAP-111: fields are written at once (cost {} · work 0), Undo-able through lastPlacement.
    const building = [...map.structures.building];
    for (const index of acceptedTiles) building[index] = kind;
    return {
      map: {
        ...map,
        structures: { ...map.structures, building },
        dirtyFlags: mergeDirtyFlags(map.dirtyFlags, STRUCTURE_LAYER_DIRTY.building),
        lastPlacement: placed,
      },
      placed,
      rejected,
    };
  }
  // MAP-82 ② / ③: one auto clear designation per accepted plant tile (input order).
  const designations = issueAutoClearDesignations(map, acceptedTiles, mapConfig);
  if (isFortification) {
    const masks = computeOutwardMasks(map, kind, acceptedTiles, outward ?? 'auto', buildConfig);
    for (const index of acceptedTiles) {
      const key = blueprintKey(layer, index);
      const bp = blueprints[key];
      if (bp !== undefined) blueprints[key] = { ...bp, facing: masks[index] ?? 0 };
    }
  }
  return { map: { ...map, blueprints, designations, lastPlacement: placed }, placed, rejected };
}

/** MAP-22. A building-kind blueprint (not a wall / door blueprint) whose footprint covers the tile. */
function findBuildingBlueprintCovering(
  map: MapState,
  blueprints: Readonly<Record<BlueprintKey, Blueprint>>,
  tile: number,
  buildConfig: BuildConfig,
): Blueprint | undefined {
  for (const blueprint of Object.values(blueprints)) {
    if (!isBuildingKind(blueprint.kind)) continue;
    if (getBlueprintFootprint(map, blueprint, buildConfig).includes(tile)) return blueprint;
  }
  return undefined;
}

/**
 * MAP-22 cancel every layer's blueprint on the listed tiles. A building blueprint is cancelled from any of its
 * footprint tiles (in the `building` layer slot of the first tile that covers it).
 */
export function cancelBlueprints(
  map: MapState,
  tiles: readonly TilePos[],
  buildConfig: BuildConfig,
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
        continue;
      }
      if (layer === 'building') {
        const covering = findBuildingBlueprintCovering(map, blueprints, index, buildConfig);
        if (covering !== undefined) {
          cancelled.push(covering);
          delete blueprints[blueprintKey('building', covering.tile)];
        }
      }
    }
  }

  if (cancelled.length === 0) return { map, cancelled, withdrawn: [] };
  const { designations, withdrawn } = withdrawAutoClear({ ...map, blueprints }, cancelled, buildConfig);
  return { map: { ...map, blueprints, designations }, cancelled, withdrawn };
}

/** MAP-23 undo the last placement (MAP-82 ⑤ withdraws its auto clear designations like a cancel). */
export function undoLastPlacement(map: MapState, buildConfig: BuildConfig): CancelBlueprintsResult {
  const blueprints: Record<BlueprintKey, Blueprint> = { ...map.blueprints };
  const cancelled: Blueprint[] = [];
  let building: (StructureKind | null)[] | null = null;

  for (const key of map.lastPlacement) {
    const blueprint = blueprints[key];
    if (blueprint !== undefined) {
      cancelled.push(blueprint);
      delete blueprints[key];
      continue;
    }
    // Overhaul R3 MAP-111: an instantly placed field is removed by Undo (no refund — it cost nothing).
    const index = Number(key.slice(key.indexOf(':') + 1));
    const here = map.structures.building[index] ?? null;
    if (key === blueprintKey('building', index) && here !== null && buildConfig.structures[here].fieldSite === true) {
      building ??= [...map.structures.building];
      building[index] = null;
    }
  }

  const base: MapState =
    building === null
      ? map
      : {
          ...map,
          structures: { ...map.structures, building },
          dirtyFlags: mergeDirtyFlags(map.dirtyFlags, STRUCTURE_LAYER_DIRTY.building),
        };
  if (cancelled.length === 0) {
    if (map.lastPlacement.length === 0) return { map, cancelled, withdrawn: [] };
    return { map: { ...base, lastPlacement: [] }, cancelled, withdrawn: [] };
  }
  const { designations, withdrawn } = withdrawAutoClear({ ...base, blueprints }, cancelled, buildConfig);
  return { map: { ...base, blueprints, designations, lastPlacement: [] }, cancelled, withdrawn };
}

/**
 * MAP-82 ⑥. true while a footprint tile (MAP-54) of the blueprint still holds a `clearForBuild` object — the world
 * makes no `build` candidate for it (WLD-158 ①). Other objects (e.g. debris, MAP-57) never hold construction.
 */
export function isBlueprintAwaitingClear(
  map: MapState,
  blueprint: Blueprint,
  mapConfig: MapConfig,
  buildConfig: BuildConfig,
): boolean {
  return getBlueprintFootprint(map, blueprint, buildConfig).some((tile) => isClearForBuildTile(map, tile, mapConfig));
}

/** MAP-25. Missing construction cost (cost - delivered, only entries > 0). */
export function getMissingCost(
  blueprint: Blueprint,
  buildConfig: BuildConfig,
): ResourceAmounts {
  if (blueprint.relocateFromBuildingId !== undefined) return {};
  const cost =
    blueprint.upgradeBuildingId !== undefined
      ? (buildConfig.lockerTiers.tiers[blueprint.upgradeTier ?? 0]?.cost ?? {})
      : isBuildingKind(blueprint.kind)
        ? buildConfig.buildings[blueprint.kind].cost
        : buildConfig.structures[blueprint.kind].cost;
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
  if (blueprint.relocateFromBuildingId !== undefined) {
    const base = isBuildingKind(blueprint.kind)
      ? buildConfig.buildings[blueprint.kind].workTicks
      : buildConfig.structures[blueprint.kind].workTicks;
    return base * buildConfig.relocation.workRatio;
  }
  if (blueprint.upgradeBuildingId !== undefined) {
    return buildConfig.lockerTiers.tiers[blueprint.upgradeTier ?? 0]?.workTicks ?? 0;
  }
  return isBuildingKind(blueprint.kind)
    ? buildConfig.buildings[blueprint.kind].workTicks
    : buildConfig.structures[blueprint.kind].workTicks;
}

/** WLD-41 minimum construction skill level of a blueprint. */
export function getBlueprintSkillHurdle(blueprint: Blueprint, buildConfig: BuildConfig): number {
  return isBuildingKind(blueprint.kind)
    ? buildConfig.buildings[blueprint.kind].skillHurdle
    : buildConfig.structures[blueprint.kind].skillHurdle;
}

/** MAP-27 complete a blueprint into a built structure / building. */
export function completeBlueprint(
  map: MapState,
  key: BlueprintKey,
  buildConfig: BuildConfig,
): MapState {
  const blueprint = map.blueprints[key];
  if (blueprint === undefined) return map;

  if (blueprint.relocateFromBuildingId !== undefined || blueprint.upgradeBuildingId !== undefined) {
    return completeHubBlueprint(map, key, buildConfig).map;
  }

  const blueprints: Record<BlueprintKey, Blueprint> = { ...map.blueprints };
  delete blueprints[key];

  if (isBuildingKind(blueprint.kind)) {
    const spec = buildConfig.buildings[blueprint.kind];
    const id = map.nextBuildingSeq;
    const instance: BuildingInstance = {
      id,
      kind: blueprint.kind,
      anchorTile: blueprint.tile,
      rotation: blueprint.rotation,
      // 개편 R7 MAP-128: a latchActivation building completes switched off (the world latch switches it on — WLD-242).
      enabled: spec.latchActivation !== true,
      state: spec.initialState !== undefined ? { ...spec.initialState } : {},
    };
    const buildingIdByTile = new Int32Array(map.buildingIdByTile);
    const footprint =
      getBuildingFootprint(map, blueprint.kind, toTilePos(map.width, blueprint.tile), blueprint.rotation, buildConfig) ??
      [];
    for (const tile of footprint) buildingIdByTile[tile] = id;

    return {
      ...map,
      buildingsById: { ...map.buildingsById, [id]: instance },
      nextBuildingSeq: id + 1,
      buildingIdByTile,
      blueprints,
      dirtyFlags: mergeDirtyFlags(map.dirtyFlags, getBuildingDirtyFlags(spec)),
    };
  }

  const spec = buildConfig.structures[blueprint.kind];
  const layer = spec.layer;
  const layerArray = [...map.structures[layer]];

  // MAP-78 upgrade completion: swap the kind only (facing kept, damage carried over).
  if (spec.upgradeOf !== undefined) {
    const lower = layerArray[blueprint.tile] ?? null;
    if (lower !== spec.upgradeOf) return { ...map, blueprints };
    layerArray[blueprint.tile] = blueprint.kind;
    const hpKey = String(blueprint.tile);
    const hp = map.structureHp[hpKey];
    const structureHp =
      hp === undefined
        ? map.structureHp
        : {
            ...map.structureHp,
            [hpKey]: hp + ((spec.maxHp ?? 0) - (buildConfig.structures[lower].maxHp ?? 0)),
          };
    return {
      ...map,
      structures: { ...map.structures, [layer]: layerArray },
      structureHp,
      blueprints,
      dirtyFlags: mergeDirtyFlags(map.dirtyFlags, STRUCTURE_LAYER_DIRTY[layer]),
    };
  }

  layerArray[blueprint.tile] = blueprint.kind;
  const facingByTile =
    spec.fortification !== undefined && blueprint.facing !== undefined
      ? { ...map.facingByTile, [String(blueprint.tile)]: blueprint.facing }
      : map.facingByTile;

  return {
    ...map,
    structures: { ...map.structures, [layer]: layerArray },
    facingByTile,
    blueprints,
    dirtyFlags: mergeDirtyFlags(map.dirtyFlags, STRUCTURE_LAYER_DIRTY[layer]),
  };
}

/** MAP-24 target of a demolition: the building anchor when a completed building covers the tile. */
function demolishTarget(map: MapState, index: number): number | null {
  const building = getBuildingAt(map, index);
  if (building !== null) return building.anchorTile;
  return STRUCTURE_LAYERS.some((layer) => (map.structures[layer][index] ?? null) !== null) ? index : null;
}

/** MAP-24 designate natural objects / structures. */
export function designate(
  map: MapState,
  kind: DesignationKind,
  tiles: readonly TilePos[],
  mapConfig: MapConfig,
  buildConfig?: BuildConfig,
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
    if (kind === 'demolish' && buildConfig !== undefined) {
      const covered = getBuildingAt(map, index);
      if (covered !== null && buildConfig.buildings[covered.kind].relocatableOnly === true) {
        rejected.push({ tile, reason: 'relocateOnly' });
        continue;
      }
    }

    let target: number | null;
    if (kind === 'demolish') {
      // PR-S S2 MAP-24: an upgrade blueprint (a building-layer blueprint over a completed building-layer structure —
      // the only kind that can share that tile, MAP-78) excludes demolition. A wall blueprint over a bare floor does not.
      const upgradePending =
        map.blueprints[blueprintKey('building', index)] !== undefined && (map.structures.building[index] ?? null) !== null;
      target = upgradePending ? null : demolishTarget(map, index);
    } else {
      const object = map.objects[index] ?? null;
      target =
        object !== null && mapConfig.objects[object].harvest?.designation === kind ? index : null;
    }
    if (target === null) {
      rejected.push({ tile, reason: 'invalidTarget' });
      continue;
    }
    const key = String(target);
    if (designations[key] !== undefined) {
      rejected.push({ tile, reason: 'alreadyDesignated' });
      continue;
    }
    designations[key] = { kind, tile: target, workDone: 0 };
    added.push(target);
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
    const building = getBuildingAt(map, index);
    if (building !== null) {
      return buildConfig.buildings[building.kind].workTicks * buildConfig.demolish.workRatio;
    }
    let total = 0;
    for (const layer of STRUCTURE_LAYERS) {
      const structure = map.structures[layer][index] ?? null;
      if (structure !== null) total += getStructureTotalWork(structure, buildConfig);
    }
    return total * buildConfig.demolish.workRatio;
  }

  const object = map.objects[index] ?? null;
  if (object === null) return 0;
  const harvest = mapConfig.objects[object].harvest;
  return harvest !== null ? harvest.workTicks : 0;
}

function withoutHp(
  structureHp: Readonly<Record<DesignationKey, number>>,
  key: DesignationKey,
): Readonly<Record<DesignationKey, number>> {
  if (structureHp[key] === undefined) return structureHp;
  const copy: Record<DesignationKey, number> = { ...structureHp };
  delete copy[key];
  return copy;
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

  // MAP-26 (W2-2, FOOD-20): forage only clears the designation — the bush stays, no yields, no flag changes.
  // MAP-82 ④: an autoClear forage removes the bush like any other harvest (falls through below).
  if (designation.kind === 'forage' && designation.autoClear !== true) {
    return { map: { ...map, designations }, yields: {} };
  }

  if (designation.kind === 'demolish') {
    const building = getBuildingAt(map, index);
    if (building !== null) {
      const spec = buildConfig.buildings[building.kind];
      // MAP-122 / MAP-126: a relocatableOnly hub is never destroyed by a demolish designation (only [이설] moves it).
      if (spec.relocatableOnly === true) {
        return { map: { ...map, designations }, yields: {} };
      }
      const yields: Partial<Record<ResourceId, number>> = {};
      for (const resource of RESOURCE_IDS) {
        const amount = Math.floor((spec.cost[resource] ?? 0) * buildConfig.demolish.refundRatio);
        if (amount > 0) yields[resource] = amount;
      }

      const buildingsById = { ...map.buildingsById };
      delete buildingsById[building.id];
      const buildingIdByTile = new Int32Array(map.buildingIdByTile);
      const footprint =
        getBuildingFootprint(map, building.kind, toTilePos(map.width, building.anchorTile), building.rotation, buildConfig) ??
        [];
      for (const tile of footprint) buildingIdByTile[tile] = -1;

      return {
        map: {
          ...map,
          buildingsById,
          buildingIdByTile,
          designations,
          structureHp: withoutHp(map.structureHp, key),
          dirtyFlags: mergeDirtyFlags(map.dirtyFlags, getBuildingDirtyFlags(spec)),
        },
        yields,
      };
    }

    const sums: Partial<Record<ResourceId, number>> = {};
    let structures = map.structures;
    let dirtyFlags = map.dirtyFlags;

    for (const layer of STRUCTURE_LAYERS) {
      const structure = structures[layer][index] ?? null;
      if (structure === null) continue;
      const cost = getStructureTotalCost(structure, buildConfig);
      for (const resource of RESOURCE_IDS) {
        sums[resource] = (sums[resource] ?? 0) + (cost[resource] ?? 0);
      }
      const layerArray = [...structures[layer]];
      layerArray[index] = null;
      structures = { ...structures, [layer]: layerArray };
      dirtyFlags = mergeDirtyFlags(dirtyFlags, STRUCTURE_LAYER_DIRTY[layer]);
    }

    const yields: Partial<Record<ResourceId, number>> = {};
    for (const resource of RESOURCE_IDS) {
      const amount = Math.floor((sums[resource] ?? 0) * buildConfig.demolish.refundRatio);
      if (amount > 0) yields[resource] = amount;
    }

    let facingByTile = map.facingByTile;
    if (facingByTile[key] !== undefined) {
      const copy: Record<DesignationKey, number> = { ...facingByTile };
      delete copy[key];
      facingByTile = copy;
    }

    return {
      map: { ...map, structures, designations, structureHp: withoutHp(map.structureHp, key), facingByTile, dirtyFlags },
      yields,
    };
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

  let ruinTextile = map.ruinTextile;
  const textile = map.ruinTextile[key];
  if (textile !== undefined) {
    yields.textile = (yields.textile ?? 0) + textile;
    const ruinTextileCopy: Record<string, number> = { ...map.ruinTextile };
    delete ruinTextileCopy[key];
    ruinTextile = ruinTextileCopy;
  }

  let ruinClusterByTile = map.ruinClusterByTile;
  if (map.ruinClusterByTile[key] !== undefined) {
    const ruinClusterCopy: Record<string, number> = { ...map.ruinClusterByTile };
    delete ruinClusterCopy[key];
    ruinClusterByTile = ruinClusterCopy;
  }

  return {
    map: {
      ...map,
      objects,
      ruinParts,
      ruinTextile,
      ruinClusterByTile,
      designations,
      dirtyFlags: mergeDirtyFlags(map.dirtyFlags, { nav: true, room: true, power: true, hvac: true, safeZone: true }),
    },
    yields,
  };
}
