import { advanceHealth, getBleedRatePerHour } from '../health';
import type { HealthState } from '../health/types';
import { computeRooms } from '../map';
import { runColonistActions } from './actions';
import { applyCommands } from './commands';
import { buildNav } from './create';
import { assignJobs, cancelJob, colonistStatus, isColonistAble } from './jobs';
import type {
  ColonistId,
  LifeState,
  SimCommand,
  SimConfig,
  SimEvent,
  StepResult,
  WorldState,
} from './types';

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
function refreshLifeStates(world: WorldState, config: SimConfig, tick: number, events: SimEvent[]): WorldState {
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

/** WLD-70: recompute the derived room + nav caches after a map change. */
function rebuildDerivedCaches(world: WorldState, config: SimConfig): WorldState {
  const map = {
    ...world.map,
    ...computeRooms(world.map, config.map, config.build),
    gridDirty: false,
  };
  return { ...world, map, nav: buildNav(map, config) };
}

function simulateTick(world: WorldState, config: SimConfig): StepResult {
  const tick = world.tick;
  const events: SimEvent[] = [];
  let result = world;

  // Stage 2 (WLD-70): rebuild derived caches after a map change.
  if (result.map.gridDirty) result = rebuildDerivedCaches(result, config);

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

  // Stage 6 (WLD-70): reflect this tick's map completions before returning.
  if (result.map.gridDirty) result = rebuildDerivedCaches(result, config);

  return { world: { ...result, tick: tick + 1 }, events };
}

/** WLD-10/11/14: stage 1 commands, then exactly one simulated tick plus accepted debug skips. */
export function stepWorld(
  world: WorldState,
  commands: readonly SimCommand[],
  config: SimConfig,
): StepResult {
  const applied = applyCommands(world, commands, config);
  let result = applied.world;
  const events: SimEvent[] = [...applied.events];

  if (!result.paused) {
    const ticked = simulateTick(result, config);
    result = ticked.world;
    events.push(...ticked.events);
  }
  for (let skipped = 0; skipped < applied.skipTicks; skipped++) {
    const ticked = simulateTick(result, config);
    result = ticked.world;
    events.push(...ticked.events);
  }

  return { world: result, events };
}
