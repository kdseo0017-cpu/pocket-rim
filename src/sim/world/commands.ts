import { isRealtimeDue } from './hourly';
import { manualOff, runPower, refreshCoverage } from './realtime';
import { computeArmorProfile } from '../combat';
import { applyDamage } from '../health';
import { initialFreshness } from '../items';
import { nextFloat } from '../rng';
import {
  applyBlueprintCommand,
  applyUpgradeCommand,
  applyDesignationCommand,
  applyMoveColonist,
  applyPlaceBuilding,
} from './commandMap';
import { applyCombatCommand } from './commandCombat';
import { applyActivateRelay, rejectedByRelayLatch } from './relay';
import { applyAct1Command } from './act1World';
import { applyLockerCommand } from './commandLocker';
import { applyFieldCropCommand, applyMealTargetCommand, applyTileModuleCommand } from './commandFood';
import {
  applyBuildingCommand,
  applyDebugSetWeather,
  applyFoodPolicyCommand,
  applyResearchCommand,
  applyWorkPriorityCommand,
} from './commandOps';
import { reject, type CommandApplication } from './commandUtils';
import { colonistHealthContext, dropItem } from './jobPrimitives';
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
  let dispatch = false;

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
      case "setAllFoodPolicy":
      case "setAllActivityPolicy":
      case "setActivityPolicy":
      case 'setFoodPolicy':
        result = applyFoodPolicyCommand(result, command, config, events);
        break;
      case 'setFieldCrop':
        result = applyFieldCropCommand(result, command, config, events);
        break;
      case 'setTileModuleEnabled': {
        const next = applyTileModuleCommand(result, command, config, events);
        if (next !== result) {
          result = next;
          dispatch = true;
        }
        break;
      }
      case 'setMealTarget':
        result = applyMealTargetCommand(result, command, config, events);
        break;
      case 'designateHarvest':
      case 'cancelDesignations':
        // 개편 R7 WLD-242: a latched relay is never demolished / deconstructed.
        if (rejectedByRelayLatch(result, command, config, events)) break;
        result = applyDesignationCommand(result, command, config, events);
        break;
      // 개편 R7 WLD-241 the relay [가동] (switches it on → one dispatch-only power evaluation, like setBuildingEnabled).
      case 'activateRelay': {
        const next = applyActivateRelay(result, command, config, events);
        if (next !== result) {
          result = next;
          dispatch = true;
        }
        break;
      }
      // 개편 R7 WLD-264 / 265.
      case 'tradeCaravan':
      case 'orderEmergencyPod':
        result = applyAct1Command(result, command, config, events);
        break;
      case 'setBuildingEnabled':
      case 'setGeneratorOverdrive':
      case 'setGeneratorAutoRefuel':
      case 'designateRepair': {
        // 개편 R7 WLD-242: the relay switches on only by [가동] and never off after it.
        if (rejectedByRelayLatch(result, command, config, events)) break;
        const next = applyBuildingCommand(result, command, config, events);
        if (next !== result) {
          const off =
            command.type === 'setBuildingEnabled' &&
            !command.enabled &&
            config.build.buildings[next.map.buildingsById[command.buildingId]!.kind].dynamicLoad === 'hvac';
          result = off ? manualOff(result, next, config) : next;
          dispatch = true;
        }
        break;
      }
      case 'debugSetWeather': {
        const next = applyDebugSetWeather(result, command, config, events);
        if (next !== result) {
          result = refreshCoverage(next, config);
          dispatch = true;
        }
        break;
      }
      case 'setWorkPriority':
        result = applyWorkPriorityCommand(result, command, config, events);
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
      case 'activateSpell':
      case 'setColonistCover':
      case 'startSelfTend':
      case 'setAmmoKind':
        result = applyCombatCommand(result, command, config, events);
        break;
      case 'toggleCombatPower':
      case 'placeRelocation':
      case 'upgradeHub':
      case 'setLockerCraft':
        result = applyLockerCommand(result, command, config, events);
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
          result = dropItem(result, kind, Math.min(left, maxStack), result.map.hatchIndex, freshness);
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
          // WLD-172 (overhaul R1): amount + damage kind; the colonist's slot armour; one combat-stream injury roll.
          const roll = nextFloat(result.rng.combat);
          const armor = computeArmorProfile(result.combat.colonistById[command.colonistId]?.armor ?? [], config.combat);
          const damaged = applyDamage(
            health,
            { amount: command.amount, kind: command.damageKind, armor: armor.slotPhysical, injuryRoll: roll.value },
            [],
            colonistHealthContext(result, command.colonistId),
            config.health,
          );
          result = {
            ...result,
            rng: { ...result.rng, combat: roll.rng },
            healthById:
              damaged === health ? result.healthById : { ...result.healthById, [command.colonistId]: damaged },
          };
        }
        break;
      }
    }
  }

  // Evaluate the final switch positions once. A scheduled dispatch already sees them.
  const integratesNow = (!result.paused || skipTicks > 0) && isRealtimeDue(result.tick, 'power', config.world);
  if (dispatch && !integratesNow) {
    result = runPower(result, config, events, 'dispatchOnly');
  }
  return { world: result, events, skipTicks };
}
