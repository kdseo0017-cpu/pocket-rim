/**
 * PR-W3-2A combat Commands (WLD-133~135). SSOT: docs/spec/world.md §4-14.
 *
 * Stage 1 handlers: gate / formation slots (WLD-133), muster · draft · shelter · outfit (WLD-134, ORD-30~49), base
 * support pulse · shared ammo (WLD-135). Rejections follow the commands.ts contract order; an unchanged result keeps
 * the same world object and emits nothing.
 */

import { activateDischargePulse, buildCombatGrid, evaluateGate } from '../combat';
import type { PulseTarget } from '../combat/types';
import { AMMO_KIND_IDS } from '../combat/types';
import { isTilePassable, toIndex } from '../map';
import type { TilePos } from '../map/types';
import {
  activateShelter,
  assignFormationSlot,
  clearFormationSlot,
  deactivateShelter,
  dismissBattleFormation,
  musterBattleFormation,
  repositionDeployedColonist,
  setColonistDrafted,
} from '../orders';
import type { MusterCandidate } from '../orders/types';
import { buildOrdersGrid, readAmmoStock, withoutCombatNav } from './combatWorld';
import { reject } from './commandUtils';
import { cancelJob, colonistStatus, isColonistAble } from './jobPrimitives';
import type {
  ColonistCombatState,
  ColonistId,
  CombatOutfit,
  SimCommand,
  SimConfig,
  SimEventDraft,
  WorldState,
} from './types';

type CombatCommand = Extract<
  SimCommand,
  {
    type:
      | 'setGate'
      | 'clearGate'
      | 'assignFormationSlot'
      | 'clearFormationSlot'
      | 'musterBattleFormation'
      | 'dismissBattleFormation'
      | 'setColonistDrafted'
      | 'repositionDeployedColonist'
      | 'setShelterActive'
      | 'setCombatOutfit'
      | 'activateBaseSupport'
      | 'setAmmoKind';
  }
>;

function inBounds(world: WorldState, tile: TilePos): boolean {
  const { x, y } = tile;
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < world.map.width && y < world.map.height;
}

function isPassableTile(world: WorldState, tile: TilePos, config: SimConfig): boolean {
  return inBounds(world, tile) && isTilePassable(world.map, toIndex(world.map.width, tile.x, tile.y), config.map, config.build);
}

function sameOutfit(state: ColonistCombatState, outfit: CombatOutfit): boolean {
  return (
    state.weapon === outfit.weapon &&
    state.armor.length === outfit.armor.length &&
    state.armor.every((armor, i) => armor === outfit.armor[i])
  );
}

/** WLD-134 a colonist going off duty: the combat move / gear swap ends (the outfit stays as worn). */
function releaseFromDuty(world: WorldState, colonistId: ColonistId): WorldState {
  let result = world;
  const job = result.jobById[colonistId] ?? null;
  if (job !== null && job.kind === 'move') result = cancelJob(result, colonistId);
  const combat = result.combat.colonistById[colonistId];
  if (combat !== undefined && combat.gearSwapTicksLeft !== null) {
    result = withColonistCombat(result, colonistId, { ...combat, gearSwapTicksLeft: null });
  }
  return result;
}

/** WLD-134 a colonist going on duty: the running job / reservation is released (WLD-51). */
function takeOnDuty(world: WorldState, colonistId: ColonistId): WorldState {
  return cancelJob(world, colonistId);
}

function withColonistCombat(world: WorldState, colonistId: ColonistId, state: ColonistCombatState): WorldState {
  return {
    ...world,
    combat: { ...world.combat, colonistById: { ...world.combat.colonistById, [colonistId]: state } },
  };
}

/** Applies a new battle-formation state and moves every colonist whose drafted flag changed on / off duty. */
function withFormation(world: WorldState, next: WorldState['battleFormation']): WorldState {
  if (next === world.battleFormation) return world;
  const before = world.battleFormation.drafted;
  let result: WorldState = { ...world, battleFormation: next };
  for (const id of next.drafted) if (!before.includes(id)) result = takeOnDuty(result, id);
  for (const id of before) if (!next.drafted.includes(id)) result = releaseFromDuty(result, id);
  return result;
}

/** WLD-134 muster candidates: living colonists in colonistIds order. */
export function musterCandidates(world: WorldState, config: SimConfig): MusterCandidate[] {
  const candidates: MusterCandidate[] = [];
  for (const id of world.colonistIds) {
    const health = world.healthById[id];
    if (health === undefined) continue;
    const status = colonistStatus(health, config);
    if (!status.alive) continue;
    const combat = world.combat.colonistById[id];
    const outfit = combat?.combatOutfit ?? null;
    candidates.push({
      id,
      isPatient: status.incapacitated,
      hasCombatOutfit: combat !== undefined && outfit !== null && !sameOutfit(combat, outfit),
    });
  }
  return candidates;
}

export function hasCombatLocker(world: WorldState, config: SimConfig): boolean {
  return Object.values(world.map.buildingsById).some((b) => config.combatWorld.lockerKinds.includes(b.kind));
}

/** WLD-134 personal smoke loading at the muster tick: deployed colonists (colonistIds order) while stock lasts. */
function loadPersonalSmoke(world: WorldState, config: SimConfig): WorldState {
  let result = world;
  const deployed = new Set(result.battleFormation.deployment.map((d) => d.colonistId));
  for (const id of result.colonistIds) {
    if (!deployed.has(id)) continue;
    const combat = result.combat.colonistById[id];
    if (combat === undefined || combat.smokeCharges >= config.combatWorld.smokeSlotCapacity) continue;
    const stock = result.storage.emergencySmoke ?? 0;
    if (stock < 1) break;
    result = withColonistCombat(
      { ...result, storage: { ...result.storage, emergencySmoke: stock - 1 } },
      id,
      { ...combat, smokeCharges: combat.smokeCharges + 1 },
    );
  }
  return result;
}

/** WLD-134 outfit validity: unknown kinds → invalidOutfit; a locked research node → researchLocked. */
function outfitRejection(world: WorldState, outfit: CombatOutfit, config: SimConfig): 'invalidOutfit' | 'researchLocked' | null {
  const table = config.combatWorld.outfitResearch;
  const nodes = [table.weapons[outfit.weapon], ...outfit.armor.map((armor) => table.armor[armor])];
  if (nodes.some((node) => node === undefined)) return 'invalidOutfit';
  for (const node of nodes) {
    if (node !== null && node !== undefined && !world.research.completed.includes(node)) return 'researchLocked';
  }
  return null;
}

export function applyCombatCommand(
  world: WorldState,
  command: CombatCommand,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  switch (command.type) {
    case 'setGate': {
      if (!inBounds(world, command.tile)) {
        reject(world, command.type, 'outOfBounds', events);
        return world;
      }
      const tile = toIndex(world.map.width, command.tile.x, command.tile.y);
      const grid = buildCombatGrid(world.map, config.map, config.build, config.combat);
      const gate = { tile, outward: command.outward };
      if (!evaluateGate(grid, gate, config.combat).valid) {
        reject(world, command.type, 'invalidGate', events);
        return world;
      }
      const current = world.combat.gate;
      if (current !== null && current.tile === tile && current.outward === command.outward) return world;
      // WLD-132: the goal tiles changed — a raid rebuilds its combat nav on the next stage 2.
      return withoutCombatNav({ ...world, combat: { ...world.combat, gate } });
    }
    case 'clearGate':
      if (world.combat.gate === null) return world;
      return withoutCombatNav({ ...world, combat: { ...world.combat, gate: null } });
    case 'assignFormationSlot': {
      if (!world.colonistIds.includes(command.colonistId)) {
        reject(world, command.type, 'unknownColonist', events);
        return world;
      }
      if (!isPassableTile(world, command.tile, config)) {
        reject(world, command.type, 'invalidTile', events);
        return world;
      }
      const next = assignFormationSlot(world.battleFormation, command.colonistId, command.tile);
      return next === world.battleFormation ? world : { ...world, battleFormation: next };
    }
    case 'clearFormationSlot': {
      if (!world.colonistIds.includes(command.colonistId)) {
        reject(world, command.type, 'unknownColonist', events);
        return world;
      }
      const next = clearFormationSlot(world.battleFormation, command.colonistId);
      return next === world.battleFormation ? world : { ...world, battleFormation: next };
    }
    case 'musterBattleFormation': {
      // ORD-33: an active muster ignores the command and its options.
      if (world.battleFormation.active) return world;
      const next = musterBattleFormation(
        world.battleFormation,
        musterCandidates(world, config),
        { hasCombatLocker: hasCombatLocker(world, config) },
        { skipGearSwap: command.skipGearSwap },
      );
      let result = withFormation(world, next);
      if (!result.battleFormation.active) return result;
      result = loadPersonalSmoke(result, config);
      // ORD-49: the evacuation is linked only when this muster switched an inactive shelter order on.
      if (command.evacuateNonCombatants && !result.shelter.active) {
        result = {
          ...result,
          shelter: activateShelter(result.shelter, buildOrdersGrid(result.map, config)),
          shelterLinkedToMuster: true,
        };
      }
      return result;
    }
    case 'dismissBattleFormation': {
      if (!world.battleFormation.active) return world;
      let result = withFormation(world, dismissBattleFormation(world.battleFormation));
      if (result.shelterLinkedToMuster) {
        result = { ...result, shelter: deactivateShelter(result.shelter), shelterLinkedToMuster: false };
      }
      return result;
    }
    case 'setColonistDrafted': {
      if (!world.colonistIds.includes(command.colonistId)) {
        reject(world, command.type, 'unknownColonist', events);
        return world;
      }
      if (!isColonistAble(world, command.colonistId, config)) {
        reject(world, command.type, 'colonistUnavailable', events);
        return world;
      }
      return withFormation(world, setColonistDrafted(world.battleFormation, command.colonistId, command.drafted));
    }
    case 'repositionDeployedColonist': {
      if (!world.colonistIds.includes(command.colonistId)) {
        reject(world, command.type, 'unknownColonist', events);
        return world;
      }
      if (!isColonistAble(world, command.colonistId, config)) {
        reject(world, command.type, 'colonistUnavailable', events);
        return world;
      }
      if (!isPassableTile(world, command.tile, config)) {
        reject(world, command.type, 'invalidTile', events);
        return world;
      }
      const next = repositionDeployedColonist(world.battleFormation, command.colonistId, command.tile);
      if (next === world.battleFormation) return world;
      // ORD-36: the move cancels a pending gear swap and re-routes to the new tile (stage 3 issues the new path).
      return releaseFromDuty({ ...world, battleFormation: next }, command.colonistId);
    }
    case 'setShelterActive': {
      const shelter = command.active
        ? activateShelter(world.shelter, buildOrdersGrid(world.map, config))
        : deactivateShelter(world.shelter);
      // ORD-49: a manual toggle always breaks the muster link.
      if (shelter === world.shelter && !world.shelterLinkedToMuster) return world;
      return { ...world, shelter, shelterLinkedToMuster: false };
    }
    case 'setCombatOutfit': {
      const combat = world.combat.colonistById[command.colonistId];
      if (!world.colonistIds.includes(command.colonistId) || combat === undefined) {
        reject(world, command.type, 'unknownColonist', events);
        return world;
      }
      const outfit = command.outfit;
      if (outfit !== null) {
        const reason = outfitRejection(world, outfit, config);
        if (reason !== null) {
          reject(world, command.type, reason, events);
          return world;
        }
      }
      const stored = outfit === null ? null : { weapon: outfit.weapon, armor: [...outfit.armor] };
      if (JSON.stringify(stored) === JSON.stringify(combat.combatOutfit)) return world;
      return withColonistCombat(world, command.colonistId, { ...combat, combatOutfit: stored });
    }
    case 'activateBaseSupport': {
      if (!inBounds(world, command.center)) {
        reject(world, command.type, 'outOfBounds', events);
        return world;
      }
      const targets: PulseTarget[] = world.combat.enemies.map((enemy) => ({
        id: enemy.id,
        faction: 'enemy',
        alive: true,
        tile: enemy.tile,
        tags: config.combat.enemies[enemy.kind].tags,
        disruptedUntilTick: enemy.disruptedUntilTick,
      }));
      const result = activateDischargePulse(
        {
          map: world.map,
          width: world.map.width,
          kind: command.kind,
          centerTile: toIndex(world.map.width, command.center.x, command.center.y),
          cooldowns: world.combat.supportReadyAtTick,
          targets,
          tick: world.tick,
        },
        { config: config.combat, powerConfig: config.power, buildConfig: config.build },
      );
      if (!result.ok) {
        reject(world, command.type, result.reason, events);
        return world;
      }
      const disrupted = new Map(result.disrupted.map((d) => [d.id, d.disruptedUntilTick]));
      events.push({ tick: world.tick, ...result.event, causeKey: 'combat' } as SimEventDraft);
      return {
        ...world,
        map: { ...world.map, buildingsById: result.buildingsById },
        combat: {
          ...world.combat,
          supportReadyAtTick: result.cooldowns,
          enemies: world.combat.enemies.map((enemy) => {
            const until = disrupted.get(enemy.id);
            return until === undefined ? enemy : { ...enemy, disruptedUntilTick: until };
          }),
        },
      };
    }
    case 'setAmmoKind':
      if (!AMMO_KIND_IDS.includes(command.ammo)) {
        reject(world, command.type, 'invalidAmmo', events);
        return world;
      }
      if (config.combat.ammo[command.ammo].stocked && readAmmoStock(world.combat, command.ammo) < 1) {
        reject(world, command.type, 'ammoOutOfStock', events);
        return world;
      }
      if (world.combat.ammoKind === command.ammo) return world;
      return { ...world, combat: { ...world.combat, ammoKind: command.ammo } };
  }
}
