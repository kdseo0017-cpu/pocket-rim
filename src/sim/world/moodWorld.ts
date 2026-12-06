/**
 * W2-4 mood world queries (WLD-116, MOOD-13/15/41). The pure mood domain never sees the world, so the world builds its
 * factor input here from the needs / health / ai / temp queries. Pure reads (ARCH-03): inputs are never mutated.
 */

import { getJobSkill } from './aiWorld';
import { getColonistTile } from './create';
import { getPainLevel } from '../health';
import {
  advanceMoodHour,
  getTemperatureFeel,
  getMoodFactors,
  getMoodTarget,
  recordMoodMemory,
} from '../mood';
import type { MoodFactor, MoodFactorInput, MoodState } from '../mood/types';
import { getHungerState, getMalnutritionStage, isWellFed } from '../needs';
import { getTileFoodClimate } from './needsWorld';
import type { ColonistId, SimConfig, SimEventDraft, WorldState } from './types';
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

/**
 * MOOD-24 (WLD-116): one hourly mood update for every living (incapacitated included) colonist, with the factors
 * built at `world.tick`. Emits moodCritical when the latch is entered (MOOD-23). Returns `world` itself with the same
 * `moodById` object when no colonist's state changed (ARCH-03).
 */
export function advanceMoodWorldHour(
  world: WorldState,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  const changed: Record<ColonistId, MoodState> = {};
  let anyChanged = false;

  for (const colonistId of world.colonistIds) {
    if ((world.lifeById[colonistId] ?? 'active') === 'dead') continue;
    const mood = world.moodById[colonistId];
    if (mood === undefined) continue;

    const factors = getColonistMoodFactors(world, colonistId, config);
    const hour = advanceMoodHour(mood, factors, tick, config.mood);
    if (hour.criticalEntered) {
      events.push({
        tick,
        kind: 'moodCritical',
        causeKey: 'mood',
        payload: { colonistId, mood: hour.state.mood },
      });
    }
    if (hour.state !== mood) {
      changed[colonistId] = hour.state;
      anyChanged = true;
    }
  }

  if (!anyChanged) return world;
  return { ...world, moodById: { ...world.moodById, ...changed } };
}

/** MOOD-17: colonists asleep on the floor (job `sleep` in stage `sleep` with `bedId === null`). */
export function floorSleepers(world: WorldState): ReadonlySet<ColonistId> {
  const sleepers = new Set<ColonistId>();
  for (const colonistId of world.colonistIds) {
    const job = world.jobById[colonistId] ?? null;
    if (job !== null && job.kind === 'sleep' && job.stage === 'sleep' && job.bedId === null) {
      sleepers.add(colonistId);
    }
  }
  return sleepers;
}

/**
 * MOOD-17: every colonist in `before` whose current job is no longer a sleep in stage `sleep` records sleptOnFloor at
 * `tick`, whatever ended the sleep. Returns `world` itself when nothing is recorded (ARCH-03).
 */
export function recordEndedFloorSleeps(
  before: ReadonlySet<ColonistId>,
  world: WorldState,
  config: SimConfig,
  tick: number,
): WorldState {
  let result = world;

  for (const colonistId of world.colonistIds) {
    if (!before.has(colonistId)) continue;
    const job = result.jobById[colonistId] ?? null;
    if (job !== null && job.kind === 'sleep' && job.stage === 'sleep') continue;
    const mood = result.moodById[colonistId];
    if (mood === undefined) continue;

    const next = recordMoodMemory(mood, 'sleptOnFloor', tick, {
      mood: config.mood,
      ticksPerGameHour: config.world.ticksPerGameHour,
    });
    if (next === mood) continue;
    result = { ...result, moodById: { ...result.moodById, [colonistId]: next } };
  }

  return result;
}
