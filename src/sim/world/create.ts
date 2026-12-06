import { generateColonistProfile } from '../ai';
import type { SkillId, SkillTalent, SkillTalents, SkillXp } from '../ai/types';
import { createHealthState } from '../health';
import { computeRooms, generateMap, getTileSpeed, isTilePassable } from '../map';
import { createMoodState } from '../mood';
import { createNeedsState } from '../needs';
import type { DirtyFlags, MapState } from '../map/types';
import { computeRegions } from '../pathfinding';
import { computePowerGrid } from '../power';
import { createResearchState } from '../research';
import { createRngStreams } from '../rng';
import { inheritRoomTemperatures, outdoorTemperature } from '../temp';
import type {
  ColonistId,
  ColonistSpawnSpec,
  NavCache,
  SimConfig,
  WorldState,
  WorkTypeId,
} from './types';
import { SKILL_IDS, WORK_TYPE_IDS } from './types';
import { cancelJob, centerOfTile, tileOf } from './jobs';

/** AI-30 talent defaults of a spawned colonist (`spec.talents` absent): every skill 'none'. */
function defaultTalents(): SkillTalents {
  const talents = {} as Record<SkillId, SkillTalent>;
  for (const skill of SKILL_IDS) talents[skill] = 'none';
  return talents;
}

/** AI-33 XP default of a spawned colonist: every skill 0. */
function defaultSkillXp(): SkillXp {
  const xp = {} as Record<SkillId, number>;
  for (const skill of SKILL_IDS) xp[skill] = 0;
  return xp;
}

function withoutKey<T>(record: Readonly<Record<ColonistId, T>>, colonistId: ColonistId): Record<ColonistId, T> {
  const copy: Record<ColonistId, T> = { ...record };
  delete copy[colonistId];
  return copy;
}

/** WLD-20. Deterministic for a seed; the mapGen stream also seeds the starting skills. */
export function createWorld(seed: number, config: SimConfig): WorldState {
  const streams = createRngStreams(seed);
  const generated = generateMap(streams.mapGen, config.map);
  let mapRng = generated.rng;

  const cleanFlags: DirtyFlags = { nav: false, room: false, power: false };
  const map: MapState = {
    ...generated.map,
    ...computeRooms(generated.map, config.map, config.build),
    dirtyFlags: cleanFlags,
  };
  const nav = buildNav(map, config);
  const powerGrid = computePowerGrid(map, config.build, config.power);
  const weather = { rain: null, anomaly: null } as const;
  const climate = {
    weather,
    roomTemps: inheritRoomTemperatures(
      map,
      {},
      map,
      outdoorTemperature(0, weather, config.world, config.temp, config.weather),
    ),
  };

  let world: WorldState = {
    seed: seed >>> 0,
    tick: 0,
    paused: false,
    speed: config.world.speedOptions[0] ?? 0,
    rng: { ...streams, mapGen: mapRng },
    map,
    nav,
    colonistIds: [],
    nextColonistSeq: 1,
    positionById: {},
    healthById: {},
    lifeById: {},
    skillsById: {},
    workPrioritiesById: {},
    movementById: {},
    jobById: {},
    carryById: {},
    items: {},
    nextItemSeq: 1,
    storage: { ...config.world.startingStorage },
    storageFreshness: {},
    reservations: {},
    nextEventSeq: 1,
    eventLog: [],
    powerGrid,
    climate,
    // W2-2 phase-1 compile stub replaced in phase 2: needsById gets one full need state per colonist (WLD-20).
    needsById: {},
    foodPolicyById: {},
    rationOverride: { mode: 'none' },
    cropsByTile: {},
    berryRegrowByTile: {},
    billsByBuildingId: {},
    nextBillSeq: 1,
    stockpileHaul: { lastTick: null, lastTickByKind: {} },
    // W2-3 phase-1 compile stub replaced in phase 2: spawnColonist fills talents / XP / profile / worked skills (WLD-21).
    schedulePresetById: {},
    skillTalentsById: {},
    skillXpById: {},
    profileById: {},
    workedSkillsById: {},
    // W2-4 research / mood state (RES-10, MOOD-01): spawnColonist fills moodById (WLD-21/116).
    research: createResearchState(),
    moodById: {},
  };

  for (let index = 0; index < config.world.colonistCount; index++) {
    // WLD-20 / AI-31/32: the same mapGen stream generates each starting colonist in order (c1, c2, c3); the stream
    // continues from one colonist to the next.
    const generated = generateColonistProfile(mapRng, config.ai);
    mapRng = generated.rng;
    const spawned = spawnColonist(
      world,
      {
        position: centerOfTile(map.width, map.hatchIndex),
        skills: generated.value.skills,
        health: createHealthState(config.health),
        talents: generated.value.talents,
        profile: generated.value.profile,
      },
      config,
    );
    world = spawned.world;
  }

  return { ...world, rng: { ...world.rng, mapGen: mapRng } };
}

/** WLD-21. Adds the new colonist to every table with default priorities and no job / carry. */
export function spawnColonist(
  world: WorldState,
  spec: ColonistSpawnSpec,
  config: SimConfig,
): { readonly world: WorldState; readonly colonistId: ColonistId } {
  const colonistId = 'c' + world.nextColonistSeq;
  const priorities = {} as Record<WorkTypeId, number>;
  for (const workType of WORK_TYPE_IDS) priorities[workType] = config.work.defaultPriority;

  return {
    colonistId,
    world: {
      ...world,
      colonistIds: [...world.colonistIds, colonistId],
      nextColonistSeq: world.nextColonistSeq + 1,
      positionById: { ...world.positionById, [colonistId]: spec.position },
      healthById: { ...world.healthById, [colonistId]: spec.health },
      lifeById: { ...world.lifeById, [colonistId]: 'active' },
      skillsById: { ...world.skillsById, [colonistId]: spec.skills },
      workPrioritiesById: { ...world.workPrioritiesById, [colonistId]: priorities },
      movementById: { ...world.movementById, [colonistId]: { path: [] } },
      jobById: { ...world.jobById, [colonistId]: null },
      carryById: { ...world.carryById, [colonistId]: null },
      needsById: { ...world.needsById, [colonistId]: createNeedsState() },
      // W2-3 (WLD-21): no schedulePresetById entry (default preset); talents / XP / profile / worked skills per colonist.
      skillTalentsById: { ...world.skillTalentsById, [colonistId]: spec.talents ?? defaultTalents() },
      skillXpById: { ...world.skillXpById, [colonistId]: defaultSkillXp() },
      profileById: { ...world.profileById, [colonistId]: spec.profile ?? null },
      workedSkillsById: { ...world.workedSkillsById, [colonistId]: [] },
      moodById: { ...world.moodById, [colonistId]: createMoodState(config.mood) },
    },
  };
}

/** WLD-21/51. Unknown id => the same world object. */
export function removeColonist(world: WorldState, colonistId: ColonistId): WorldState {
  if (!world.colonistIds.includes(colonistId)) return world;
  const released = cancelJob(world, colonistId);
  return {
    ...released,
    colonistIds: released.colonistIds.filter((id) => id !== colonistId),
    positionById: withoutKey(released.positionById, colonistId),
    healthById: withoutKey(released.healthById, colonistId),
    lifeById: withoutKey(released.lifeById, colonistId),
    skillsById: withoutKey(released.skillsById, colonistId),
    workPrioritiesById: withoutKey(released.workPrioritiesById, colonistId),
    movementById: withoutKey(released.movementById, colonistId),
    jobById: withoutKey(released.jobById, colonistId),
    carryById: withoutKey(released.carryById, colonistId),
    needsById: withoutKey(released.needsById, colonistId),
    foodPolicyById: withoutKey(released.foodPolicyById, colonistId),
    schedulePresetById: withoutKey(released.schedulePresetById, colonistId),
    skillTalentsById: withoutKey(released.skillTalentsById, colonistId),
    skillXpById: withoutKey(released.skillXpById, colonistId),
    profileById: withoutKey(released.profileById, colonistId),
    workedSkillsById: withoutKey(released.workedSkillsById, colonistId),
    moodById: withoutKey(released.moodById, colonistId),
  };
}

/** WLD-22 tile index of floor(x), floor(y) (-1 for an unknown colonist). */
export function getColonistTile(world: WorldState, colonistId: ColonistId): number {
  return tileOf(world, colonistId);
}

/** WLD-70/73: movement graph cache derived from the current map (TypedArrays). */
export function buildNav(map: MapState, config: SimConfig): NavCache {
  const size = map.width * map.height;
  const passable = new Uint8Array(size);
  const moveCost = new Float32Array(size);
  let minMoveCost = Number.POSITIVE_INFINITY;
  for (let index = 0; index < size; index++) {
    const isPassable = isTilePassable(map, index, config.map, config.build);
    passable[index] = isPassable ? 1 : 0;
    moveCost[index] = 1 / getTileSpeed(map, index, config.movement);
    if (isPassable) {
      // Read back from the Float32Array so the cached scale equals the stored (rounded) value exactly.
      const cost = moveCost[index];
      if (cost !== undefined && cost < minMoveCost) minMoveCost = cost;
    }
  }
  return {
    width: map.width,
    height: map.height,
    passable,
    moveCost,
    regionByTile: computeRegions({ width: map.width, height: map.height, passable, moveCost }),
    minMoveCost,
  };
}
