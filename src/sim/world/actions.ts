import { arriveCook, arriveEat, cookWork, eatWork, sleepWork } from './actionLifeCook';
import { arriveDeliver, arriveHaul, arriveRefuel, arriveUnload } from './actionLogistics';
import { moveAlong } from './actionMove';
import { buildWork, harvestCropWork, harvestWork, repairWork, researchWork, sowWork } from './actionWorkLabor';
import { isWorkBlockedByCombat } from './combatGating';
import { isTravelStage, setJob } from './jobPrimitives';
import { advanceFeed, arriveRescue, arriveTend, tendWork } from './medicine';
import { structureRepairWork } from './structureWorld';
import {
  arriveGearReturn,
  arriveGearSwap,
  arriveLockerCraft,
  arriveOperateLever,
  workGearReturn,
  workGearSwap,
  workLockerCraft,
  workOperateLever,
} from './actionLocker';
import type { ColonistId, SimConfig, SimEventDraft, WorldState } from './types';

/** WLD-45 arrival handling. */
function arrive(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
  stageStart: WorldState,
): WorldState {
  const job = world.jobById[colonistId];
  if (job === null || job === undefined) return world;

  switch (job.kind) {
    case 'move':
      return setJob(world, colonistId, null);
    case 'harvest':
    case 'build':
      if (job.stage !== 'travel') return world;
      return setJob(world, colonistId, { ...job, stage: 'work' });
    case 'deliver':
      return arriveDeliver(world, colonistId, job, config);
    case 'haul':
      return arriveHaul(world, colonistId, job, config, tick, events);
    case 'unload':
      return arriveUnload(world, colonistId, job, config);
    case 'sow':
    case 'harvestCrop':
      if (job.stage !== 'travel') return world;
      return setJob(world, colonistId, { ...job, stage: 'work' });
    case 'refuel':
      return arriveRefuel(world, colonistId, job, config);
    case 'repair':
    case 'repairStructure':
      if (job.stage !== 'travel') return world;
      return setJob(world, colonistId, { ...job, stage: 'work' });
    case 'eat':
      return arriveEat(world, colonistId, job, tick);
    case 'sleep':
      if (job.stage !== 'travel') return world;
      return setJob(world, colonistId, { ...job, stage: 'sleep' });
    case 'cook':
      return arriveCook(world, colonistId, job, config);
    case 'research':
      if (job.stage !== 'travel') return world;
      return setJob(world, colonistId, { ...job, stage: 'work' });
    case 'feed': return advanceFeed(world, colonistId, job, config);
    case 'tend':
      if (job.stage !== 'travel') return world;
      return arriveTend(world, colonistId, job, config);
    case 'rescue':
      return arriveRescue(world, colonistId, job, config);
    // 개편 R5 WLD-202 / 203 / 205 / 206 travel arrival.
    case 'operateLever':
      return arriveOperateLever(world, colonistId, job, config, tick, events);
    case 'gearSwap':
      return arriveGearSwap(world, colonistId, job, config, stageStart);
    case 'gearReturn':
      return arriveGearReturn(world, colonistId, job, config);
    case 'lockerCraft':
      return arriveLockerCraft(world, colonistId, job, config);
  }
}

/** WLD-45~47/50 work progress. */
function work(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
  stageStart: WorldState,
): WorldState {
  const job = world.jobById[colonistId];
  if (job === null || job === undefined) return world;
  // WLD-138 / OQ-317: a repair-locked build / repair target or raid-time debris makes no progress.
  if (isWorkBlockedByCombat(world, job, config)) return world;
  if (job.kind === 'harvest') return harvestWork(world, colonistId, job, config, tick, events);
  if (job.kind === 'build') return buildWork(world, colonistId, job, config, tick, events);
  if (job.kind === 'repair') return repairWork(world, colonistId, job, config, tick, events);
  if (job.kind === 'repairStructure') return structureRepairWork(world, colonistId, job, config);
  if (job.kind === 'eat') return eatWork(world, colonistId, job, config, tick, events);
  if (job.kind === 'sleep') return sleepWork(world, colonistId, job, config);
  if (job.kind === 'sow') return sowWork(world, colonistId, job, config);
  if (job.kind === 'harvestCrop') return harvestCropWork(world, colonistId, job, config);
  if (job.kind === 'cook') return cookWork(world, colonistId, job, config, tick, events);
  if (job.kind === 'research') return researchWork(world, colonistId, job, config, tick, events);
  if (job.kind === 'feed') return advanceFeed(world, colonistId, job, config);
  if (job.kind === 'tend') return tendWork(world, colonistId, job, config);
  if (job.kind === 'operateLever') return workOperateLever(world, colonistId, job, config, tick, events);
  if (job.kind === 'gearSwap') return workGearSwap(world, colonistId, job, config, stageStart);
  if (job.kind === 'gearReturn') return workGearReturn(world, colonistId, job, config);
  if (job.kind === 'lockerCraft') return workLockerCraft(world, colonistId, job, config);
  return world;
}

/** Runs stage 4 for one able colonist. */
export function runColonistActions(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
  stageStart: WorldState,
): WorldState {
  const job = world.jobById[colonistId];
  if (job === null || job === undefined) return world;
  // Overhaul R3 MAP-112: a delivery to a blueprint over raid-time debris holds still (no progress, WLD-138 way).
  if (job.kind === 'deliver' && isWorkBlockedByCombat(world, job, config)) return world;

  const path = world.movementById[colonistId]?.path ?? [];
  if (path.length > 0) {
    const moved = moveAlong(world, colonistId, config, tick);
    const remaining = moved.movementById[colonistId]?.path ?? [];
    const nextJob = moved.jobById[colonistId];
    if (remaining.length === 0 && nextJob !== null && nextJob !== undefined) {
      return arrive(moved, colonistId, config, tick, events, stageStart);
    }
    return moved;
  }

  if (job.kind === 'move' || isTravelStage(job)) {
    return arrive(world, colonistId, config, tick, events, stageStart);
  }
  return work(world, colonistId, config, tick, events, stageStart);
}
