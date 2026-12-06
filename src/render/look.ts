/**
 * Visual look derivation (ARCH-16). Reads `WorldState` only; the job FSM is mapped to the small set of visual
 * activities the registry knows how to draw, and a building's state slots to its read-only `FacilityLook`.
 */

import type { BuildingInstance } from '../sim/map/types';
import type { ColonistId, Job, WorldState } from '../sim/world/types';
import type { ColonistActivity, ColonistLook, FacilityLook, FacilityLookConfig, FacilityVisualState } from './types';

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
    case 'unload':
      return 'hauling';
    case 'eat':
      return job.stage === 'eat' ? 'idle' : 'moving';
    case 'sleep':
      return job.stage === 'travel' ? 'moving' : 'idle';
    case 'sow':
    case 'harvestCrop':
      return job.stage === 'travel' ? 'moving' : 'working';
    case 'cook':
      return job.stage === 'work' ? 'working' : 'moving';
    case 'research':
      return job.stage === 'travel' ? 'moving' : 'working';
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

/**
 * PR-2.5B-1 (B-01~B-03) read-only state snapshot of one completed building (see `FacilityLook` for every field).
 * Pure: reads `building` (+ its PWR slots through `readPowerSlots`), the role from `getPowerRole`, the generator /
 * battery specs of `config.power` and the colonists' jobs of `world`; never mutates its inputs.
 *
 * PR-2.5B-1 phase-1 compile stub: copies rotation / enabled and returns neutral defaults. Phase 2 implements it.
 */
export function facilityLook(_world: WorldState, building: BuildingInstance, _config: FacilityLookConfig): FacilityLook {
  return {
    rotation: building.rotation,
    enabled: building.enabled,
    powered: true,
    shed: false,
    broken: false,
    overdrive: false,
    fillRatio: null,
    working: false,
  };
}

/**
 * ART_PIPELINE v4.0 §3.5 four-signal state of a facility look, by priority (see `FacilityVisualState`):
 * broken > off (!enabled || !powered || shed) > overdrive > running.
 *
 * PR-2.5B-1 phase-1 compile stub: always 'running'. Phase 2 implements it.
 */
export function facilityVisualState(_look: FacilityLook): FacilityVisualState {
  return 'running';
}
