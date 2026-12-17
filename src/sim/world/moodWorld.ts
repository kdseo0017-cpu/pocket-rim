/**
 * W2-4 mood world queries (WLD-116, MOOD-13/15/41). The pure mood domain never sees the world, so the world builds its
 * factor input here from the needs / health / ai / temp queries. Pure reads (ARCH-03): inputs are never mutated.
 */

import { recentlyWorked } from '../ai';
import { SKILL_IDS } from '../ai/types';
import { tileOf } from './jobPrimitives';
import { isRealtimeDue } from './hourly';
import { getPainLevel } from '../health';
import { moraleStep, settleMood, getMoodFactors, getMoodTarget, recordMoodMemory } from '../mood';
import type { MoodFactor, MoodFactorInput, MoodState } from '../mood/types';
import { getHungerState, getMalnutritionStage } from '../needs';
import { getWeatherKind } from '../temp';
import type { ColonistId, SimConfig, SimEventDraft, WorldState } from './types';
import type { SkillTalent } from '../ai/types';

/** MOOD-15: talent of the skill used by the colonist's current job (any stage), or null. */
export function getColonistWorkTalent(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
): SkillTalent | null {
  const recent = world.workedSkillsById[colonistId] ?? {};
  const runtime = { ai: config.ai, needs: config.needs, ticksPerGameHour: config.world.ticksPerGameHour };
  let best: SkillTalent | null = null;
  for (const skill of SKILL_IDS) {
    const fighting = skill === 'shooting' && world.combat.raid !== null && world.battleFormation.drafted.includes(colonistId);
    if (!fighting && !recentlyWorked(recent, skill, world.tick, runtime)) continue;
    const talent = world.skillTalentsById[colonistId]?.[skill];
    if (talent === 'genius') return talent;
    if (talent === 'passion' || !best) best = talent ?? null;
  }
  return best;
}

function downCount(world: WorldState, id: string) {
  return world.colonistIds.filter(other => other !== id && world.lifeById[other] === 'incapacitated').length;
}

export function inInfirmary(world: WorldState, id: string) {
  if (world.lifeById[id] !== 'incapacitated' && world.activityPolicyById[id] !== 'convalesce') return false;
  const tile = tileOf(world, id);
  return world.map.buildingsById[world.map.buildingIdByTile[tile] ?? -1]?.kind === 'medicalBed' &&
    world.functionalRooms[world.map.roomIdByTile[tile] ?? -1]?.role === 'infirmary';
}

/** WLD-116: the factor input of a living colonist at world.tick; null for an unknown or dead colonist. */
export function getColonistMoodFactorInput(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
): MoodFactorInput | null {
  if (!world.colonistIds.includes(colonistId)) return null;

  const needs = world.needsById[colonistId];
  const health = world.healthById[colonistId];
  const mood = world.moodById[colonistId];
  if (needs === undefined || health === undefined || mood === undefined) return null;

  const weather = getWeatherKind(world.climate.weather, world.tick);

  return {
    tick: world.tick,
    rest: needs.rest,
    hungerState: getHungerState(needs, config.needs),
    malnutritionStage: getMalnutritionStage(health.malnutrition, config.needs),
    morale: {
      infirmary: inInfirmary(world, colonistId),
      concussion: health.severeInjury === 'concussion',
      deepBurn: health.severeInjury === 'deepBurn',
      events: { ...world.moraleEvents, downedAllies: downCount(world, colonistId) },
    },
    temperature:
      health.climateExposure < config.temp.exposure.threshold
        ? 'comfortable'
        : weather === 'heatwave' || weather === 'coldSnap'
          ? 'climateDisaster'
          : 'climateDiscomfort',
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
export function getColonistMoodTarget(world: WorldState, colonistId: ColonistId, config: SimConfig): number | null {
  const input = getColonistMoodFactorInput(world, colonistId, config);
  return input === null ? null : getMoodTarget(getMoodFactors(input, config.mood), config.mood);
}

// 전투 기억은 기지 전체가 공유한다. 다운 효과는 본인을 제외한 인원 변화만 즉시 반영한다.
export function advanceMorale(before: WorldState, world: WorldState, config: SimConfig, events: SimEventDraft[]): WorldState {
  const { tick } = world;
  const due = isRealtimeDue(tick, 'morale', config.world);
  const kills = events.filter(e => e.kind === 'enemyKilled');
  const won = events.some(e => e.kind === 'raidEnded');
  if (!due && !won && !kills.length && before.lifeById === world.lifeById) return world;
  const c = config.mood.combat;
  const ticksPerGameHour = config.world.ticksPerGameHour;
  const heatEnd = tick + c.heatHours * ticksPerGameHour;
  const previous = world.moraleEvents;
  const active = previous.killUntilTicks.filter(end => end > tick);
  const commander = kills.some(e => config.combat.enemies[e.payload.kind].commander);
  const added = Math.min(kills.length, c.killCap - active.length);
  const impulse = won ? c.victory : added * c.kill + (commander && (previous.commanderUntilTick ?? 0) <= tick ? c.commander : 0);
  const moraleEvents = {
    killUntilTicks: won ? [] : [...active, ...kills.map(() => heatEnd)].slice(-c.killCap),
    commanderUntilTick: won ? null : commander ? heatEnd : (previous.commanderUntilTick ?? 0) > tick ? previous.commanderUntilTick : null,
    victoryUntilTick: won ? tick + c.victoryHours * ticksPerGameHour : (previous.victoryUntilTick ?? 0) > tick ? previous.victoryUntilTick : null,
  };
  const next = { ...world, moraleEvents };
  const changed: Record<ColonistId, MoodState> = {};
  for (const colonistId of world.colonistIds) {
    const state = world.moodById[colonistId];
    if (!state) continue;
    const down = (w: WorldState) => Math.min(c.downCap, downCount(w, colonistId));
    const immediate = impulse + (down(world) - down(before)) * c.down;
    const value = Math.max(0, Math.min(100, state.mood + immediate));
    const current = due ? moraleStep(value, getColonistMoodTarget(next, colonistId, config) ?? value,
      inInfirmary(next, colonistId), { mood: config.mood, ticksPerGameHour, updateTicks: config.world.realtime.ticksPerStep }) : value;
    const update = settleMood(state, current, tick, config.mood);
    if (update.criticalEntered) events.push({ tick, kind: 'moodCritical', causeKey: 'mood', payload: { colonistId, mood: current } });
    if (update.state !== state) changed[colonistId] = update.state;
  }
  return Object.keys(changed).length ? { ...next, moodById: { ...world.moodById, ...changed } } : next;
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
