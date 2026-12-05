import {
  FORCED_NEED_LAYERS,
  getNeedLayers,
  isSoftPreemptProtected,
  MEAL_NEED_LAYERS,
  NEED_LAYER_IDS,
  SLEEP_NEED_LAYERS,
} from '../ai';
import type { AiRuntimeConfig, NeedLayerId, SchedulePresetId } from '../ai/types';
import { findPathToAny } from '../pathfinding';
import { getColonistSchedulePreset, getColonistScheduleSlot } from './aiWorld';
import { cancelJob, isColonistAble, tileOf } from './jobPrimitives';
import {
  getColonistFoodPolicy,
  getEatPlan,
  getSleepPlan,
  type EatPlan,
  type SleepPlan,
} from './needsWorld';
import type { ColonistId, EatJob, SimConfig, SleepJob, WorldState } from './types';

// ---------------------------------------------------------------------------
// WLD-106 / WLD-107 / WLD-110 needs jobs
// ---------------------------------------------------------------------------

/** WLD-106: walk to the chosen source; the unit is taken on arrival (stage 'eat'). */
function beginEat(
  world: WorldState,
  colonistId: ColonistId,
  plan: EatPlan,
  resumeSleep: boolean,
  resumeSleepEmergency: boolean,
): WorldState | null {
  const start = tileOf(world, colonistId);
  const path = findPathToAny(world.nav, start, [plan.goalTile]);
  if (path.length === 0 && start !== plan.goalTile) return null;
  const job: EatJob = {
    kind: 'eat',
    reservedKey: null,
    source: plan.source,
    itemKind: plan.itemKind,
    stage: 'travel',
    progress: 0,
    unitsEaten: 0,
    resumeSleep,
    resumeSleepEmergency,
    // W2-4 1B compile stub: the W2-2 flow (no table, one unit at a time) until WLD-113 lands in phase 2.
    table: null,
    plannedUnits: 1,
  };
  return {
    ...world,
    jobById: { ...world.jobById, [colonistId]: job },
    movementById: { ...world.movementById, [colonistId]: { path } },
  };
}

/** WLD-107: reserve the bed (if any) and walk to it; the floor needs no travel. */
export function startSleepJob(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
  emergency: boolean,
): WorldState {
  const start = tileOf(world, colonistId);
  let plan: SleepPlan = getSleepPlan(world, colonistId, config);
  let path = plan.reservedKey === null ? [] : findPathToAny(world.nav, start, [plan.target]);
  if (plan.reservedKey !== null && path.length === 0 && start !== plan.target) {
    // Unreachable bed -> sleep where the colonist stands, without a reservation.
    plan = { bedId: null, reservedKey: null, target: start };
    path = [];
  }
  const reservations =
    plan.reservedKey === null
      ? world.reservations
      : { ...world.reservations, [plan.reservedKey]: colonistId };
  const job: SleepJob = {
    kind: 'sleep',
    reservedKey: plan.reservedKey,
    bedId: plan.bedId,
    target: plan.target,
    stage: 'travel',
    emergency,
  };
  return {
    ...world,
    reservations,
    jobById: { ...world.jobById, [colonistId]: job },
    movementById: { ...world.movementById, [colonistId]: { path } },
  };
}

/** AI-25 step 5: start the chosen layer (meal -> eat job, sleep -> sleep job, recreation -> no job). */
function startNeedLayer(
  world: WorldState,
  colonistId: ColonistId,
  layer: NeedLayerId,
  preset: SchedulePresetId,
  plan: EatPlan | null,
  config: SimConfig,
): WorldState {
  if (MEAL_NEED_LAYERS.includes(layer)) {
    if (plan === null) return world;
    return beginEat(world, colonistId, plan, false, false) ?? world;
  }
  if (SLEEP_NEED_LAYERS.includes(layer)) {
    // AI-21: the emergency flag is set only for criticalSleep while the effective preset is emergencyWork.
    return startSleepJob(world, colonistId, config, layer === 'criticalSleep' && preset === 'emergencyWork');
  }
  return world; // recreationRest: rest without a job (AI-25 step 5/6).
}

/**
 * AI-20~25 / WLD-110: apply the need layers to able colonists in `colonistIds` order. Returns the world and the
 * colonists whose chosen layer this tick is `recreationRest` (AI-25 step 6: no work assignment).
 */
export function preemptForNeeds(
  world: WorldState,
  config: SimConfig,
): { readonly world: WorldState; readonly resting: ReadonlySet<ColonistId> } {
  let result = world;
  const resting = new Set<ColonistId>();
  const runtime: AiRuntimeConfig = {
    ai: config.ai,
    needs: config.needs,
    ticksPerGameHour: config.world.ticksPerGameHour,
  };

  for (const colonistId of world.colonistIds) {
    if (!isColonistAble(result, colonistId, config)) continue;
    const job = result.jobById[colonistId] ?? null;
    // AI-25 step 2: a running meal and a player move order are never pre-empted.
    if (job !== null && (job.kind === 'eat' || job.kind === 'move')) continue;

    const needs = result.needsById[colonistId];
    const health = result.healthById[colonistId];
    if (needs === undefined || health === undefined) continue;

    const preset = getColonistSchedulePreset(result, colonistId, config);
    const slot = getColonistScheduleSlot(result, colonistId, config);
    const layers = getNeedLayers(
      {
        needs,
        severities: { malnutrition: health.malnutrition, exhaustion: health.exhaustion },
        policy: getColonistFoodPolicy(result, colonistId, config),
        tick: result.tick,
        preset,
        slot,
      },
      runtime,
    );

    // AI-24: the eat plan is computed at most once per colonist and never kept across ticks.
    let plan: EatPlan | null | undefined;
    const eatPlan = (): EatPlan | null => {
      if (plan === undefined) plan = getEatPlan(result, colonistId, config);
      return plan;
    };
    // AI-24: a meal layer holds only when the eat job can actually start (a path exists).
    // Computed at most once per colonist per tick; `cancelJob` does not move the colonist, so
    // the path validated here is the same one the later start uses.
    let eatStart: WorldState | null | undefined;
    const mealLayerHolds = (): boolean => {
      const chosen = eatPlan();
      if (chosen === null) return false;
      if (eatStart === undefined) eatStart = beginEat(result, colonistId, chosen, false, false);
      return eatStart !== null;
    };

    // AI-25 step 3 / AI-22: a sleeper only wakes for criticalMeal with food.
    if (job !== null && job.kind === 'sleep' && job.stage === 'sleep') {
      if (layers.includes('criticalMeal')) {
        const chosen = eatPlan();
        if (chosen !== null) {
          const base = cancelJob(result, colonistId);
          const eating = beginEat(base, colonistId, chosen, true, job.emergency);
          if (eating !== null) result = eating;
        }
      }
      continue;
    }

    // AI-25 step 4: the first established layer (meal layers need a startable eat job, AI-24).
    let target: NeedLayerId | null = null;
    for (const layer of layers) {
      if (MEAL_NEED_LAYERS.includes(layer) && !mealLayerHolds()) continue;
      target = layer;
      break;
    }
    if (target === 'recreationRest') resting.add(colonistId);
    if (target === null) continue;
    const chosenLayer = target;

    const planForLayer = MEAL_NEED_LAYERS.includes(chosenLayer) ? eatPlan() : null;

    if (job === null) {
      result = startNeedLayer(result, colonistId, chosenLayer, preset, planForLayer, config);
      continue;
    }

    if (job.kind === 'sleep') {
      // AI-25 step 4: sleep travel is layer 1-3 when criticalSleep is on now, else 2-3; only a higher meal cancels it.
      const sleepLayer: NeedLayerId = layers.includes('criticalSleep') ? 'criticalSleep' : 'normalSleep';
      if (
        MEAL_NEED_LAYERS.includes(chosenLayer) &&
        NEED_LAYER_IDS.indexOf(chosenLayer) < NEED_LAYER_IDS.indexOf(sleepLayer)
      ) {
        result = startNeedLayer(
          cancelJob(result, colonistId),
          colonistId,
          chosenLayer,
          preset,
          eatPlan(),
          config,
        );
      }
      continue;
    }

    // A work job (layer 3). AI-05 comes first: the 85~90 recreation band keeps the running job.
    if (
      chosenLayer === 'recreationRest' &&
      needs.recreation >= config.ai.schedule.recreationSlotPreemptBelow
    ) {
      continue;
    }
    if (FORCED_NEED_LAYERS.includes(chosenLayer)) {
      result = startNeedLayer(
        cancelJob(result, colonistId),
        colonistId,
        chosenLayer,
        preset,
        planForLayer,
        config,
      );
    } else if (!isSoftPreemptProtected(job)) {
      result = startNeedLayer(
        cancelJob(result, colonistId),
        colonistId,
        chosenLayer,
        preset,
        planForLayer,
        config,
      );
    }
  }

  return { world: result, resting };
}
