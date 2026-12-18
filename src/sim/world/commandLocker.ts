/**
 * 개편 R5 locker hub Commands (WLD-200 / 202 / 206): power toggle request, relocation, hub upgrade, locker craft slots.
 */

import { placeHubUpgradeBlueprint, placeRelocationBlueprint, toTilePos } from '../map';
import type { BuildingStateValue } from '../map/types';
import { isBuildingUnlocked } from '../research';
import { hasCompletedPowerPanel, readLockerCraftSlots } from './lockerWorld';
import { requestLever } from './combatMoves';
import { cancelJob, withMap } from './jobPrimitives';
import { reject } from './commandUtils';
import { LOCKER_RECIPE_IDS } from './types/config';
import type { SimCommand, SimConfig, SimEventDraft, WorldState } from './types';

type LockerCommand = Extract<
  SimCommand,
  { type: 'toggleCombatPower' | 'placeRelocation' | 'upgradeHub' | 'setLockerCraft' }
>;

export function applyLockerCommand(
  world: WorldState,
  command: LockerCommand,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  switch (command.type) {
    case 'toggleCombatPower': {
      if (!hasCompletedPowerPanel(world, config)) {
        reject(world, command.type, 'noPowerPanel', events);
        return world;
      }
      const pending = world.combat.powerLever;
      if (command.on === world.combat.combatPowerMode && pending === null) return world;
      if (pending !== null && command.on === pending.target) return world;
      return requestLever(world, command.on, 'manual', config);
    }
    case 'placeRelocation': {
      const building = world.map.buildingsById[command.buildingId];
      if (building === undefined) {
        reject(world, command.type, 'unknownBuilding', events);
        return world;
      }
      const placed = placeRelocationBlueprint(
        world.map,
        command.buildingId,
        { x: command.x, y: command.y },
        command.rotation,
        config.map,
        config.build,
      );
      if (placed.rejected !== null) {
        reject(world, command.type, placed.rejected, events);
        return world;
      }
      const result = withMap(world, placed.map);
      const bp = result.map.blueprints[placed.placed!];
      if (bp !== undefined) {
        const pos = toTilePos(result.map.width, bp.tile);
        events.push({
          tick: result.tick,
          kind: 'blueprintPlaced',
          causeKey: 'labor',
          payload: { structure: bp.kind, x: pos.x, y: pos.y },
        });
      }
      return result;
    }
    case 'upgradeHub': {
      const building = world.map.buildingsById[command.buildingId];
      if (building === undefined) {
        reject(world, command.type, 'unknownBuilding', events);
        return world;
      }
      const placed = placeHubUpgradeBlueprint(
        world.map,
        command.buildingId,
        { powerPanelCompleted: hasCompletedPowerPanel(world, config) },
        config.build,
      );
      if (placed.rejected !== null) {
        reject(world, command.type, placed.rejected, events);
        return world;
      }
      const result = withMap(world, placed.map);
      const bp = result.map.blueprints[placed.placed!];
      if (bp !== undefined) {
        const pos = toTilePos(result.map.width, bp.tile);
        events.push({
          tick: result.tick,
          kind: 'blueprintPlaced',
          causeKey: 'labor',
          payload: { structure: bp.kind, x: pos.x, y: pos.y },
        });
      }
      return result;
    }
    case 'setLockerCraft': {
      const building = world.map.buildingsById[command.buildingId];
      if (building === undefined) {
        reject(world, command.type, 'unknownBuilding', events);
        return world;
      }
      if (!config.combatWorld.lockerKinds.includes(building.kind)) {
        reject(world, command.type, 'notApplicable', events);
        return world;
      }
      if (!Number.isInteger(command.slot) || (command.slot !== 0 && command.slot !== 1)) {
        reject(world, command.type, 'invalidSlot', events);
        return world;
      }
      const slot = command.slot as 0 | 1;
      if (command.recipe !== null && !(LOCKER_RECIPE_IDS as readonly string[]).includes(command.recipe)) {
        reject(world, command.type, 'invalidRecipe', events);
        return world;
      }
      const maxCount = config.combatWorld.lockerCraft.maxCount;
      if (!Number.isInteger(command.count) || command.count < 0 || command.count > maxCount) {
        reject(world, command.type, 'invalidCount', events);
        return world;
      }
      const empty = command.recipe === null || command.count === 0;
      if (!empty) {
        const recipeSpec = config.combatWorld.lockerCraft.recipes[command.recipe as keyof typeof config.combatWorld.lockerCraft.recipes];
        const node = recipeSpec.research;
        if (node !== null && !isBuildingUnlocked(world.research, node)) {
          reject(world, command.type, 'researchLocked', events);
          return world;
        }
      }

      const oldSlot = readLockerCraftSlots(building)[slot];
      const newRecipe = empty ? null : command.recipe;
      const newCount = empty ? 0 : command.count;
      const sameRecipe = newRecipe !== null && oldSlot.recipe === newRecipe;
      const newWorkDone = sameRecipe ? oldSlot.workDone : 0;
      const changed =
        oldSlot.recipe !== newRecipe || oldSlot.count !== newCount || oldSlot.workDone !== newWorkDone;
      const reservationKey = `craftSlot:${command.buildingId}:${slot}`;
      const holder = world.reservations[reservationKey];
      const cancelHolder = holder !== undefined && (newRecipe === null || oldSlot.recipe !== newRecipe);

      if (!changed && !cancelHolder) return world;

      let result = world;
      if (oldSlot.workDone > 0 && oldSlot.recipe !== null && oldSlot.recipe !== newRecipe) {
        const oldRecipe = config.combatWorld.lockerCraft.recipes[oldSlot.recipe];
        if (oldRecipe !== undefined) {
          const storage = { ...result.storage } as Record<string, number>;
          for (const [kind, amountRaw] of Object.entries(oldRecipe.input)) {
            const amount = amountRaw ?? 0;
            if (amount > 0) storage[kind] = (storage[kind] ?? 0) + amount;
          }
          result = { ...result, storage: storage as WorldState['storage'] };
        }
      }
      if (cancelHolder && holder !== undefined) result = cancelJob(result, holder);

      const current = result.map.buildingsById[command.buildingId] ?? building;
      const state: Record<string, BuildingStateValue> = {
        ...current.state,
        [`craft${slot}Recipe`]: newRecipe,
        [`craft${slot}Count`]: newCount,
        [`craft${slot}WorkDone`]: newWorkDone,
      };
      const map = {
        ...result.map,
        buildingsById: {
          ...result.map.buildingsById,
          [command.buildingId]: { ...current, state },
        },
      };
      result = withMap(result, map);
      return result;
    }
  }
}
