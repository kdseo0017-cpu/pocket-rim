/**
 * PR-W3-2A combat Commands (WLD-133~135). SSOT: docs/spec/world.md §4-14.
 *
 * Stage 1 handlers: formation slots (WLD-133; PR-R: the gate commands are gone), muster · draft · shelter · outfit (WLD-134, ORD-30~49), base
 * support pulse · shared ammo (WLD-135). Rejections follow the commands.ts contract order; an unchanged result keeps
 * the same world object and emits nothing.
 */

import { activateDischargePulse, activateSpell, getSelfTendTicks } from '../combat';
import type { PulseTarget, SpellTarget } from '../combat/types';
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
import { buildOrdersGrid, readAmmoStock } from './combatWorld';
import { reject } from './commandUtils';
import { cancelJob, colonistStatus, isColonistAble } from './jobPrimitives';
import {
  ensureGearReturnForColonist,
  releaseGearImmediately,
  requestLever,
  startGearSwapForColonist,
} from './combatMoves';
import { getHighestLockerTier, hasCompletedCombatLocker, isGearReleaseImmediate } from './lockerWorld';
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
      | 'assignFormationSlot'
      | 'clearFormationSlot'
      | 'musterBattleFormation'
      | 'dismissBattleFormation'
      | 'setColonistDrafted'
      | 'repositionDeployedColonist'
      | 'setShelterActive'
      | 'setCombatOutfit'
      | 'activateBaseSupport'
      | 'activateSpell'
      | 'setColonistCover'
      | 'startSelfTend'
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


/** WLD-134 / 개편 R5 WLD-205: a colonist going off duty ends combat moves and returns the gear physically. */
function releaseFromDuty(world: WorldState, colonistId: ColonistId, config: SimConfig): WorldState {
  let result = world;
  const job = result.jobById[colonistId] ?? null;
  if (job !== null && (job.kind === 'move' || job.kind === 'gearSwap')) result = cancelJob(result, colonistId);
  if (result.combat.gearedById[colonistId] === true) {
    if (isGearReleaseImmediate(result, config, colonistId)) return releaseGearImmediately(result, colonistId, config);
    return ensureGearReturnForColonist(result, colonistId, config);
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
function withFormation(world: WorldState, next: WorldState['battleFormation'], config: SimConfig): WorldState {
  if (next === world.battleFormation) return world;
  const before = world.battleFormation.drafted;
  let result: WorldState = { ...world, battleFormation: next };
  for (const id of next.drafted) if (!before.includes(id)) result = takeOnDuty(result, id);
  for (const id of before) if (!next.drafted.includes(id)) result = releaseFromDuty(result, id, config);
  return result;
}

/** WLD-134 muster candidates: every colonist in colonistIds order (WLD-170 — nobody dies). */
export function musterCandidates(world: WorldState, config: SimConfig): MusterCandidate[] {
  const candidates: MusterCandidate[] = [];
  for (const id of world.colonistIds) {
    const health = world.healthById[id];
    if (health === undefined) continue;
    const status = colonistStatus(world, id, health, config);
    candidates.push({
      id,
      isPatient: status.incapacitated,
      // 개편 R5 ORD-70: the locker gear flag (WLD-201).
      geared: world.combat.gearedById[id] === true,
    });
  }
  return candidates;
}

/** 개편 R5: superseded by hasCompletedCombatLocker (lockerWorld.ts, LockerWorldApi) — kept for existing callers. */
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
      if (!hasCompletedCombatLocker(world, config)) {
        reject(world, command.type, 'noCombatLocker', events);
        return world;
      }
      // ORD-33: an active muster ignores the command and its options.
      if (world.battleFormation.active) return world;
      const next = musterBattleFormation(world.battleFormation, musterCandidates(world, config));
      let result = withFormation(world, next, config);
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
      // WLD-202: a switch command or a tier-2+ locker asks for the combat power lever.
      const effectiveSwitch = command.combatPowerSwitch || getHighestLockerTier(result, config) >= 2;
      if (effectiveSwitch && !result.combat.combatPowerMode) {
        result = requestLever(result, true, 'muster', config);
      }
      return result;
    }
    case 'dismissBattleFormation': {
      if (!world.battleFormation.active) return world;
      let result = withFormation(world, dismissBattleFormation(world.battleFormation), config);
      if (result.shelterLinkedToMuster) {
        result = { ...result, shelter: deactivateShelter(result.shelter), shelterLinkedToMuster: false };
      }
      // ORD-73 / WLD-202: restore the panel automatically.
      if (result.combat.combatPowerMode || result.combat.powerLever?.target === true) {
        result = requestLever(result, false, 'dismiss', config);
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
      if (command.drafted && !hasCompletedCombatLocker(world, config)) {
        reject(world, command.type, 'noCombatLocker', events);
        return world;
      }
      const next = setColonistDrafted(world.battleFormation, command.colonistId, command.drafted);
      if (next === world.battleFormation) return world;
      let result = withFormation(world, next, config);
      if (command.drafted) {
        // ORD-74: an individual draft also goes through the locker when not geared yet.
        if (result.combat.gearedById[command.colonistId] !== true) {
          result = startGearSwapForColonist(result, command.colonistId, config);
        }
        if (getHighestLockerTier(result, config) >= 2 && !result.combat.combatPowerMode) {
          result = requestLever(result, true, 'muster', config);
        }
      }
      return result;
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
      // 개편 R5 ORD-71: a manual reposition keeps needsGearSwap and never cancels a locker swap.
      return { ...world, battleFormation: next };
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
        const maxTier = Math.max(1, getHighestLockerTier(world, config));
        if (outfit.armor.some((armor) => (config.combatWorld.armorLockerTier[armor] ?? 1) > maxTier)) {
          reject(world, command.type, 'lockerTierLocked', events);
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
    case 'activateSpell': {
      const targets: SpellTarget[] = world.combat.enemies.map((enemy) => {
        const roster = config.combat.enemies[enemy.kind];
        return {
          id: enemy.id,
          faction: 'enemy',
          alive: enemy.health.hp > 0,
          tile: enemy.tile,
          tags: roster.tags,
          health: enemy.health,
          healthConfig: roster.healthScale === 1 ? config.health : {
            ...config.health,
            maxHp: config.health.maxHp * roster.healthScale,
          },
          stunnedUntilTick: enemy.stunnedUntilTick ?? 0,
          slowedUntilTick: enemy.slowedUntilTick ?? 0,
          disruptedUntilTick: enemy.disruptedUntilTick,
        };
      });
      const result = activateSpell(
        {
          map: world.map,
          width: world.map.width,
          kind: command.kind,
          aim: command.aim,
          cooldowns: world.combat.spellReadyAtTick,
          targets,
          tick: world.tick,
          reinforceFields: world.combat.reinforceFields,
          mapConfig: config.map,
          // 개편 R6 B-6 (ARCH-09): the derived grid (rebuilt in stage 2a on dirtyFlags.power) — recomputed only while
          // a map change this tick still leaves it stale.
          grid: world.map.dirtyFlags.power ? undefined : world.powerGrid,
        },
        { config: config.combat, powerConfig: config.power, buildConfig: config.build },
      );
      if (!result.ok) {
        reject(world, command.type, result.reason, events);
        return world;
      }
      events.push({ tick: world.tick, ...result.event, causeKey: 'combat' } as SimEventDraft);
      const byId = new Map(result.targets.map((t) => [t.id, t]));
      return {
        ...world,
        map: { ...world.map, buildingsById: result.buildingsById },
        combat: {
          ...world.combat,
          spellReadyAtTick: result.cooldowns,
          reinforceFields: result.reinforceFields,
          enemies: world.combat.enemies.map((enemy) => {
            const update = byId.get(enemy.id);
            return update === undefined
              ? enemy
              : {
                  ...enemy,
                  tile: update.tile,
                  health: update.health,
                  stunnedUntilTick: update.stunnedUntilTick,
                  slowedUntilTick: update.slowedUntilTick,
                  disruptedUntilTick: update.disruptedUntilTick,
                  // 개편 R6 CMB-81 (review B-4-2): a knocked-back enemy drops its old advance path and move progress,
                  // so it does not snap back to the path's next tile when the stun ends.
                  ...(update.tile !== enemy.tile ? { advancePath: [], moveProgress: 0 } : {}),
                };
          }),
        },
      };
    }
    case 'setColonistCover': {
      if (!world.colonistIds.includes(command.colonistId)) {
        reject(world, command.type, 'unknownColonist', events);
        return world;
      }
      if (!isColonistAble(world, command.colonistId, config)) {
        reject(world, command.type, 'colonistUnavailable', events);
        return world;
      }
      if (command.covered) {
        const pos = world.positionById[command.colonistId];
        const tile = pos === undefined ? -1 : Math.floor(pos.y) * world.map.width + Math.floor(pos.x);
        const kind = tile >= 0 && tile < world.map.width * world.map.height ? (world.map.structures.building[tile] ?? null) : null;
        const role = kind === null ? undefined : config.build.structures[kind].fortification;
        if (role !== 'rampart') {
          reject(world, command.type, 'notOnRampart', events);
          return world;
        }
      }
      if ((world.combat.coveredById[command.colonistId] === true) === command.covered) return world;
      return {
        ...world,
        combat: {
          ...world.combat,
          coveredById: { ...world.combat.coveredById, [command.colonistId]: command.covered },
        },
      };
    }
    case 'startSelfTend': {
      if (!world.colonistIds.includes(command.colonistId)) {
        reject(world, command.type, 'unknownColonist', events);
        return world;
      }
      if (!isColonistAble(world, command.colonistId, config)) {
        reject(world, command.type, 'colonistUnavailable', events);
        return world;
      }
      const health = world.healthById[command.colonistId];
      if (health === undefined || !(health.bleedRatePerHour > 0)) {
        reject(world, command.type, 'notBleeding', events);
        return world;
      }
      if (world.combat.selfTendById[command.colonistId] !== undefined) return world;
      const ticks = getSelfTendTicks(
        world.skillsById[command.colonistId]?.medicine ?? 0,
        config.ai.skill.maxLevel,
        config.combat,
      );
      return {
        ...world,
        combat: {
          ...world.combat,
          selfTendById: {
            ...world.combat.selfTendById,
            [command.colonistId]: {
              startedAtTick: world.tick,
              completeAtTick: world.tick + ticks,
              postureCovered: world.combat.coveredById[command.colonistId] === true,
            },
          },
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
