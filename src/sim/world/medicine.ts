/**
 * PR-W3-2A WLD-137 emergency medicine, overhaul R1 WLD-173 (single HP): tend (stop the bleeding — HLT-44) and rescue
 * (carry an incapacitated colonist to the nearest free bed). Work type 'doctor'. SSOT: docs/spec/world.md WLD-137 / 173.
 *
 * - Patients: tend = bleedRatePerHour > 0, colonist that is incapacitated or not drafted;
 *   rescue = incapacitated colonist not lying on a bed, with a free bed (no other patient, not reserved).
 * - Doctors: not drafted, able, doctor priority ≠ 0, never the patient himself (no self-tend).
 * - Order inside the doctor work (Stabilize Here, SSOT Q5-4): ① tend of a downed bleeding patient (not a rescue target:
 *   tended where he lies first) ② rescue ③ other tends; ties by colonistIds order.
 * - Reservations: `patient:<id>` (one doctor per patient) and, for a rescue, `bed:<id>` (shared with sleep — WLD-107).
 */

import { tendWounds } from '../health';
import { isTilePassable } from '../map';
import type { BuildingId, TileIndex } from '../map/types';
import { findPathToAny } from '../pathfinding';
import { availableBed, careNav } from './bedWorld';
import { selectCaregiver } from './autonomy';
import { getEatPlan, takeFoodUnit } from './needsWorld';
import { trainSkill } from './skillsWorld';
import { eatFood, startMeal } from '../needs';
import { recordMoodMemory } from '../mood';
import type { CareCandidate, CareTask, FeedJob, Job, WorkPriority } from './types';
import { getEvacuationZone, isDrafted } from './combatGating';
import { cancelJob, centerOfTile, neighboursOf, setJob, setMovementPath, tileOf } from './jobPrimitives';
import type { ColonistId, RescueJob, SimConfig, TargetKey, TendJob, WorkTypeId, WorldState } from './types';

/** WLD-137 the work type of tend / rescue (contract id, like the other job → work type mappings). */
export const DOCTOR_WORK_TYPE: WorkTypeId = 'doctor';

export function patientKey(patientId: ColonistId): TargetKey {
  return 'patient:' + patientId;
}

export function bedKey(bedId: BuildingId): TargetKey {
  return 'bed:' + bedId;
}

export function isPatientOnBed(world: WorldState, id: ColonistId, _config: SimConfig): boolean {
  const bed = world.map.buildingsById[world.map.buildingIdByTile[tileOf(world, id)] ?? -1];
  return isIncapacitated(world, id) && (bed?.kind === 'bed' || bed?.kind === 'medicalBed');
}

const isIncapacitated = (world: WorldState, id: ColonistId) => world.lifeById[id] === 'incapacitated';

/** WLD-173 tend target: bleeding, and incapacitated or not drafted. */
function needsTend(world: WorldState, patientId: ColonistId): boolean {
  const health = world.healthById[patientId];
  if (health === undefined || !(health.bleedRatePerHour > 0)) return false;
  return isIncapacitated(world, patientId) || !isDrafted(world, patientId);
}

/** WLD-173 Stabilize Here ①: a downed patient who is bleeding. */
function isDownedBleeding(world: WorldState, patientId: ColonistId): boolean {
  return isIncapacitated(world, patientId) && needsTend(world, patientId);
}

/** Tend work tiles: the patient tile and its passable 4-neighbours. */
export function tendGoals(world: WorldState, patientId: ColonistId, config: SimConfig): readonly TileIndex[] | null {
  const tile = tileOf(world, patientId);
  if (tile < 0) return null;
  const goals: TileIndex[] = [tile];
  for (const n of neighboursOf(world.map.width, world.map.height, tile)) {
    if (isTilePassable(world.map, n, config.map, config.build)) goals.push(n);
  }
  return goals;
}

/** WLD-137 goals of a rescue stage: the patient tile, then the bed anchor. */
export function rescueGoals(world: WorldState, job: RescueJob): readonly TileIndex[] | null {
  if (job.stage === 'toPatient') {
    const tile = tileOf(world, job.patientId);
    return tile < 0 ? null : [tile];
  }
  const anchor = world.map.buildingsById[job.bedId]?.anchorTile;
  return anchor === undefined ? null : [anchor];
}

function rePath(world: WorldState, colonistId: ColonistId, goals: readonly TileIndex[]): WorldState {
  const path = findPathToAny(careNav(world), tileOf(world, colonistId), goals);
  if (path.length === 0) return cancelJob(world, colonistId);
  return setMovementPath(world, colonistId, path);
}

/** Tend arrival: next to (or on) the patient → work; the patient moved → follow; nothing left to tend → done. */
export function arriveTend(world: WorldState, colonistId: ColonistId, job: TendJob, config: SimConfig): WorldState {
  if (!needsTend(world, job.patientId)) return cancelJob(world, colonistId);
  const goals = tendGoals(world, job.patientId, config);
  if (goals === null) return cancelJob(world, colonistId);
  if (!goals.includes(tileOf(world, colonistId))) return rePath(world, colonistId, goals);
  return setJob(world, colonistId, { ...job, stage: 'work' });
}

/** Tend work: +1 per tick up to combatWorld.tendWorkTicks, then tendWounds (HLT-44, the doctor's medicine level) and the job ends. */
export function tendWork(world: WorldState, colonistId: ColonistId, job: TendJob, config: SimConfig): WorldState {
  if (!needsTend(world, job.patientId)) return cancelJob(world, colonistId);
  const goals = tendGoals(world, job.patientId, config);
  if (goals === null) return cancelJob(world, colonistId);
  if (!goals.includes(tileOf(world, colonistId))) {
    return rePath(setJob(world, colonistId, { ...job, stage: 'travel' }), colonistId, goals);
  }
  const workDone = job.workDone + 1;
  if (workDone < config.combatWorld.tendWorkTicks) return setJob(world, colonistId, { ...job, workDone });
  const health = world.healthById[job.patientId];
  if (health === undefined) return cancelJob(world, colonistId);
  const medicineLevel = world.skillsById[colonistId]?.medicine ?? 0;
  const tended = {
    ...world,
    healthById: { ...world.healthById, [job.patientId]: tendWounds(health, medicineLevel, config.health) },
  };
  return cancelJob(trainSkill(tended, colonistId, 'medicine', config, config.ai.training.tend), colonistId);
}

function rescueStillValid(world: WorldState, job: RescueJob): boolean {
  if (world.healthById[job.patientId] === undefined) return false;
  return isIncapacitated(world, job.patientId) && world.map.buildingsById[job.bedId] !== undefined;
}

/** Rescue arrival: at the patient → pick up (toBed); at the bed anchor → lay down and finish. */
export function arriveRescue(world: WorldState, colonistId: ColonistId, job: RescueJob, config: SimConfig): WorldState {
  if (!rescueStillValid(world, job)) return cancelJob(world, colonistId);
  const goals = rescueGoals(world, job);
  if (goals === null) return cancelJob(world, colonistId);
  const here = tileOf(world, colonistId);
  if (!goals.includes(here)) return rePath(world, colonistId, goals);
  if (job.stage === 'toPatient') {
    const carrying = setJob(world, colonistId, { ...job, stage: 'toBed' });
    const bedGoals = rescueGoals(carrying, { ...job, stage: 'toBed' });
    if (bedGoals === null) return cancelJob(carrying, colonistId);
    if (bedGoals.includes(here)) return arriveRescue(carrying, colonistId, { ...job, stage: 'toBed' }, config);
    return rePath(carrying, colonistId, bedGoals);
  }
  const laid = {
    ...world,
    positionById: { ...world.positionById, [job.patientId]: centerOfTile(world.map.width, here) },
  };
  return cancelJob(trainSkill(laid, colonistId, 'medicine', config, config.ai.training.rescue), colonistId);
}

/** WLD-137 a carried patient's position follows the carrier (after every stage-4 move). */
export function syncCarriedPatients(world: WorldState): WorldState {
  let result = world;
  for (const id of world.colonistIds) {
    const job = result.jobById[id] ?? null;
    if (job === null || job.kind !== 'rescue' || job.stage !== 'toBed') continue;
    const carrier = result.positionById[id];
    const patient = result.positionById[job.patientId];
    if (carrier === undefined || patient === carrier) continue;
    if (patient !== undefined && patient.x === carrier.x && patient.y === carrier.y) continue;
    result = { ...result, positionById: { ...result.positionById, [job.patientId]: carrier } };
  }
  return result;
}

function needsFeed(world: WorldState, id: string, config: SimConfig) {
  return isPatientOnBed(world, id, config) && (world.needsById[id]?.hunger ?? Infinity) < config.needs.feedBelow;
}

export function feedGoals(world: WorldState, job: FeedJob, config: SimConfig) {
  if (job.stage !== 'fetch') return tendGoals(world, job.patientId, config);
  const tile = job.source.kind === 'storage' ? world.map.hatchIndex : world.items[job.source.itemId]?.tile;
  return tile === undefined ? null : [tile];
}

export function advanceFeed(world: WorldState, id: string, job: FeedJob, config: SimConfig): WorldState {
  const patient = job.patientId;
  const needs = world.needsById[patient];
  const goals = feedGoals(world, job, config);
  if (!needs || !goals || !needsFeed(world, patient, config)) return cancelJob(world, id);
  if (!goals.includes(tileOf(world, id))) return rePath(world, id, goals);
  if (job.stage === 'fetch') {
    const unit = takeFoodUnit(world, job.source, job.itemKind);
    if (!unit) return cancelJob(world, id);
    const carry = { itemKind: job.itemKind, amount: 1, freshness: unit.freshness };
    const loaded = { ...unit.world, carryById: { ...unit.world.carryById, [id]: carry } };
    return advanceFeed(setJob(loaded, id, { ...job, stage: 'toPatient' }), id, { ...job, stage: 'toPatient' }, config);
  }
  if (world.carryById[id]?.itemKind !== job.itemKind) return cancelJob(world, id);
  if (job.stage === 'toPatient') return setJob(world, id, { ...job, stage: 'feed' });
  if (job.progress + 1 < config.needs.meal.eatTicksPerUnit) return setJob(world, id, { ...job, progress: job.progress + 1 });
  const runtime = { needs: config.needs, mood: config.mood, ticksPerGameHour: config.world.ticksPerGameHour };
  const eaten = eatFood(startMeal(needs, world.tick), job.itemKind, world.foodPolicyById[patient] ?? config.needs.defaultPolicy,
    world.tick, config.item.items[job.itemKind].category, runtime);
  const memory = config.mood.mealMemoryByItem[job.itemKind];
  const mood = world.moodById[patient];
  const fed = {
    ...world,
    moodById: memory && mood ? { ...world.moodById, [patient]: recordMoodMemory(mood, memory, world.tick, runtime) } : world.moodById,
    needsById: { ...world.needsById, [patient]: eaten.needs },
    carryById: { ...world.carryById, [id]: null },
  };
  return cancelJob(trainSkill(fed, id, 'medicine', config, config.ai.training.feed), id);
}

function dispatchPatient(world: WorldState, patientId: string, task: CareTask, config: SimConfig): WorldState {
  const nav = careNav(world);
  const tile = tileOf(world, patientId);
  if (!nav.passable[tile]) return world;
  const bed = task === 'rescue' ? availableBed(world, tile, true) : null;
  if (task === 'rescue' && !bed) return world;
  const reservedKey = patientKey(patientId);
  const goals = task === 'rescue' ? [tile] : tendGoals(world, patientId, config) ?? [];
  const choices = new Map<string, { job: Job; path: readonly number[] }>();
  const candidates: CareCandidate[] = [];
  for (const id of world.colonistIds) {
    if (id === patientId || world.lifeById[id] !== 'active' || isDrafted(world, id)) continue;
    const current = world.jobById[id];
    if (current?.kind === 'feed' || current?.kind === 'rescue' || current?.kind === 'tend' || current?.kind === 'move') continue;
    const start = tileOf(world, id);
    if (!nav.passable[start]) continue;
    let path = findPathToAny(nav, start, goals);
    if (!path.length && !goals.includes(start)) continue;
    let job: Job;
    if (task === 'feed') {
      const food = getEatPlan(world, id, config, patientId, goal => !!nav.passable[goal] &&
        (start === goal || findPathToAny(nav, start, [goal]).length > 0) &&
        (goals.includes(goal) || findPathToAny(nav, goal, goals).length > 0));
      if (!food) continue;
      path = findPathToAny(nav, start, [food.goalTile]);
      job = { kind: 'feed', patientId, reservedKey, source: food.source, itemKind: food.itemKind, stage: 'fetch', progress: 0 };
    } else if (bed) job = { kind: 'rescue', patientId, reservedKey, bedId: bed.id, stage: 'toPatient' };
    else job = { kind: 'tend', patientId, reservedKey, stage: 'travel', workDone: 0 };
    choices.set(id, { job, path });
    candidates.push({ id, active: true, drafted: false, safeRoute: true, sleeping: current?.kind === 'sleep' && current.stage === 'sleep',
      convalescing: world.activityPolicyById[id] === 'convalesce', priority: (world.workPrioritiesById[id]?.doctor ?? 0) as WorkPriority,
      medicine: world.skillsById[id]?.medicine ?? 0, distance: path.length });
  }
  const id = selectCaregiver(candidates, task);
  if (!id) return world;
  const choice = choices.get(id)!;
  const released = cancelJob(world, id);
  const reservations = { ...released.reservations, [reservedKey]: id };
  if (bed) reservations[bedKey(bed.id)] = id;
  return setMovementPath(setJob({ ...released, reservations }, id, choice.job), id, choice.path);
}

export function dispatchCare(world: WorldState, config: SimConfig): WorldState {
  let result = world;
  const zone = getEvacuationZone(world);
  for (const id of world.colonistIds) {
    const job = result.jobById[id];
    if (job?.kind !== 'feed' && job?.kind !== 'rescue' && job?.kind !== 'tend') continue;
    const unsafe = zone && (!zone.has(tileOf(result, id)) || !zone.has(tileOf(result, job.patientId)) ||
      result.movementById[id]?.path.some(t => !zone.has(t)) ||
      (job.kind === 'rescue' && !zone.has(result.map.buildingsById[job.bedId]?.anchorTile ?? -1)));
    if (unsafe || (job.kind !== 'tend' && isDownedBleeding(result, job.patientId))) result = cancelJob(result, id);
  }
  for (const task of ['emergency', 'rescue', 'feed', 'tend'] as const) {
    for (const id of world.colonistIds) {
      if (result.reservations[patientKey(id)] !== undefined) continue;
      const down = isIncapacitated(result, id);
      const eligible = task === 'emergency' ? isDownedBleeding(result, id) :
        task === 'rescue' ? down && !needsTend(result, id) && !isPatientOnBed(result, id, config) :
        task === 'feed' ? down && !needsTend(result, id) && needsFeed(result, id, config) :
        !down && needsTend(result, id);
      if (eligible) result = dispatchPatient(result, id, task, config);
    }
  }
  return result;
}
