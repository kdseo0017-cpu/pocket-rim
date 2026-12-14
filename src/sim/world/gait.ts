/**
 * PR-GAIT (OQ-335) situational gait modes — WLD-142 getGaitMode / getTravelCharacter, STY-21 / UX-14
 * isRaidWarningIssued (the single warning judgement the HUD also uses, ARCH-01). Pure derivations, never saved
 * (ARCH-11, Save v11 unchanged). SSOT: types/api.ts GaitWorldApi, docs/spec/world.md WLD-142.
 */
import type { GaitMode } from '../map/types';
import { getColonistSchedulePreset } from './aiWorld';
import { isTravelStage } from './jobPrimitives';
import type { ColonistId, Job, SimConfig, TravelCharacter, WorldState } from './types';

/** WLD-142 ① travel character (exhaustive switch — a new job kind fails the type check until classified). */
export function getTravelCharacter(job: Job | null): TravelCharacter {
  if (job === null || !isTravelStage(job)) return 'work';
  switch (job.kind) {
    case 'move':
    case 'rescue':
    case 'tend':
      return 'urgent';
    case 'eat':
    case 'sleep':
      return 'leisure';
    case 'harvest':
    case 'build':
    case 'deliver':
    case 'haul':
    case 'unload':
    case 'refuel':
    case 'repair':
    // PR-R WLD-151 / WLD-142: structure repair is an ordinary walk to work.
    case 'repairStructure':
    case 'sow':
    case 'harvestCrop':
    case 'cook':
    case 'research':
      return 'work';
  }
}

/** STY-21 / UX-14: detector tick reached for the planned raid, or a logged raidWarning of that raid id. */
export function isRaidWarningIssued(world: WorldState, raidId: number): boolean {
  const planned = world.storyteller.plannedRaid;
  if (planned !== null && planned.raidId === raidId && world.tick >= planned.detectorWarningTick) return true;
  return world.eventLog.some((e) => e.kind === 'raidWarning' && e.payload.raidId === raidId);
}

/** WLD-142 ② first matching row: raid → run · urgent → run · leisure → walk if stroll is forbidden, else stroll · walk. */
export function getGaitMode(world: WorldState, colonistId: ColonistId, config: SimConfig): GaitMode {
  if (world.combat.raid !== null) return 'run';
  const character = getTravelCharacter(world.jobById[colonistId] ?? null);
  if (character === 'urgent') return 'run';
  if (character !== 'leisure') return 'walk';
  const planned = world.storyteller.plannedRaid;
  const needs = world.needsById[colonistId];
  const forbidsStroll =
    (planned !== null && isRaidWarningIssued(world, planned.raidId)) ||
    getColonistSchedulePreset(world, colonistId, config) === 'emergencyWork' ||
    (needs !== undefined && (needs.hunger < config.ai.preempt.warningHungerBelow || needs.rest === 0));
  return forbidsStroll ? 'walk' : 'stroll';
}
