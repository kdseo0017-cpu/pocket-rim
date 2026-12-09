/**
 * PR-W3-2A WLD-137 emergency medicine: tend (stop the bleeding) and rescue (carry an incapacitated colonist to the
 * nearest free bed). Work type 'doctor'. SSOT: docs/spec/world.md §4-14 WLD-137.
 *
 * - Patients: tend = bleeding (HLT-11 > 0), untended colonist that is incapacitated or not drafted;
 *   rescue = incapacitated colonist not lying on a bed, with a free bed (no other patient, not reserved).
 * - Doctors: not drafted, able, doctor priority ≠ 0, never the patient himself (no self-tend).
 * - Order inside the doctor work (QoL #6 Stabilize Here): ① tend of a bleed-out-imminent patient (HLT-30 — such a
 *   patient is not a rescue target: tended where he lies first) ② rescue ③ other tends; ties by colonistIds order.
 * - Reservations: `patient:<id>` (one doctor per patient) and, for a rescue, `bed:<id>` (shared with sleep — WLD-107).
 */

import { getBleedRatePerHour, isBleedOutImminent, tendWounds } from '../health';
import { getBuildingFootprint, isTilePassable, toTilePos } from '../map';
import type { BuildingId, TileIndex } from '../map/types';
import { findPathToAny } from '../pathfinding';
import { isDrafted } from './combatGating';
import { cancelJob, centerOfTile, colonistStatus, neighboursOf, setJob, setMovementPath, tileOf } from './jobPrimitives';
import type { ColonistId, RescueJob, SimConfig, TargetKey, TendJob, WorkTypeId, WorldState } from './types';

/** WLD-137 the work type of tend / rescue (contract id, like the other job → work type mappings). */
export const DOCTOR_WORK_TYPE: WorkTypeId = 'doctor';

export function patientKey(patientId: ColonistId): TargetKey {
  return 'patient:' + patientId;
}

export function bedKey(bedId: BuildingId): TargetKey {
  return 'bed:' + bedId;
}

/** A doctor task picked for one colonist (the stage-3 candidate of the doctor work type). */
export interface DoctorTask {
  readonly kind: 'tend' | 'rescue';
  readonly patientId: ColonistId;
  readonly patientTile: TileIndex;
  readonly bedId: BuildingId | null;
  readonly reservationKey: TargetKey;
  readonly bedReservationKey: TargetKey | null;
  readonly path: readonly TileIndex[];
}

function bedFootprint(world: WorldState, bedId: BuildingId, config: SimConfig): readonly TileIndex[] | null {
  const bed = world.map.buildingsById[bedId];
  if (bed === undefined) return null;
  return getBuildingFootprint(world.map, bed.kind, toTilePos(world.map.width, bed.anchorTile), bed.rotation, config.build);
}

/** Sleep beds (the WLD-107 bed kind) in id order. */
function bedIds(world: WorldState): BuildingId[] {
  return Object.values(world.map.buildingsById)
    .filter((b) => b.kind === 'bed')
    .map((b) => b.id)
    .sort((a, b) => a - b);
}

/** HLT-15 / 27: an incapacitated colonist lying on a bed footprint (inBed for the health environment). */
export function isPatientOnBed(world: WorldState, colonistId: ColonistId, config: SimConfig): boolean {
  if ((world.lifeById[colonistId] ?? 'active') !== 'incapacitated') return false;
  const tile = tileOf(world, colonistId);
  if (tile < 0) return false;
  for (const id of bedIds(world)) {
    if (bedFootprint(world, id, config)?.includes(tile) === true) return true;
  }
  return false;
}

function bedHasPatient(world: WorldState, bedId: BuildingId, config: SimConfig): boolean {
  const footprint = bedFootprint(world, bedId, config);
  if (footprint === null) return false;
  return world.colonistIds.some((id) => {
    if ((world.lifeById[id] ?? 'active') !== 'incapacitated') return false;
    return footprint.includes(tileOf(world, id));
  });
}

function needsTend(world: WorldState, patientId: ColonistId, config: SimConfig): boolean {
  const health = world.healthById[patientId];
  if (health === undefined || health.bleedingTended) return false;
  const status = colonistStatus(health, config);
  if (!status.alive) return false;
  if (!status.incapacitated && isDrafted(world, patientId)) return false;
  return getBleedRatePerHour(health, config.health) > 0;
}

function isImminent(world: WorldState, patientId: ColonistId, config: SimConfig): boolean {
  const health = world.healthById[patientId];
  return health !== undefined && isBleedOutImminent(health, config.health);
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

function tendTask(world: WorldState, doctorTile: TileIndex, patientId: ColonistId, config: SimConfig): DoctorTask | null {
  const goals = tendGoals(world, patientId, config);
  if (goals === null) return null;
  const path = goals.includes(doctorTile) ? [] : findPathToAny(world.nav, doctorTile, goals);
  if (path.length === 0 && !goals.includes(doctorTile)) return null;
  return {
    kind: 'tend',
    patientId,
    patientTile: tileOf(world, patientId),
    bedId: null,
    reservationKey: patientKey(patientId),
    bedReservationKey: null,
    path,
  };
}

function rescueTask(world: WorldState, doctorTile: TileIndex, patientId: ColonistId, config: SimConfig): DoctorTask | null {
  const patientTile = tileOf(world, patientId);
  if (patientTile < 0) return null;
  // The nearest free bed from the patient (path length, ties by bed id).
  let best: { id: BuildingId; length: number } | null = null;
  for (const id of bedIds(world)) {
    if (world.reservations[bedKey(id)] !== undefined) continue;
    if (bedHasPatient(world, id, config)) continue;
    const anchor = world.map.buildingsById[id]?.anchorTile;
    if (anchor === undefined) continue;
    const length = anchor === patientTile ? 0 : findPathToAny(world.nav, patientTile, [anchor]).length;
    if (length === 0 && anchor !== patientTile) continue;
    if (best === null || length < best.length) best = { id, length };
  }
  if (best === null) return null;
  const path = doctorTile === patientTile ? [] : findPathToAny(world.nav, doctorTile, [patientTile]);
  if (path.length === 0 && doctorTile !== patientTile) return null;
  return {
    kind: 'rescue',
    patientId,
    patientTile,
    bedId: best.id,
    reservationKey: patientKey(patientId),
    bedReservationKey: bedKey(best.id),
    path,
  };
}

/** WLD-137 the first available doctor task for `doctorId` in the Stabilize Here order, or null. */
export function findDoctorTask(world: WorldState, doctorId: ColonistId, config: SimConfig): DoctorTask | null {
  if (isDrafted(world, doctorId)) return null;
  const priority = world.workPrioritiesById[doctorId]?.[DOCTOR_WORK_TYPE] ?? 0;
  if (priority === 0) return null;
  const doctorTile = tileOf(world, doctorId);
  if (doctorTile < 0) return null;

  const patients = world.colonistIds.filter(
    (id) => id !== doctorId && world.reservations[patientKey(id)] === undefined,
  );
  // ① tend of a bleed-out-imminent patient (Stabilize Here).
  for (const id of patients) {
    if (!needsTend(world, id, config) || !isImminent(world, id, config)) continue;
    const task = tendTask(world, doctorTile, id, config);
    if (task !== null) return task;
  }
  // ② rescue of an incapacitated patient not on a bed (imminent patients are tended first).
  for (const id of patients) {
    if ((world.lifeById[id] ?? 'active') !== 'incapacitated') continue;
    const health = world.healthById[id];
    if (health === undefined || !colonistStatus(health, config).alive) continue;
    if (isPatientOnBed(world, id, config)) continue;
    if (needsTend(world, id, config) && isImminent(world, id, config)) continue;
    const task = rescueTask(world, doctorTile, id, config);
    if (task !== null) return task;
  }
  // ③ every other tend.
  for (const id of patients) {
    if (!needsTend(world, id, config)) continue;
    const task = tendTask(world, doctorTile, id, config);
    if (task !== null) return task;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Stage 4: arrival / work / carried patient
// ---------------------------------------------------------------------------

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
  const path = findPathToAny(world.nav, tileOf(world, colonistId), goals);
  if (path.length === 0) return cancelJob(world, colonistId);
  return setMovementPath(world, colonistId, path);
}

/** Tend arrival: next to (or on) the patient → work; the patient moved → follow; nothing left to tend → done. */
export function arriveTend(world: WorldState, colonistId: ColonistId, job: TendJob, config: SimConfig): WorldState {
  if (!needsTend(world, job.patientId, config)) return cancelJob(world, colonistId);
  const goals = tendGoals(world, job.patientId, config);
  if (goals === null) return cancelJob(world, colonistId);
  if (!goals.includes(tileOf(world, colonistId))) return rePath(world, colonistId, goals);
  return setJob(world, colonistId, { ...job, stage: 'work' });
}

/** Tend work: +1 per tick up to combatWorld.tendWorkTicks, then tendWounds (HLT-14) and the job ends. */
export function tendWork(world: WorldState, colonistId: ColonistId, job: TendJob, config: SimConfig): WorldState {
  if (!needsTend(world, job.patientId, config)) return cancelJob(world, colonistId);
  const goals = tendGoals(world, job.patientId, config);
  if (goals === null) return cancelJob(world, colonistId);
  if (!goals.includes(tileOf(world, colonistId))) {
    return rePath(setJob(world, colonistId, { ...job, stage: 'travel' }), colonistId, goals);
  }
  const workDone = job.workDone + 1;
  if (workDone < config.combatWorld.tendWorkTicks) return setJob(world, colonistId, { ...job, workDone });
  const health = world.healthById[job.patientId];
  if (health === undefined) return cancelJob(world, colonistId);
  const tended = { ...world, healthById: { ...world.healthById, [job.patientId]: tendWounds(health) } };
  return cancelJob(tended, colonistId);
}

function rescueStillValid(world: WorldState, job: RescueJob, config: SimConfig): boolean {
  const health = world.healthById[job.patientId];
  if (health === undefined) return false;
  const status = colonistStatus(health, config);
  return status.alive && status.incapacitated && world.map.buildingsById[job.bedId] !== undefined;
}

/** Rescue arrival: at the patient → pick up (toBed); at the bed anchor → lay down and finish. */
export function arriveRescue(world: WorldState, colonistId: ColonistId, job: RescueJob, config: SimConfig): WorldState {
  if (!rescueStillValid(world, job, config)) return cancelJob(world, colonistId);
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
  return cancelJob(laid, colonistId);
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
