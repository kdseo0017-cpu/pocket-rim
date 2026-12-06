/**
 * Needs domain implementation (NDS, W2-2). SSOT: `src/sim/needs/types.ts`, `docs/spec/needs.md`.
 *
 * Pure, deterministic and immutable: every function reads its inputs, never mutates them, and takes every balance
 * number from the injected `NeedsConfig` / `NeedsRuntimeConfig` (ARCH-03/04). No health, world or UI imports.
 */

import type { FoodItemId, ItemCategory, ItemKindId } from '../items/types';
import type {
  ActivityTier,
  EatDecisionInput,
  EatResult,
  FoodCandidate,
  FoodPolicy,
  HungerState,
  MalnutritionStage,
  NeedsActivity,
  NeedsApi,
  NeedsConfig,
  NeedsEffects,
  NeedsRuntimeConfig,
  NeedsSeverities,
  NeedsState,
  NeedsTickInput,
  NeedsTickResult,
} from './types';
import { MALNUTRITION_STAGES } from './types';

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** W2-4.5 ⑥: write `value` as `lo` / `hi` exactly when within ε (IEEE 754 residue), else leave it unchanged. */
function snapToBounds(value: number, lo: number, hi: number, eps: number): number {
  if (Math.abs(value - lo) <= eps) return lo;
  if (Math.abs(value - hi) <= eps) return hi;
  return value;
}

/** NDS-01. */
export function createNeedsState(): NeedsState {
  return {
    hunger: 100,
    rest: 100,
    recreation: 100,
    wellFedUntilTick: null,
    lastMealStartTick: null,
  };
}

/** NDS-04. */
export function activityTier(activity: NeedsActivity, config: NeedsConfig): ActivityTier {
  return config.activityTier[activity];
}

/** NDS-02/03/11/12/40/41/43. */
export function advanceNeedsTick(input: NeedsTickInput, config: NeedsRuntimeConfig): NeedsTickResult {
  const { needs, severities, activity, sleepSurface, tick } = input;
  const cfg = config.needs;
  const tph = config.ticksPerGameHour;
  const tier = cfg.activityTier[activity];

  const wellFed = needs.wellFedUntilTick !== null && tick < needs.wellFedUntilTick;

  // Hunger (input conditions: hunger > 0 && malnutrition > 0).
  const recoveryBurn =
    needs.hunger > 0 && severities.malnutrition > 0 ? cfg.malnutrition.recoveryBurnMultiplier : 1;
  const hungerBurn =
    ((100 / cfg.hunger.hoursToEmpty) * cfg.hunger.tierMultiplier[tier] * recoveryBurn) / tph;
  const hunger = snapToBounds(clamp(needs.hunger - hungerBurn, 0, 100), 0, 100, cfg.boundarySnapEpsilon);

  // Malnutrition (reads the input hunger).
  const malnutritionDelta =
    needs.hunger === 0
      ? 1 / cfg.malnutrition.hoursToFull / tph
      : -1 / cfg.malnutrition.hoursToRecover / tph;
  const malnutrition = snapToBounds(
    clamp(severities.malnutrition + malnutritionDelta, 0, 1),
    0,
    1,
    cfg.boundarySnapEpsilon,
  );

  // Rest (input well-fed state and input rest for exhaustion below).
  const rest = snapToBounds(
    clamp(
      activity === 'sleep'
        ? needs.rest +
            ((100 / cfg.rest.bedHoursToFull) * (sleepSurface === 'floor' ? cfg.rest.floorMultiplier : 1)) /
              tph
        : needs.rest - ((100 / cfg.rest.hoursToEmpty) * (wellFed ? cfg.wellFed.restBurnMultiplier : 1)) / tph,
      0,
      100,
    ),
    0,
    100,
    cfg.boundarySnapEpsilon,
  );

  // Exhaustion (reads the input rest).
  const exhaustionDelta =
    needs.rest === 0 ? 1 / cfg.exhaustion.hoursToFull / tph : -1 / cfg.exhaustion.hoursToRecover / tph;
  const exhaustion = snapToBounds(
    clamp(severities.exhaustion + exhaustionDelta, 0, 1),
    0,
    1,
    cfg.boundarySnapEpsilon,
  );

  // Recreation (gauge only in W2-2).
  let recreation = needs.recreation;
  if (tier === 'rest') {
    recreation = clamp(recreation + cfg.recreation.restRecoveryPerHour / tph, 0, 100);
  } else if (tier === 'light' || tier === 'heavy') {
    recreation = clamp(recreation - 100 / cfg.recreation.hoursToEmpty / tph, 0, 100);
  }

  const wellFedUntilTick =
    needs.wellFedUntilTick !== null && tick >= needs.wellFedUntilTick ? null : needs.wellFedUntilTick;

  return {
    needs: { hunger, rest, recreation, wellFedUntilTick, lastMealStartTick: needs.lastMealStartTick },
    severities: { malnutrition, exhaustion },
  };
}

/** NDS-22. */
export function startMeal(needs: NeedsState, tick: number): NeedsState {
  return { ...needs, lastMealStartTick: tick };
}

/** NDS-10/30. */
export function eatFood(
  needs: NeedsState,
  kind: ItemKindId,
  policy: FoodPolicy,
  tick: number,
  itemCategory: ItemCategory,
  config: NeedsRuntimeConfig,
): EatResult {
  const nutrition = (config.needs.nutrition as Readonly<Record<string, number>>)[kind];
  if (nutrition === undefined) throw new RangeError('notFood');

  const raw = needs.hunger + nutrition;
  const overflow = Math.max(0, raw - 100);
  const hunger = Math.min(100, raw);

  const spec = config.needs.policies[policy];
  const wellFedGranted =
    spec.wellFedOnOverflow &&
    config.needs.wellFed.categories.includes(itemCategory) &&
    overflow >= config.needs.wellFed.minOverflow;

  const wellFedUntilTick = wellFedGranted
    ? tick + config.needs.wellFed.durationHours * config.ticksPerGameHour
    : needs.wellFedUntilTick;

  return {
    needs: { ...needs, hunger, wellFedUntilTick },
    overflow,
    wellFedGranted,
  };
}

/** NDS-20/22 (awake rule; W2-3 the NDS-24 sleeping input moved to AI-22). */
export function wantsToEat(input: EatDecisionInput, config: NeedsRuntimeConfig): boolean {
  const { needs, policy, tick } = input;
  const cfg = config.needs;
  const spec = cfg.policies[policy];

  if (needs.hunger > spec.startAtOrBelow) return false;

  if (
    spec.minHoursSinceLastMealStart !== null &&
    needs.lastMealStartTick !== null &&
    tick - needs.lastMealStartTick < spec.minHoursSinceLastMealStart * config.ticksPerGameHour
  ) {
    return false;
  }

  return true;
}

/** NDS-25. */
export function continueEating(needs: NeedsState, config: NeedsConfig): boolean {
  return needs.hunger < config.meal.satisfiedBelow;
}

/** NDS-21/23. */
export function chooseFood(
  policy: FoodPolicy,
  candidates: readonly FoodCandidate[],
  allowFallback: boolean,
  config: NeedsConfig,
): number | null {
  const spec = config.policies[policy];
  const tiers = allowFallback ? [...spec.diet, ...spec.fallback] : spec.diet;

  for (const tier of tiers) {
    let best: number | null = null;
    let bestFreshness = 0;
    let bestDistance = 0;

    for (let index = 0; index < candidates.length; index++) {
      const candidate = candidates[index];
      if (candidate === undefined) continue;
      if (!tier.items.includes(candidate.kind as FoodItemId)) continue;
      if (tier.spoilingOnly && (candidate.freshness === null || candidate.freshness > config.meal.spoilingAtOrBelow)) {
        continue;
      }

      const freshness = candidate.freshness === null ? Infinity : candidate.freshness;
      if (
        best === null ||
        freshness < bestFreshness ||
        (freshness === bestFreshness &&
          (candidate.distance < bestDistance ||
            (candidate.distance === bestDistance && index < best)))
      ) {
        best = index;
        bestFreshness = freshness;
        bestDistance = candidate.distance;
      }
    }

    if (best !== null) return best;
  }

  return null;
}

/** NDS-11. */
export function wantsToSleep(needs: NeedsState, config: NeedsConfig): boolean {
  return needs.rest <= config.rest.sleepAtOrBelow;
}

/** NDS-11. */
export function shouldWake(needs: NeedsState, config: NeedsConfig): boolean {
  return needs.rest >= config.rest.wakeAtOrAbove;
}

/** NDS-30. */
export function isWellFed(needs: NeedsState, tick: number): boolean {
  return needs.wellFedUntilTick !== null && tick < needs.wellFedUntilTick;
}

/** NDS-42. */
export function getMalnutritionStage(malnutrition: number, config: NeedsConfig): MalnutritionStage {
  let stage: MalnutritionStage = 'none';
  for (const candidate of MALNUTRITION_STAGES) {
    if (candidate === 'none') continue;
    if (malnutrition >= config.malnutrition.stages[candidate].from) stage = candidate;
  }
  return stage;
}

/** NDS-42/50. */
export function getNeedsEffects(
  needs: NeedsState,
  severities: NeedsSeverities,
  tick: number,
  config: NeedsConfig,
): NeedsEffects {
  const malnutritionStage = getMalnutritionStage(severities.malnutrition, config);
  const stageSpec = malnutritionStage === 'none' ? null : config.malnutrition.stages[malnutritionStage];
  const wellFed = isWellFed(needs, tick);

  return {
    malnutritionStage,
    workSpeedPct: stageSpec?.workSpeedPct ?? 0,
    moveSpeedPct: stageSpec?.moveSpeedPct ?? 0,
    wellFed,
    bloodRecoveryMultiplier: wellFed ? config.wellFed.bloodRecoveryMultiplier : 1,
  };
}

/** NDS-50 hunger condition (W2-4). */
export function getHungerState(needs: NeedsState, config: NeedsConfig): HungerState {
  if (needs.hunger === 0) return 'starving';
  if (needs.hunger < config.hunger.hungryBelow) return 'hungry';
  return 'normal';
}

// Contract conformance check (compile-time): every NeedsApi member is exported under the same name.
const _api: NeedsApi = {
  createNeedsState,
  activityTier,
  advanceNeedsTick,
  startMeal,
  eatFood,
  wantsToEat,
  continueEating,
  chooseFood,
  wantsToSleep,
  shouldWake,
  isWellFed,
  getMalnutritionStage,
  getNeedsEffects,
  getHungerState,
};
void _api;
