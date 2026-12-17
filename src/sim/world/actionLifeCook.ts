import { getColonistScheduleSlot } from './aiWorld';
import { domesticMultiplier } from './realtime';
import { initialFreshness } from '../items';
import { getAccessTiles, getBuildingFootprint, toTilePos } from '../map';
import { recordMoodMemory } from '../mood';
import { continueEating, eatFood, shouldWake, startMeal } from '../needs';
import { findPathToAny } from '../pathfinding';
import { readPowerSlots } from '../power';
import { cookSpeedMultiplier } from './farmFood';
import { startSleepJob } from './jobNeeds';
import { cancelJob, colonistInjuryEffect, dropItem, releaseReservation, setJob, setMovementPath, tileOf } from './jobPrimitives';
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

/** WLD-106: eat arrival — take one unit at the source (overhaul R0 deletes the WLD-113 table meal). */
export function arriveEat(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'eat' }>,
  tick: number,
): WorldState {
  if (job.stage !== 'travel') return world;
  return startEatUnit(world, colonistId, job, tick);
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

/** MOOD-17: the meal item memory for one consumed unit (refreshed per unit). */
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
  if (recorded === mood) return world;
  return { ...world, moodById: { ...world.moodById, [colonistId]: recorded } };
}

/**
 * WLD-106 / NDS-25: eat the held unit after `meal.eatTicksPerUnit` ticks, then continue or finish the meal: the next
 * unit comes from the source.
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

  events.push({
    tick,
    kind: 'mealEaten',
    causeKey: 'food',
    payload: { colonistId, itemKind: job.itemKind, units },
  });
  result = setJob(result, colonistId, null);
  // AI-22: a critical-meal sleeper goes back to sleep.
  return job.resumeSleep ? startSleepJob(result, colonistId, config) : result;
}

/** WLD-107 / NDS-11 / AI-21: sleep until rest 100. */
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
  const policy = world.activityPolicyById[colonistId];
  if (policy === 'convalesce') return world;
  const full = shouldWake(needs, config.needs);
  // R4-01: crossing below stopAt is not a wake condition by itself. Keep a rest-buffer so exhaustion-forced sleep
  // cannot oscillate, while the scheduled 00:00~04:00 sleep still ends once that buffer has been restored.
  const recoveredEnough = needs.rest >= config.needs.rest.sleepAtOrBelow &&
    (world.healthById[colonistId]?.exhaustion ?? 0) < config.ai.activity.stopAt;
  if (policy === 'overwork'
    ? getColonistScheduleSlot(world, colonistId, config) !== 'sleep' && (full || recoveredEnough)
    : full) {
    let result = world;
    // MOOD-17: a bed sleep that ends at rest 100 records wellRested (floor sleeps are handled by the world).
    if (full && job.bedId !== null) {
      const mood = result.moodById[colonistId];
      if (mood !== undefined) {
        const tile = result.map.buildingsById[job.bedId]?.anchorTile;
        const room = tile === undefined ? undefined : result.functionalRooms[result.map.roomIdByTile[tile] ?? -1];
        const recorded = recordMoodMemory(mood, room?.role === 'bedroom' ? 'privateBedroom' : 'wellRested', result.tick, {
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
  return world;
}

/** WLD-109 / FOOD-54~56: cook progress (FOOD-55 kitchen bonus), then the product drop (no failure, no bill). */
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

  const speed =
    cookSpeedMultiplier(world, job.buildingId, config) *
    domesticMultiplier(world, colonistId, config) *
    getWorkSpeedWithModifiers(
      skills[config.work.cooking.skill],
      colonistInjuryEffect(world, colonistId, health, config).workSpeed,
      getColonistNeedsEffects(world, colonistId, config)?.workSpeedPct ?? 0,
      config.work,
    );
  const trained = trainSkill(world, colonistId, config.work.cooking.skill, config);
  const workDone = job.workDone + speed;
  if (workDone < config.food.recipes[job.recipe].workTicks) {
    return setJob(trained, colonistId, { ...job, workDone });
  }

  const spec = config.food.recipes[job.recipe];
  let result = releaseReservation(trained, job.reservedKey);
  result = setJob(result, colonistId, null);
  const colonistTile = tileOf(result, colonistId);
  result = dropItem(result, spec.product, spec.productAmount, colonistTile, initialFreshness(spec.product, config.item));
  const pos = toTilePos(result.map.width, colonistTile);
  events.push({
    tick,
    kind: 'mealCooked',
    causeKey: 'food',
    payload: {
      buildingId: job.buildingId,
      recipe: job.recipe,
      product: spec.product,
      amount: spec.productAmount,
      x: pos.x,
      y: pos.y,
      colonistId,
    },
  });
  return result;
}
