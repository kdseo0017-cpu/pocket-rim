/**
 * 개편 R5 locker / power-lever stage-4 actions (WLD-202 / 203 / 205 / 206). SSOT: docs/spec/world.md §4-22.
 */

import { getAccessTiles, getHubTier, toTilePos } from '../map';
import type { BuildingInstance } from '../map/types';
import { isCombatLockerPowered } from '../power';
import { findPathToAny } from '../pathfinding';
import { clearGearSwap, buildingFootprint, setColonistGear } from './combatMoves';
import { cancelJob, colonistInjuryEffect, setJob, setMovementPath, tileOf } from './jobPrimitives';
import { isLockerCraftPaused, readLockerCraftSlots } from './lockerWorld';
import { getColonistNeedsEffects } from './needsWorld';
import { domesticMultiplier, runPower } from './realtime';
import { trainSkill } from './skillsWorld';
import { getWorkSpeedWithModifiers } from './speeds';
import { storageRackStacks } from './supply';
import type {
  ColonistId,
  GearReturnJob,
  GearSwapJob,
  LockerCraftJob,
  OperateLeverJob,
  SimConfig,
  SimEventDraft,
  WorldState,
} from './types';

function goalsForBuilding(world: WorldState, building: BuildingInstance | undefined, config: SimConfig): readonly number[] | null {
  if (building === undefined) return null;
  const footprint = buildingFootprint(world, building, config);
  return getAccessTiles(world.map, footprint, config.map, config.build);
}

/** Retries the path when a travel job stands with an empty path, not yet at its goal. */
function ensureTravelPath(
  world: WorldState,
  colonistId: ColonistId,
  goals: readonly number[],
): { readonly world: WorldState; readonly arrived: boolean } {
  const here = tileOf(world, colonistId);
  if (goals.includes(here)) return { world, arrived: true };
  const path = findPathToAny(world.nav, here, goals);
  if (path.length === 0) return { world, arrived: false };
  return { world: setMovementPath(world, colonistId, path), arrived: false };
}

// ---------------------------------------------------------------------------
// Travel arrival
// ---------------------------------------------------------------------------

export function arriveOperateLever(
  world: WorldState,
  colonistId: ColonistId,
  job: OperateLeverJob,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  const panel = world.map.buildingsById[job.panelId];
  const goals = goalsForBuilding(world, panel, config);
  if (panel === undefined || goals === null) return cancelJob(world, colonistId);
  const check = ensureTravelPath(world, colonistId, goals);
  if (!check.arrived) return check.world;
  return advanceLever({ ...check.world, jobById: { ...check.world.jobById, [colonistId]: { ...job, stage: 'work', workDone: 0 } } }, colonistId, { ...job, stage: 'work', workDone: 0 }, config, tick, events, 1);
}

export function arriveGearSwap(
  world: WorldState,
  colonistId: ColonistId,
  job: GearSwapJob,
  config: SimConfig,
): WorldState {
  const locker = world.map.buildingsById[job.lockerId];
  const goals = goalsForBuilding(world, locker, config);
  if (locker === undefined || goals === null) return cancelJob(world, colonistId);
  const check = ensureTravelPath(world, colonistId, goals);
  if (!check.arrived) return check.world;
  if (!canSwapLocker(check.world, colonistId, job.lockerId, config)) {
    return setJob(check.world, colonistId, { ...job, stage: 'wait', workDone: 0 });
  }
  return advanceGearSwap({ ...check.world, jobById: { ...check.world.jobById, [colonistId]: { ...job, stage: 'swap', workDone: 0 } } }, colonistId, { ...job, stage: 'swap', workDone: 0 }, config, 1);
}

export function arriveGearReturn(
  world: WorldState,
  colonistId: ColonistId,
  job: GearReturnJob,
  config: SimConfig,
): WorldState {
  const locker = world.map.buildingsById[job.lockerId];
  const goals = goalsForBuilding(world, locker, config);
  if (locker === undefined || goals === null) return cancelJob(world, colonistId);
  const check = ensureTravelPath(world, colonistId, goals);
  if (!check.arrived) return check.world;
  return advanceGearReturn({ ...check.world, jobById: { ...check.world.jobById, [colonistId]: { ...job, stage: 'work', workDone: 0 } } }, colonistId, { ...job, stage: 'work', workDone: 0 }, config, 1);
}

export function arriveLockerCraft(
  world: WorldState,
  colonistId: ColonistId,
  job: LockerCraftJob,
  config: SimConfig,
): WorldState {
  const locker = world.map.buildingsById[job.lockerId];
  const goals = goalsForBuilding(world, locker, config);
  if (locker === undefined || goals === null) return cancelJob(world, colonistId);
  if (isLockerCraftPaused(world)) return cancelJob(world, colonistId);
  const slot = readLockerCraftSlots(locker)[job.slot];
  if (slot.recipe === null || slot.count <= 0) return cancelJob(world, colonistId);
  const check = ensureTravelPath(world, colonistId, goals);
  if (!check.arrived) return check.world;
  return setJob(check.world, colonistId, { ...job, stage: 'work' });
}

// ---------------------------------------------------------------------------
// Work stages
// ---------------------------------------------------------------------------

function canSwapLocker(world: WorldState, _colonistId: ColonistId, lockerId: number, config: SimConfig): boolean {
  const locker = world.map.buildingsById[lockerId];
  if (locker === undefined) return false;
  // Imported lazily to keep the pure query module's dependency direction simple.
  return canSwapAt(world, config, lockerId);
}

import { canSwapAtLocker as canSwapAt } from './lockerWorld';

function advanceLever(
  world: WorldState,
  colonistId: ColonistId,
  job: OperateLeverJob,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
  add: number,
): WorldState {
  const panel = world.map.buildingsById[job.panelId];
  if (panel === undefined) return cancelJob(world, colonistId);
  const workDone = job.workDone + add;
  if (workDone < config.combatWorld.leverTicks) {
    return setJob(world, colonistId, { ...job, stage: 'work', workDone });
  }
  const request = world.combat.powerLever;
  if (request === null) return cancelJob(world, colonistId);
  const on = request.target;
  let result = cancelJob(world, colonistId);
  result = {
    ...result,
    combat: { ...result.combat, combatPowerMode: on, powerLever: null },
  };
  const pos = toTilePos(result.map.width, panel.anchorTile);
  events.push({
    tick,
    kind: 'combatPowerSwitched',
    causeKey: 'power',
    payload: { on, x: pos.x, y: pos.y },
  });
  // PWR-73: re-evaluate the grid immediately (no integration).
  return runPower(result, config, events, 'dispatchOnly');
}

function advanceGearSwap(
  world: WorldState,
  colonistId: ColonistId,
  job: GearSwapJob,
  config: SimConfig,
  add: number,
): WorldState {
  if (world.map.buildingsById[job.lockerId] === undefined) return cancelJob(world, colonistId);
  const workDone = job.workDone + add;
  if (workDone < config.combatWorld.gearSwapTicks) {
    return setJob(world, colonistId, { ...job, stage: 'swap', workDone });
  }
  const cs = world.combat.colonistById[colonistId];
  if (cs === undefined) return cancelJob(world, colonistId);
  const loadout = config.combatWorld.colonistLoadout;
  const outfit = cs.combatOutfit;
  const weapon = outfit !== null ? outfit.weapon : loadout.weapon;
  const armor = outfit !== null ? outfit.armor : loadout.armor;
  let result = cancelJob(world, colonistId);
  result = setColonistGear(result, colonistId, weapon, armor, true);
  result = clearGearSwap(result, colonistId);
  return result;
}

function advanceGearReturn(
  world: WorldState,
  colonistId: ColonistId,
  job: GearReturnJob,
  config: SimConfig,
  add: number,
): WorldState {
  if (world.map.buildingsById[job.lockerId] === undefined) return cancelJob(world, colonistId);
  const workDone = job.workDone + add;
  if (workDone < config.combatWorld.gearReturnTicks) {
    return setJob(world, colonistId, { ...job, stage: 'work', workDone });
  }
  const loadout = config.combatWorld.colonistLoadout;
  let result = cancelJob(world, colonistId);
  result = setColonistGear(result, colonistId, loadout.weapon, loadout.armor, false);
  return result;
}

export function workOperateLever(
  world: WorldState,
  colonistId: ColonistId,
  job: OperateLeverJob,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  return advanceLever(world, colonistId, job, config, tick, events, 1);
}

export function workGearSwap(
  world: WorldState,
  colonistId: ColonistId,
  job: GearSwapJob,
  config: SimConfig,
): WorldState {
  if (world.map.buildingsById[job.lockerId] === undefined) return cancelJob(world, colonistId);
  if (job.stage === 'wait') {
    if (!canSwapAt(world, config, job.lockerId)) return world;
    return advanceGearSwap(world, colonistId, { ...job, stage: 'swap', workDone: 0 }, config, 1);
  }
  if (job.stage === 'swap') return advanceGearSwap(world, colonistId, job, config, 1);
  return cancelJob(world, colonistId);
}

export function workGearReturn(
  world: WorldState,
  colonistId: ColonistId,
  job: GearReturnJob,
  config: SimConfig,
): WorldState {
  return advanceGearReturn(world, colonistId, job, config, 1);
}

// ---------------------------------------------------------------------------
// Locker crafting (WLD-206)
// ---------------------------------------------------------------------------

/** WLD-192 remote input deduction: hatch storage first, then storage-rack ground stacks (shelf index order). */
function takeRemoteInputs(world: WorldState, input: Readonly<Partial<Record<string, number>>>): WorldState | null {
  for (const [kind, needRaw] of Object.entries(input)) {
    const need = needRaw ?? 0;
    if (!(need > 0)) continue;
    let available = world.storage[kind as keyof WorldState['storage']] ?? 0;
    for (const stack of storageRackStacks(world, kind as never)) available += stack.amount;
    if (available < need) return null;
  }
  let storage: Record<string, number> | null = null;
  let items: WorldState['items'] | null = null;
  let remainingItems: Record<string, import('./types').GroundItem> | null = null;
  for (const [kind, needRaw] of Object.entries(input)) {
    let need = needRaw ?? 0;
    if (!(need > 0)) continue;
    const current = (storage ?? (world.storage as Record<string, number>))[kind] ?? 0;
    const fromHatch = Math.min(need, current);
    if (fromHatch > 0) {
      storage ??= { ...world.storage };
      storage[kind] = current - fromHatch;
      need -= fromHatch;
    }
    if (need <= 0) continue;
    for (const stack of storageRackStacks(world, kind as never)) {
      if (need <= 0) break;
      remainingItems ??= { ...(items ?? world.items) };
      const live = remainingItems[stack.id];
      if (live === undefined) continue;
      const take = Math.min(need, live.amount);
      if (take >= live.amount) delete remainingItems[stack.id];
      else remainingItems[stack.id] = { ...live, amount: live.amount - take };
      need -= take;
    }
    if (need > 0) return null;
  }
  let result = world;
  if (storage !== null) result = { ...result, storage: storage as WorldState['storage'] };
  if (remainingItems !== null) result = { ...result, items: remainingItems };
  return result;
}

export function workLockerCraft(
  world: WorldState,
  colonistId: ColonistId,
  job: LockerCraftJob,
  config: SimConfig,
): WorldState {
  const locker = world.map.buildingsById[job.lockerId];
  if (locker === undefined) return cancelJob(world, colonistId);
  if (isLockerCraftPaused(world)) return cancelJob(world, colonistId);
  const slots = readLockerCraftSlots(locker);
  const slot = slots[job.slot];
  if (slot.recipe === null || slot.count <= 0) return cancelJob(world, colonistId);
  const recipe = config.combatWorld.lockerCraft.recipes[slot.recipe];
  if (recipe === undefined) return cancelJob(world, colonistId);
  if (getHubTier(locker) > 1 && !isCombatLockerPowered(locker, config.power)) return world;

  let result = world;
  let workDone = slot.workDone;
  if (workDone === 0) {
    const taken = takeRemoteInputs(result, recipe.input);
    if (taken === null) return cancelJob(result, colonistId);
    result = taken;
  }

  const health = result.healthById[colonistId];
  const skills = result.skillsById[colonistId];
  if (health === undefined || skills === undefined) return cancelJob(result, colonistId);
  const speed =
    domesticMultiplier(result, colonistId, config) *
    getWorkSpeedWithModifiers(
      skills.crafting,
      colonistInjuryEffect(result, colonistId, health, config).workSpeed,
      getColonistNeedsEffects(result, colonistId, config)?.workSpeedPct ?? 0,
      config.work,
    );
  workDone += speed;
  result = trainSkill(result, colonistId, 'crafting', config);

  const currentLocker = result.map.buildingsById[job.lockerId] ?? locker;
  let nextState: Record<string, import('../map/types').BuildingStateValue> = {
    ...currentLocker.state,
    [`craft${job.slot}WorkDone`]: workDone,
  };

  if (workDone >= recipe.workTicks) {
    const remaining = slot.count - 1;
    nextState = {
      ...nextState,
      [`craft${job.slot}Count`]: remaining,
      [`craft${job.slot}WorkDone`]: 0,
    };
    if (recipe.output.kind === 'item') {
      const storage = { ...result.storage } as Record<string, number>;
      const key = recipe.output.item;
      storage[key] = (storage[key] ?? 0) + recipe.output.amount;
      result = { ...result, storage: storage as WorldState['storage'] };
    } else {
      const ammoStock = { ...(result.combat.ammoStock ?? {}) };
      const key = recipe.output.ammo;
      ammoStock[key] = (ammoStock[key] ?? 0) + recipe.output.amount;
      result = { ...result, combat: { ...result.combat, ammoStock } };
    }
    if (remaining <= 0) {
      result = withLockerState(result, job.lockerId, nextState);
      return cancelJob(result, colonistId);
    }
  }
  return withLockerState(result, job.lockerId, nextState);
}

function withLockerState(
  world: WorldState,
  lockerId: number,
  state: Readonly<Record<string, import('../map/types').BuildingStateValue>>,
): WorldState {
  const building = world.map.buildingsById[lockerId];
  if (building === undefined) return world;
  return {
    ...world,
    map: {
      ...world.map,
      buildingsById: { ...world.map.buildingsById, [lockerId]: { ...building, state } },
    },
  };
}
