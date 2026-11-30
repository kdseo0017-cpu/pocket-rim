import { createHealthState } from '../health';
import { computeRooms, generateMap, getTileSpeed, isTilePassable } from '../map';
import type { MapState } from '../map/types';
import { computeRegions } from '../pathfinding';
import { createRngStreams, nextInt } from '../rng';
import type {
  ColonistId,
  ColonistSpawnSpec,
  NavCache,
  SimConfig,
  SkillId,
  WorldState,
  WorkTypeId,
} from './types';
import { SKILL_IDS, WORK_TYPE_IDS } from './types';
import { cancelJob, centerOfTile, tileOf } from './jobs';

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

  let world: WorldState = {
    tick: 0,
    paused: false,
    speed: config.world.speedOptions[0] ?? 0,
    rng: { ...streams, mapGen: mapRng },
    map: generated.map,
    nav: buildNav(generated.map, config),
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
    reservations: {},
  };

  for (let index = 0; index < config.world.colonistCount; index++) {
    const levels = {} as Record<SkillId, number>;
    for (const skillId of SKILL_IDS) {
      const draw = nextInt(mapRng, config.work.startingSkillLevel.min, config.work.startingSkillLevel.max);
      levels[skillId] = draw.value;
      mapRng = draw.rng;
    }
    const spawned = spawnColonist(
      world,
      {
        position: centerOfTile(generated.map.width, generated.map.hatchIndex),
        skills: levels,
        health: createHealthState(config.health),
      },
      config,
    );
    world = spawned.world;
  }

  const map: MapState = {
    ...world.map,
    ...computeRooms(world.map, config.map, config.build),
    gridDirty: false,
  };

  return {
    ...world,
    rng: { ...world.rng, mapGen: mapRng },
    map,
    nav: buildNav(map, config),
  };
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
  };
}

/** WLD-22 tile index of floor(x), floor(y) (-1 for an unknown colonist). */
export function getColonistTile(world: WorldState, colonistId: ColonistId): number {
  return tileOf(world, colonistId);
}

/** WLD-70: movement graph cache derived from the current map. */
export function buildNav(map: MapState, config: SimConfig): NavCache {
  const size = map.width * map.height;
  const passable = new Array<boolean>(size);
  const moveCost = new Array<number>(size);
  for (let index = 0; index < size; index++) {
    passable[index] = isTilePassable(map, index, config.map, config.build);
    moveCost[index] = 1 / getTileSpeed(map, index, config.movement);
  }
  return {
    width: map.width,
    height: map.height,
    passable,
    moveCost,
    regionByTile: computeRegions({ width: map.width, height: map.height, passable, moveCost }),
  };
}
