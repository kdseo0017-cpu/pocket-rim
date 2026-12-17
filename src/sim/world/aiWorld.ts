/**
 * W2-3 autonomous work AI world queries (AI-02 / AI-10 / AI-33). The pure rules live in `src/sim/ai`
 * (world -> ai only, ARCH-01); these functions only read the world state.
 */
import { getScheduleSlot } from '../ai';
import type { SchedulePresetId, ScheduleSlot, SkillId } from '../ai/types';
import { getGameTime } from './calendar';
import type { ColonistId, Job, SimConfig, WorldState, WorkTypeId } from './types';

/** AI-02 effective preset: `schedulePresetById[colonistId] ?? config.ai.defaultPreset`. */
export function getColonistSchedulePreset(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
): SchedulePresetId {
  return world.schedulePresetById[colonistId] ?? config.ai.defaultPreset;
}

/** AI-02 current slot at `world.tick`: presets[effective preset][getGameTime(world.tick).hour]. */
export function getColonistScheduleSlot(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
): ScheduleSlot {
  const hour = getGameTime(world.tick, config.world).hour;
  if (world.activityPolicyById[colonistId] === 'overwork') {
    return hour < config.ai.activity.overworkSleepHours ? 'sleep' : 'work';
  }
  if (!world.schedulePresetById[colonistId]) {
    const { freeStartHour, normalWorkHours, normalSleepHours } = config.ai.activity;
    const start = freeStartHour - normalWorkHours;
    if (hour < config.ai.activity.wakeHour || hour >= config.ai.activity.wakeHour + config.world.hoursPerGameDay - normalSleepHours) return 'sleep';
    if (hour < start) return 'anything';
    return hour < freeStartHour ? 'work' : 'anything';
  }
  return getScheduleSlot(
    getColonistSchedulePreset(world, colonistId, config),
    getGameTime(world.tick, config.world).hour,
    config.ai,
  );
}

/** AI-10 work column of a job; harvest follows the designation kind (null once the designation is gone). */
export function getJobWorkType(world: WorldState, job: Job, config: SimConfig): WorkTypeId | null {
  switch (job.kind) {
    case 'harvest': {
      const designation = world.map.designations[String(job.target)];
      return designation === undefined ? null : config.work.designationWork[designation.kind].workType;
    }
    case 'build':
    case 'deliver':
    case 'repair':
    // PR-R WLD-151: structure repair is construction work.
    case 'repairStructure':
      return config.work.construction.workType;
    case 'haul':
    case 'unload':
    case 'refuel':
      return config.work.hauling.workType;
    case 'sow':
    case 'harvestCrop':
      return config.work.growing.workType;
    case 'cook':
      return config.work.cooking.workType;
    case 'research':
      return config.work.research.workType;
    // WLD-137 (PR-W3-2A): emergency tend / rescue are 'doctor' work.
    case 'feed':
    case 'tend':
    case 'rescue':
      return 'doctor';
    case 'eat':
    case 'sleep':
    case 'move':
      return null;
  }
}

/** AI-33 skill trained by a job's work stage; harvest follows the designation kind (null once it is gone). */
export function getJobSkill(world: WorldState, job: Job, config: SimConfig): SkillId | null {
  switch (job.kind) {
    case 'harvest': {
      const designation = world.map.designations[String(job.target)];
      return designation === undefined ? null : config.work.designationWork[designation.kind].skill;
    }
    case 'build':
    case 'repair':
    case 'repairStructure':
      return config.work.construction.skill;
    case 'cook':
      return config.work.cooking.skill;
    case 'sow':
    case 'harvestCrop':
      return config.work.growing.skill;
    case 'research':
      return config.work.research.skill;
    // WLD-137: the emergency tend / rescue train no skill (fixed tendWorkTicks).
    case 'feed':
    case 'tend':
    case 'rescue':
    case 'deliver':
    case 'haul':
    case 'unload':
    case 'refuel':
    case 'eat':
    case 'sleep':
    case 'move':
      return null;
  }
}
