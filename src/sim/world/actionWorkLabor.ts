import { domesticMultiplier } from './realtime';
import { getHarvestWork, getHarvestYield, getSowWork, isBerryReady } from '../food';
import { initialFreshness } from '../items';
import {
  addBlueprintWork,
  addDesignationWork,
  completeBlueprint,
  completeHarvest,
  getBlueprintFootprint,
  getBlueprintWork,
  getBuildingAt,
  getDesignationWork,
  getHubTier,
  getStructureHealthAt,
  isBuildingKind,
  RESOURCE_IDS,
  toTilePos,
} from '../map';
import { readPowerSlots, writePowerSlots } from '../power';
import { addResearchProgress, getResearchRatePerHour } from '../research';
import { displace } from './actionMove';
import { cancelJob, colonistInjuryEffect, dropItem, releaseReservation, setJob, withMap } from './jobPrimitives';
import { getColonistNeedsEffects } from './needsWorld';
import { getResearchBenchConditions } from './researchWorld';
import { trainSkill } from './skillsWorld';
import { cleanupRemovedFeature } from './structureWorld';
import { getWorkSpeedWithModifiers } from './speeds';
import { storageRackStacks } from './supply';
import type { ColonistId, GroundItem, Job, SimConfig, SimEventDraft, WorldState } from './types';

export function harvestWork(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'harvest' }>,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  const designation = world.map.designations[String(job.target)];
  const health = world.healthById[colonistId];
  const skills = world.skillsById[colonistId];
  if (designation === undefined || health === undefined || skills === undefined) {
    return cancelJob(world, colonistId);
  }

  const skill = config.work.designationWork[designation.kind].skill;
  const speed =
    domesticMultiplier(world, colonistId, config) *
    getWorkSpeedWithModifiers(
      skills[skill],
      colonistInjuryEffect(world, colonistId, health, config).workSpeed,
      getColonistNeedsEffects(world, colonistId, config)?.workSpeedPct ?? 0,
      config.work,
    );
  let result = withMap(world, addDesignationWork(world.map, job.target, speed));
  const progressed = result.map.designations[String(job.target)];
  if (progressed === undefined) return cancelJob(result, colonistId);
  result = trainSkill(result, colonistId, skill, config);
  const required = getDesignationWork(result.map, job.target, config.map, config.build);
  if (progressed.workDone < required) return result;

  // WLD-47 / MAP-26: capture the demolished building (and PR-R the demolished HP feature's key) before the harvest
  // removes it.
  const removedBuilding = designation.kind === 'demolish' ? getBuildingAt(result.map, job.target) : null;
  const removedKey =
    designation.kind === 'demolish' ? (getStructureHealthAt(result.map, job.target, config.build)?.key ?? null) : null;
  const harvested = completeHarvest(result.map, job.target, config.map, config.build);
  result = withMap(result, harvested.map);
  for (const resource of RESOURCE_IDS) {
    const amount = harvested.yields[resource] ?? 0;
    if (amount > 0) {
      result = dropItem(result, resource, amount, job.target, initialFreshness(resource, config.item));
    }
  }
  // WLD-158 ② (MAP-82 ④): an autoClear forage removed the bush — berries only if ripe at this tick, the regrow entry
  // goes with the bush and no new one is written.
  if (designation.kind === 'forage' && designation.autoClear === true) {
    const forage = config.food.forage;
    const key = String(job.target);
    if (isBerryReady(result.berryRegrowByTile, job.target, tick)) {
      result = dropItem(result, forage.item, forage.amount, job.target, initialFreshness(forage.item, config.item));
    }
    if (result.berryRegrowByTile[key] !== undefined) {
      const berryRegrowByTile: Record<string, number> = { ...result.berryRegrowByTile };
      delete berryRegrowByTile[key];
      result = { ...result, berryRegrowByTile };
    }
  } else if (designation.kind === 'forage') {
    // FOOD-20: a foraged bush keeps its object, drops its berries and records the regrow tick.
    const forage = config.food.forage;
    result = dropItem(
      result,
      forage.item,
      forage.amount,
      job.target,
      initialFreshness(forage.item, config.item),
    );
    result = {
      ...result,
      berryRegrowByTile: {
        ...result.berryRegrowByTile,
        [String(job.target)]: tick + forage.regrowHours * config.world.ticksPerGameHour,
      },
    };
  }
  result = releaseReservation(result, job.reservedKey);
  result = setJob(result, colonistId, null);
  // WLD-47 (W2-4.5): no ghost job / reservation / orphan bills survive a completed demolition (PR-R WLD-150/151: nor
  // a structure repair of the demolished feature).
  if (removedBuilding !== null || removedKey !== null) {
    result = cleanupRemovedFeature(result, { key: removedKey, buildingId: removedBuilding?.id ?? null, tiles: [] });
  }
  const pos = toTilePos(result.map.width, job.target);
  events.push({
    tick,
    kind: 'harvestCompleted',
    causeKey: 'labor',
    payload: { designation: designation.kind, x: pos.x, y: pos.y, colonistId },
  });
  return result;
}

export function buildWork(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'build' }>,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  const blueprint = world.map.blueprints[job.blueprintKey];
  const health = world.healthById[colonistId];
  const skills = world.skillsById[colonistId];
  if (blueprint === undefined || health === undefined || skills === undefined) {
    return cancelJob(world, colonistId);
  }

  const speed =
    domesticMultiplier(world, colonistId, config) *
    getWorkSpeedWithModifiers(
      skills[config.work.construction.skill],
      colonistInjuryEffect(world, colonistId, health, config).workSpeed,
      getColonistNeedsEffects(world, colonistId, config)?.workSpeedPct ?? 0,
      config.work,
    );
  let result = withMap(world, addBlueprintWork(world.map, job.blueprintKey, speed));
  const progressed = result.map.blueprints[job.blueprintKey];
  if (progressed === undefined) return cancelJob(result, colonistId);
  result = trainSkill(result, colonistId, config.work.construction.skill, config);
  if (progressed.workDone < getBlueprintWork(progressed, config.build)) return result;

  const footprint = getBlueprintFootprint(result.map, blueprint, config.build);
  const passable = isBuildingKind(blueprint.kind)
    ? config.build.buildings[blueprint.kind].passable
    : config.build.structures[blueprint.kind].passable;
  const buildingId = isBuildingKind(blueprint.kind) ? result.map.nextBuildingSeq : 0;

  result = withMap(result, completeBlueprint(result.map, job.blueprintKey, config.build));
  result = releaseReservation(result, job.reservedKey);
  result = setJob(result, colonistId, null);
  const pos = toTilePos(result.map.width, blueprint.tile);
  if (blueprint.relocateFromBuildingId !== undefined) {
    const moved = result.map.buildingsById[blueprint.relocateFromBuildingId];
    const at = moved === undefined ? pos : toTilePos(result.map.width, moved.anchorTile);
    events.push({
      tick,
      kind: 'hubRelocated',
      causeKey: 'labor',
      payload: {
        buildingId: blueprint.relocateFromBuildingId,
        building: blueprint.kind as import('../map/types').BuildingKindId,
        x: at.x,
        y: at.y,
      },
    });
  } else if (blueprint.upgradeBuildingId !== undefined) {
    const upgraded = result.map.buildingsById[blueprint.upgradeBuildingId];
    const tier = upgraded === undefined ? (blueprint.upgradeTier ?? 1) : getHubTier(upgraded);
    events.push({
      tick,
      kind: 'hubUpgraded',
      causeKey: 'labor',
      payload: {
        buildingId: blueprint.upgradeBuildingId,
        building: blueprint.kind as import('../map/types').BuildingKindId,
        tier,
        x: pos.x,
        y: pos.y,
      },
    });
  } else if (isBuildingKind(blueprint.kind)) {
    events.push({
      tick,
      kind: 'buildingCompleted',
      causeKey: 'labor',
      payload: { building: blueprint.kind, buildingId, x: pos.x, y: pos.y, colonistId },
    });
  } else {
    events.push({
      tick,
      kind: 'structureCompleted',
      causeKey: 'labor',
      payload: { structure: blueprint.kind, x: pos.x, y: pos.y, colonistId },
    });
  }
  if (!passable) result = displace(result, footprint, config);
  return result;
}

/** WLD-56: repair work on a broken building, paid with the shelter's repair cost on completion. */
export function repairWork(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'repair' }>,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  const building = world.map.buildingsById[job.buildingId];
  const health = world.healthById[colonistId];
  const skills = world.skillsById[colonistId];
  if (building === undefined || health === undefined || skills === undefined) {
    return cancelJob(world, colonistId);
  }
  if (!readPowerSlots(building, config.power).broken) return cancelJob(world, colonistId);

  const speed =
    domesticMultiplier(world, colonistId, config) *
    getWorkSpeedWithModifiers(
      skills[config.work.construction.skill],
      colonistInjuryEffect(world, colonistId, health, config).workSpeed,
      getColonistNeedsEffects(world, colonistId, config)?.workSpeedPct ?? 0,
      config.work,
    );
  const trained = trainSkill(world, colonistId, config.work.construction.skill, config);
  const workDone = job.workDone + speed;
  if (workDone < config.power.repair.workTicks) {
    return setJob(trained, colonistId, { ...job, workDone });
  }

  // WLD-192: the hatch pays first, the rest comes from storage-rack stacks in shelf index order (remote deduction).
  const cost = config.power.repair.cost;
  const affordable = RESOURCE_IDS.every((resource) => {
    const rack = storageRackStacks(world, resource).reduce((sum, stack) => sum + stack.amount, 0);
    return (world.storage[resource] ?? 0) + rack >= (cost[resource] ?? 0);
  });
  if (!affordable) return cancelJob(trained, colonistId);

  let storage = world.storage;
  let items: Record<string, GroundItem> = trained.items;
  for (const resource of RESOURCE_IDS) {
    let left = cost[resource] ?? 0;
    if (!(left > 0)) continue;
    const fromHatch = Math.min(left, storage[resource] ?? 0);
    if (fromHatch > 0) storage = { ...storage, [resource]: (storage[resource] ?? 0) - fromHatch };
    left -= fromHatch;
    for (const stack of storageRackStacks(world, resource)) {
      if (!(left > 0)) break;
      const take = Math.min(left, stack.amount);
      items = { ...items };
      if (take === stack.amount) delete items[stack.id];
      else items[stack.id] = { ...stack, amount: stack.amount - take };
      left -= take;
    }
  }
  const repaired = writePowerSlots(building, {
    broken: false,
    repairRequested: false,
    durability: 1,
    heat: 0,
  });
  let result: WorldState = {
    ...trained,
    storage,
    items,
    map: { ...world.map, buildingsById: { ...world.map.buildingsById, [building.id]: repaired } },
  };
  result = releaseReservation(result, job.reservedKey);
  result = setJob(result, colonistId, null);
  const pos = toTilePos(result.map.width, building.anchorTile);
  events.push({
    tick,
    kind: 'buildingRepaired',
    causeKey: 'power',
    payload: { building: building.kind, buildingId: building.id, x: pos.x, y: pos.y, colonistId },
  });
  return result;
}

/**
 * WLD-114 / RES-20~25 (W2-4): one research work tick. Guards (bench gone / no active research / no conditions) cancel
 * the job; otherwise the RES-20 rate adds RP to the active node, trains the research skill (RES-25), and either ends on
 * completion (every research job) or on the session length. Never mutates inputs.
 */
export function researchWork(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'research' }>,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  const building = world.map.buildingsById[job.benchId];
  if (building === undefined) return cancelJob(world, colonistId);
  const power = readPowerSlots(building, config.power);
  if (!building.enabled || power.broken || !power.powered) return cancelJob(world, colonistId);
  if (world.research.activeId === null) return cancelJob(world, colonistId);

  const conditions = getResearchBenchConditions(world, job.benchId, config);
  if (conditions === null) return cancelJob(world, colonistId);

  const health = world.healthById[colonistId];
  const skills = world.skillsById[colonistId];
  if (health === undefined || skills === undefined) return cancelJob(world, colonistId);

  const workSpeed =
    domesticMultiplier(world, colonistId, config) *
    getWorkSpeedWithModifiers(
      skills[config.work.research.skill],
      colonistInjuryEffect(world, colonistId, health, config).workSpeed,
      getColonistNeedsEffects(world, colonistId, config)?.workSpeedPct ?? 0,
      config.work,
    );
  const rp =
    getResearchRatePerHour({ workSpeed, ...conditions }, config.research) / config.world.ticksPerGameHour;
  const { state, completedNodeId } = addResearchProgress(world.research, rp, config.research);
  let result = trainSkill(world, colonistId, config.work.research.skill, config);
  if (state !== result.research) result = { ...result, research: state };

  if (completedNodeId !== null) {
    events.push({
      tick,
      kind: 'researchCompleted',
      causeKey: 'labor',
      payload: { nodeId: completedNodeId },
    });
    result = releaseReservation(result, job.reservedKey);
    result = setJob(result, colonistId, null);
    for (const otherId of world.colonistIds) {
      if (otherId === colonistId) continue;
      if ((result.jobById[otherId] ?? null)?.kind !== 'research') continue;
      result = cancelJob(result, otherId);
    }
    return result;
  }

  const sessionTicks = job.sessionTicks + 1;
  if (sessionTicks >= config.research.job.sessionHours * config.world.ticksPerGameHour) {
    result = releaseReservation(result, job.reservedKey);
    return setJob(result, colonistId, null);
  }
  return setJob(result, colonistId, { ...job, sessionTicks });
}

/** FOOD-51: the growing work speed of a colonist (repair-style modifiers). */
function growingSpeed(world: WorldState, colonistId: ColonistId, config: SimConfig): number | null {
  const health = world.healthById[colonistId];
  const skills = world.skillsById[colonistId];
  if (health === undefined || skills === undefined) return null;
  return (
    domesticMultiplier(world, colonistId, config) *
    getWorkSpeedWithModifiers(
      skills[config.work.growing.skill],
      colonistInjuryEffect(world, colonistId, health, config).workSpeed,
      getColonistNeedsEffects(world, colonistId, config)?.workSpeedPct ?? 0,
      config.work,
    )
  );
}

/** FOOD-51 sow progress until `getSowWork`, then plant { crop, growth: 0 } (no event). */
export function sowWork(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'sow' }>,
  config: SimConfig,
): WorldState {
  // The tile must still be an empty crop tile of the job's crop (tab switch / demolish / direct edits).
  const kind = world.map.structures.building[job.target] ?? null;
  if (kind === null || config.build.structures[kind].crop !== job.crop) return cancelJob(world, colonistId);
  if (world.cropsByTile[String(job.target)] !== undefined) return cancelJob(world, colonistId);
  const speed = growingSpeed(world, colonistId, config);
  if (speed === null) return cancelJob(world, colonistId);

  const trained = trainSkill(world, colonistId, config.work.growing.skill, config);
  const workDone = job.workDone + speed;
  if (workDone < getSowWork(job.crop, config.food)) return setJob(trained, colonistId, { ...job, workDone });

  let result: WorldState = {
    ...trained,
    cropsByTile: { ...trained.cropsByTile, [String(job.target)]: { crop: job.crop, growth: 0 } },
  };
  result = releaseReservation(result, job.reservedKey);
  return setJob(result, colonistId, null);
}

/** FOOD-51 harvest progress until `getHarvestWork`, then drop harvestYield (freshness 1) and clear the crop. */
export function harvestCropWork(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'harvestCrop' }>,
  config: SimConfig,
): WorldState {
  const crop = world.cropsByTile[String(job.target)];
  if (crop === undefined || crop.growth < 1) return cancelJob(world, colonistId);
  const speed = growingSpeed(world, colonistId, config);
  if (speed === null) return cancelJob(world, colonistId);

  const trained = trainSkill(world, colonistId, config.work.growing.skill, config);
  const workDone = job.workDone + speed;
  if (workDone < getHarvestWork(crop.crop, config.food)) return setJob(trained, colonistId, { ...job, workDone });

  const item = config.food.crops[crop.crop].item;
  let result = dropItem(trained, item, getHarvestYield(crop.crop, config.food), job.target, initialFreshness(item, config.item));
  const cropsByTile = { ...result.cropsByTile };
  delete cropsByTile[String(job.target)];
  result = releaseReservation({ ...result, cropsByTile }, job.reservedKey);
  return setJob(result, colonistId, null);
}
