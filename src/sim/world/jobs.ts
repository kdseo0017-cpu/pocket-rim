import { evaluateHealth } from '../health';
import type { HealthContext, HealthState, HealthStatus } from '../health/types';
import {
  getAccessTiles,
  getBlueprintFootprint,
  getBlueprintSkillHurdle,
  getBuildingFootprint,
  getMissingCost,
  getTargetFootprint,
  isBuildingKind,
  isTilePassable,
  RESOURCE_IDS,
  STRUCTURE_LAYERS,
  toIndex,
  toTilePos,
} from '../map';
import type { BlueprintKey, BuildingId, GrowingCropId, MapState, ResourceId, TileIndex } from '../map/types';
import { ITEM_KIND_IDS } from '../items/types';
import type { ItemKindId } from '../items/types';
import type { RecipeId } from '../food/types';
import {
  FORCED_NEED_LAYERS,
  getNeedLayers,
  isSoftPreemptProtected,
  MEAL_NEED_LAYERS,
  NEED_LAYER_IDS,
  SLEEP_NEED_LAYERS,
} from '../ai';
import type { AiRuntimeConfig, NeedLayerId, SchedulePresetId } from '../ai/types';
import { findPathToAny } from '../pathfinding';
import { getPowerRole, readPowerSlots } from '../power';
import { getColonistSchedulePreset, getColonistScheduleSlot } from './aiWorld';
import {
  getColonistFoodPolicy,
  getEatPlan,
  getSleepPlan,
  type EatPlan,
  type SleepPlan,
} from './needsWorld';
import { collectFarmCandidates } from './farmFood';
import {
  findHaulDestination,
  findStockpileSlot,
  findSupplySource,
  getStoredPriority,
  getSupplyClaims,
} from './supply';
import type {
  ColonistId,
  CookIngredient,
  EatJob,
  GroundItem,
  HaulDestination,
  ItemId,
  Job,
  SimConfig,
  Skills,
  SleepJob,
  SupplyClaims,
  SupplySource,
  TargetKey,
  Vec2,
  WorkPriorities,
  WorkTypeId,
  WorldState,
} from './types';

/** Every colonist is evaluated with the same neutral context (WLD-61). */
const COLONIST_HEALTH_CONTEXT: HealthContext = {
  faction: 'colonist',
  activity: 'other',
  hoursSinceCombatEnded: null,
};

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

/** Tile index of floor(x), floor(y) (WLD-22). Unknown colonist => -1. */
export function tileOf(world: WorldState, colonistId: ColonistId): TileIndex {
  const position = world.positionById[colonistId];
  if (position === undefined) return -1;
  return tileIndexAt(world.map.width, position);
}

export function tileIndexAt(width: number, position: Vec2): TileIndex {
  return toIndex(width, Math.floor(position.x), Math.floor(position.y));
}

export function centerOfTile(width: number, tile: TileIndex): Vec2 {
  const pos = toTilePos(width, tile);
  return { x: pos.x + 0.5, y: pos.y + 0.5 };
}

/** In-bounds 4-neighbours in fixed order: up, left, right, down (ARCH-09). */
export function neighboursOf(width: number, height: number, tile: TileIndex): readonly TileIndex[] {
  const pos = toTilePos(width, tile);
  const result: TileIndex[] = [];
  if (pos.y > 0) result.push(tile - width);
  if (pos.x > 0) result.push(tile - 1);
  if (pos.x + 1 < width) result.push(tile + 1);
  if (pos.y + 1 < height) result.push(tile + width);
  return result;
}

export function passableNeighbours(map: MapState, tile: TileIndex, config: SimConfig): readonly TileIndex[] {
  return neighboursOf(map.width, map.height, tile).filter((index) =>
    isTilePassable(map, index, config.map, config.build),
  );
}

export function manhattan(width: number, a: TileIndex, b: TileIndex): number {
  const pa = toTilePos(width, a);
  const pb = toTilePos(width, b);
  return Math.abs(pa.x - pb.x) + Math.abs(pa.y - pb.y);
}

// ---------------------------------------------------------------------------
// Health helpers
// ---------------------------------------------------------------------------

export function colonistStatus(health: HealthState, config: SimConfig): HealthStatus {
  return evaluateHealth(health, [], COLONIST_HEALTH_CONTEXT, config.health);
}

/** WLD-61 `able`: alive and not incapacitated. */
export function isColonistAble(world: WorldState, colonistId: ColonistId, config: SimConfig): boolean {
  const health = world.healthById[colonistId];
  if (health === undefined) return false;
  const status = colonistStatus(health, config);
  return status.alive && !status.incapacitated;
}

// ---------------------------------------------------------------------------
// State update helpers (copy-on-write; never mutate the input)
// ---------------------------------------------------------------------------

export function withMap(world: WorldState, map: MapState): WorldState {
  return map === world.map ? world : { ...world, map };
}

export function setMovementPath(world: WorldState, colonistId: ColonistId, path: readonly TileIndex[]): WorldState {
  const current = world.movementById[colonistId];
  if (current !== undefined && current.path === path) return world;
  return { ...world, movementById: { ...world.movementById, [colonistId]: { path } } };
}

export function setJob(world: WorldState, colonistId: ColonistId, job: Job | null): WorldState {
  if ((world.jobById[colonistId] ?? null) === job) return world;
  return { ...world, jobById: { ...world.jobById, [colonistId]: job } };
}

export function releaseReservation(world: WorldState, key: TargetKey): WorldState {
  if (world.reservations[key] === undefined) return world;
  const reservations: Record<TargetKey, ColonistId> = { ...world.reservations };
  delete reservations[key];
  return { ...world, reservations };
}

/** Adds a ground item when `amount > 0` (WLD-51/93). */
export function dropItem(
  world: WorldState,
  itemKind: ItemKindId,
  amount: number,
  tile: TileIndex,
  freshness: number | null,
): WorldState {
  if (!(amount > 0)) return world;
  const seq = world.nextItemSeq;
  const item: GroundItem = { id: 'i' + seq, seq, itemKind, amount, tile, freshness };
  return {
    ...world,
    items: { ...world.items, [item.id]: item },
    nextItemSeq: seq + 1,
  };
}

/** WLD-51: release the reservation, clear the job / path and drop what is carried. */
export function cancelJob(world: WorldState, colonistId: ColonistId): WorldState {
  const job = world.jobById[colonistId] ?? null;
  const carry = world.carryById[colonistId] ?? null;

  let result = world;
  if (job !== null) {
    if (job.reservedKey !== null) result = releaseReservation(result, job.reservedKey);
    // WLD-104: a haul toward a stockpile slot also holds `slot:<tile>`.
    if (job.kind === 'haul' && job.slotKey !== null) result = releaseReservation(result, job.slotKey);
    result = setJob(result, colonistId, null);
  }
  const movement = result.movementById[colonistId];
  if (movement !== undefined && movement.path.length > 0) {
    result = setMovementPath(result, colonistId, []);
  }
  // WLD-109: a cook already fetched some ingredients -> drop them like any carried stack (never lost).
  if (job !== null && job.kind === 'cook') {
    for (let i = 0; i < job.fetched; i++) {
      const ingredient = job.ingredients[i];
      if (ingredient === undefined) continue;
      result = dropItem(
        result,
        ingredient.itemKind,
        ingredient.amount,
        tileOf(result, colonistId),
        ingredient.freshness,
      );
    }
  }
  if (carry !== null) {
    result = dropItem(result, carry.itemKind, carry.amount, tileOf(result, colonistId), carry.freshness);
    result = { ...result, carryById: { ...result.carryById, [colonistId]: null } };
  }
  return result;
}

// ---------------------------------------------------------------------------
// Job selection (WLD-41~43)
// ---------------------------------------------------------------------------

type CandidateKind =
  | 'harvest'
  | 'deliver'
  | 'build'
  | 'haul'
  | 'unload'
  | 'refuel'
  | 'repair'
  | 'sow'
  | 'harvestCrop'
  | 'cook';

const CANDIDATE_KIND_ORDER: Readonly<Record<CandidateKind, number>> = {
  harvest: 0,
  deliver: 1,
  build: 2,
  haul: 3,
  unload: 4,
  refuel: 5,
  repair: 6,
  sow: 7,
  harvestCrop: 8,
  cook: 9,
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
  /** WLD-103 haul destination and its `slot:<tile>` (if a stockpile slot). */
  readonly destination?: HaulDestination;
  readonly slotKey?: TargetKey | null;
  /** WLD-105 hauling kind / stockpile -> stockpile cooldown kind. */
  readonly supplyKind?: ItemKindId;
  readonly stockpileKind?: ItemKindId;
  /** WLD-108 sow crop. */
  readonly crop?: GrowingCropId;
  /** WLD-109 cook bill / recipe / resolved ingredients. */
  readonly billId?: number;
  readonly recipe?: RecipeId;
  readonly ingredients?: readonly CookIngredient[];
}

/** WLD-105: the global / same-kind cooldown for stockpile -> stockpile haul assignments. */
function stockpileHaulAllowed(world: WorldState, kind: ItemKindId, config: SimConfig): boolean {
  const rules = config.world.storage;
  const { lastTick, lastTickByKind } = world.stockpileHaul;
  if (lastTick !== null && world.tick - lastTick < rules.stockpileHaulGlobalCooldownTicks) return false;
  const lastKind = lastTickByKind[kind];
  return lastKind === undefined || world.tick - lastKind >= rules.stockpileHaulSameKindCooldownTicks;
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

  const items = Object.values(world.items)
    .filter((item): item is GroundItem => item !== undefined)
    .sort((a, b) => a.seq - b.seq);
  for (const item of items) {
    const reservationKey = 'item:' + item.id;
    if (world.reservations[reservationKey] !== undefined) continue;
    // WLD-103: a stack already claimed by a supply job (deliver / refuel / eat / cook) is not a haul candidate.
    if ((claims.items[item.id] ?? 0) > 0) continue;
    if (world.nav.regionByTile[item.tile] !== region) continue;

    const storedPriority = getStoredPriority(world, item.id, config);
    if (storedPriority >= 1 && !stockpileHaulAllowed(world, item.itemKind, config)) continue;

    const destination = findHaulDestination(world, item, storedPriority, region, config);
    if (destination === null) continue;

    out.push({
      kind: 'haul',
      workType,
      priority,
      target: item.tile,
      reservationKey,
      blueprintKey: null,
      resource: null,
      amount: destination.amount,
      itemId: item.id,
      buildingId: null,
      layerIndex: 0,
      itemSeq: item.seq,
      distance: distanceTo(item.tile),
      destination: destination.destination,
      slotKey: destination.slotKey,
      stockpileKind: storedPriority >= 1 ? item.itemKind : undefined,
    });
  }
}

/** WLD-105: the first hatch kind (ITEM_KIND_IDS order) with stock and a strictly higher priority stockpile slot. */
function unloadCandidates(
  world: WorldState,
  region: number,
  hatchOk: boolean,
  priorities: WorkPriorities,
  claims: SupplyClaims,
  distanceTo: (tile: TileIndex) => number,
  config: SimConfig,
  out: JobCandidate[],
): void {
  const workType = config.work.hauling.workType;
  const priority = priorities[workType];
  if (priority === 0 || !hatchOk) return;

  const hatchPriority = config.world.storage.priorityRank[config.world.storage.hatchPriority];
  for (const kind of ITEM_KIND_IDS) {
    const available = (world.storage[kind] ?? 0) - (claims.storage[kind] ?? 0);
    if (available < 1) continue;
    const slot = findStockpileSlot(
      world,
      kind,
      Math.min(available, config.work.carryCapacity),
      world.map.hatchIndex,
      hatchPriority,
      region,
      config,
    );
    if (slot === null) continue;

    out.push({
      kind: 'unload',
      workType,
      priority,
      target: world.map.hatchIndex,
      reservationKey: 'slot:' + slot.tile,
      blueprintKey: null,
      resource: null,
      amount: slot.amount,
      itemId: null,
      buildingId: null,
      layerIndex: 0,
      itemSeq: 0,
      distance: distanceTo(world.map.hatchIndex),
      destination: { kind: 'slot', tile: slot.tile },
      supplyKind: kind,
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

    const cost = config.power.repair.cost;
    const affordable = RESOURCE_IDS.every(
      (resource) =>
        (world.storage[resource] ?? 0) - (claims.storage[resource] ?? 0) >= (cost[resource] ?? 0),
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
  let result: WorldState = {
    ...world,
    reservations,
    jobById: { ...world.jobById, [colonistId]: job },
    movementById: { ...world.movementById, [colonistId]: { path } },
  };
  if (candidate.stockpileKind !== undefined) {
    // WLD-105: stockpile -> stockpile haul, record the assignment tick for G5.
    result = {
      ...result,
      stockpileHaul: {
        lastTick: world.tick,
        lastTickByKind: {
          ...world.stockpileHaul.lastTickByKind,
          [candidate.stockpileKind]: world.tick,
        },
      },
    };
  }
  return result;
}

function assignOne(world: WorldState, colonistId: ColonistId, config: SimConfig): WorldState {
  const colonistTile = tileOf(world, colonistId);
  if (colonistTile < 0) return world;
  const region = world.nav.regionByTile[colonistTile] ?? -1;
  if (region < 0) return world;
  const priorities = world.workPrioritiesById[colonistId];
  if (priorities === undefined) return world;

  const hatchOk = world.nav.regionByTile[world.map.hatchIndex] === region;
  const claims = getSupplyClaims(world, config);
  const distanceTo = (tile: TileIndex): number => manhattan(world.map.width, colonistTile, tile);

  const candidates: JobCandidate[] = [];
  harvestCandidates(world, region, priorities, distanceTo, config, candidates);
  blueprintCandidates(world, colonistId, region, priorities, claims, distanceTo, config, candidates);
  haulCandidates(world, region, priorities, claims, distanceTo, config, candidates);
  unloadCandidates(world, region, hatchOk, priorities, claims, distanceTo, config, candidates);
  refuelCandidates(world, colonistId, region, priorities, claims, distanceTo, config, candidates);
  repairCandidates(world, region, priorities, claims, distanceTo, config, candidates);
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
      billId: farm.billId ?? undefined,
      recipe: farm.recipe ?? undefined,
      ingredients: farm.ingredients ?? undefined,
    });
  }

  const best = sortCandidates(candidates, config.work.workTypeOrder)[0];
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
      if (best.supplyKind === undefined || best.destination === undefined) return world;
      if (best.destination.kind !== 'slot') return world;
      const job: Job = {
        kind: 'unload',
        reservedKey: best.reservationKey,
        itemKind: best.supplyKind,
        amount: best.amount,
        tile: best.destination.tile,
        stage: 'toStorage',
      };
      return applyAssignment(
        world,
        colonistId,
        best,
        job,
        findPathToAny(world.nav, colonistTile, [world.map.hatchIndex]),
      );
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
      return applyAssignment(
        world,
        colonistId,
        best,
        job,
        findPathToAny(world.nav, colonistTile, [best.target]),
      );
    }
    case 'harvestCrop': {
      const job: Job = {
        kind: 'harvestCrop',
        reservedKey: best.reservationKey,
        target: best.target,
        stage: 'travel',
        workDone: 0,
      };
      return applyAssignment(
        world,
        colonistId,
        best,
        job,
        findPathToAny(world.nav, colonistTile, [best.target]),
      );
    }
    case 'cook': {
      if (
        best.buildingId === null ||
        best.billId === undefined ||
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
        billId: best.billId,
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
  }
}

// ---------------------------------------------------------------------------
// WLD-106 / WLD-107 / WLD-110 needs jobs
// ---------------------------------------------------------------------------

/** WLD-106: walk to the chosen source; the unit is taken on arrival (stage 'eat'). */
function beginEat(
  world: WorldState,
  colonistId: ColonistId,
  plan: EatPlan,
  resumeSleep: boolean,
  resumeSleepEmergency: boolean,
): WorldState | null {
  const start = tileOf(world, colonistId);
  const path = findPathToAny(world.nav, start, [plan.goalTile]);
  if (path.length === 0 && start !== plan.goalTile) return null;
  const job: EatJob = {
    kind: 'eat',
    reservedKey: null,
    source: plan.source,
    itemKind: plan.itemKind,
    stage: 'travel',
    progress: 0,
    unitsEaten: 0,
    resumeSleep,
    resumeSleepEmergency,
  };
  return {
    ...world,
    jobById: { ...world.jobById, [colonistId]: job },
    movementById: { ...world.movementById, [colonistId]: { path } },
  };
}

/** WLD-107: reserve the bed (if any) and walk to it; the floor needs no travel. */
export function startSleepJob(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
  emergency: boolean,
): WorldState {
  const start = tileOf(world, colonistId);
  let plan: SleepPlan = getSleepPlan(world, colonistId, config);
  let path = plan.reservedKey === null ? [] : findPathToAny(world.nav, start, [plan.target]);
  if (plan.reservedKey !== null && path.length === 0 && start !== plan.target) {
    // Unreachable bed -> sleep where the colonist stands, without a reservation.
    plan = { bedId: null, reservedKey: null, target: start };
    path = [];
  }
  const reservations =
    plan.reservedKey === null
      ? world.reservations
      : { ...world.reservations, [plan.reservedKey]: colonistId };
  const job: SleepJob = {
    kind: 'sleep',
    reservedKey: plan.reservedKey,
    bedId: plan.bedId,
    target: plan.target,
    stage: 'travel',
    emergency,
  };
  return {
    ...world,
    reservations,
    jobById: { ...world.jobById, [colonistId]: job },
    movementById: { ...world.movementById, [colonistId]: { path } },
  };
}

/** AI-25 step 5: start the chosen layer (meal -> eat job, sleep -> sleep job, recreation -> no job). */
function startNeedLayer(
  world: WorldState,
  colonistId: ColonistId,
  layer: NeedLayerId,
  preset: SchedulePresetId,
  plan: EatPlan | null,
  config: SimConfig,
): WorldState {
  if (MEAL_NEED_LAYERS.includes(layer)) {
    if (plan === null) return world;
    return beginEat(world, colonistId, plan, false, false) ?? world;
  }
  if (SLEEP_NEED_LAYERS.includes(layer)) {
    // AI-21: the emergency flag is set only for criticalSleep while the effective preset is emergencyWork.
    return startSleepJob(world, colonistId, config, layer === 'criticalSleep' && preset === 'emergencyWork');
  }
  return world; // recreationRest: rest without a job (AI-25 step 5/6).
}

/**
 * AI-20~25 / WLD-110: apply the need layers to able colonists in `colonistIds` order. Returns the world and the
 * colonists whose chosen layer this tick is `recreationRest` (AI-25 step 6: no work assignment).
 */
function preemptForNeeds(
  world: WorldState,
  config: SimConfig,
): { readonly world: WorldState; readonly resting: ReadonlySet<ColonistId> } {
  let result = world;
  const resting = new Set<ColonistId>();
  const runtime: AiRuntimeConfig = {
    ai: config.ai,
    needs: config.needs,
    ticksPerGameHour: config.world.ticksPerGameHour,
  };

  for (const colonistId of world.colonistIds) {
    if (!isColonistAble(result, colonistId, config)) continue;
    const job = result.jobById[colonistId] ?? null;
    // AI-25 step 2: a running meal and a player move order are never pre-empted.
    if (job !== null && (job.kind === 'eat' || job.kind === 'move')) continue;

    const needs = result.needsById[colonistId];
    const health = result.healthById[colonistId];
    if (needs === undefined || health === undefined) continue;

    const preset = getColonistSchedulePreset(result, colonistId, config);
    const slot = getColonistScheduleSlot(result, colonistId, config);
    const layers = getNeedLayers(
      {
        needs,
        severities: { malnutrition: health.malnutrition, exhaustion: health.exhaustion },
        policy: getColonistFoodPolicy(result, colonistId, config),
        tick: result.tick,
        preset,
        slot,
      },
      runtime,
    );

    // AI-24: the eat plan is computed at most once per colonist and never kept across ticks.
    let plan: EatPlan | null | undefined;
    const eatPlan = (): EatPlan | null => {
      if (plan === undefined) plan = getEatPlan(result, colonistId, config);
      return plan;
    };
    // AI-24: a meal layer holds only when the eat job can actually start (a path exists).
    // Computed at most once per colonist per tick; `cancelJob` does not move the colonist, so
    // the path validated here is the same one the later start uses.
    let eatStart: WorldState | null | undefined;
    const mealLayerHolds = (): boolean => {
      const chosen = eatPlan();
      if (chosen === null) return false;
      if (eatStart === undefined) eatStart = beginEat(result, colonistId, chosen, false, false);
      return eatStart !== null;
    };

    // AI-25 step 3 / AI-22: a sleeper only wakes for criticalMeal with food.
    if (job !== null && job.kind === 'sleep' && job.stage === 'sleep') {
      if (layers.includes('criticalMeal')) {
        const chosen = eatPlan();
        if (chosen !== null) {
          const base = cancelJob(result, colonistId);
          const eating = beginEat(base, colonistId, chosen, true, job.emergency);
          if (eating !== null) result = eating;
        }
      }
      continue;
    }

    // AI-25 step 4: the first established layer (meal layers need a startable eat job, AI-24).
    let target: NeedLayerId | null = null;
    for (const layer of layers) {
      if (MEAL_NEED_LAYERS.includes(layer) && !mealLayerHolds()) continue;
      target = layer;
      break;
    }
    if (target === 'recreationRest') resting.add(colonistId);
    if (target === null) continue;
    const chosenLayer = target;

    const planForLayer = MEAL_NEED_LAYERS.includes(chosenLayer) ? eatPlan() : null;

    if (job === null) {
      result = startNeedLayer(result, colonistId, chosenLayer, preset, planForLayer, config);
      continue;
    }

    if (job.kind === 'sleep') {
      // AI-25 step 4: sleep travel is layer 1-3 when criticalSleep is on now, else 2-3; only a higher meal cancels it.
      const sleepLayer: NeedLayerId = layers.includes('criticalSleep') ? 'criticalSleep' : 'normalSleep';
      if (
        MEAL_NEED_LAYERS.includes(chosenLayer) &&
        NEED_LAYER_IDS.indexOf(chosenLayer) < NEED_LAYER_IDS.indexOf(sleepLayer)
      ) {
        result = startNeedLayer(
          cancelJob(result, colonistId),
          colonistId,
          chosenLayer,
          preset,
          eatPlan(),
          config,
        );
      }
      continue;
    }

    // A work job (layer 3). AI-05 comes first: the 85~90 recreation band keeps the running job.
    if (
      chosenLayer === 'recreationRest' &&
      needs.recreation >= config.ai.schedule.recreationSlotPreemptBelow
    ) {
      continue;
    }
    if (FORCED_NEED_LAYERS.includes(chosenLayer)) {
      result = startNeedLayer(
        cancelJob(result, colonistId),
        colonistId,
        chosenLayer,
        preset,
        planForLayer,
        config,
      );
    } else if (!isSoftPreemptProtected(job)) {
      result = startNeedLayer(
        cancelJob(result, colonistId),
        colonistId,
        chosenLayer,
        preset,
        planForLayer,
        config,
      );
    }
  }

  return { world: result, resting };
}

/** WLD-41~43 / WLD-110 assignment stage: needs pre-emption, then idle able colonists pick a work candidate. */
export function assignJobs(world: WorldState, config: SimConfig): WorldState {
  const preempted = preemptForNeeds(world, config);
  let result = preempted.world;
  for (const colonistId of world.colonistIds) {
    // AI-25 step 6: a colonist resting this tick gets no work assignment.
    if (preempted.resting.has(colonistId)) continue;
    if ((result.jobById[colonistId] ?? null) !== null) continue;
    if (!isColonistAble(result, colonistId, config)) continue;
    result = assignOne(result, colonistId, config);
  }
  return result;
}
