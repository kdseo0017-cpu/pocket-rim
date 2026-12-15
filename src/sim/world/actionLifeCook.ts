import { shouldEndEmergencySleep } from '../ai';
import { getCapacities } from '../health';
import { initialFreshness } from '../items';
import { getAccessTiles, getBuildingFootprint, toTilePos } from '../map';
import { recordMoodMemory } from '../mood';
import { continueEating, eatFood, shouldWake, startMeal } from '../needs';
import { findPathToAny } from '../pathfinding';
import { readPowerSlots } from '../power';
import { getColonistScheduleSlot } from './aiWorld';
import { resolveCook } from './farmFood';
import { startSleepJob } from './jobNeeds';
import { cancelJob, dropItem, releaseReservation, setJob, setMovementPath, tileOf } from './jobPrimitives';
import {
  getColonistFoodPolicy,
  getColonistNeedsEffects,
  sourceHasFood,
  takeFoodUnit,
} from './needsWorld';
import { trainSkill } from './skillsWorld';
import { getWorkSpeedWithModifiers } from './speeds';
import type { ColonistId, CookIngredient, Job, SimConfig, SimEventDraft, WorldState } from './types';

/** WLD-106: one unit leaves the source into carryById; the first unit records the NDS-22 meal start. */
export function startEatUnit(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'eat' }>,
  tick: number,
): WorldState {
  const taken = takeFoodUnit(world, job.source, job.itemKind);
  if (taken === null) return cancelJob(world, colonistId);

  let result: WorldState = {
    ...taken.world,
    carryById: {
      ...taken.world.carryById,
      [colonistId]: { itemKind: job.itemKind, amount: 1, freshness: taken.freshness },
    },
  };
  if (job.unitsEaten === 0) {
    const needs = result.needsById[colonistId];
    if (needs !== undefined) {
      result = { ...result, needsById: { ...result.needsById, [colonistId]: startMeal(needs, tick) } };
    }
  }
  return setJob(result, colonistId, { ...job, stage: 'eat', progress: 0 });
}

/**
 * WLD-113 (W2-4): start eating at the current tile (arrival at `table.tile`, or the blocked-path fallback). A table
 * demolished before arrival is dropped (table = null -> ateWithoutTable). The first unit records the NDS-22 meal start.
 */
export function startEatingAt(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'eat' }>,
  tick: number,
): WorldState {
  const table =
    job.table !== null && world.map.buildingsById[job.table.buildingId] !== undefined
      ? job.table
      : null;
  let result: WorldState = world;
  if (job.unitsEaten === 0) {
    const needs = result.needsById[colonistId];
    if (needs !== undefined) {
      result = { ...result, needsById: { ...result.needsById, [colonistId]: startMeal(needs, tick) } };
    }
  }
  return setJob(result, colonistId, { ...job, stage: 'eat', table, progress: 0 });
}

/**
 * WLD-113 (W2-4): at the source with a table job, pick up min(plannedUnits, available) units at once (first freshness),
 * then walk to `table.tile`. Already on the tile / no route -> eat there at once (no table on a fallback).
 */
function arriveTableSource(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'eat' }>,
  tick: number,
): WorldState {
  const table = job.table;
  if (table === null) return startEatUnit(world, colonistId, job, tick);

  let takenWorld = world;
  let amount = 0;
  let freshness: number | null = null;
  while (amount < job.plannedUnits) {
    const taken = takeFoodUnit(takenWorld, job.source, job.itemKind);
    if (taken === null) break;
    takenWorld = taken.world;
    if (amount === 0) freshness = taken.freshness;
    amount++;
  }
  if (amount === 0) return cancelJob(world, colonistId);

  let result: WorldState = {
    ...takenWorld,
    carryById: {
      ...takenWorld.carryById,
      [colonistId]: { itemKind: job.itemKind, amount, freshness },
    },
  };

  const here = tileOf(result, colonistId);
  if (here === table.tile) return startEatingAt(result, colonistId, job, tick);
  const path = findPathToAny(result.nav, here, [table.tile]);
  if (path.length === 0) return startEatingAt(result, colonistId, { ...job, table: null }, tick);
  return setMovementPath(setJob(result, colonistId, { ...job, stage: 'toTable' }), colonistId, path);
}

/** WLD-106 / WLD-113: eat arrival — W2-2 (no table) unit take, or the W2-4 table flow / table-tile start. */
export function arriveEat(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'eat' }>,
  tick: number,
): WorldState {
  if (job.stage === 'toTable') return startEatingAt(world, colonistId, job, tick);
  if (job.stage !== 'travel') return world;
  return arriveTableSource(world, colonistId, job, tick);
}

/** WLD-109: one cook ingredient leaves its source (storage count or ground stack) into the job's fetched list. */
function takeCookIngredient(
  world: WorldState,
  ingredient: CookIngredient,
): { readonly world: WorldState; readonly freshness: number | null } | null {
  if (ingredient.source.kind === 'storage') {
    const count = world.storage[ingredient.itemKind] ?? 0;
    if (count < ingredient.amount) return null;
    const freshness = world.storageFreshness[ingredient.itemKind] ?? null;
    const next = count - ingredient.amount;
    let storageFreshness = world.storageFreshness;
    if (next === 0 && storageFreshness[ingredient.itemKind] !== undefined) {
      const remaining = { ...storageFreshness };
      delete remaining[ingredient.itemKind];
      storageFreshness = remaining;
    }
    return {
      world: {
        ...world,
        storage: { ...world.storage, [ingredient.itemKind]: next },
        storageFreshness,
      },
      freshness,
    };
  }

  const item = world.items[ingredient.source.itemId];
  if (item === undefined || item.amount < ingredient.amount) return null;
  const remaining = item.amount - ingredient.amount;
  const items = { ...world.items };
  if (remaining > 0) items[item.id] = { ...item, amount: remaining };
  else delete items[item.id];
  return { world: { ...world, items }, freshness: item.freshness };
}

/** WLD-109: walk to the next unfetched ingredient source, or to the stove once everything is picked up. */
function walkToCookGoal(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'cook' }>,
  config: SimConfig,
): WorldState {
  const start = tileOf(world, colonistId);
  const ingredient = job.stage === 'fetch' ? job.ingredients[job.fetched] : undefined;
  if (ingredient !== undefined) {
    const goal =
      ingredient.source.kind === 'storage'
        ? world.map.hatchIndex
        : (world.items[ingredient.source.itemId]?.tile ?? null);
    if (goal === null) return cancelJob(world, colonistId);
    const path = findPathToAny(world.nav, start, [goal]);
    if (path.length === 0 && start !== goal) return cancelJob(world, colonistId);
    return setMovementPath(world, colonistId, path);
  }

  const building = world.map.buildingsById[job.buildingId];
  if (building === undefined) return cancelJob(world, colonistId);
  const footprint = getBuildingFootprint(
    world.map,
    building.kind,
    toTilePos(world.map.width, building.anchorTile),
    building.rotation,
    config.build,
  );
  if (footprint === null) return cancelJob(world, colonistId);
  const goals = getAccessTiles(world.map, footprint, config.map, config.build);
  const path = findPathToAny(world.nav, start, goals);
  if (path.length === 0 && !goals.includes(start)) return cancelJob(world, colonistId);
  return setMovementPath(world, colonistId, path);
}

/** WLD-109 arrival: pick up the current ingredient, then walk to the next source / the stove. */
export function arriveCook(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'cook' }>,
  config: SimConfig,
): WorldState {
  if (job.stage === 'toStove') {
    return setJob(world, colonistId, { ...job, stage: 'work' });
  }
  if (job.stage === 'work') return world;

  const ingredient = job.ingredients[job.fetched];
  if (ingredient === undefined) {
    let result = setJob(world, colonistId, { ...job, stage: 'toStove' });
    result = walkToCookGoal(result, colonistId, { ...job, stage: 'toStove' }, config);
    return result;
  }

  const taken = takeCookIngredient(world, ingredient);
  if (taken === null) return cancelJob(world, colonistId);
  const ingredients = job.ingredients.map((entry, index) =>
    index === job.fetched ? { ...entry, freshness: taken.freshness } : entry,
  );
  const fetched = job.fetched + 1;
  const nextJob: Extract<Job, { kind: 'cook' }> =
    fetched < ingredients.length
      ? { ...job, ingredients, fetched, stage: 'fetch' }
      : { ...job, ingredients, fetched, stage: 'toStove' };
  let result = setJob(taken.world, colonistId, nextJob);
  result = walkToCookGoal(result, colonistId, nextJob, config);
  return result;
}

/** MOOD-17: the meal item memory and, without a table, ateWithoutTable for one consumed unit (refreshed per unit). */
function recordMealMemories(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'eat' }>,
  tick: number,
  config: SimConfig,
): WorldState {
  const mood = world.moodById[colonistId];
  if (mood === undefined) return world;
  const runtime = { mood: config.mood, ticksPerGameHour: config.world.ticksPerGameHour };
  let recorded = mood;
  const memoryId = config.mood.mealMemoryByItem[job.itemKind];
  if (memoryId !== undefined) recorded = recordMoodMemory(recorded, memoryId, tick, runtime);
  if (job.table === null) recorded = recordMoodMemory(recorded, 'ateWithoutTable', tick, runtime);
  if (recorded === mood) return world;
  return { ...world, moodById: { ...world.moodById, [colonistId]: recorded } };
}

/**
 * WLD-106 / WLD-113 / NDS-25: eat the held unit after `meal.eatTicksPerUnit` ticks, then continue or finish the meal.
 * A table meal eats from the carried stack and drops leftovers; a W2-2 job takes the next unit from the source.
 */
export function eatWork(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'eat' }>,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  const needs = world.needsById[colonistId];
  const carry = world.carryById[colonistId] ?? null;
  if (needs === undefined || carry === null) return cancelJob(world, colonistId);

  const progress = job.progress + 1;
  if (progress < config.needs.meal.eatTicksPerUnit) {
    return setJob(world, colonistId, { ...job, progress });
  }

  const eaten = eatFood(
    needs,
    carry.itemKind,
    getColonistFoodPolicy(world, colonistId, config),
    tick,
    config.item.items[carry.itemKind].category,
    { needs: config.needs, ticksPerGameHour: config.world.ticksPerGameHour },
  );
  let result = recordMealMemories(
    { ...world, needsById: { ...world.needsById, [colonistId]: eaten.needs } },
    colonistId,
    job,
    tick,
    config,
  );
  const units = job.unitsEaten + 1;

  // W2-4 carried-stack mode: the units were picked up at once (a table job that fell back keeps plannedUnits > 1).
  if (job.table !== null || job.plannedUnits > 1) {
    const remaining = carry.amount - 1;
    if (remaining > 0 && continueEating(eaten.needs, config.needs)) {
      result = {
        ...result,
        carryById: {
          ...result.carryById,
          [colonistId]: { itemKind: carry.itemKind, amount: remaining, freshness: carry.freshness },
        },
      };
      return setJob(result, colonistId, { ...job, progress: 0, unitsEaten: units });
    }
    if (remaining > 0) {
      result = dropItem(result, carry.itemKind, remaining, tileOf(result, colonistId), carry.freshness);
    }
    result = { ...result, carryById: { ...result.carryById, [colonistId]: null } };
  } else {
    result = { ...result, carryById: { ...result.carryById, [colonistId]: null } };
    // WLD-106 (W2-4.5): the W2-2 flow takes the next unit only while standing on the source tile (no remote eating).
    const sourceTile = job.source.kind === 'storage' ? result.map.hatchIndex : result.items[job.source.itemId]?.tile;
    const atSource = sourceTile !== undefined && tileOf(result, colonistId) === sourceTile;
    // WLD-106 / NDS-25: another unit follows while hungry and the same source still holds unclaimed food.
    if (atSource && continueEating(eaten.needs, config.needs) && sourceHasFood(result, job.source, job.itemKind, config)) {
      const next = takeFoodUnit(result, job.source, job.itemKind);
      if (next !== null) {
        result = {
          ...next.world,
          carryById: {
            ...next.world.carryById,
            [colonistId]: { itemKind: job.itemKind, amount: 1, freshness: next.freshness },
          },
        };
        return setJob(result, colonistId, { ...job, progress: 0, unitsEaten: units });
      }
    }
  }

  events.push({
    tick,
    kind: 'mealEaten',
    causeKey: 'food',
    payload: { colonistId, itemKind: job.itemKind, units },
  });
  result = setJob(result, colonistId, null);
  // AI-22: a critical-meal sleeper goes back to sleep, inheriting the interrupted sleep's emergency flag.
  return job.resumeSleep
    ? startSleepJob(result, colonistId, config, job.resumeSleepEmergency)
    : result;
}

/** WLD-107 / NDS-11 / AI-21: sleep until rest 100, or leave an emergency sleep early. */
export function sleepWork(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'sleep' }>,
  config: SimConfig,
): WorldState {
  // WLD-107 (W2-4.5): a bed that vanished (direct map edit, no demolition) ends the sleep at once.
  if (job.bedId !== null && world.map.buildingsById[job.bedId] === undefined) {
    return cancelJob(world, colonistId);
  }
  const needs = world.needsById[colonistId];
  if (needs === undefined) return cancelJob(world, colonistId);
  if (shouldWake(needs, config.needs)) {
    let result = world;
    // MOOD-17: a bed sleep that ends at rest 100 records wellRested (floor sleeps are handled by the world).
    if (job.bedId !== null) {
      const mood = result.moodById[colonistId];
      if (mood !== undefined) {
        const recorded = recordMoodMemory(mood, 'wellRested', result.tick, {
          mood: config.mood,
          ticksPerGameHour: config.world.ticksPerGameHour,
        });
        if (recorded !== mood) {
          result = { ...result, moodById: { ...result.moodById, [colonistId]: recorded } };
        }
      }
    }
    return cancelJob(result, colonistId);
  }
  if (job.emergency) {
    const health = world.healthById[colonistId];
    if (health !== undefined) {
      const slot = getColonistScheduleSlot(world, colonistId, config);
      if (
        shouldEndEmergencySleep(
          { rest: needs.rest, exhaustion: health.exhaustion, slot },
          config.ai,
        )
      ) {
        return cancelJob(world, colonistId);
      }
    }
  }
  return world;
}

/** WLD-109 / FOOD-34/36: cook progress, then hygiene roll -> product drop + bill done, or failure. */
export function cookWork(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'cook' }>,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  const building = world.map.buildingsById[job.buildingId];
  const health = world.healthById[colonistId];
  const skills = world.skillsById[colonistId];
  if (building === undefined || health === undefined || skills === undefined) {
    return cancelJob(world, colonistId);
  }
  // WLD-109 (W2-4.5): a stove that is switched off / unpowered / broken cancels at once (no product, no failure roll).
  const slots = readPowerSlots(building, config.power);
  if (!building.enabled || !slots.powered || slots.broken) return cancelJob(world, colonistId);

  const speed = getWorkSpeedWithModifiers(
    skills[config.work.cooking.skill],
    getCapacities(health, config.health),
    getColonistNeedsEffects(world, colonistId, config)?.workSpeedPct ?? 0,
    config.work,
  );
  const trained = trainSkill(world, colonistId, config.work.cooking.skill, config);
  const workDone = job.workDone + speed;
  if (workDone < config.food.recipes[job.recipe].workTicks) {
    return setJob(trained, colonistId, { ...job, workDone });
  }

  const completion = resolveCook(trained, job.buildingId, job.recipe, config);
  if (completion === null) return cancelJob(trained, colonistId);
  let result = trained;
  if (completion.rng !== trained.rng.colonist) {
    result = { ...result, rng: { ...result.rng, colonist: completion.rng } };
  }
  result = releaseReservation(result, job.reservedKey);
  result = setJob(result, colonistId, null);

  if (completion.failed) {
    events.push({
      tick,
      kind: 'cookingFailed',
      causeKey: 'food',
      payload: { buildingId: job.buildingId, recipe: job.recipe, colonistId },
    });
    return result;
  }

  const colonistTile = tileOf(result, colonistId);
  result = dropItem(
    result,
    completion.product,
    completion.amount,
    colonistTile,
    initialFreshness(completion.product, config.item),
  );
  const key = String(job.buildingId);
  const bills = result.billsByBuildingId[key] ?? [];
  const updated = bills.map((bill) =>
    bill.id === job.billId ? { ...bill, done: bill.done + 1 } : bill,
  );
  result = { ...result, billsByBuildingId: { ...result.billsByBuildingId, [key]: updated } };
  const pos = toTilePos(result.map.width, colonistTile);
  events.push({
    tick,
    kind: 'mealCooked',
    causeKey: 'food',
    payload: {
      buildingId: job.buildingId,
      recipe: job.recipe,
      product: completion.product,
      amount: completion.amount,
      x: pos.x,
      y: pos.y,
      colonistId,
    },
  });
  return result;
}
