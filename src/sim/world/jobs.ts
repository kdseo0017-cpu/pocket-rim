import { isDrafted } from './combatGating';
import { assignOne } from './jobCandidates';
import { preemptForNeeds } from './jobNeeds';
import { isColonistAble } from './jobPrimitives';
import type { SimConfig, WorldState } from './types';

export {
  cancelJob,
  centerOfTile,
  colonistStatus,
  dropItem,
  isColonistAble,
  manhattan,
  neighboursOf,
  passableNeighbours,
  releaseReservation,
  setJob,
  setMovementPath,
  tileIndexAt,
  tileOf,
  withMap,
} from './jobPrimitives';
export { startSleepJob } from './jobNeeds';

/** WLD-41~43 / WLD-110 assignment stage: needs pre-emption, then idle able colonists pick a work candidate. */
export function assignJobs(world: WorldState, config: SimConfig): WorldState {
  const preempted = preemptForNeeds(world, config);
  let result = dispatchCare(preempted.world, config);
  for (const colonistId of world.colonistIds) {
    // AI-25 step 6: a colonist resting this tick gets no work assignment.
    if (preempted.resting.has(colonistId)) continue;
    // WLD-134: a drafted colonist is off work assignment.
    if (isDrafted(result, colonistId)) continue;
    if ((result.jobById[colonistId] ?? null) !== null) continue;
    if (!isColonistAble(result, colonistId, config)) continue;
    result = assignOne(result, colonistId, config);
  }
  return result;
}

import { dispatchCare } from './medicine';
