import { SCHEDULE_PRESET_IDS } from '../ai/types';
import { BILL_MODES, isValidBill } from '../food';
import { isValidZoneSettings, setZoneSettings } from '../map';
import type { BuildingInstance } from '../map/types';
import { FOOD_POLICIES } from '../needs';
import { setRationOverride as setRationOverrideState } from '../orders';
import { getPowerRole, readPowerSlots, writePowerSlots } from '../power';
import { completeResearchNode, getResearchSelectRejection, setActiveResearchNode } from '../research';
import { WEATHER_KINDS, getWeatherKind, normalizeTargetTemperature, setWeather } from '../temp';
import { getJobWorkType } from './aiWorld';
import { cancelStaleZoneJobs } from './commandMap';
import { reject, withBuilding } from './commandUtils';
import { cancelJob, withMap } from './jobPrimitives';
import type { SimCommand, SimConfig, SimEventDraft, WorkPriorities, WorldState } from './types';
import { WORK_TYPE_IDS } from './types';

export function applyZoneSettingsCommand(
  world: WorldState,
  command: Extract<SimCommand, { type: 'setZoneSettings' }>,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  const zone = world.map.zonesById[command.zoneId];
  if (zone === undefined) {
    reject(world, command.type, 'unknownZone', events);
    return world;
  }
  if (!isValidZoneSettings(command.settings) || command.settings.kind !== zone.kind) {
    reject(world, command.type, 'invalidZoneSettings', events);
    return world;
  }
  // W2-4.5 ②: a crop change (or null) cancels the sow jobs of the old crop at once.
  return cancelStaleZoneJobs(
    withMap(world, setZoneSettings(world.map, command.zoneId, command.settings)),
    config,
  );
}

export function applyFoodPolicyCommand(
  world: WorldState,
  command: Extract<SimCommand, { type: 'setFoodPolicy' | 'setRationOverride' }>,
  events: SimEventDraft[],
): WorldState {
  if (command.type === 'setFoodPolicy') {
    if (!world.colonistIds.includes(command.colonistId)) {
      reject(world, command.type, 'unknownColonist', events);
      return world;
    }
    if (!FOOD_POLICIES.includes(command.policy)) {
      reject(world, command.type, 'invalidFoodPolicy', events);
      return world;
    }
    if (world.foodPolicyById[command.colonistId] === command.policy) return world;
    return {
      ...world,
      foodPolicyById: { ...world.foodPolicyById, [command.colonistId]: command.policy },
    };
  }

  if (command.mode !== 'none' && command.mode !== 'feast' && command.mode !== 'survival') {
    reject(world, command.type, 'invalidRationMode', events);
    return world;
  }
  const rationOverride = setRationOverrideState(world.rationOverride, command.mode);
  return rationOverride === world.rationOverride ? world : { ...world, rationOverride };
}

export function applyBillCommand(
  world: WorldState,
  command: Extract<
    SimCommand,
    { type: 'addBill' | 'setBillTarget' | 'removeBill' | 'setBillMode' | 'moveBill' }
  >,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  const building = world.map.buildingsById[command.buildingId];
  if (building === undefined) {
    reject(world, command.type, 'unknownBuilding', events);
    return world;
  }

  if (command.type === 'addBill') {
    const stove = config.food.stoves[building.kind];
    if (stove === undefined) {
      reject(world, command.type, 'notApplicable', events);
      return world;
    }
    if (!isValidBill(building.kind, command.recipe, command.mode, command.target, config.food)) {
      reject(world, command.type, 'invalidBill', events);
      return world;
    }
    const key = String(command.buildingId);
    const bills = world.billsByBuildingId[key] ?? [];
    if (bills.length >= stove.maxBills) {
      reject(world, command.type, 'tooManyBills', events);
      return world;
    }
    const bill = {
      id: world.nextBillSeq,
      recipe: command.recipe,
      mode: command.mode,
      target: command.target,
      done: 0,
    };
    return {
      ...world,
      billsByBuildingId: { ...world.billsByBuildingId, [key]: [...bills, bill] },
      nextBillSeq: world.nextBillSeq + 1,
    };
  }

  const key = String(command.buildingId);
  const bills = world.billsByBuildingId[key] ?? [];
  const index = bills.findIndex((bill) => bill.id === command.billId);
  if (index < 0) {
    reject(world, command.type, 'unknownBill', events);
    return world;
  }
  const bill = bills[index] as (typeof bills)[number];

  if (command.type === 'setBillTarget') {
    if (!isValidBill(building.kind, bill.recipe, bill.mode, command.target, config.food)) {
      reject(world, command.type, 'invalidBill', events);
      return world;
    }
    if (bill.target === command.target) return world;
    const updated = bills.map((entry, entryIndex) =>
      entryIndex === index ? { ...entry, target: command.target } : entry,
    );
    return { ...world, billsByBuildingId: { ...world.billsByBuildingId, [key]: updated } };
  }

  if (command.type === 'setBillMode') {
    if (!BILL_MODES.includes(command.mode) || !isValidBill(building.kind, bill.recipe, command.mode, command.target, config.food)) {
      reject(world, command.type, 'invalidBill', events);
      return world;
    }
    if (bill.mode === command.mode && bill.target === command.target) return world;
    const updated = bills.map((entry, entryIndex) =>
      entryIndex === index ? { ...entry, mode: command.mode, target: command.target } : entry,
    );
    return { ...world, billsByBuildingId: { ...world.billsByBuildingId, [key]: updated } };
  }

  if (command.type === 'moveBill') {
    if (!Number.isInteger(command.toIndex)) {
      reject(world, command.type, 'invalidBill', events);
      return world;
    }
    const to = Math.min(Math.max(command.toIndex, 0), bills.length - 1);
    if (to === index) return world;
    const moved = bills.filter((_, entryIndex) => entryIndex !== index);
    moved.splice(to, 0, bill);
    return { ...world, billsByBuildingId: { ...world.billsByBuildingId, [key]: moved } };
  }

  const remaining = bills.filter((_, entryIndex) => entryIndex !== index);
  let result: WorldState = {
    ...world,
    billsByBuildingId: { ...world.billsByBuildingId, [key]: remaining },
  };
  // WLD-51: cancel the cook job working on the removed bill (at most one per stove).
  for (const colonistId of world.colonistIds) {
    const job = result.jobById[colonistId];
    if (job === undefined || job === null || job.kind !== 'cook') continue;
    if (job.buildingId !== command.buildingId || job.billId !== command.billId) continue;
    result = cancelJob(result, colonistId);
  }
  return result;
}

export function applyBuildingCommand(
  world: WorldState,
  command: Extract<
    SimCommand,
    | { type: 'setBuildingEnabled' }
    | { type: 'setGeneratorOverdrive' }
    | { type: 'setGeneratorAutoRefuel' }
    | { type: 'designateRepair' }
    | { type: 'setTargetTemperature' }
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
      if (role === 'none' && config.temp.vents[building.kind] === undefined) {
        reject(world, command.type, 'notApplicable', events);
        return world;
      }
      if (building.enabled === command.enabled) return world;
      let next: BuildingInstance = { ...building, enabled: command.enabled };
      if (!command.enabled && role !== 'none') {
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
    case 'setTargetTemperature': {
      if (config.temp.heaters[building.kind] === undefined && config.temp.coolers[building.kind] === undefined) {
        reject(world, command.type, 'notApplicable', events);
        return world;
      }
      const normalized = normalizeTargetTemperature(command.target, config.temp);
      if (normalized === null) {
        reject(world, command.type, 'invalidTemperature', events);
        return world;
      }
      if (building.state.targetTemp === normalized) return world;
      return withBuilding(world, building.id, {
        ...building,
        state: { ...building.state, targetTemp: normalized },
      });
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

export function applySchedulePresetCommand(
  world: WorldState,
  command: Extract<SimCommand, { type: 'setSchedulePreset' }>,
  events: SimEventDraft[],
): WorldState {
  const { colonistId, preset } = command;
  if (!world.colonistIds.includes(colonistId)) {
    reject(world, command.type, 'unknownColonist', events);
    return world;
  }
  if (!SCHEDULE_PRESET_IDS.includes(preset)) {
    reject(world, command.type, 'invalidSchedulePreset', events);
    return world;
  }
  if (world.schedulePresetById[colonistId] === preset) return world;
  return { ...world, schedulePresetById: { ...world.schedulePresetById, [colonistId]: preset } };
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
