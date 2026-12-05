import { applyDamage } from '../health';
import { SCHEDULE_PRESET_IDS } from '../ai/types';
import { initialFreshness } from '../items';
import { isBerryReady, isValidBill } from '../food';
import {
  addZoneTiles,
  blueprintKey,
  cancelBlueprints,
  cancelDesignations,
  createZone,
  deleteZone,
  designate,
  isBuildingKind,
  isTilePassable,
  isValidZoneSettings,
  placeBlueprints,
  placeBuildingBlueprint,
  removeZoneTiles,
  RESOURCE_IDS,
  setZoneSettings,
  toIndex,
  toTilePos,
  undoLastPlacement,
} from '../map';
import { FOOD_POLICIES } from '../needs';
import { setRationOverride as setRationOverrideState } from '../orders';
import { findPath } from '../pathfinding';
import { getPowerRole, readPowerSlots, writePowerSlots } from '../power';
import { WEATHER_KINDS, getWeatherKind, normalizeTargetTemperature, setWeather } from '../temp';
import type { BuildingId, BuildingInstance } from '../map/types';
import type {
  CommandRejectReason,
  SimCommand,
  SimCommandType,
  SimConfig,
  SimEventDraft,
  WorldState,
  WorkPriorities,
} from './types';
import { WORK_TYPE_IDS } from './types';
import { getJobWorkType } from './aiWorld';
import { cancelJob, dropItem, isColonistAble, tileOf, withMap } from './jobs';
import { hatchRoomFor } from './supply';

export interface CommandApplication {
  readonly world: WorldState;
  readonly events: readonly SimEventDraft[];
  /** Accepted `debugSkipTicks` total (WLD-14). */
  readonly skipTicks: number;
}

function reject(
  world: WorldState,
  command: SimCommandType,
  reason: CommandRejectReason,
  events: SimEventDraft[],
): void {
  events.push({
    tick: world.tick,
    kind: 'commandRejected',
    causeKey: 'system',
    payload: { command, reason },
  });
}

function applyMoveColonist(world: WorldState, command: Extract<SimCommand, { type: 'moveColonist' }>, config: SimConfig, events: SimEventDraft[]): WorldState {
  const { colonistId, x, y } = command;
  if (!world.colonistIds.includes(colonistId)) {
    reject(world, command.type, 'unknownColonist', events);
    return world;
  }
  if (!isColonistAble(world, colonistId, config)) {
    reject(world, command.type, 'colonistUnavailable', events);
    return world;
  }
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= world.map.width || y >= world.map.height) {
    reject(world, command.type, 'outOfBounds', events);
    return world;
  }
  const goal = toIndex(world.map.width, x, y);
  if (!isTilePassable(world.map, goal, config.map, config.build)) {
    reject(world, command.type, 'impassable', events);
    return world;
  }
  const colonistTile = tileOf(world, colonistId);
  const region = world.nav.regionByTile[colonistTile] ?? -1;
  if (region < 0 || world.nav.regionByTile[goal] !== region) {
    reject(world, command.type, 'unreachable', events);
    return world;
  }

  const result = cancelJob(world, colonistId);
  return {
    ...result,
    jobById: { ...result.jobById, [colonistId]: { kind: 'move', reservedKey: null, goal } },
    movementById: { ...result.movementById, [colonistId]: { path: findPath(result.nav, colonistTile, goal) } },
  };
}

function applyBlueprintCommand(
  world: WorldState,
  command: Extract<SimCommand, { type: 'placeBlueprints' | 'cancelBlueprints' | 'undoLastPlacement' }>,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  if (command.type === 'placeBlueprints') {
    const placed = placeBlueprints(world.map, command.structure, command.tiles, config.map, config.build);
    let result = withMap(world, placed.map);
    for (const key of placed.placed) {
      const blueprint = result.map.blueprints[key];
      if (blueprint === undefined) continue;
      const pos = toTilePos(result.map.width, blueprint.tile);
      events.push({
        tick: result.tick,
        kind: 'blueprintPlaced',
        causeKey: 'labor',
        payload: { structure: command.structure, x: pos.x, y: pos.y },
      });
    }
    for (const rejected of placed.rejected) {
      events.push({
        tick: result.tick,
        kind: 'blueprintRejected',
        causeKey: 'labor',
        payload: {
          structure: command.structure,
          x: rejected.tile.x,
          y: rejected.tile.y,
          reason: rejected.reason,
        },
      });
    }
    return result;
  }

  const cancelled =
    command.type === 'cancelBlueprints'
      ? cancelBlueprints(world.map, command.tiles, config.build)
      : undoLastPlacement(world.map);
  let result = withMap(world, cancelled.map);
  for (const blueprint of cancelled.cancelled) {
    const pos = toTilePos(result.map.width, blueprint.tile);
    events.push({
      tick: result.tick,
      kind: 'blueprintCancelled',
      causeKey: 'labor',
      payload: { structure: blueprint.kind, x: pos.x, y: pos.y },
    });
    for (const resource of RESOURCE_IDS) {
      const amount = blueprint.delivered[resource] ?? 0;
      if (amount > 0) {
        result = dropItem(
          result,
          resource,
          amount,
          blueprint.tile,
          initialFreshness(resource, config.item),
        );
      }
    }
    const layer = isBuildingKind(blueprint.kind)
      ? 'building'
      : config.build.structures[blueprint.kind].layer;
    const holder = result.reservations['blueprint:' + blueprintKey(layer, blueprint.tile)];
    if (holder !== undefined) result = cancelJob(result, holder);
  }
  return result;
}

function applyPlaceBuilding(
  world: WorldState,
  command: Extract<SimCommand, { type: 'placeBuilding' }>,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  const placed = placeBuildingBlueprint(
    world.map,
    command.building,
    { x: command.x, y: command.y },
    command.rotation,
    config.map,
    config.build,
  );
  const result = withMap(world, placed.map);
  if (placed.placed !== null) {
    events.push({
      tick: result.tick,
      kind: 'blueprintPlaced',
      causeKey: 'labor',
      payload: { structure: command.building, x: command.x, y: command.y },
    });
  } else if (placed.rejected !== null) {
    events.push({
      tick: result.tick,
      kind: 'buildingRejected',
      causeKey: 'labor',
      payload: {
        building: command.building,
        x: command.x,
        y: command.y,
        rotation: command.rotation,
        reason: placed.rejected,
      },
    });
  }
  return result;
}

function applyZoneCommand(
  world: WorldState,
  command: Extract<
    SimCommand,
    { type: 'createZone' | 'addZoneTiles' | 'removeZoneTiles' | 'deleteZone' }
  >,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  switch (command.type) {
    case 'createZone': {
      if (!isValidZoneSettings(command.zone)) {
        reject(world, command.type, 'invalidZoneSettings', events);
        return world;
      }
      const created = createZone(world.map, command.zone, command.tiles, config.map, config.build);
      const result = withMap(world, created.map);
      for (const rejected of created.rejected) {
        events.push({
          tick: result.tick,
          kind: 'zoneTileRejected',
          causeKey: 'labor',
          payload: {
            zoneId: null,
            x: rejected.tile.x,
            y: rejected.tile.y,
            reason: rejected.reason,
          },
        });
      }
      if (created.zoneId !== null) {
        const zone = result.map.zonesById[created.zoneId];
        if (zone !== undefined) {
          events.push({
            tick: result.tick,
            kind: 'zoneCreated',
            causeKey: 'labor',
            payload: { zoneId: zone.id, zone: command.zone.kind, tileCount: zone.tiles.length },
          });
        }
      }
      return result;
    }
    case 'addZoneTiles': {
      if (world.map.zonesById[command.zoneId] === undefined) {
        reject(world, command.type, 'unknownZone', events);
        return world;
      }
      const added = addZoneTiles(world.map, command.zoneId, command.tiles, config.map, config.build);
      const result = withMap(world, added.map);
      for (const rejected of added.rejected) {
        events.push({
          tick: result.tick,
          kind: 'zoneTileRejected',
          causeKey: 'labor',
          payload: {
            zoneId: command.zoneId,
            x: rejected.tile.x,
            y: rejected.tile.y,
            reason: rejected.reason,
          },
        });
      }
      return result;
    }
    case 'removeZoneTiles': {
      if (world.map.zonesById[command.zoneId] === undefined) {
        reject(world, command.type, 'unknownZone', events);
        return world;
      }
      return withMap(world, removeZoneTiles(world.map, command.zoneId, command.tiles).map);
    }
    case 'deleteZone': {
      if (world.map.zonesById[command.zoneId] === undefined) {
        reject(world, command.type, 'unknownZone', events);
        return world;
      }
      return withMap(world, deleteZone(world.map, command.zoneId));
    }
  }
}

function applyZoneSettingsCommand(
  world: WorldState,
  command: Extract<SimCommand, { type: 'setZoneSettings' }>,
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
  return withMap(world, setZoneSettings(world.map, command.zoneId, command.settings));
}

function applyFoodPolicyCommand(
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

function applyBillCommand(
  world: WorldState,
  command: Extract<SimCommand, { type: 'addBill' | 'setBillTarget' | 'removeBill' }>,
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

function applyDesignationCommand(
  world: WorldState,
  command: Extract<SimCommand, { type: 'designateHarvest' | 'cancelDesignations' }>,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  if (command.type === 'designateHarvest') {
    const designated = designate(world.map, command.designation, command.tiles, config.map);
    let result = withMap(world, designated.map);
    for (const rejected of designated.rejected) {
      events.push({
        tick: result.tick,
        kind: 'designationRejected',
        causeKey: 'labor',
        payload: {
          designation: command.designation,
          x: rejected.tile.x,
          y: rejected.tile.y,
          reason: rejected.reason,
        },
      });
    }
    if (command.designation === 'forage') {
      // FOOD-20 / MAP-24: a bush still regrowing is rejected after the map checks pass; remove its designation.
      const regrowing = command.tiles.filter((pos) => {
        const tile = toIndex(result.map.width, pos.x, pos.y);
        if (tile < 0 || tile >= result.map.width * result.map.height) return false;
        if (world.map.designations[String(tile)] !== undefined) return false;
        const designation = result.map.designations[String(tile)];
        if (designation === undefined || designation.kind !== 'forage') return false;
        return !isBerryReady(world.berryRegrowByTile, tile, world.tick);
      });
      if (regrowing.length > 0) {
        result = withMap(result, cancelDesignations(result.map, regrowing).map);
        for (const pos of regrowing) {
          events.push({
            tick: result.tick,
            kind: 'designationRejected',
            causeKey: 'labor',
            payload: {
              designation: command.designation,
              x: pos.x,
              y: pos.y,
              reason: 'regrowing',
            },
          });
        }
      }
    }
    return result;
  }

  const cancelled = cancelDesignations(world.map, command.tiles);
  let result = withMap(world, cancelled.map);
  for (const tile of cancelled.removed) {
    const holder = result.reservations['designation:' + tile];
    if (holder !== undefined) result = cancelJob(result, holder);
  }
  return result;
}

/** Replaces one building in `map.buildingsById` (keeps the world / map object when it is unchanged). */
function withBuilding(world: WorldState, buildingId: BuildingId, building: BuildingInstance): WorldState {
  if (world.map.buildingsById[buildingId] === building) return world;
  return {
    ...world,
    map: { ...world.map, buildingsById: { ...world.map.buildingsById, [buildingId]: building } },
  };
}

function applyBuildingCommand(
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

function applyDebugSetWeather(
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

function applyWorkPriorityCommand(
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

function applySchedulePresetCommand(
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

/**
 * Stage 1 (WLD-12): applies commands in array order.
 * Rejected commands emit `commandRejected` and change nothing.
 */
export function applyCommands(
  world: WorldState,
  commands: readonly SimCommand[],
  config: SimConfig,
): CommandApplication {
  let result = world;
  const events: SimEventDraft[] = [];
  let skipTicks = 0;

  for (const command of commands) {
    switch (command.type) {
      case 'moveColonist':
        result = applyMoveColonist(result, command, config, events);
        break;
      case 'placeBlueprints':
      case 'cancelBlueprints':
      case 'undoLastPlacement':
        result = applyBlueprintCommand(result, command, config, events);
        break;
      case 'placeBuilding':
        result = applyPlaceBuilding(result, command, config, events);
        break;
      case 'createZone':
      case 'addZoneTiles':
      case 'removeZoneTiles':
      case 'deleteZone':
        result = applyZoneCommand(result, command, config, events);
        break;
      case 'setZoneSettings':
        result = applyZoneSettingsCommand(result, command, events);
        break;
      case 'setFoodPolicy':
      case 'setRationOverride':
        result = applyFoodPolicyCommand(result, command, events);
        break;
      case 'addBill':
      case 'setBillTarget':
      case 'removeBill':
        result = applyBillCommand(result, command, config, events);
        break;
      case 'designateHarvest':
      case 'cancelDesignations':
        result = applyDesignationCommand(result, command, config, events);
        break;
      case 'setBuildingEnabled':
      case 'setGeneratorOverdrive':
      case 'setGeneratorAutoRefuel':
      case 'designateRepair':
      case 'setTargetTemperature':
        result = applyBuildingCommand(result, command, config, events);
        break;
      case 'debugSetWeather':
        result = applyDebugSetWeather(result, command, config, events);
        break;
      case 'setWorkPriority':
        result = applyWorkPriorityCommand(result, command, config, events);
        break;
      case 'setSchedulePreset':
        result = applySchedulePresetCommand(result, command, events);
        break;
      case 'setSpeed':
        if (config.world.speedOptions.includes(command.speed)) {
          result = { ...result, speed: command.speed };
        } else {
          reject(result, command.type, 'invalidSpeed', events);
        }
        break;
      case 'togglePause':
        result = { ...result, paused: !result.paused };
        break;
      case 'debugAddResource': {
        const kind = command.resource;
        const current = result.storage[kind] ?? 0;
        const target = Math.max(0, current + command.amount);
        if (target === current) break;

        if (target < current) {
          result = { ...result, storage: { ...result.storage, [kind]: target } };
          break;
        }

        // WLD-90 / WLD-102: only what fits the hatch virtual slots is stored; the rest falls on the hatch tile in
        // `maxStack`-sized ground stacks.
        const room = hatchRoomFor(result, kind, config);
        const stored = Math.min(target, current + room);
        const overflow = target - stored;
        if (stored !== current) {
          result = { ...result, storage: { ...result.storage, [kind]: stored } };
        }
        const maxStack = config.item.items[kind].maxStack;
        const freshness = initialFreshness(kind, config.item);
        for (let left = overflow; left > 0; left -= maxStack) {
          result = dropItem(
            result,
            kind,
            Math.min(left, maxStack),
            result.map.hatchIndex,
            freshness,
          );
        }
        break;
      }
      case 'debugSkipTicks':
        if (Number.isInteger(command.ticks) && command.ticks >= 1) {
          skipTicks += command.ticks;
        } else {
          reject(result, command.type, 'invalidTicks', events);
        }
        break;
      case 'debugDamageColonist': {
        const health = result.healthById[command.colonistId];
        if (health === undefined) {
          reject(result, command.type, 'unknownColonist', events);
        } else {
          const damaged = applyDamage(health, command.part, command.amount, [], config.health);
          if (damaged !== health) {
            result = { ...result, healthById: { ...result.healthById, [command.colonistId]: damaged } };
          }
        }
        break;
      }
    }
  }

  return { world: result, events, skipTicks };
}
