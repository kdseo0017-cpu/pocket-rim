import { tileOf } from './jobPrimitives';
import { advanceHealth } from '../health';
import type { HealthRestKind, HealthState, IncapacitationCause } from '../health/types';
import { computeRooms } from '../map';
import type { MapState } from '../map/types';
import { toTilePos } from '../map';
import { computePowerGrid } from '../power';
import { advanceWeatherHour, findFormedRooms, getWeatherKind } from '../temp';
import { deriveRooms, refreshCoverage, runPower, runThermal } from './realtime';
import { runColonistActions } from './actions';
import { enforceEvacuation, runColonistCombatMoves } from './combatMoves';
import { buildOrdersGrid, computeFortDerived, withoutCombatNav } from './combatWorld';
import { clearOffRampartCover, isBlueprintDebrisFrozen, isDebrisFrozen } from './combatGating';
import { collapseRoofsInRecompute } from './structureWorld';
import {
  advanceEnemyBleeding,
  advanceSelfTend,
  refreshCombatNav,
  resolveCombatOutcomes,
  runEnemyPhase,
  runShotPhase,
} from './combatStep';

import { applyCommands } from './commands';
import { buildNav } from './create';
import { appendEventLog } from './events';
import { isHourlyDue, isRealtimeDue } from './hourly';
import { assignJobs, cancelJob, colonistStatus, isColonistAble } from './jobs';
import { advanceMorale, floorSleepers, recordEndedFloorSleeps } from './moodWorld';
import { advanceNeedsWorld } from './needsWorld';
import { isPatientOnBed, syncCarriedPatients } from './medicine';

import { runFoodBucket } from './farmFood';
import { computeShelfIndex } from './shelfIndex';
import { computeCitadelStatus, refreshShelterZone } from '../orders';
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

/**
 * WLD-174 (overhaul R1) rest kind of a colonist's health environment: `bed` = the sleep stage of a sleep job in a bed or
 * an incapacitated colonist lying on a bed tile; `floor` = the sleep stage on the floor or an incapacitated colonist off
 * a bed; `awake` = everything else.
 */
export function colonistRestKind(world: WorldState, colonistId: ColonistId, config: SimConfig): HealthRestKind {
  const job = world.jobById[colonistId] ?? null;
  if (job !== null && job.kind === 'sleep' && job.stage === 'sleep') return job.bedId !== null ? 'bed' : 'floor';
  if ((world.lifeById[colonistId] ?? 'active') === 'incapacitated') {
    return isPatientOnBed(world, colonistId, config) ? 'bed' : 'floor';
  }
  return 'awake';
}

/**
 * WLD-170: bleed / recover per game tick (advanceHealth, h = 1 / ticksPerGameHour); untouched health objects keep
 * their reference (advanceHealth returns the same object when nothing changes).
 */
function advanceBleeding(world: WorldState, config: SimConfig): WorldState {
  const hours = 1 / config.world.ticksPerGameHour;
  const updates: Array<readonly [ColonistId, HealthState]> = [];

  for (const colonistId of world.colonistIds) {
    const health = world.healthById[colonistId];
    if (health === undefined) continue;
    if (health.bleedRatePerHour <= 0 && health.hp >= config.health.maxHp && health.severeInjury === null) continue;
    const env = {
      healingMultiplier:
        health.climateExposure >= config.temp.exposure.threshold ? config.temp.exposure.healingMultiplier : 1,
      faction: 'colonist',
      rest: colonistRestKind(world, colonistId, config),
    } as const;
    const bed = world.map.buildingsById[world.map.buildingIdByTile[tileOf(world, colonistId)] ?? -1];
    const recovery = config.health.recovery;
    const medical = env.rest === 'bed' && bed?.kind === 'medicalBed';
    const rate = medical && world.functionalRooms[world.map.roomIdByTile[bed.anchorTile] ?? -1]?.role === 'infirmary'
      ? recovery.infirmaryPerHour : recovery.medicalBedPerHour;
    const advanced = advanceHealth(health, hours, medical
      ? { ...env, bedRatePerHour: rate } : env, config.health);
    if (advanced !== health) updates.push([colonistId, advanced]);
  }

  if (updates.length === 0) return world;
  const healthById = { ...world.healthById };
  for (const [colonistId, health] of updates) healthById[colonistId] = health;
  return { ...world, healthById };
}

/** WLD-170 cause key of a colonistIncapacitated event: starvation → food, else injury. */
function incapacitationCauseKey(causes: readonly IncapacitationCause[]): 'food' | 'injury' {
  if (causes.includes('starvation')) return 'food';

  return 'injury';
}

/**
 * WLD-170 / 171: refresh life states (HLT-48 latch = the previous lifeById), emit colonistIncapacitated on
 * active → incapacitated (a wake has no event), release jobs of the incapacitated, and emit colonyDefeated once when
 * the active count goes from ≥ 1 to 0.
 */
function refreshLifeStates(world: WorldState, config: SimConfig, tick: number, events: SimEventDraft[]): WorldState {
  let result = world;
  const activeBefore = world.colonistIds.filter((id) => (world.lifeById[id] ?? 'active') === 'active').length;

  for (const colonistId of result.colonistIds) {
    const health = result.healthById[colonistId];
    if (health === undefined) continue;

    const status = colonistStatus(result, colonistId, health, config);
    const life: LifeState = status.incapacitated ? 'incapacitated' : 'active';
    const previous = result.lifeById[colonistId] ?? 'active';

    if (life !== previous) {
      result = { ...result, lifeById: { ...result.lifeById, [colonistId]: life } };
      if (life === 'incapacitated') {
        const causes = status.incapacitationCauses;
        events.push({
          tick,
          kind: 'colonistIncapacitated',
          causeKey: incapacitationCauseKey(causes),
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

  const activeAfter = result.colonistIds.filter((id) => (result.lifeById[id] ?? 'active') === 'active').length;
  if (result.colonistIds.length > 0 && activeBefore > 0 && activeAfter === 0) {
    events.push({
      tick,
      kind: 'colonyDefeated',
      causeKey: 'injury',
      payload: { colonistCount: result.colonistIds.length },
    });
  }

  return result;
}

function releaseDebrisFrozenJobs(world: WorldState, config: SimConfig): WorldState {
  if (world.combat.raid === null) return world;
  let result = world;
  for (const colonistId of world.colonistIds) {
    const job = result.jobById[colonistId] ?? null;
    if (job === null) continue;
    const frozen =
      (job.kind === 'harvest' && isDebrisFrozen(result, job.target)) ||
      ((job.kind === 'deliver' || job.kind === 'build') && isBlueprintDebrisFrozen(result, job.blueprintKey, config));
    if (frozen) result = cancelJob(result, colonistId);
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
function rebuildDerivedCaches(input: WorldState, config: SimConfig, tick: number, events: SimEventDraft[]): WorldState {
  if (!hasDirtyCache(input.map)) return input;

  const world = collapseRoofsInRecompute(input, config, tick, events);
  const flags = world.map.dirtyFlags;
  let map: MapState = {
    ...world.map,
    dirtyFlags: { nav: false, room: false, power: false, hvac: false, safeZone: false },
  };
  let nav = world.nav;
  let powerGrid = world.powerGrid;

  if (flags.room) {
    const prev = { roomIdByTile: world.map.roomIdByTile, rooms: world.map.rooms };
    const next = computeRooms(map, config.map, config.build);
    map = { ...map, ...next };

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

  // Overhaul R3 WLD-190 / FOOD-51 / PWR-60: a building-layer change rebuilds the shelf index and drops crop entries
  // and manual OFF marks of tiles whose structure no longer grows that crop / takes a manual toggle.
  let shelfIndex = world.shelfIndex;
  let cropsByTile = world.cropsByTile;
  if (flags.nav) {
    shelfIndex = computeShelfIndex(map, config);
    const structureAt = (key: string) => {
      const kind = map.structures.building[Number(key)] ?? null;
      return kind === null ? undefined : config.build.structures[kind];
    };
    const staleCrops = Object.entries(cropsByTile).filter(([key, crop]) => structureAt(key)?.crop !== crop.crop);
    if (staleCrops.length > 0) {
      const next = { ...cropsByTile };
      for (const [key] of staleCrops) delete next[key];
      cropsByTile = next;
    }
    const staleOff = Object.keys(map.disabledTileModules).filter((key) => structureAt(key)?.tilePower?.manualToggle !== true);
    if (staleOff.length > 0) {
      const disabledTileModules = { ...map.disabledTileModules };
      for (const key of staleOff) delete disabledTileModules[key];
      map = { ...map, disabledTileModules };
    }
  }

  // 개편 R6 WLD-221: a building-layer change (dirtyFlags.safeZone) refreshes the 2-step automatic safe zone.
  // 개편 R8 WRP-42: one orders grid + one citadel status shared by the safe zone and the fortification cache.
  const ordersGrid = flags.power || flags.safeZone ? buildOrdersGrid(map, config) : null;
  const citadel = ordersGrid === null ? null : computeCitadelStatus(ordersGrid);
  const shelter =
    flags.safeZone && ordersGrid !== null && citadel !== null
      ? refreshShelterZone(world.shelter, ordersGrid, citadel)
      : world.shelter;
  // WLD-132 ②: a map change invalidates the derived combat nav (rebuilt in stage 2 while a raid is active).
  // 개편 R6 WLD-230 (review B-6): the fortification cache follows the power grid / building layer.
  const fortCache = citadel !== null ? computeFortDerived(map, powerGrid, config, citadel) : world.fortCache;
  const rebuilt = deriveRooms({ ...world, map, nav, powerGrid, shelfIndex, cropsByTile, shelter, fortCache }, config);
  return flags.nav ? withoutCombatNav(rebuilt) : rebuilt;
}

function runTempBucket(world: WorldState, config: SimConfig, tick: number, events: SimEventDraft[]): WorldState {
  const weatherHour = advanceWeatherHour(
    world.climate.weather,
    tick,
    world.rng.storyteller,
    config.world,
    config.weather,
  );
  for (const draft of weatherHour.events) {
    events.push({ tick, ...draft, causeKey: 'temp' });
  }
  const rng = weatherHour.rng === world.rng.storyteller ? world.rng : { ...world.rng, storyteller: weatherHour.rng };

  const next = { ...world, rng, climate: { weather: weatherHour.weather } };
  return getWeatherKind(world.climate.weather, tick - 1) !== getWeatherKind(next.climate.weather, tick)
    ? refreshCoverage(next, config)
    : next;
}

function simulateTick(world: WorldState, config: SimConfig): SimulatedTick {
  const tick = world.tick;
  const events: SimEventDraft[] = [];
  let result = world;
  // MOOD-17: remember the floor sleepers at the start of the tick (wake / preemption / incapacitation endings).
  const floorSleepingBefore = floorSleepers(result);

  // Stage 2a (WLD-70/72): rebuild derived caches after a map change.
  result = rebuildDerivedCaches(result, config, tick, events);

  // Weather transitions must precede dispatch when the two schedules coincide.
  if (result.map.dirtyFlags.hvac) result = refreshCoverage(result, config);
  if (isHourlyDue(tick, 'temp', config.world)) result = runTempBucket(result, config, tick, events);
  else if (getWeatherKind(result.climate.weather, tick - 1) !== getWeatherKind(result.climate.weather, tick))
    result = refreshCoverage(result, config);
  if (isRealtimeDue(tick, 'power', config.world)) result = runPower(result, config, events, 'integrate');
  if (isRealtimeDue(tick, 'thermal', config.world)) result = runThermal(result, config);

  // Stage 2d (WLD-17 / WLD-112): hourly crops / berry regrowth / spoilage.
  if (isHourlyDue(tick, 'food', config.world)) result = runFoodBucket(result, config, tick, events);

  // Stage 2 (WLD-132 ②): the derived combat nav while a raid is active.
  result = refreshCombatNav(result, config);

  // Stage 3 (WLD-132 ③): enemy FSM, then colonist combat movement (gear swap / slot / evacuation).
  const enemyPhase = runEnemyPhase(result, config, tick, events);
  result = runColonistCombatMoves(enemyPhase.world, config);

  // Overhaul R3 MAP-112 (DAG hint 2): while a raid is active, jobs on raid-time debris (its deconstruct, a deliver /
  // build of a blueprint over it) are released, so nobody waits on them through the raid.
  result = releaseDebrisFrozenJobs(result, config);

  // Stage 3 (WLD-41~43); WLD-137: an evacuating colonist never heads out of the safe zone.
  result = assignJobs(result, config);
  result = enforceEvacuation(result, config, false);

  // Stage 4 (WLD-30~33, 45~50). Gear-swap wait judgements use the stage-start snapshot so every colonist sees
  // the same lever / power state this tick (WLD-203 same-tick sweep, independent of colonistIds order).
  const stageStart = result;
  for (const colonistId of result.colonistIds) {
    const job = result.jobById[colonistId] ?? null;
    if (job === null) continue;
    if (!isColonistAble(result, colonistId, config)) continue;
    result = runColonistActions(result, colonistId, config, tick, events, stageStart);
  }
  // WLD-137: a carried patient follows the carrier.
  result = syncCarriedPatients(result);

  // 개편 R6 CMB-90: leaving a rampart drops [엄폐]; CMB-93~95 self-tend progress completes before shots.
  result = clearOffRampartCover(result, config);
  result = advanceSelfTend(result, config, tick);

  // Stage 4 (WLD-132 ④): shots (CMB-18) and the smoke reflex before the bleeding.
  result = runShotPhase(result, config, tick, events);

  // Stage 4 (WLD-60): bleeding for every colonist, then every enemy (no part recovery).
  result = advanceBleeding(result, config);
  result = advanceEnemyBleeding(result, config);

  // Stage 4 end (WLD-111): needs for every living colonist (the stage-5 HLT-28 check reads the severities).
  result = advanceNeedsWorld(result, config);
  for (const id of result.colonistIds) {
    if (result.activityPolicyById[id] !== 'overwork') continue;
    const threshold = config.ai.activity.warnAt;
    if ((result.healthById[id]?.exhaustion ?? 0) >= threshold && (world.healthById[id]?.exhaustion ?? 0) < threshold) {
      events.push({ tick, causeKey: 'injury', kind: 'overworkWarning', payload: { colonistId: id } });
    }
  }

  // Stage 5 (WLD-61).
  result = refreshLifeStates(result, config, tick, events);

  // Stage 5 (WLD-132 ⑤): enemy deaths / escapes, morale, raid end, storyteller (WLD-136), smoke expiry.
  result = resolveCombatOutcomes(result, enemyPhase.escaped, config, tick, events);

  result = recordEndedFloorSleeps(floorSleepingBefore, result, config, tick);
  result = advanceMorale(world, result, config, events);

  // A shed-only hvac flag survives this stage until the next tick.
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
export function stepWorld(world: WorldState, commands: readonly SimCommand[], config: SimConfig): StepResult {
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
