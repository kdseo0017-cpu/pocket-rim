import { generateColonistProfile } from '../ai';
import { computeShelfIndex } from './shelfIndex';
import { computeFortDerived } from './combatWorld';
import type { AiConfig, GeneratedColonist, SkillId, SkillTalent, SkillTalents, SkillXp } from '../ai/types';
import type { RngState } from '../rng/types';
import { createHealthState } from '../health';
import { computeColonistExitBlocked, computeRooms, generateMap } from '../map';
import { createMoodState } from '../mood';
import { createNeedsState } from '../needs';
import { createOrdersState } from '../orders';
import type { DirtyFlags, MapState } from '../map/types';
import { computeRegionGraph, computeRegions } from '../pathfinding';
import { computePowerGrid } from '../power';
import { createResearchState } from '../research';
import { createRngStreams } from '../rng';
import { createStorytellerState } from '../storyteller';
import { emptyBuffer, computeHvacCoverage } from '../temp';
import { computeFunctionalRooms } from '../map';
import type {
  ColonistCombatState,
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

/**
 * AI-35 / WLD-20: draws `count` starting colonists from `rng` in slot order, continuing the stream from one colonist to
 * the next. Shared by `createWorld` and the start-screen draft (`./start.ts`).
 */
export function drawStartingColonists(
  rng: RngState,
  count: number,
  ai: AiConfig,
): { readonly colonists: readonly GeneratedColonist[]; readonly rng: RngState } {
  const colonists: GeneratedColonist[] = [];
  let state = rng;
  for (let i = 0; i < count; i++) {
    const draw = generateColonistProfile(state, ai);
    colonists.push(draw.value);
    state = draw.rng;
  }
  return { colonists, rng: state };
}

/**
 * WLD-20/21: assembles the starting world from an already generated map and colonist list. Shared by `createWorld` and
 * `confirmStartDraft` (AI-35 ④); `mapGen` is the stream state after every starting colonist draw.
 */
export function assembleStartWorld(
  seed: number,
  config: SimConfig,
  streams: ReturnType<typeof createRngStreams>,
  generatedMap: ReturnType<typeof generateMap>['map'],
  colonists: readonly GeneratedColonist[],
  mapGen: RngState,
): WorldState {
  const cleanFlags: DirtyFlags = { nav: false, room: false, power: false, hvac: false, safeZone: false };
  const map: MapState = {
    ...generatedMap,
    ...computeRooms(generatedMap, config.map, config.build),
    dirtyFlags: cleanFlags,
  };
  const nav = buildNav(map, config);
  const powerGrid = computePowerGrid(map, config.build, config.power);
  const weather = { rain: null, anomaly: null } as const;
  const climate = { weather };
  const thermalBuffer = emptyBuffer(map.width * map.height);

  let world: WorldState = {
    seed: seed >>> 0,
    tick: 0,
    paused: false,
    speed: config.world.speedOptions[0] ?? 0,
    rng: { ...streams, mapGen },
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
    thermalBuffer,
    hvacCoverage: computeHvacCoverage(map, [], 'clear', config.temp),
    functionalRooms: computeFunctionalRooms(map, thermalBuffer.values, powerGrid.netByTile, config.power.lighting, config.build),
    roomLights: {},
    // Overhaul R3 WLD-193 / PWR-60 / FOOD-56 / WLD-191.
    coolingBuffer: emptyBuffer(map.width * map.height),
    tileModulePower: {},
    mealTargets: { ...config.food.cooking.defaultTargets },
    logisticsCooldown: { lastTick: null, lastTickByKind: {} },
    shelfIndex: computeShelfIndex(map, config),
    // 개편 R6 WLD-230: derived fortification cache (never saved).
    fortCache: computeFortDerived(map, powerGrid, config),
    // W2-2 phase-1 compile stub replaced in phase 2: needsById gets one full need state per colonist (WLD-20).
    needsById: {},
    foodPolicyById: {},
    activityPolicyById: {},
    cropsByTile: {},
    berryRegrowByTile: {},
    // W2-3 phase-1 compile stub replaced in phase 2: spawnColonist fills talents / XP / profile / worked skills (WLD-21).
    skillTalentsById: {},
    skillXpById: {},
    profileById: {},
    workedSkillsById: {},
    moraleEvents: { killUntilTicks: [], commanderUntilTick: null, victoryUntilTick: null },
    // W2-4 research / mood state (RES-10, MOOD-01): spawnColonist fills moodById (WLD-21/116).
    research: createResearchState(),
    moodById: {},
    // WLD-130 defaults (PR-W3-2A): spawnColonist adds one combat.colonistById entry per colonist.
    storyteller: createStorytellerState(),
    battleFormation: createOrdersState().battleFormation,
    shelter: createOrdersState().shelter,
    shelterLinkedToMuster: false,
    // 개편 R7 WLD-240 / 250 / 260 act-1 blocks (relay idle, no join yet, no caravan yet, start credits).
    relay: { activatedTick: null, progressTicks: 0, completedTick: null },
    recruitment: { fixedJoined: false, nextJoinTick: null, closed: false },
    caravan: { nextVisitTick: null, visit: null, visitsCompleted: 0 },
    credits: config.caravan.startCredits,
    combat: {
      raid: null,
      enemies: [],
      nextEnemySeq: 1,
      smokeAreas: [],
      supportReadyAtTick: { weakPulse: 0, strongPulse: 0 },
      lastHitTickByTile: {},
      ammoKind: 'standard',
      colonistById: {},
      // 개편 R5 WLD-211: panel lever in the peace position, no pending request; spawnColonist adds gearedById[id] = false.
      combatPowerMode: false,
      powerLever: null,
      gearedById: {},
      // 개편 R6 CMB-80~95: spells ready, no force fields / cover / self-tend; spawnColonist adds coveredById[id] = false.
      spellReadyAtTick: { empPulse: 0, rampartPulse: 0, emergencyReinforce: 0 },
      reinforceFields: [],
      coveredById: {},
      selfTendById: {},
    },
  };

  for (const colonist of colonists) {
    // WLD-20 / AI-31/32: the starting colonists arrive in slot order (c1, c2, c3); position / health / needs / mood
    // are the spawn defaults, while skills / talents / profile come from the generated (or draft) colonist.
    const spawned = spawnColonist(
      world,
      {
        position: centerOfTile(map.width, map.hatchIndex),
        skills: colonist.skills,
        health: createHealthState(config.health),
        talents: colonist.talents,
        profile: colonist.profile,
      },
      config,
    );
    world = spawned.world;
  }

  return world;
}

/** WLD-20. Deterministic for a seed; the mapGen stream also seeds the starting skills. */
export function createWorld(seed: number, config: SimConfig): WorldState {
  const streams = createRngStreams(seed);
  const generated = generateMap(streams.mapGen, config.map);
  const drawn = drawStartingColonists(generated.rng, config.world.colonistCount, config.ai);
  return assembleStartWorld(seed, config, streams, generated.map, drawn.colonists, drawn.rng);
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
  const columns: Record<SkillId, WorkTypeId> = {
    shooting: 'construction', construction: 'construction', plants: 'growing', cooking: 'cooking',
    medicine: 'doctor', research: 'research', crafting: 'crafting',
  };
  const bucket = spec.profile && config.ai.generation.buckets[spec.profile.bucketId];
  const ranked = [...SKILL_IDS].sort((a, b) => spec.skills[b] - spec.skills[a]);
  const main = bucket?.kind === 'general' ? bucket.main : ranked[0]!;
  const sub = bucket?.kind === 'general' ? bucket.sub : ranked[1]!;
  priorities.hauling = 2;
  priorities[columns[sub]] = 2;
  priorities[columns[main]] = main === 'shooting' ? 2 : 1;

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
      skillTalentsById: { ...world.skillTalentsById, [colonistId]: spec.talents ?? defaultTalents() },
      skillXpById: { ...world.skillXpById, [colonistId]: defaultSkillXp() },
      profileById: { ...world.profileById, [colonistId]: spec.profile ?? null },
      workedSkillsById: { ...world.workedSkillsById, [colonistId]: {} },
      moodById: { ...world.moodById, [colonistId]: createMoodState(config.mood) },
      // WLD-130: every colonist starts with the combatWorld loadout, no outfit, no smoke, PRD streak 0.
      combat: {
        ...world.combat,
        colonistById: { ...world.combat.colonistById, [colonistId]: createColonistCombatState(config) },
        // 개편 R5 WLD-201: one gearedById key per colonist (not wearing locker gear yet).
        gearedById: { ...world.combat.gearedById, [colonistId]: false },
        // 개편 R6 CMB-90: one coveredById key per colonist (not in cover yet).
        coveredById: { ...world.combat.coveredById, [colonistId]: false },
      },
    },
  };
}

/** WLD-130 per-colonist combat defaults (also the v10 -> v11 migration default). */
export function createColonistCombatState(config: SimConfig): ColonistCombatState {
  return {
    weapon: config.combatWorld.colonistLoadout.weapon,
    armor: [...config.combatWorld.colonistLoadout.armor],
    combatOutfit: null,
    smokeCharges: 0,
    prdStreak: 0,
    nextShotTick: 0,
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
    activityPolicyById: withoutKey(released.activityPolicyById, colonistId),
    skillTalentsById: withoutKey(released.skillTalentsById, colonistId),
    skillXpById: withoutKey(released.skillXpById, colonistId),
    profileById: withoutKey(released.profileById, colonistId),
    workedSkillsById: withoutKey(released.workedSkillsById, colonistId),
    moodById: withoutKey(released.moodById, colonistId),
    combat: {
      ...released.combat,
      colonistById: withoutKey(released.combat.colonistById, colonistId),
      gearedById: withoutKey(released.combat.gearedById, colonistId),
      coveredById: withoutKey(released.combat.coveredById, colonistId),
      selfTendById: withoutKey(released.combat.selfTendById, colonistId),
    },
  };
}

/** WLD-22 tile index of floor(x), floor(y) (-1 for an unknown colonist). */
export function getColonistTile(world: WorldState, colonistId: ColonistId): number {
  return tileOf(world, colonistId);
}

/** WLD-171 (overhaul R1) derived query: colonists exist and every one is incapacitated. */
export function isColonyDefeated(world: WorldState): boolean {
  return world.colonistIds.length > 0 && world.colonistIds.every((id) => world.lifeById[id] === 'incapacitated');
}

/** WLD-70/73: movement graph cache derived from the current map (TypedArrays). */
export function buildNav(map: MapState, config: SimConfig): NavCache {
  const size = map.width * map.height;
  const passable = new Uint8Array(size);
  const moveCost = new Float32Array(size);
  let minMoveCost = Number.POSITIVE_INFINITY;
  // 개편 R8 WRP-42: the isTilePassable (MAP-22) / getTileSpeed (MAP-31) rules inlined over hoisted tables — the same
  // values (fortWorld.test locks the equivalence); a structure-destroyed tick rebuilds this for all 10,800 tiles.
  const objects = map.objects;
  const buildingLayer = map.structures.building;
  const floorLayer = map.structures.floor;
  const terrainLayer = map.terrain;
  const buildingIdByTile = map.buildingIdByTile;
  const buildingsById = map.buildingsById;
  const objectSpecs = config.map.objects;
  const structureSpecs = config.build.structures;
  const buildingSpecs = config.build.buildings;
  const structureSpeed = config.movement.structureSpeed;
  const terrainSpeed = config.movement.terrainSpeed;
  for (let index = 0; index < size; index++) {
    const object = objects[index] ?? null;
    const structure = buildingLayer[index] ?? null;
    let isPassable = !(object !== null && !objectSpecs[object].passable) && !(structure !== null && !structureSpecs[structure].passable);
    if (isPassable) {
      const buildingId = buildingIdByTile[index] ?? -1;
      if (buildingId >= 0) {
        const instance = buildingsById[buildingId];
        if (instance !== undefined && !buildingSpecs[instance.kind].passable) isPassable = false;
      }
    }
    const floorKind = floorLayer[index] ?? null;
    const base = floorKind !== null ? (structureSpeed[floorKind] ?? 1) : terrainSpeed[terrainLayer[index] ?? 'soil'];
    const speed = base * (structure !== null ? (structureSpeed[structure] ?? 1) : 1);
    passable[index] = isPassable ? 1 : 0;
    moveCost[index] = 1 / speed;
    if (isPassable) {
      // Read back from the Float32Array so the cached scale equals the stored (rounded) value exactly.
      const cost = moveCost[index];
      if (cost !== undefined && cost < minMoveCost) minMoveCost = cost;
    }
  }
  // PR-S S2 WLD-73 / MAP-80: the rampart one-way bits (no climbing over an outward face) — regions and the region
  // graph see them, so "outside → inside only through a gate" comes out of the grid.
  const exitBlocked = computeColonistExitBlocked(map, config.build);
  const grid = { width: map.width, height: map.height, passable, moveCost, exitBlocked };
  const regionByTile = computeRegions(grid);
  return {
    ...grid,
    regionByTile,
    // PR-R PTH-11 / WLD-73: one-way reachability between regions (the move order, WLD-52).
    regionGraph: computeRegionGraph(grid, regionByTile),
    minMoveCost,
  };
}
