import { applyDamage } from '../health';
import { initialFreshness } from '../items';
import {
  applyBlueprintCommand,
  applyUpgradeCommand,
  applyDesignationCommand,
  applyMoveColonist,
  applyPlaceBuilding,
  applyZoneCommand,
} from './commandMap';
import { applyCombatCommand } from './commandCombat';
import {
  applyBillCommand,
  applyBuildingCommand,
  applyDebugSetWeather,
  applyFoodPolicyCommand,
  applyResearchCommand,
  applySchedulePresetCommand,
  applyWorkPriorityCommand,
  applyZoneSettingsCommand,
} from './commandOps';
import { reject, type CommandApplication } from './commandUtils';
import { dropItem } from './jobPrimitives';
import { hatchRoomFor } from './supply';
import type { SimCommand, SimConfig, SimEventDraft, WorldState } from './types';

export type { CommandApplication } from './commandUtils';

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
      case 'upgradeStructures':
        result = applyUpgradeCommand(result, command, config, events);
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
        result = applyZoneSettingsCommand(result, command, config, events);
        break;
      case 'setFoodPolicy':
      case 'setRationOverride':
        result = applyFoodPolicyCommand(result, command, events);
        break;
      case 'addBill':
      case 'setBillTarget':
      case 'removeBill':
      case 'setBillMode':
      case 'moveBill':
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
      case 'setActiveResearch':
      case 'debugCompleteResearch':
        result = applyResearchCommand(result, command, config, events);
        break;
      // PR-W3-2A WLD-133~135 combat Commands (PR-R: setGate / clearGate 🗑).
      case 'assignFormationSlot':
      case 'clearFormationSlot':
      case 'musterBattleFormation':
      case 'dismissBattleFormation':
      case 'setColonistDrafted':
      case 'repositionDeployedColonist':
      case 'setShelterActive':
      case 'setCombatOutfit':
      case 'activateBaseSupport':
      case 'setAmmoKind':
        result = applyCombatCommand(result, command, config, events);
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
