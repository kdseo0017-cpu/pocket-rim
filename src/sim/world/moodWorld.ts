/**
 * W2-4 mood world queries (WLD-116, MOOD-13/15/41). The pure mood domain never sees the world, so the world builds its
 * factor input here from the needs / health / ai / temp queries. Pure reads (ARCH-03): inputs are never mutated.
 */

import { getJobSkill } from './aiWorld';
import { getColonistTile } from './create';
import { getPainLevel } from '../health';
import { getTemperatureFeel, getMoodFactors, getMoodTarget } from '../mood';
import type { MoodFactor, MoodFactorInput } from '../mood/types';
import { getHungerState, getMalnutritionStage, isWellFed } from '../needs';
import { getTileFoodClimate } from './needsWorld';
import type { ColonistId, SimConfig, WorldState } from './types';
import type { SkillTalent } from '../ai/types';

/** MOOD-15: talent of the skill used by the colonist's current job (any stage), or null. */
export function getColonistWorkTalent(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
): SkillTalent | null {
  const job = world.jobById[colonistId] ?? null;
  if (job === null) return null;
  const skill = getJobSkill(world, job, config);
  if (skill === null) return null;
  return world.skillTalentsById[colonistId]?.[skill] ?? null;
}

/** WLD-116: the factor input of a living colonist at world.tick; null for an unknown or dead colonist. */
export function getColonistMoodFactorInput(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
): MoodFactorInput | null {
  if (!world.colonistIds.includes(colonistId)) return null;
  if ((world.lifeById[colonistId] ?? 'active') === 'dead') return null;

  const needs = world.needsById[colonistId];
  const health = world.healthById[colonistId];
  const mood = world.moodById[colonistId];
  if (needs === undefined || health === undefined || mood === undefined) return null;

  const tempC = getTileFoodClimate(world, getColonistTile(world, colonistId), config).tempC;

  return {
    tick: world.tick,
    rest: needs.rest,
    hungerState: getHungerState(needs, config.needs),
    malnutritionStage: getMalnutritionStage(health.malnutrition, config.needs),
    wellFed: isWellFed(needs, world.tick),
    temperature: getTemperatureFeel(tempC, config.temp.comfort),
    painLevel: getPainLevel(health, config.health),
    workTalent: getColonistWorkTalent(world, colonistId, config),
    memoryUntilTick: mood.memoryUntilTick,
  };
}

/** MOOD-41: getMoodFactors of the current input — [] for an unknown or dead colonist. */
export function getColonistMoodFactors(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
): readonly MoodFactor[] {
  const input = getColonistMoodFactorInput(world, colonistId, config);
  return input === null ? [] : getMoodFactors(input, config.mood);
}

/** MOOD-41: getMoodTarget of the current factors — null for an unknown or dead colonist. */
export function getColonistMoodTarget(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
): number | null {
  const input = getColonistMoodFactorInput(world, colonistId, config);
  return input === null ? null : getMoodTarget(getMoodFactors(input, config.mood), config.mood);
}
