/**
 * Colonist visual look derivation (ARCH-16). Reads `WorldState` only; the job FSM is mapped to the
 * small set of visual activities the registry knows how to draw.
 */

import type { ColonistId, Job, WorldState } from '../sim/world/types';
import type { ColonistActivity, ColonistLook } from './types';

/** Job FSM -> visual activity. */
export function colonistActivity(job: Job | null): ColonistActivity {
  if (job === null) return 'idle';
  switch (job.kind) {
    case 'move':
      return 'moving';
    case 'harvest':
    case 'build':
      return job.stage === 'travel' ? 'moving' : 'working';
    case 'deliver':
    case 'haul':
    case 'refuel':
      return 'hauling';
    case 'repair':
      return job.stage === 'travel' ? 'moving' : 'working';
    // W2-2 phase-1 compile stub (phase 2 maps eat / sleep / sow / harvestCrop / cook / unload properly).
    case 'unload':
    case 'eat':
    case 'sleep':
    case 'sow':
    case 'harvestCrop':
    case 'cook':
      return 'idle';
    default: {
      const exhaustive: never = job;
      return exhaustive;
    }
  }
}

/** One look per colonist, in spawn order. */
export function colonistLooks(world: WorldState, selectedId: ColonistId | null): ColonistLook[] {
  return world.colonistIds.map((id, index) => ({
    id,
    index,
    activity: colonistActivity(world.jobById[id] ?? null),
    carrying: world.carryById[id]?.itemKind ?? null,
    life: world.lifeById[id] ?? 'active',
    selected: id === selectedId,
  }));
}
