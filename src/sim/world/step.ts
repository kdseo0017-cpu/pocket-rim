import { advanceHealth, getBleedRatePerHour, recoverPartHp } from '../health';
import type { HealthConfig, HealthState } from '../health/types';
import { computeRooms } from '../map';
import type { MapState } from '../map/types';
import { toTilePos } from '../map';
import { computePowerGrid, readPowerSlots, runPowerHour } from '../power';
import {
  advanceWeatherHour,
  findFormedRooms,
  inheritRoomTemperatures,
  isRaining,
  outdoorTemperature,
  runColonistTemperatureHour,
  runTemperatureHour,
} from '../temp';
import { runColonistActions } from './actions';
import { enforceEvacuation, runColonistCombatMoves } from './combatMoves';
import { withoutCombatNav } from './combatWorld';
import { collapseRoofsInRecompute } from './structureWorld';
import {
  advanceEnemyBleeding,
  refreshCombatNav,
  resolveCombatOutcomes,
  runEnemyPhase,
  runShotPhase,
} from './combatStep';
import { getGameTime } from './calendar';
import { applyCommands } from './commands';
import { buildNav, getColonistTile } from './create';
import { appendEventLog } from './events';
import { isHourlyDue } from './hourly';
import { assignJobs, cancelJob, colonistStatus, isColonistAble } from './jobs';
import { advanceMoodWorldHour, floorSleepers, recordEndedFloorSleeps } from './moodWorld';
import { advanceNeedsWorld, getColonistNeedsEffects } from './needsWorld';
import { isPatientOnBed, syncCarriedPatients } from './medicine';
import { clearWorkedSkillsHour } from './skillsWorld';
import { runFoodBucket } from './farmFood';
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

/** HLT-27: a part with 0 < HP < max HP (the only case recoverPartHp changes). */
function hasRecoverablePart(health: HealthState, config: HealthConfig): boolean {
  for (const [part, hp] of Object.entries(health.partHp) as Array<[keyof HealthState['partHp'], number]>) {
    if (hp > 0 && hp < config.parts[part].maxHp) return true;
  }
  return false;
}

/** WLD-60: bleed / recover per game tick; untouched health objects keep their reference. */
function advanceBleeding(world: WorldState, config: SimConfig): WorldState {
  const hours = 1 / config.world.ticksPerGameHour;
  const updates: Array<readonly [ColonistId, HealthState]> = [];

  for (const colonistId of world.colonistIds) {
    const health = world.healthById[colonistId];
    if (health === undefined) continue;
    const bleeding = getBleedRatePerHour(health, config.health) > 0 || health.bloodLoss > 0;
    const recovering = hasRecoverablePart(health, config.health);
    if (!bleeding && !recovering) continue;

    // HLT-15 / WLD-107: a bed sleeper recovers faster; the well-fed buff (NDS-30) multiplies the recovery.
    // WLD-137: an incapacitated colonist lying on a bed is in bed too.
    const job = world.jobById[colonistId] ?? null;
    const inBed =
      (job !== null && job.kind === 'sleep' && job.stage === 'sleep' && job.bedId !== null) ||
      isPatientOnBed(world, colonistId, config);
    const recoveryMultiplier =
      getColonistNeedsEffects(world, colonistId, config)?.bloodRecoveryMultiplier ?? 1;
    const env = { inBed, recoveryMultiplier };
    let advanced = bleeding ? advanceHealth(health, hours, env, config.health) : health;
    // HLT-27 (PR-W3-2A): part HP recovery right after the bleeding, same environment.
    if (hasRecoverablePart(advanced, config.health)) advanced = recoverPartHp(advanced, hours, env, config.health);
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
        const causes = status.deathCauses;
        const temperature = causes.includes('hypothermia') || causes.includes('heatstroke');
        // HLT-28 (W2-2): starvation is a 'food' cause, every other death an 'injury' one.
        const causeKey = temperature ? 'temp' : causes.includes('starvation') ? 'food' : 'injury';
        events.push({ tick, kind: 'colonistDied', causeKey, payload: { colonistId, causes } });
      } else if (life === 'incapacitated') {
        const causes = status.incapacitationCauses;
        events.push({
          tick,
          kind: 'colonistIncapacitated',
          causeKey: causes.includes('starvation') ? 'food' : 'injury',
          payload: { colonistId, causes },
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

/** Smallest tile index of every room in a MAP-40 snapshot. */
function smallestTileByRoom(roomIdByTile: Readonly<Int32Array>): Record<number, number> {
  const smallest: Record<number, number> = {};
  for (let tile = 0; tile < roomIdByTile.length; tile++) {
    const id = roomIdByTile[tile] ?? -1;
    if (id < 0) continue;
    if (smallest[id] === undefined) smallest[id] = tile;
  }
  return smallest;
}

/**
 * WLD-70/72: recompute only the derived caches whose dirty flag is on, then clear every flag. PR-R WLD-152: with the
 * nav or room flag on, the unsupported roofs collapse first (their room flag joins the same recompute).
 */
function rebuildDerivedCaches(
  input: WorldState,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  if (!hasDirtyCache(input.map)) return input;

  const world = collapseRoofsInRecompute(input, config, tick, events);
  const flags = world.map.dirtyFlags;
  let map: MapState = {
    ...world.map,
    dirtyFlags: { nav: false, room: false, power: false },
  };
  let nav = world.nav;
  let powerGrid = world.powerGrid;
  let climate = world.climate;

  if (flags.room) {
    const prev = { roomIdByTile: world.map.roomIdByTile, rooms: world.map.rooms };
    const next = computeRooms(map, config.map, config.build);
    map = { ...map, ...next };
    const outdoor = outdoorTemperature(tick, climate.weather, config.world, config.temp, config.weather);
    climate = {
      ...climate,
      roomTemps: inheritRoomTemperatures(prev, climate.roomTemps, next, outdoor),
    };
    const smallest = smallestTileByRoom(next.roomIdByTile);
    for (const room of findFormedRooms(prev, next)) {
      const tile = smallest[room.id];
      if (tile === undefined) continue;
      const pos = toTilePos(map.width, tile);
      events.push({
        tick,
        kind: 'roomFormed',
        causeKey: 'labor',
        payload: { roomId: room.id, tileCount: room.tileCount, x: pos.x, y: pos.y },
      });
    }
  }
  if (flags.nav) nav = buildNav(map, config);
  if (flags.power) powerGrid = computePowerGrid(map, config.build, config.power);

  // WLD-132 ②: a map change invalidates the derived combat nav (rebuilt in stage 2 while a raid is active).
  const rebuilt = { ...world, map, nav, powerGrid, climate };
  return flags.nav ? withoutCombatNav(rebuilt) : rebuilt;
}

/** WLD-17 power bucket: one hourly balance on the current map / grid. */
function runPowerBucket(world: WorldState, config: SimConfig, tick: number, events: SimEventDraft[]): WorldState {
  const result = runPowerHour(
    {
      map: world.map,
      grid: world.powerGrid,
      tick,
      hourOfDay: getGameTime(tick, config.world).hour,
      raining: isRaining(world.climate.weather, tick),
      ticksPerGameHour: config.world.ticksPerGameHour,
    },
    { power: config.power, build: config.build, rain: config.weather.rain },
  );

  const withBuildings =
    result.buildingsById === world.map.buildingsById
      ? world
      : { ...world, map: { ...world.map, buildingsById: result.buildingsById } };
  for (const draft of result.events) {
    events.push({ tick, ...draft, causeKey: 'power' });
  }
  return withBuildings;
}

/** WLD-17 temp bucket: weather, indoor room temperatures, then colonist temperature illness. */
function runTempBucket(world: WorldState, config: SimConfig, tick: number, events: SimEventDraft[]): WorldState {
  const ticksPerGameHour = config.world.ticksPerGameHour;
  const weatherHour = advanceWeatherHour(
    world.climate.weather,
    tick,
    world.rng.storyteller,
    ticksPerGameHour,
    config.weather,
  );
  for (const draft of weatherHour.events) {
    events.push({ tick, ...draft, causeKey: 'temp' });
  }
  const rng =
    weatherHour.rng === world.rng.storyteller ? world.rng : { ...world.rng, storyteller: weatherHour.rng };

  const outdoor = outdoorTemperature(
    tick,
    weatherHour.weather,
    config.world,
    config.temp,
    config.weather,
  );
  const runningDeviceIds = Object.values(world.map.buildingsById)
    .filter((building) => {
      if (
        config.temp.heaters[building.kind] === undefined &&
        config.temp.coolers[building.kind] === undefined
      ) {
        return false;
      }
      const slots = readPowerSlots(building, config.power);
      return building.enabled && slots.powered && !slots.broken;
    })
    .map((building) => building.id)
    .sort((a, b) => a - b);

  const roomTemps = runTemperatureHour(
    {
      map: world.map,
      roomTemps: world.climate.roomTemps,
      outdoorTemp: outdoor,
      runningDeviceIds,
    },
    { temp: config.temp, build: config.build },
  );

  const entries = [];
  for (const colonistId of world.colonistIds) {
    if ((world.lifeById[colonistId] ?? 'active') === 'dead') continue;
    const health = world.healthById[colonistId];
    if (health === undefined) continue;
    entries.push({ colonistId, tile: getColonistTile(world, colonistId), health });
  }
  const illnessHour = runColonistTemperatureHour(entries, world.map, roomTemps, outdoor, config.temp);
  for (const draft of illnessHour.events) {
    events.push({ tick, ...draft, causeKey: 'temp' });
  }

  let healthById = world.healthById;
  if (illnessHour.updates.length > 0) {
    const copy = { ...world.healthById };
    for (const update of illnessHour.updates) copy[update.colonistId] = update.health;
    healthById = copy;
  }

  return { ...world, rng, climate: { weather: weatherHour.weather, roomTemps }, healthById };
}

function simulateTick(world: WorldState, config: SimConfig): SimulatedTick {
  const tick = world.tick;
  const events: SimEventDraft[] = [];
  let result = world;
  // MOOD-17: remember the floor sleepers at the start of the tick (wake / preemption / incapacitation endings).
  const floorSleepingBefore = floorSleepers(result);

  // Stage 2a (WLD-70/72): rebuild derived caches after a map change.
  result = rebuildDerivedCaches(result, config, tick, events);

  // Stage 2b (WLD-17): hourly power balance.
  if (isHourlyDue(tick, 'power', config.world)) result = runPowerBucket(result, config, tick, events);

  // Stage 2c (WLD-17): hourly weather / room / colonist temperatures.
  if (isHourlyDue(tick, 'temp', config.world)) result = runTempBucket(result, config, tick, events);

  // Stage 2d (WLD-17 / WLD-112): hourly crops / berry regrowth / spoilage.
  if (isHourlyDue(tick, 'food', config.world)) result = runFoodBucket(result, config, tick, events);

  // Stage 2 (WLD-132 ②): the derived combat nav while a raid is active.
  result = refreshCombatNav(result, config);

  // Stage 3 (WLD-132 ③): enemy FSM, then colonist combat movement (gear swap / slot / evacuation).
  const enemyPhase = runEnemyPhase(result, config, tick, events);
  result = runColonistCombatMoves(enemyPhase.world, config);

  // Stage 3 (WLD-41~43); WLD-137: an evacuating colonist never heads out of the safe zone.
  result = assignJobs(result, config);
  result = enforceEvacuation(result, config, false);

  // Stage 4 (WLD-30~33, 45~50).
  for (const colonistId of result.colonistIds) {
    const job = result.jobById[colonistId] ?? null;
    if (job === null) continue;
    if (!isColonistAble(result, colonistId, config)) continue;
    result = runColonistActions(result, colonistId, config, tick, events);
  }
  // WLD-137: a carried patient follows the carrier.
  result = syncCarriedPatients(result);

  // Stage 4 (WLD-132 ④): shots (CMB-18) and the smoke reflex before the bleeding.
  result = runShotPhase(result, config, tick, events);

  // Stage 4 (WLD-60): bleeding for every colonist, then every enemy (no part recovery).
  result = advanceBleeding(result, config);
  result = advanceEnemyBleeding(result, config);

  // Stage 4 end (WLD-111): needs for every living colonist (the stage-5 HLT-28 check reads the severities).
  result = advanceNeedsWorld(result, config);

  // Stage 5 (WLD-61).
  result = refreshLifeStates(result, config, tick, events);

  // Stage 5 (WLD-132 ⑤): enemy deaths / escapes, morale, raid end, storyteller (WLD-136), smoke expiry.
  result = resolveCombatOutcomes(result, enemyPhase.escaped, config, tick, events);

  // Stage 5 (AI-34 / WLD-17): hourly skill decay on the needsMood bucket, then clear the worked-skill lists.
  if (isHourlyDue(tick, 'needsMood', config.world)) result = clearWorkedSkillsHour(result);

  // MOOD-17: floor sleeps that ended inside this tick record sleptOnFloor at `tick`.
  result = recordEndedFloorSleeps(floorSleepingBefore, result, config, tick);

  // Stage 5 (WLD-116): hourly mood update after skill decay.
  if (isHourlyDue(tick, 'needsMood', config.world)) {
    result = advanceMoodWorldHour(result, config, tick, events);
  }

  // Stage 6 (WLD-70/72): reflect this tick's map completions before returning.
  result = rebuildDerivedCaches(result, config, tick, events);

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
  // MOOD-17: a command (e.g. a move order) can cancel a floor sleep; remember the sleepers first.
  const floorSleepingBefore = floorSleepers(world);
  const applied = applyCommands(world, commands, config);
  let result = recordEndedFloorSleeps(floorSleepingBefore, applied.world, config, world.tick);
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
