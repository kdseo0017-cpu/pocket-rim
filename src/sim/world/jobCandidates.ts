import { preemptBench } from './autonomy';
import type { WorkPriority } from './types';
import {
  getAccessTiles,
  getBlueprintFootprint,
  getBlueprintSkillHurdle,
  getBuildingFootprint,
  getMissingCost,
  getTargetFootprint,
  isBlueprintAwaitingClear,
  isBuildingKind,
  RESOURCE_IDS,
  STRUCTURE_LAYERS,
  toTilePos,
} from '../map';
import type { BlueprintKey, BuildingId, GrowingCropId, ResourceId, TileIndex } from '../map/types';
import type { RecipeId } from '../food/types';
import { ITEM_KIND_IDS } from '../items/types';
import type { ItemKindId } from '../items/types';
import { findPathToAny } from '../pathfinding';
import { getPowerRole, readPowerSlots } from '../power';
import {
  getEvacuationZone,
  isBlueprintRepairLocked,
  isBlueprintDebrisFrozen,
  isBuildingRepairLocked,
  isDebrisFrozen,
  isDrafted,
  isStructureRepairLocked,
} from './combatGating';
import { collectFarmCandidates } from './farmFood';
import { isLockerCraftPaused, readLockerCraftSlots } from './lockerWorld';

import { manhattan, tileOf } from './jobPrimitives';
import { getStructureFeature } from './structureFeature';
import { getStorageRank } from './shelfIndex';
import {
  findLogisticsDestination,
  findSupplySource,
  getSupplyClaims,
  itemsByTile,
  logisticsCooldownReady,
  repairSupplyAvailable,
  storageRackStacks,
} from './supply';
import type {
  ColonistId,
  CookIngredient,
  GroundItem,
  HaulDestination,
  ItemId,
  Job,
  SimConfig,
  Skills,
  SupplyClaims,
  SupplySource,
  TargetKey,
  WorkPriorities,
  WorkTypeId,
  WorldState,
} from './types';

// ---------------------------------------------------------------------------
// Job selection (WLD-41~43)
// ---------------------------------------------------------------------------

type CandidateKind =
  | 'harvest'
  | 'deliver'
  | 'build'
  | 'repairStructure'
  | 'haul'
  | 'unload'
  | 'refuel'
  | 'repair'
  | 'sow'
  | 'harvestCrop'
  | 'cook'
  | 'research'
  | 'lockerCraft';

/** WLD-42 candidate kind order (PR-R WLD-151: repairStructure right after build). */
const CANDIDATE_KIND_ORDER: Readonly<Record<CandidateKind, number>> = {
  harvest: 0,
  deliver: 1,
  build: 2,
  repairStructure: 3,
  haul: 4,
  unload: 5,
  refuel: 6,
  repair: 7,
  sow: 8,
  harvestCrop: 9,
  cook: 10,
  research: 11,
  lockerCraft: 12,
};

interface JobCandidate {
  readonly kind: CandidateKind;
  readonly workType: WorkTypeId;
  readonly priority: number;
  readonly target: TileIndex;
  readonly reservationKey: TargetKey;
  readonly blueprintKey: BlueprintKey | null;
  readonly resource: ResourceId | null;
  readonly amount: number;
  readonly itemId: ItemId | null;
  readonly buildingId: BuildingId | null;
  readonly layerIndex: number;
  readonly itemSeq: number;
  readonly distance: number;
  /** WLD-100 supply source for deliver / refuel. */
  readonly source?: SupplySource;
  readonly sourceTile?: TileIndex;
  /** A second reservation the job holds (the tend / rescue bed, MED). */
  readonly slotKey?: TargetKey | null;
  /** FOOD-51 sow crop. */
  readonly crop?: GrowingCropId;
  /** WLD-191 haul / unload destination (the `slot:<tile>` of a shelf is `slotKey` / the unload reservation). */
  readonly destination?: HaulDestination;
  /** WLD-191 unload item kind. */
  readonly supplyKind?: ItemKindId;
  /** WLD-191 a srcRank >= 1 move of this kind (records the G5 cooldown on assignment). */
  readonly cooldownKind?: ItemKindId;
  /** FOOD-56 cook recipe / resolved ingredients. */
  readonly recipe?: RecipeId;
  readonly ingredients?: readonly CookIngredient[];
  /** WLD-137 doctor task: patient, rescue bed and the path already found. */
  readonly patientId?: ColonistId;
  readonly path?: readonly TileIndex[];
  /** 개편 R5 WLD-206 combat locker craft slot (buildingId = locker id). */
  readonly slot?: 0 | 1;
}

/**
 * WLD-138 / OQ-317 combat gates on candidates: repair-locked build / repair targets and raid-time debris are skipped.
 */
function isCandidateCombatBlocked(world: WorldState, candidate: JobCandidate, config: SimConfig): boolean {
  switch (candidate.kind) {
    case 'harvest':
      return isDebrisFrozen(world, candidate.target);
    case 'build':
      return (
        candidate.blueprintKey !== null &&
        (isBlueprintRepairLocked(world, candidate.blueprintKey, config) ||
          isBlueprintDebrisFrozen(world, candidate.blueprintKey, config))
      );
    case 'deliver':
      return candidate.blueprintKey !== null && isBlueprintDebrisFrozen(world, candidate.blueprintKey, config);
    case 'repair':
      return candidate.buildingId !== null && isBuildingRepairLocked(world, candidate.buildingId, config);
    case 'repairStructure':
      return isStructureRepairLocked(world, String(candidate.target), config);
    default:
      return false;
  }
}

/**
 * WLD-137 / ORD-48 tiles a candidate sends the colonist to: the target, the supply source and the haul destination
 * (storage = the hatch). An evacuating colonist only takes candidates whose tiles all lie in the safe zone.
 */
function candidateTiles(world: WorldState, candidate: JobCandidate): TileIndex[] {
  const tiles: TileIndex[] = [candidate.target];
  if (candidate.source !== undefined) {
    tiles.push(candidate.source.kind === 'storage' ? world.map.hatchIndex : (candidate.sourceTile ?? candidate.target));
  }
  if (candidate.kind === 'unload') tiles.push(world.map.hatchIndex);
  if (candidate.destination !== undefined) {
    tiles.push(candidate.destination.kind === 'shelf' ? candidate.destination.tile : world.map.hatchIndex);
  }
  return tiles;
}

function sortCandidates(candidates: JobCandidate[], workTypeOrder: readonly WorkTypeId[]): JobCandidate[] {
  return candidates.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    const workDelta = workTypeOrder.indexOf(a.workType) - workTypeOrder.indexOf(b.workType);
    if (workDelta !== 0) return workDelta;
    if (a.distance !== b.distance) return a.distance - b.distance;
    if (a.target !== b.target) return a.target - b.target;
    const kindDelta = CANDIDATE_KIND_ORDER[a.kind] - CANDIDATE_KIND_ORDER[b.kind];
    if (kindDelta !== 0) return kindDelta;
    if (a.layerIndex !== b.layerIndex) return a.layerIndex - b.layerIndex;
    return a.itemSeq - b.itemSeq;
  });
}

function harvestCandidates(
  world: WorldState,
  region: number,
  priorities: WorkPriorities,
  distanceTo: (tile: TileIndex) => number,
  config: SimConfig,
  out: JobCandidate[],
): void {
  for (const key of Object.keys(world.map.designations)) {
    const designation = world.map.designations[key];
    if (designation === undefined) continue;
    const workType = config.work.designationWork[designation.kind].workType;
    const priority = priorities[workType];
    if (priority === 0) continue;
    const reservationKey = 'designation:' + designation.tile;
    if (world.reservations[reservationKey] !== undefined) continue;
    const goals = getAccessTiles(
      world.map,
      getTargetFootprint(world.map, designation.tile, config.build),
      config.map,
      config.build,
    );
    if (!goals.some((goal) => world.nav.regionByTile[goal] === region)) continue;
    out.push({
      kind: 'harvest',
      workType,
      priority,
      target: designation.tile,
      reservationKey,
      blueprintKey: null,
      resource: null,
      amount: 0,
      itemId: null,
      buildingId: null,
      layerIndex: 0,
      itemSeq: 0,
      distance: distanceTo(designation.tile),
    });
  }
}

function blueprintCandidates(
  world: WorldState,
  colonistId: ColonistId,
  region: number,
  priorities: WorkPriorities,
  claims: SupplyClaims,
  distanceTo: (tile: TileIndex) => number,
  config: SimConfig,
  out: JobCandidate[],
): void {
  const workType = config.work.construction.workType;
  const priority = priorities[workType];
  if (priority === 0) return;
  const skills: Skills | undefined = world.skillsById[colonistId];

  for (const key of Object.keys(world.map.blueprints)) {
    const blueprint = world.map.blueprints[key];
    if (blueprint === undefined) continue;
    const reservationKey = 'blueprint:' + key;
    if (world.reservations[reservationKey] !== undefined) continue;
    const goals = getAccessTiles(
      world.map,
      getBlueprintFootprint(world.map, blueprint, config.build),
      config.map,
      config.build,
    );
    if (!goals.some((goal) => world.nav.regionByTile[goal] === region)) continue;

    const missing = getMissingCost(blueprint, config.build);
    let resource: ResourceId | null = null;
    let amount = 0;
    let source: SupplySource | undefined;
    let sourceTile: TileIndex | undefined;
    const colonistTile = tileOf(world, colonistId);
    const accept = (_source: SupplySource, tile: TileIndex): boolean =>
      world.nav.regionByTile[tile] === region;
    for (const candidate of RESOURCE_IDS) {
      const candidateMissing = missing[candidate] ?? 0;
      if (candidateMissing <= 0) continue;
      const choice = findSupplySource(world, candidate, colonistTile, claims, accept);
      if (choice === null) continue;
      resource = candidate;
      amount = Math.min(candidateMissing, config.work.carryCapacity, choice.available);
      source = choice.source;
      sourceTile = choice.tile;
      break;
    }
    const fullyDelivered = RESOURCE_IDS.every((candidate) => (missing[candidate] ?? 0) <= 0);

    const layerIndex = STRUCTURE_LAYERS.indexOf(
      isBuildingKind(blueprint.kind) ? 'building' : config.build.structures[blueprint.kind].layer,
    );
    if (resource !== null) {
      out.push({
        kind: 'deliver',
        workType,
        priority,
        target: blueprint.tile,
        reservationKey,
        blueprintKey: key,
        resource,
        amount,
        itemId: null,
        buildingId: null,
        layerIndex,
        itemSeq: 0,
        distance: distanceTo(blueprint.tile),
        source,
        sourceTile,
      });
    } else if (fullyDelivered) {
      // WLD-158 ① (MAP-82 ⑥): no construction while a tree / bush is still on the footprint (delivery goes on).
      if (isBlueprintAwaitingClear(world.map, blueprint, config.map, config.build)) continue;
      const level = skills?.[config.work.construction.skill] ?? 0;
      if (level < getBlueprintSkillHurdle(blueprint, config.build)) continue;
      out.push({
        kind: 'build',
        workType,
        priority,
        target: blueprint.tile,
        reservationKey,
        blueprintKey: key,
        resource: null,
        amount: 0,
        itemId: null,
        buildingId: null,
        layerIndex,
        itemSeq: 0,
        distance: distanceTo(blueprint.tile),
      });
    }
  }
}

/**
 * WLD-191 물류안 A haul candidates: every unreserved, unclaimed ground stack in the region (racks included) moves to the
 * best place with destRank > srcRank (findLogisticsDestination). A srcRank >= 1 move waits for the G5 cooldown.
 */
function haulCandidates(
  world: WorldState,
  region: number,
  priorities: WorkPriorities,
  claims: SupplyClaims,
  distanceTo: (tile: TileIndex) => number,
  config: SimConfig,
  out: JobCandidate[],
): void {
  const workType = config.work.hauling.workType;
  const priority = priorities[workType];
  if (priority === 0) return;

  const byTile = itemsByTile(world);
  const items = Object.values(world.items)
    .filter((item): item is GroundItem => item !== undefined)
    .sort((a, b) => a.seq - b.seq);
  for (const item of items) {
    const reservationKey = 'item:' + item.id;
    if (world.reservations[reservationKey] !== undefined) continue;
    // WLD-103: a stack already claimed by a supply job (deliver / refuel / eat / cook / repair) is not a haul candidate.
    if ((claims.items[item.id] ?? 0) > 0) continue;
    if (world.nav.regionByTile[item.tile] !== region) continue;

    const srcRank = getStorageRank(world.map, { kind: 'tile', tile: item.tile }, item.itemKind, config);
    if (srcRank >= 1 && !logisticsCooldownReady(world, item.itemKind, config)) continue;
    const choice = findLogisticsDestination(world, item.itemKind, srcRank, region, byTile, config);
    if (choice === null) continue;

    out.push({
      kind: 'haul',
      workType,
      priority,
      target: item.tile,
      reservationKey,
      blueprintKey: null,
      resource: null,
      amount: Math.min(item.amount, config.work.carryCapacity, choice.room),
      itemId: item.id,
      buildingId: null,
      layerIndex: 0,
      itemSeq: item.seq,
      distance: distanceTo(item.tile),
      destination: choice.destination,
      slotKey: choice.destination.kind === 'shelf' ? 'slot:' + choice.destination.tile : null,
      cooldownKind: srcRank >= 1 ? item.itemKind : undefined,
    });
  }
}

/**
 * WLD-191 unload: the first hatch kind (ITEM_KIND_IDS order) with free stock, a cooldown-ready G5 slot and a shelf of a
 * higher rank than the hatch (perishable -> freezer, non-perishable -> storage rack). One candidate at most.
 */
function unloadCandidates(
  world: WorldState,
  region: number,
  priorities: WorkPriorities,
  claims: SupplyClaims,
  distanceTo: (tile: TileIndex) => number,
  config: SimConfig,
  out: JobCandidate[],
): void {
  const workType = config.work.hauling.workType;
  const priority = priorities[workType];
  if (priority === 0 || world.nav.regionByTile[world.map.hatchIndex] !== region) return;
  if (world.shelfIndex.freezerTiles.length === 0 && world.shelfIndex.storageTiles.length === 0) return;

  const byTile = itemsByTile(world);
  for (const kind of ITEM_KIND_IDS) {
    const available = (world.storage[kind] ?? 0) - (claims.storage[kind] ?? 0);
    if (available < 1) continue;
    if (!logisticsCooldownReady(world, kind, config)) continue;
    const srcRank = getStorageRank(world.map, { kind: 'storage' }, kind, config);
    const choice = findLogisticsDestination(world, kind, srcRank, region, byTile, config);
    if (choice === null || choice.destination.kind !== 'shelf') continue;

    out.push({
      kind: 'unload',
      workType,
      priority,
      target: world.map.hatchIndex,
      reservationKey: 'slot:' + choice.destination.tile,
      blueprintKey: null,
      resource: null,
      amount: Math.min(available, config.work.carryCapacity, choice.room),
      itemId: null,
      buildingId: null,
      layerIndex: 0,
      itemSeq: 0,
      distance: distanceTo(world.map.hatchIndex),
      destination: choice.destination,
      supplyKind: kind,
      cooldownKind: kind,
    });
    return;
  }
}

function refuelCandidates(
  world: WorldState,
  colonistId: ColonistId,
  region: number,
  priorities: WorkPriorities,
  claims: SupplyClaims,
  distanceTo: (tile: TileIndex) => number,
  config: SimConfig,
  out: JobCandidate[],
): void {
  const workType = config.work.hauling.workType;
  const priority = priorities[workType];
  if (priority === 0) return;

  const colonistTile = tileOf(world, colonistId);
  const accept = (_source: SupplySource, tile: TileIndex): boolean =>
    world.nav.regionByTile[tile] === region;

  const buildings = Object.values(world.map.buildingsById).sort((a, b) => a.id - b.id);
  for (const building of buildings) {
    if (getPowerRole(building.kind, config.power, config.build) !== 'fuelGenerator') continue;
    const spec = config.power.fuelGenerators[building.kind];
    if (spec === undefined) continue;
    const slots = readPowerSlots(building, config.power);
    if (!slots.autoRefuel) continue;
    if (!(slots.fuel < spec.fuelCapacity * spec.refuelBelowRatio)) continue;

    const reservationKey = 'refuel:' + building.id;
    if (world.reservations[reservationKey] !== undefined) continue;

    const footprint = getBuildingFootprint(
      world.map,
      building.kind,
      toTilePos(world.map.width, building.anchorTile),
      building.rotation,
      config.build,
    );
    if (footprint === null) continue;
    const goals = getAccessTiles(world.map, footprint, config.map, config.build);
    if (!goals.some((goal) => world.nav.regionByTile[goal] === region)) continue;

    const choice = findSupplySource(world, spec.fuelItem, colonistTile, claims, accept);
    if (choice === null) continue;
    const amount = Math.min(
      Math.floor(spec.fuelCapacity - slots.fuel),
      config.work.carryCapacity,
      choice.available,
    );
    if (amount < 1) continue;

    out.push({
      kind: 'refuel',
      workType,
      priority,
      target: building.anchorTile,
      reservationKey,
      blueprintKey: null,
      resource: null,
      amount,
      itemId: null,
      buildingId: building.id,
      layerIndex: 0,
      itemSeq: 0,
      distance: distanceTo(building.anchorTile),
      source: choice.source,
      sourceTile: choice.tile,
    });
  }
}

function repairCandidates(
  world: WorldState,
  region: number,
  priorities: WorkPriorities,
  claims: SupplyClaims,
  distanceTo: (tile: TileIndex) => number,
  config: SimConfig,
  out: JobCandidate[],
): void {
  const workType = config.work.construction.workType;
  const priority = priorities[workType];
  if (priority === 0) return;

  const buildings = Object.values(world.map.buildingsById).sort((a, b) => a.id - b.id);
  for (const building of buildings) {
    const slots = readPowerSlots(building, config.power);
    if (!slots.broken || !slots.repairRequested) continue;

    const reservationKey = 'repair:' + building.id;
    if (world.reservations[reservationKey] !== undefined) continue;

    const footprint = getBuildingFootprint(
      world.map,
      building.kind,
      toTilePos(world.map.width, building.anchorTile),
      building.rotation,
      config.build,
    );
    if (footprint === null) continue;
    const goals = getAccessTiles(world.map, footprint, config.map, config.build);
    if (!goals.some((goal) => world.nav.regionByTile[goal] === region)) continue;

    // WLD-192: the hatch + storage racks pay the repair cost.
    const cost = config.power.repair.cost;
    const affordable = RESOURCE_IDS.every(
      (resource) => repairSupplyAvailable(world, resource, claims) >= (cost[resource] ?? 0),
    );
    if (!affordable) continue;

    out.push({
      kind: 'repair',
      workType,
      priority,
      target: building.anchorTile,
      reservationKey,
      blueprintKey: null,
      resource: null,
      amount: 0,
      itemId: null,
      buildingId: building.id,
      layerIndex: 0,
      itemSeq: 0,
      distance: distanceTo(building.anchorTile),
    });
  }
}

/**
 * PR-R WLD-151 one structure repair candidate per damaged feature (structureHp entry, key ascending), created
 * automatically (no designation): construction work, target = the feature's key tile, reachable from the colonist's
 * region through an access tile (MAP-54 — 4-adjacent passable tiles; a building's footprint rim). No candidate while a
 * raid is active (OQ-336 C); the CMB-44 lock is the WLD-138 gate (isCandidateCombatBlocked).
 */
function structureRepairCandidates(
  world: WorldState,
  region: number,
  priorities: WorkPriorities,
  distanceTo: (tile: TileIndex) => number,
  config: SimConfig,
  out: JobCandidate[],
): void {
  if (world.combat.raid !== null) return;
  const workType = config.work.construction.workType;
  const priority = priorities[workType];
  if (priority === 0) return;

  const keys = Object.keys(world.map.structureHp).sort((a, b) => Number(a) - Number(b));
  for (const key of keys) {
    const reservationKey = 'structureRepair:' + key;
    if (world.reservations[reservationKey] !== undefined) continue;
    const feature = getStructureFeature(world.map, key, config.build);
    if (feature === null) continue;
    const goals = getAccessTiles(world.map, feature.tiles, config.map, config.build);
    if (!goals.some((goal) => world.nav.regionByTile[goal] === region)) continue;
    const target = Number(key);
    out.push({
      kind: 'repairStructure',
      workType,
      priority,
      target,
      reservationKey,
      blueprintKey: null,
      resource: null,
      amount: 0,
      itemId: null,
      buildingId: null,
      layerIndex: 0,
      itemSeq: 0,
      distance: distanceTo(target),
    });
  }
}

/** WLD-114: completed research benches (`research.benchKinds`) reachable from the colonist's region, one per bench. */
function researchCandidates(
  world: WorldState,
  region: number,
  priorities: WorkPriorities,
  distanceTo: (tile: TileIndex) => number,
  config: SimConfig,
  out: JobCandidate[],
): void {
  if (world.research.activeId === null) return;
  const workType = config.work.research.workType;
  const priority = priorities[workType];
  if (!(priority > 0)) return;

  const buildings = Object.values(world.map.buildingsById).sort((a, b) => a.id - b.id);
  for (const building of buildings) {
    if (!config.research.benchKinds.includes(building.kind)) continue;
    const slots = readPowerSlots(building, config.power);
    if (!building.enabled || slots.broken || !slots.powered) continue;

    const reservationKey = 'bench:' + building.id;
    if (world.reservations[reservationKey] !== undefined) continue;

    const footprint = getBuildingFootprint(
      world.map,
      building.kind,
      toTilePos(world.map.width, building.anchorTile),
      building.rotation,
      config.build,
    );
    if (footprint === null) continue;
    const goals = getAccessTiles(world.map, footprint, config.map, config.build);
    if (!goals.some((goal) => world.nav.regionByTile[goal] === region)) continue;

    out.push({
      kind: 'research',
      workType,
      priority,
      target: building.anchorTile,
      reservationKey,
      blueprintKey: null,
      resource: null,
      amount: 0,
      itemId: null,
      buildingId: building.id,
      layerIndex: 0,
      itemSeq: 0,
      distance: distanceTo(building.anchorTile),
    });
  }
}

/** WLD-206 locker crafting: two independent slots per completed combat locker, paused during muster / combat power. */
function lockerCraftCandidates(
  world: WorldState,
  region: number,
  priorities: WorkPriorities,
  distanceTo: (tile: TileIndex) => number,
  config: SimConfig,
  out: JobCandidate[],
): void {
  if (isLockerCraftPaused(world)) return;
  const workType: WorkTypeId = 'crafting';
  const priority = priorities[workType];
  if (!(priority > 0)) return;

  const lockers = Object.values(world.map.buildingsById)
    .filter((b) => config.combatWorld.lockerKinds.includes(b.kind))
    .sort((a, b) => a.id - b.id);
  for (const locker of lockers) {
    const footprint = getBuildingFootprint(
      world.map,
      locker.kind,
      toTilePos(world.map.width, locker.anchorTile),
      locker.rotation,
      config.build,
    );
    if (footprint === null) continue;
    const goals = getAccessTiles(world.map, footprint, config.map, config.build);
    if (!goals.some((goal) => world.nav.regionByTile[goal] === region)) continue;
    const slots = readLockerCraftSlots(locker);
    for (const slotIndex of [0, 1] as const) {
      const slot = slots[slotIndex];
      if (slot.recipe === null || slot.count <= 0) continue;
      const reservationKey = `craftSlot:${locker.id}:${slotIndex}`;
      if (world.reservations[reservationKey] !== undefined) continue;
      const recipe = config.combatWorld.lockerCraft.recipes[slot.recipe];
      if (recipe === undefined) continue;
      if (slot.workDone <= 0) {
        let enough = true;
        for (const [kind, needRaw] of Object.entries(recipe.input)) {
          const need = needRaw ?? 0;
          if (!(need > 0)) continue;
          let available = world.storage[kind as keyof WorldState['storage']] ?? 0;
          for (const stack of storageRackStacks(world, kind as ItemKindId)) available += stack.amount;
          if (available < need) {
            enough = false;
            break;
          }
        }
        if (!enough) continue;
      }
      out.push({
        kind: 'lockerCraft',
        workType,
        priority,
        target: locker.anchorTile,
        reservationKey,
        blueprintKey: null,
        resource: null,
        amount: 0,
        itemId: null,
        buildingId: locker.id,
        layerIndex: 0,
        itemSeq: slotIndex,
        distance: distanceTo(locker.anchorTile),
        slot: slotIndex,
      });
    }
  }
}

function applyAssignment(
  world: WorldState,
  colonistId: ColonistId,
  candidate: JobCandidate,
  job: Job,
  path: readonly TileIndex[],
): WorldState {
  const reservations = { ...world.reservations, [candidate.reservationKey]: colonistId };
  if (candidate.slotKey !== undefined && candidate.slotKey !== null) {
    reservations[candidate.slotKey] = colonistId;
  }
  const result: WorldState = {
    ...world,
    reservations,
    jobById: { ...world.jobById, [colonistId]: job },
    movementById: { ...world.movementById, [colonistId]: { path } },
  };
  if (candidate.cooldownKind === undefined) return result;
  // WLD-191 G5: record the srcRank >= 1 assignment overall and per kind.
  return {
    ...result,
    logisticsCooldown: {
      lastTick: world.tick,
      lastTickByKind: { ...world.logisticsCooldown.lastTickByKind, [candidate.cooldownKind]: world.tick },
    },
  };
}


// 예약 해제와 재료 드롭은 새 작업자가 같은 작업대를 실제로 선택할 때만 확정한다.
export function assignOne(world: WorldState, colonistId: ColonistId, config: SimConfig): WorldState {
  // R4-05: only an available bench of the same kind makes preemption unnecessary. A lower-ranked job must not mask a
  // contest; after a trial, pickAvailable itself rejects preemption when a higher-ranked job still wins.
  const available = pickAvailable(world, colonistId, config);
  for (const worker of world.colonistIds) {
    const job = world.jobById[worker];
    if (job === null || job === undefined) continue;
    if (job.kind !== 'cook' && job.kind !== 'research' && job.kind !== 'lockerCraft') continue;
    if (available.jobById[colonistId]?.kind === job.kind) continue;
    let type: WorkTypeId;
    let progressRatio: number;
    let contestKind: 'cook' | 'research' | 'craft';
    if (job.kind === 'cook') {
      type = config.work.cooking.workType;
      progressRatio = job.workDone / config.food.recipes[job.recipe].workTicks;
      contestKind = 'cook';
    } else if (job.kind === 'research') {
      type = config.work.research.workType;
      progressRatio = 0;
      contestKind = 'research';
    } else {
      type = 'crafting';
      contestKind = 'craft';
      const locker = world.map.buildingsById[job.lockerId];
      const slot = locker === undefined ? undefined : readLockerCraftSlots(locker)[job.slot];
      const recipe =
        slot?.recipe === null || slot?.recipe === undefined
          ? undefined
          : config.combatWorld.lockerCraft.recipes[slot.recipe];
      progressRatio = recipe === undefined || slot === undefined ? 0 : slot.workDone / recipe.workTicks;
    }
    const incumbent = world.workPrioritiesById[worker]?.[type] as WorkPriority;
    const challenger = world.workPrioritiesById[colonistId]?.[type] as WorkPriority;
    const trial = preemptBench(world, worker, { kind: contestKind, incumbent, challenger, progressRatio }, config);
    if (trial === world) continue;
    const assigned = pickAvailable(trial, colonistId, config);
    if (assigned.jobById[colonistId]?.reservedKey === job.reservedKey) return assigned;
  }
  return available;
}

function pickAvailable(world: WorldState, colonistId: ColonistId, config: SimConfig): WorldState {
  const colonistTile = tileOf(world, colonistId);
  if (colonistTile < 0) return world;
  const region = world.nav.regionByTile[colonistTile] ?? -1;
  if (region < 0) return world;
  const priorities = world.workPrioritiesById[colonistId];
  if (priorities === undefined) return world;

  const claims = getSupplyClaims(world, config);
  const distanceTo = (tile: TileIndex): number => manhattan(world.map.width, colonistTile, tile);

  const candidates: JobCandidate[] = [];
  harvestCandidates(world, region, priorities, distanceTo, config, candidates);
  blueprintCandidates(world, colonistId, region, priorities, claims, distanceTo, config, candidates);
  haulCandidates(world, region, priorities, claims, distanceTo, config, candidates);
  unloadCandidates(world, region, priorities, claims, distanceTo, config, candidates);
  refuelCandidates(world, colonistId, region, priorities, claims, distanceTo, config, candidates);
  repairCandidates(world, region, priorities, claims, distanceTo, config, candidates);
  structureRepairCandidates(world, region, priorities, distanceTo, config, candidates);
  researchCandidates(world, region, priorities, distanceTo, config, candidates);
  lockerCraftCandidates(world, region, priorities, distanceTo, config, candidates);
  for (const farm of collectFarmCandidates(world, region, priorities, colonistTile, config)) {
    candidates.push({
      kind: farm.kind,
      workType: farm.workType,
      priority: farm.priority,
      target: farm.target,
      reservationKey: farm.reservationKey,
      blueprintKey: null,
      resource: null,
      amount: 0,
      itemId: null,
      buildingId: farm.buildingId,
      layerIndex: 0,
      itemSeq: 0,
      distance: farm.distance,
      crop: farm.crop ?? undefined,
      recipe: farm.recipe ?? undefined,
      ingredients: farm.ingredients ?? undefined,
    });
  }

  const zone = isDrafted(world, colonistId) ? null : getEvacuationZone(world);
  const allowed = candidates.filter(
    (candidate) =>
      !isCandidateCombatBlocked(world, candidate, config) &&
      (zone === null || candidateTiles(world, candidate).every((tile) => zone.has(tile))),
  );
  const best = sortCandidates(allowed, config.work.workTypeOrder)[0];
  if (best === undefined) return world;

  switch (best.kind) {
    case 'harvest': {
      const job: Job = { kind: 'harvest', reservedKey: best.reservationKey, target: best.target, stage: 'travel' };
      const goals = getAccessTiles(
        world.map,
        getTargetFootprint(world.map, best.target, config.build),
        config.map,
        config.build,
      );
      return applyAssignment(world, colonistId, best, job, findPathToAny(world.nav, colonistTile, goals));
    }
    case 'deliver': {
      if (best.blueprintKey === null || best.resource === null) return world;
      const source = best.source ?? { kind: 'storage' };
      const goalTile =
        source.kind === 'storage' ? world.map.hatchIndex : (best.sourceTile ?? world.map.hatchIndex);
      const job: Job = {
        kind: 'deliver',
        reservedKey: best.reservationKey,
        blueprintKey: best.blueprintKey,
        target: best.target,
        resource: best.resource,
        amount: best.amount,
        source,
        stage: 'toStorage',
      };
      return applyAssignment(
        world,
        colonistId,
        best,
        job,
        findPathToAny(world.nav, colonistTile, [goalTile]),
      );
    }
    case 'build': {
      if (best.blueprintKey === null) return world;
      const blueprint = world.map.blueprints[best.blueprintKey];
      if (blueprint === undefined) return world;
      const job: Job = {
        kind: 'build',
        reservedKey: best.reservationKey,
        blueprintKey: best.blueprintKey,
        target: best.target,
        stage: 'travel',
      };
      const goals = getAccessTiles(
        world.map,
        getBlueprintFootprint(world.map, blueprint, config.build),
        config.map,
        config.build,
      );
      return applyAssignment(world, colonistId, best, job, findPathToAny(world.nav, colonistTile, goals));
    }
    case 'haul': {
      if (best.itemId === null) return world;
      const job: Job = {
        kind: 'haul',
        reservedKey: best.reservationKey,
        itemId: best.itemId,
        destination: best.destination ?? { kind: 'storage' },
        slotKey: best.slotKey ?? null,
        stage: 'toItem',
      };
      return applyAssignment(
        world,
        colonistId,
        best,
        job,
        findPathToAny(world.nav, colonistTile, [best.target]),
      );
    }
    case 'unload': {
      if (best.supplyKind === undefined || best.destination === undefined || best.destination.kind !== 'shelf') {
        return world;
      }
      const job: Job = {
        kind: 'unload',
        reservedKey: best.reservationKey,
        itemKind: best.supplyKind,
        amount: best.amount,
        tile: best.destination.tile,
        stage: 'toStorage',
      };
      return applyAssignment(world, colonistId, best, job, findPathToAny(world.nav, colonistTile, [world.map.hatchIndex]));
    }
    case 'sow': {
      if (best.crop === undefined) return world;
      const job: Job = {
        kind: 'sow',
        reservedKey: best.reservationKey,
        target: best.target,
        crop: best.crop,
        stage: 'travel',
        workDone: 0,
      };
      return applyAssignment(world, colonistId, best, job, findPathToAny(world.nav, colonistTile, [best.target]));
    }
    case 'harvestCrop': {
      const job: Job = {
        kind: 'harvestCrop',
        reservedKey: best.reservationKey,
        target: best.target,
        stage: 'travel',
        workDone: 0,
      };
      return applyAssignment(world, colonistId, best, job, findPathToAny(world.nav, colonistTile, [best.target]));
    }
    case 'refuel': {
      if (best.buildingId === null) return world;
      const source = best.source ?? { kind: 'storage' };
      const goalTile =
        source.kind === 'storage' ? world.map.hatchIndex : (best.sourceTile ?? world.map.hatchIndex);
      const job: Job = {
        kind: 'refuel',
        reservedKey: best.reservationKey,
        buildingId: best.buildingId,
        amount: best.amount,
        source,
        stage: 'toStorage',
      };
      return applyAssignment(
        world,
        colonistId,
        best,
        job,
        findPathToAny(world.nav, colonistTile, [goalTile]),
      );
    }
    case 'repair': {
      if (best.buildingId === null) return world;
      const building = world.map.buildingsById[best.buildingId];
      if (building === undefined) return world;
      const footprint = getBuildingFootprint(
        world.map,
        building.kind,
        toTilePos(world.map.width, building.anchorTile),
        building.rotation,
        config.build,
      );
      if (footprint === null) return world;
      const goals = getAccessTiles(world.map, footprint, config.map, config.build);
      const job: Job = {
        kind: 'repair',
        reservedKey: best.reservationKey,
        buildingId: best.buildingId,
        stage: 'travel',
        workDone: 0,
      };
      return applyAssignment(world, colonistId, best, job, findPathToAny(world.nav, colonistTile, goals));
    }
    case 'repairStructure': {
      const key = String(best.target);
      const feature = getStructureFeature(world.map, key, config.build);
      if (feature === null) return world;
      const goals = getAccessTiles(world.map, feature.tiles, config.map, config.build);
      const job: Job = { kind: 'repairStructure', reservedKey: best.reservationKey, key, stage: 'travel' };
      return applyAssignment(world, colonistId, best, job, findPathToAny(world.nav, colonistTile, goals));
    }
    case 'cook': {
      if (
        best.buildingId === null ||
        best.recipe === undefined ||
        best.ingredients === undefined
      ) {
        return world;
      }
      const first = best.ingredients[0];
      let goalTile = world.map.hatchIndex;
      if (first !== undefined && first.source.kind === 'item') {
        const item = world.items[first.source.itemId];
        if (item === undefined) return world;
        goalTile = item.tile;
      }
      const job: Job = {
        kind: 'cook',
        reservedKey: best.reservationKey,
        buildingId: best.buildingId,
        recipe: best.recipe,
        ingredients: best.ingredients,
        fetched: 0,
        stage: 'fetch',
        workDone: 0,
      };
      return applyAssignment(
        world,
        colonistId,
        best,
        job,
        findPathToAny(world.nav, colonistTile, [goalTile]),
      );
    }
    case 'research': {
      if (best.buildingId === null) return world;
      const building = world.map.buildingsById[best.buildingId];
      if (building === undefined) return world;
      const footprint = getBuildingFootprint(
        world.map,
        building.kind,
        toTilePos(world.map.width, building.anchorTile),
        building.rotation,
        config.build,
      );
      if (footprint === null) return world;
      const goals = getAccessTiles(world.map, footprint, config.map, config.build);
      const job: Job = {
        kind: 'research',
        reservedKey: best.reservationKey,
        benchId: best.buildingId,
        stage: 'travel',
        sessionTicks: 0,
      };
      return applyAssignment(world, colonistId, best, job, findPathToAny(world.nav, colonistTile, goals));
    }
    case 'lockerCraft': {
      if (best.buildingId === null || best.slot === undefined) return world;
      const locker = world.map.buildingsById[best.buildingId];
      if (locker === undefined) return world;
      const footprint = getBuildingFootprint(
        world.map,
        locker.kind,
        toTilePos(world.map.width, locker.anchorTile),
        locker.rotation,
        config.build,
      );
      if (footprint === null) return world;
      const goals = getAccessTiles(world.map, footprint, config.map, config.build);
      const job: Job = {
        kind: 'lockerCraft',
        reservedKey: best.reservationKey,
        lockerId: best.buildingId,
        slot: best.slot,
        stage: 'travel',
      };
      return applyAssignment(world, colonistId, best, job, findPathToAny(world.nav, colonistTile, goals));
    }
  }
}
