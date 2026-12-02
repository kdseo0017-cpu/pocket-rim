import { applyDamage } from '../health';
import { initialFreshness } from '../items';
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
  toIndex,
  toTilePos,
  undoLastPlacement,
} from '../map';
import { findPath } from '../pathfinding';
import type {
  CommandRejectReason,
  SimCommand,
  SimCommandType,
  SimConfig,
  SimEventDraft,
  WorldState,
} from './types';
import { cancelJob, dropItem, isColonistAble, tileOf, withMap } from './jobs';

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

function applyDesignationCommand(
  world: WorldState,
  command: Extract<SimCommand, { type: 'designateHarvest' | 'cancelDesignations' }>,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  if (command.type === 'designateHarvest') {
    const designated = designate(world.map, command.designation, command.tiles, config.map);
    const result = withMap(world, designated.map);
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
      case 'designateHarvest':
      case 'cancelDesignations':
        result = applyDesignationCommand(result, command, config, events);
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
        const current = result.storage[command.resource] ?? 0;
        const value = Math.max(0, current + command.amount);
        if (value !== current) {
          result = { ...result, storage: { ...result.storage, [command.resource]: value } };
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
