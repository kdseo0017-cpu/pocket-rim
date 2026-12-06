/**
 * Visual look derivation (ARCH-16). Reads `WorldState` only; the job FSM is mapped to the small set of visual
 * activities the registry knows how to draw, and a building's state slots to its read-only `FacilityLook`.
 */

import { getPowerRole, readPowerSlots } from '../sim/power';
import type { BuildingId, BuildingInstance } from '../sim/map/types';
import type { ColonistId, Job, WorldState } from '../sim/world/types';
import type {
  ColonistActivity,
  ColonistAppearance,
  ColonistLook,
  ColonistLookConfig,
  FacilityLook,
  FacilityLookConfig,
  FacilityVisualState,
} from './types';
import { BODY_TYPES } from './types';
import { HAIR_PALETTES, HAT_PALETTES, PANTS_PALETTES, SHIRT_PALETTES, SKIN_PALETTES } from './visuals/palette';
import { VIEW_CONFIG } from '../data/viewConfig';

function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}

/** A colonist is working AT `id` when a cook / research job on it is in its 'work' stage (others never count). */
function isWorkingAt(job: Job | null | undefined, id: BuildingId): boolean {
  if (job === null || job === undefined) return false;
  if (job.kind === 'cook') return job.stage === 'work' && job.buildingId === id;
  if (job.kind === 'research') return job.stage === 'work' && job.benchId === id;
  return false;
}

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

// PR-2.5B-2 phase-1 compile stub (contract only, behaviour unchanged): every colonist gets the same fixed appearance and
// the neutral look fields below. Phase 2 (worker) derives them as documented on ColonistAppearance / ColonistLook.
const STUB_SHIRT = SHIRT_PALETTES[0] ?? { base: '', shade: '' };
const STUB_PANTS = PANTS_PALETTES[0] ?? STUB_SHIRT;
const STUB_SKIN = SKIN_PALETTES[0] ?? STUB_SHIRT;
const STUB_HAIR = HAIR_PALETTES[0] ?? STUB_SHIRT;
const STUB_HAT = HAT_PALETTES[0] ?? STUB_SHIRT;
const STUB_APPEARANCE: ColonistAppearance = {
  role: null,
  bodyType: 'standard',
  outfit: BODY_TYPES.standard.outfits[0] ?? 'crewneck',
  headgear: BODY_TYPES.standard.headgear[0] ?? 'short',
  accessory: null,
  trait: null,
  tool: 'wrench',
  shirtColour: STUB_SHIRT.base,
  shirtShade: STUB_SHIRT.shade,
  pantsColour: STUB_PANTS.base,
  pantsShade: STUB_PANTS.shade,
  skinColour: STUB_SKIN.base,
  skinShade: STUB_SKIN.shade,
  hairColour: STUB_HAIR.base,
  hairShade: STUB_HAIR.shade,
  hatColour: STUB_HAT.base,
  hatShade: STUB_HAT.shade,
  blinkPeriodMs: VIEW_CONFIG.art.blinkPeriodMs.min,
  blinkOffsetMs: 0,
};

/**
 * PR-2.5B-2 (B-05 v3.4) the fixed appearance of every colonist in world.colonistIds (see ColonistAppearance for the
 * derivation). Pure; never mutates `world`; reads only seed / colonistIds / profileById.
 */
export function colonistAppearances(world: WorldState): Readonly<Record<ColonistId, ColonistAppearance>> {
  const out: Record<ColonistId, ColonistAppearance> = {};
  for (const id of world.colonistIds) out[id] = STUB_APPEARANCE;
  return out;
}

/** One look per colonist, in spawn order (see ColonistLook for every field). */
export function colonistLooks(world: WorldState, selectedId: ColonistId | null, _config: ColonistLookConfig): ColonistLook[] {
  const appearances = colonistAppearances(world);
  return world.colonistIds.map((id, index) => ({
    id,
    index,
    activity: colonistActivity(world.jobById[id] ?? null),
    carrying: world.carryById[id]?.itemKind ?? null,
    life: world.lifeById[id] ?? 'active',
    selected: id === selectedId,
    appearance: appearances[id] ?? STUB_APPEARANCE,
    facing: 1,
    onSoil: false,
    thermal: 'comfort',
    moodEmote: 'calm',
    tool: null,
  }));
}

/**
 * PR-2.5B-1 (B-01~B-03) read-only state snapshot of one completed building (see `FacilityLook` for every field).
 * Pure: reads `building` (+ its PWR slots through `readPowerSlots`), the role from `getPowerRole`, the generator /
 * battery specs of `config.power` and the colonists' jobs of `world`; never mutates its inputs.
 */
export function facilityLook(world: WorldState, building: BuildingInstance, config: FacilityLookConfig): FacilityLook {
  const role = getPowerRole(building.kind, config.power, config.build);
  const slots = readPowerSlots(building, config.power);
  const generator = role === 'fuelGenerator' ? config.power.fuelGenerators[building.kind] : undefined;
  const battery = role === 'battery' ? config.power.batteries[building.kind] : undefined;

  let fillRatio: number | null = null;
  if (generator !== undefined) fillRatio = clamp01(slots.fuel / generator.fuelCapacity);
  else if (battery !== undefined) fillRatio = clamp01(slots.stored / battery.capacity);

  const working = Object.values(world.jobById).some((job) => isWorkingAt(job, building.id));

  return {
    rotation: building.rotation,
    enabled: building.enabled,
    powered: role === 'consumer' ? slots.powered : true,
    shed: role === 'consumer' ? slots.shed : false,
    broken: slots.broken,
    overdrive: role === 'fuelGenerator' && generator !== undefined && (slots.overdrive || slots.heat >= generator.heatWarnRatio),
    fillRatio,
    working,
  };
}

/**
 * ART_PIPELINE v4.0 §3.5 four-signal state of a facility look, by priority (see `FacilityVisualState`):
 * broken > off (!enabled || !powered || shed) > overdrive > running.
 */
export function facilityVisualState(look: FacilityLook): FacilityVisualState {
  if (look.broken) return 'broken';
  if (!look.enabled || !look.powered || look.shed) return 'off';
  if (look.overdrive) return 'overdrive';
  return 'running';
}
