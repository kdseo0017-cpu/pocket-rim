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
import type { BlueprintKey, BuildingId, MapState, ResourceId, TileIndex } from '../map/types';
import type { ItemKindId } from '../items/types';
import { findPathToAny } from '../pathfinding';
import { getPowerRole, readPowerSlots } from '../power';
import type {
  ColonistId,
  GroundItem,
  ItemId,
  Job,
  SimConfig,
  Skills,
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
    result = setJob(result, colonistId, null);
  }
  const movement = result.movementById[colonistId];
  if (movement !== undefined && movement.path.length > 0) {
    result = setMovementPath(result, colonistId, []);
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

type CandidateKind = 'harvest' | 'deliver' | 'build' | 'haul' | 'refuel' | 'repair';

const CANDIDATE_KIND_ORDER: Readonly<Record<CandidateKind, number>> = {
  harvest: 0,
  deliver: 1,
  build: 2,
  haul: 3,
  refuel: 4,
  repair: 5,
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
}

/** WLD-44/55: storage already claimed by deliveries and refuels still on their way to the hatch. */
function storageClaims(world: WorldState, config: SimConfig): Partial<Record<ResourceId, number>> {
  const claims: Partial<Record<ResourceId, number>> = {};
  for (const colonistId of world.colonistIds) {
    const job = world.jobById[colonistId];
    if (job === undefined || job === null) continue;
    if (job.kind === 'deliver' && job.stage === 'toStorage') {
      claims[job.resource] = (claims[job.resource] ?? 0) + job.amount;
      continue;
    }
    if (job.kind === 'refuel' && job.stage === 'toStorage') {
      const building = world.map.buildingsById[job.buildingId];
      if (building === undefined) continue;
      const spec = config.power.fuelGenerators[building.kind];
      if (spec === undefined) continue;
      claims[spec.fuelItem] = (claims[spec.fuelItem] ?? 0) + job.amount;
    }
  }
  return claims;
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
  hatchOk: boolean,
  priorities: WorkPriorities,
  claims: Partial<Record<ResourceId, number>>,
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
    if (hatchOk) {
      for (const candidate of RESOURCE_IDS) {
        const candidateMissing = missing[candidate] ?? 0;
        if (candidateMissing <= 0) continue;
        const available = (world.storage[candidate] ?? 0) - (claims[candidate] ?? 0);
        if (available < 1) continue;
        resource = candidate;
        amount = Math.min(candidateMissing, config.work.carryCapacity, available);
        break;
      }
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
  hatchOk: boolean,
  priorities: WorkPriorities,
  distanceTo: (tile: TileIndex) => number,
  config: SimConfig,
  out: JobCandidate[],
): void {
  const workType = config.work.hauling.workType;
  const priority = priorities[workType];
  if (priority === 0) return;

  for (const key of Object.keys(world.items)) {
    const item = world.items[key];
    if (item === undefined) continue;
    const reservationKey = 'item:' + key;
    if (world.reservations[reservationKey] !== undefined) continue;
    if (world.nav.regionByTile[item.tile] !== region) continue;
    if (!hatchOk) continue;
    out.push({
      kind: 'haul',
      workType,
      priority,
      target: item.tile,
      reservationKey,
      blueprintKey: null,
      resource: null,
      amount: 0,
      itemId: key,
      buildingId: null,
      layerIndex: 0,
      itemSeq: item.seq,
      distance: distanceTo(item.tile),
    });
  }
}

function refuelCandidates(
  world: WorldState,
  region: number,
  hatchOk: boolean,
  priorities: WorkPriorities,
  claims: Partial<Record<ResourceId, number>>,
  distanceTo: (tile: TileIndex) => number,
  config: SimConfig,
  out: JobCandidate[],
): void {
  const workType = config.work.hauling.workType;
  const priority = priorities[workType];
  if (priority === 0) return;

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
    if (!hatchOk) continue;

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

    const available = (world.storage[spec.fuelItem] ?? 0) - (claims[spec.fuelItem] ?? 0);
    if (available < 1) continue;
    const amount = Math.min(
      Math.floor(spec.fuelCapacity - slots.fuel),
      config.work.carryCapacity,
      available,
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
    });
  }
}

function repairCandidates(
  world: WorldState,
  region: number,
  priorities: WorkPriorities,
  claims: Partial<Record<ResourceId, number>>,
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
      (resource) => (world.storage[resource] ?? 0) - (claims[resource] ?? 0) >= (cost[resource] ?? 0),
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
  return {
    ...world,
    reservations: { ...world.reservations, [candidate.reservationKey]: colonistId },
    jobById: { ...world.jobById, [colonistId]: job },
    movementById: { ...world.movementById, [colonistId]: { path } },
  };
}

function assignOne(world: WorldState, colonistId: ColonistId, config: SimConfig): WorldState {
  const colonistTile = tileOf(world, colonistId);
  if (colonistTile < 0) return world;
  const region = world.nav.regionByTile[colonistTile] ?? -1;
  if (region < 0) return world;
  const priorities = world.workPrioritiesById[colonistId];
  if (priorities === undefined) return world;

  const hatchOk = world.nav.regionByTile[world.map.hatchIndex] === region;
  const claims = storageClaims(world, config);
  const distanceTo = (tile: TileIndex): number => manhattan(world.map.width, colonistTile, tile);

  const candidates: JobCandidate[] = [];
  harvestCandidates(world, region, priorities, distanceTo, config, candidates);
  blueprintCandidates(world, colonistId, region, hatchOk, priorities, claims, distanceTo, config, candidates);
  haulCandidates(world, region, hatchOk, priorities, distanceTo, config, candidates);
  refuelCandidates(world, region, hatchOk, priorities, claims, distanceTo, config, candidates);
  repairCandidates(world, region, priorities, claims, distanceTo, config, candidates);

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
      const job: Job = {
        kind: 'deliver',
        reservedKey: best.reservationKey,
        blueprintKey: best.blueprintKey,
        target: best.target,
        resource: best.resource,
        amount: best.amount,
        source: { kind: 'storage' }, // W2-2 phase-1 compile stub (WLD-100 sources in phase 2)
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
      // W2-2 phase-1 compile stub: hatch destination only (WLD-103 destinations in phase 2).
      const job: Job = {
        kind: 'haul',
        reservedKey: best.reservationKey,
        itemId: best.itemId,
        destination: { kind: 'storage' },
        slotKey: null,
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
    case 'refuel': {
      if (best.buildingId === null) return world;
      const job: Job = {
        kind: 'refuel',
        reservedKey: best.reservationKey,
        buildingId: best.buildingId,
        amount: best.amount,
        source: { kind: 'storage' }, // W2-2 phase-1 compile stub (WLD-100 sources in phase 2)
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
  }
}

/** WLD-41~43 assignment stage: idle able colonists pick the best unreserved candidate. */
export function assignJobs(world: WorldState, config: SimConfig): WorldState {
  let result = world;
  for (const colonistId of world.colonistIds) {
    if ((result.jobById[colonistId] ?? null) !== null) continue;
    if (!isColonistAble(result, colonistId, config)) continue;
    result = assignOne(result, colonistId, config);
  }
  return result;
}
