import { ACTIVITY_POLICIES } from '../ai/types';
import type { BuildingInstance } from '../map/types';
import { FOOD_POLICIES } from '../needs';
import { getPowerRole, readPowerSlots, writePowerSlots } from '../power';
import { completeResearchNode, getResearchSelectRejection, setActiveResearchNode } from '../research';
import { WEATHER_KINDS, getWeatherKind, setWeather } from '../temp';
import { getJobWorkType } from './aiWorld';
import { reject, withBuilding } from './commandUtils';
import { cancelJob } from './jobPrimitives';
import type { SimCommand, SimConfig, SimEventDraft, WorkPriorities, WorldState } from './types';
import { WORK_TYPE_IDS } from './types';

export function applyFoodPolicyCommand(
  world: WorldState,
  command: Extract<SimCommand, { type: 'setFoodPolicy' | 'setAllFoodPolicy' | 'setActivityPolicy' | 'setAllActivityPolicy' }>,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  const ids = 'colonistId' in command ? [command.colonistId] : world.colonistIds;
  if (ids.some(id => !world.colonistIds.includes(id))) {
    reject(world, command.type, 'unknownColonist', events);
    return world;
  }
  if (command.type === 'setFoodPolicy' || command.type === 'setAllFoodPolicy') {
    if (!FOOD_POLICIES.includes(command.policy)) {
      reject(world, command.type, 'invalidFoodPolicy', events);
      return world;
    }
    if (ids.every(id => world.foodPolicyById[id] === command.policy)) return world;
    const foodPolicyById = { ...world.foodPolicyById };
    for (const id of ids) foodPolicyById[id] = command.policy;
    return { ...world, foodPolicyById };
  }
  if (!ACTIVITY_POLICIES.includes(command.policy)) {
    reject(world, command.type, 'invalidActivityPolicy', events);
    return world;
  }
  if (ids.every(id => world.activityPolicyById[id] === command.policy)) return world;
  const activityPolicyById = { ...world.activityPolicyById };
  let result = world;
  for (const id of ids) {
    const previous = activityPolicyById[id];
    if (previous === command.policy) continue;
    activityPolicyById[id] = command.policy;
    // Replan when entering or leaving patient-only sleep, including en route.
    if ((previous === 'convalesce' || command.policy === 'convalesce') && result.jobById[id]?.kind === 'sleep') {
      result = cancelJob(result, id);
    }
    if (command.policy === 'overwork' && (world.healthById[id]?.exhaustion ?? 0) >= config.ai.activity.warnAt) {
      events.push({ tick: world.tick, causeKey: 'injury', kind: 'overworkWarning', payload: { colonistId: id } });
    }
  }
  return { ...result, activityPolicyById };
}

export function applyBuildingCommand(
  world: WorldState,
  command: Extract<
    SimCommand,
    | { type: 'setBuildingEnabled' }
    | { type: 'setGeneratorOverdrive' }
    | { type: 'setGeneratorAutoRefuel' }
    | { type: 'designateRepair' }
  >,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  const building = world.map.buildingsById[command.buildingId];
  if (building === undefined) {
    reject(world, command.type, 'unknownBuilding', events);
    return world;
  }

  switch (command.type) {
    case 'setBuildingEnabled': {
      const role = getPowerRole(building.kind, config.power, config.build);
      if (role === 'none') {
        reject(world, command.type, 'notApplicable', events);
        return world;
      }
      if (building.enabled === command.enabled) return world;
      let next: BuildingInstance = { ...building, enabled: command.enabled };
      if (config.build.buildings[building.kind].dynamicLoad === 'hvac') {
        if (command.enabled && world.tick < readPowerSlots(building, config.power).hvacCooldownUntilTick) {
          reject(world, command.type, 'hvacCooldown', events);
          return world;
        }
        if (!command.enabled)
          next = writePowerSlots(next, {
            hvacCooldownUntilTick:
              world.tick + Math.ceil(config.temp.hvac.cooldownHours * config.world.ticksPerGameHour),
          });
      }
      if (!command.enabled) {
        next = writePowerSlots(next, { powered: false, shed: false, output: 0 });
      }
      return withBuilding(world, building.id, next);
    }
    case 'setGeneratorOverdrive': {
      if (getPowerRole(building.kind, config.power, config.build) !== 'fuelGenerator') {
        reject(world, command.type, 'notApplicable', events);
        return world;
      }
      return withBuilding(world, building.id, writePowerSlots(building, { overdrive: command.overdrive }));
    }
    case 'setGeneratorAutoRefuel': {
      if (getPowerRole(building.kind, config.power, config.build) !== 'fuelGenerator') {
        reject(world, command.type, 'notApplicable', events);
        return world;
      }
      return withBuilding(world, building.id, writePowerSlots(building, { autoRefuel: command.autoRefuel }));
    }
    case 'designateRepair': {
      if (!readPowerSlots(building, config.power).broken) {
        reject(world, command.type, 'notBroken', events);
        return world;
      }
      return withBuilding(world, building.id, writePowerSlots(building, { repairRequested: true }));
    }
  }
}

export function applyDebugSetWeather(
  world: WorldState,
  command: Extract<SimCommand, { type: 'debugSetWeather' }>,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  if (!WEATHER_KINDS.includes(command.weather)) {
    reject(world, command.type, 'invalidWeather', events);
    return world;
  }
  if (!Number.isInteger(command.hours) || command.hours < 1) {
    reject(world, command.type, 'invalidTicks', events);
    return world;
  }

  const ticksPerGameHour = config.world.ticksPerGameHour;
  const offset = config.world.hourlyOffsets.temp;
  const target = world.tick + command.hours * ticksPerGameHour;
  const end = target + ((((offset - target) % ticksPerGameHour) + ticksPerGameHour) % ticksPerGameHour);
  const before = getWeatherKind(world.climate.weather, world.tick);
  const weather = setWeather(
    world.climate.weather,
    command.weather,
    command.hours,
    end - command.hours * ticksPerGameHour,
    ticksPerGameHour,
  );
  const after = getWeatherKind(weather, world.tick);

  if (after !== before) {
    events.push({ tick: world.tick, kind: 'weatherChanged', causeKey: 'temp', payload: { weather: after } });
  }
  return { ...world, climate: { ...world.climate, weather } };
}

export function applyWorkPriorityCommand(
  world: WorldState,
  command: Extract<SimCommand, { type: 'setWorkPriority' }>,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  const { colonistId, workType, priority } = command;
  if (!world.colonistIds.includes(colonistId)) {
    reject(world, command.type, 'unknownColonist', events);
    return world;
  }
  if (!WORK_TYPE_IDS.includes(workType)) {
    reject(world, command.type, 'invalidWorkType', events);
    return world;
  }
  const range = config.work.priorityRange;
  if (!Number.isInteger(priority) || priority < range.min || priority > range.max) {
    reject(world, command.type, 'invalidPriority', events);
    return world;
  }

  const priorities = world.workPrioritiesById[colonistId] ?? ({} as WorkPriorities);
  if (priorities[workType] === priority) return world;
  const updated = { ...priorities, [workType]: priority } as WorkPriorities;
  let result: WorldState = {
    ...world,
    workPrioritiesById: { ...world.workPrioritiesById, [colonistId]: updated },
  };

  // AI-10 immediate effect: priority 0 on the work column of the current job cancels it (WLD-51), protected or not.
  if (priority === 0) {
    const job = result.jobById[colonistId];
    if (job !== null && job !== undefined && getJobWorkType(result, job, config) === workType) {
      result = cancelJob(result, colonistId);
    }
  }
  return result;
}


export function applyResearchCommand(
  world: WorldState,
  command: Extract<SimCommand, { type: 'setActiveResearch' | 'debugCompleteResearch' }>,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  if (command.type === 'setActiveResearch') {
    if (command.nodeId === null) {
      if (world.research.activeId === null) return world;
      let result: WorldState = { ...world, research: setActiveResearchNode(world.research, null) };
      for (const colonistId of world.colonistIds) {
        if (result.jobById[colonistId]?.kind === 'research') result = cancelJob(result, colonistId);
      }
      return result;
    }
    const reason = getResearchSelectRejection(world.research, command.nodeId, config.research);
    if (reason !== null) {
      reject(world, command.type, reason, events);
      return world;
    }
    if (world.research.activeId === command.nodeId) return world;
    return { ...world, research: setActiveResearchNode(world.research, command.nodeId) };
  }

  const reason = getResearchSelectRejection(world.research, command.nodeId, config.research);
  if (reason !== null) {
    reject(world, command.type, reason, events);
    return world;
  }
  const wasActive = world.research.activeId === command.nodeId;
  let result: WorldState = { ...world, research: completeResearchNode(world.research, command.nodeId) };
  events.push({
    tick: world.tick,
    kind: 'researchCompleted',
    causeKey: 'labor',
    payload: { nodeId: command.nodeId },
  });
  if (wasActive) {
    for (const colonistId of world.colonistIds) {
      if (result.jobById[colonistId]?.kind === 'research') result = cancelJob(result, colonistId);
    }
  }
  return result;
}
