import { advanceHealth, getBleedRatePerHour } from '../health';
import type { HealthState } from '../health/types';
import { computeRooms } from '../map';
import type { MapState } from '../map/types';
import { runColonistActions } from './actions';
import { applyCommands } from './commands';
import { buildNav } from './create';
import { appendEventLog } from './events';
import { assignJobs, cancelJob, colonistStatus, isColonistAble } from './jobs';
import type {
  ColonistId,
  LifeState,
  SimCommand,
  SimConfig,
  SimEvent,
  SimEventDraft,
  StepResult,
  WorldState,
} from './types';

interface SimulatedTick {
  readonly world: WorldState;
  readonly events: readonly SimEventDraft[];
}

/** WLD-60: bleed / recover per game tick; untouched health objects keep their reference. */
function advanceBleeding(world: WorldState, config: SimConfig): WorldState {
  const hours = 1 / config.world.ticksPerGameHour;
  const updates: Array<readonly [ColonistId, HealthState]> = [];

  for (const colonistId of world.colonistIds) {
    const health = world.healthById[colonistId];
    if (health === undefined) continue;
    if (getBleedRatePerHour(health, config.health) === 0 && health.bloodLoss === 0) continue;
    const advanced = advanceHealth(health, hours, { inBed: false }, config.health);
    if (advanced !== health) updates.push([colonistId, advanced]);
  }

  if (updates.length === 0) return world;
  const healthById = { ...world.healthById };
  for (const [colonistId, health] of updates) healthById[colonistId] = health;
  return { ...world, healthById };
}

/** WLD-61: refresh life states, emit transitions and release jobs of the unavailable. */
function refreshLifeStates(
  world: WorldState,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  let result = world;

  for (const colonistId of result.colonistIds) {
    const health = result.healthById[colonistId];
    if (health === undefined) continue;

    const status = colonistStatus(health, config);
    const life: LifeState = !status.alive ? 'dead' : status.incapacitated ? 'incapacitated' : 'active';
    const previous = result.lifeById[colonistId] ?? 'active';

    if (life !== previous) {
      result = { ...result, lifeById: { ...result.lifeById, [colonistId]: life } };
      if (life === 'dead') {
        events.push({
          tick,
          kind: 'colonistDied',
          causeKey: 'injury',
          payload: { colonistId, causes: status.deathCauses },
        });
      } else if (life === 'incapacitated') {
        events.push({
          tick,
          kind: 'colonistIncapacitated',
          causeKey: 'injury',
          payload: { colonistId, causes: status.incapacitationCauses },
        });
      }
    }

    if (life !== 'active') {
      const job = result.jobById[colonistId] ?? null;
      const carry = result.carryById[colonistId] ?? null;
      if (job !== null || carry !== null) result = cancelJob(result, colonistId);
    }
  }

  return result;
}

function hasDirtyCache(map: MapState): boolean {
  const flags = map.dirtyFlags;
  return flags.nav || flags.room || flags.power;
}

/** WLD-70/72: recompute only the derived caches whose dirty flag is on, then clear every flag. */
function rebuildDerivedCaches(world: WorldState, config: SimConfig): WorldState {
  if (!hasDirtyCache(world.map)) return world;

  const flags = world.map.dirtyFlags;
  let map: MapState = {
    ...world.map,
    dirtyFlags: { nav: false, room: false, power: false },
  };
  let nav = world.nav;

  if (flags.room) map = { ...map, ...computeRooms(map, config.map, config.build) };
  if (flags.nav) nav = buildNav(map, config);
  // flags.power has no derived cache in W2-0; W2-1 rebuilds the power grid here.

  return { ...world, map, nav };
}

function simulateTick(world: WorldState, config: SimConfig): SimulatedTick {
  const tick = world.tick;
  const events: SimEventDraft[] = [];
  let result = world;

  // Stage 2 (WLD-70/72): rebuild derived caches after a map change.
  result = rebuildDerivedCaches(result, config);

  // Stage 3 (WLD-41~43).
  result = assignJobs(result, config);

  // Stage 4 (WLD-30~33, 45~50).
  for (const colonistId of result.colonistIds) {
    const job = result.jobById[colonistId] ?? null;
    if (job === null) continue;
    if (!isColonistAble(result, colonistId, config)) continue;
    result = runColonistActions(result, colonistId, config, tick, events);
  }

  // Stage 4 (WLD-60): bleeding for every colonist.
  result = advanceBleeding(result, config);

  // Stage 5 (WLD-61).
  result = refreshLifeStates(result, config, tick, events);

  // Stage 6 (WLD-70/72): reflect this tick's map completions before returning.
  result = rebuildDerivedCaches(result, config);

  return { world: { ...result, tick: tick + 1 }, events };
}

/** WLD-18/19 stage 6: number the drafts from `nextEventSeq`, then append them to the log. */
function flushEvents(
  world: WorldState,
  drafts: readonly SimEventDraft[],
  tick: number,
  config: SimConfig,
): { readonly world: WorldState; readonly events: readonly SimEvent[] } {
  const start = world.nextEventSeq;
  const events: SimEvent[] = drafts.map((draft, offset) => ({ ...draft, id: start + offset }));
  const eventLog = appendEventLog(world.eventLog, events, tick, config.world);

  if (events.length === 0 && eventLog === world.eventLog) return { world, events };
  return {
    world: { ...world, nextEventSeq: start + events.length, eventLog },
    events,
  };
}

/** WLD-10/11/14: stage 1 commands, then exactly one simulated tick plus accepted debug skips. */
export function stepWorld(
  world: WorldState,
  commands: readonly SimCommand[],
  config: SimConfig,
): StepResult {
  const applied = applyCommands(world, commands, config);
  let result = applied.world;
  const events: SimEvent[] = [];

  if (!result.paused) {
    const tick = result.tick;
    const ticked = simulateTick(result, config);
    result = ticked.world;
    const flushed = flushEvents(result, [...applied.events, ...ticked.events], tick, config);
    result = flushed.world;
    events.push(...flushed.events);
  } else {
    const flushed = flushEvents(result, applied.events, result.tick, config);
    result = flushed.world;
    events.push(...flushed.events);
  }

  for (let skipped = 0; skipped < applied.skipTicks; skipped++) {
    const tick = result.tick;
    const ticked = simulateTick(result, config);
    result = ticked.world;
    const flushed = flushEvents(result, ticked.events, tick, config);
    result = flushed.world;
    events.push(...flushed.events);
  }

  return { world: result, events };
}
