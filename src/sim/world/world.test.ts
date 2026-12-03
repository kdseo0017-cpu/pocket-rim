import { describe, expect, it } from 'vitest';
import { MOVEMENT_CONFIG } from '../../data/movementConfig';
import { ITEM_CONFIG } from '../../data/itemConfig';
import { WORK_CONFIG } from '../../data/workConfig';
import { SIM_CONFIG, WORLD_CONFIG } from '../../data/worldConfig';
import { createHealthState, evaluateHealth, getCapacities } from '../health';
import type { BodyPartId } from '../health';
import type { ItemKindId } from '../items/types';
import {
  addBlueprintWork,
  addDelivery,
  blueprintKey,
  completeBlueprint,
  completeHarvest,
  createZone,
  computeRooms,
  generateMap,
  getBuildingFootprint,
  getRuinClusterTiles,
  getTileSpeed,
  isTilePassable,
  placeBuildingBlueprint,
  toIndex,
  toTilePos,
} from '../map';
import type { BuildingInstance, BuildingKindId, DirtyFlags, MapState, StructureKind, TileIndex, TilePos } from '../map';
import { computeRegions } from '../pathfinding';
import { computePowerGrid, readPowerSlots, runPowerHour, writePowerSlots } from '../power';
import { createRngStreams, nextInt } from '../rng';
import {
  advanceTemperatureIllness,
  advanceWeatherHour,
  createClimateState,
  getWeatherKind,
  illnessStage,
  inheritRoomTemperatures,
  isRaining,
  normalizeTargetTemperature,
  outdoorTemperature,
  runTemperatureHour,
} from '../temp';
import * as worldModule from './index';
import {
  appendEventLog,
  buildNav,
  createWorld,
  decodeRle,
  depositToStorage,
  deserializeSave,
  encodeRle,
  fillSaveDefaults,
  getColonistTile,
  getGameTime,
  getMoveSpeed,
  getWorkSpeed,
  isHourlyDue,
  migrateSave,
  removeColonist,
  serializeWorld,
  spawnColonist,
  stepWorld,
  ticksPerGameDay,
} from './index';
import { CURRENT_SCHEMA_VERSION, EVENT_LOG_EXCLUDED_KINDS, HOURLY_BUCKET_IDS, SKILL_IDS, WORK_TYPE_IDS } from './types';
import type { ColonistId, SimCommand, SimConfig, SimEvent, SimEventDraft, WorkPriorities, WorldApi, WorldState } from './types';
/**
 * A real week-1 save (ARCH-13 regression, PR #11 independent review): `JSON.stringify(serializeWorld(w))` written by
 * the week-1 release code (commit f4aa9f6 = PR #9 merge: schema v1, 56x56 map, caches included, no
 * `map.ruinClusterByTile`) for `createWorld(20261130)` + `designateHarvest` deconstruct (one tile of a 2-tile ruin
 * piece) and chop (nearest reachable tree) at tick 0, saved at tick 31 with both designations still pending.
 * Keep it byte-for-byte; never regenerate it with current code.
 */
import WEEK1_V1_SAVE from './fixtures/week1-v1-save.json';
/**
 * A real week-1.5 v3 save (W2-0 regression): `exportSaveJson(world)` (src/save/transfer.ts) written by the PR-D release
 * code (commit 4f1ff34 = PR #15 merge: schema v3, 160x120 map, RLE / sparse layers, `seed`, `gridDirty`, ground items
 * with `resource`, no wire / buildings / zones / event ids) for `createWorld(20261202)` driven headlessly like a
 * player: a 5x5 walled room with a door and floors east of the hatch, 4 trees chopped and 3 rocks mined, +120 stone
 * +30 wood, speed 6x; after 4,500 ticks roofs over the room, 4 more trees, 2 ruin tiles and a 3-wall line north-west,
 * c3 arm damage; saved at tick 4920 mid-work (3 blueprints, 6 designations, 2 harvest jobs + 1 build job working).
 * Keep it byte-for-byte; never regenerate it with current code.
 */
import WEEK1_5_V3_SAVE from './fixtures/week1_5-v3-save.json';
/**
 * A real week-1.5 save (PR-D regression): `exportSaveJson(world)` (src/save/transfer.ts) written by the 1.5-week
 * release code (commit dfadfb2 = PR #14 merge: schema v2, 128x128 map, caches dropped, array layers, no `seed`) for
 * `createWorld(1)` (the app's default seed then) driven headlessly like a player: a 5x5 walled room with a door,
 * floors and later roofs east of the hatch, chop / deconstruct-cluster / mine designations, +100 stone +30 wood,
 * c2 arm damage, speed 3x; then a second batch (a 4x4 wall ring north-west, more trees / rock / a ruin cluster and one
 * wall demolition) saved at tick 7923 mid-work (12 blueprints, 16 designations, 4 ground items, 3 harvest jobs).
 * Keep it byte-for-byte; never regenerate it with current code.
 */
import WEEK1_5_V2_SAVE from './fixtures/week1_5-v2-save.json';
/**
 * A real W2-0 v4 save (W2-1 regression): `JSON.stringify(serializeWorld(w))` written by the W2-0 release code (commit
 * 87da4b2 = PR #16 merge: schema v4, 160x120 map, dirtyFlags, wire layer, buildings with empty `state`, zones,
 * event ids + a 126-event log of blueprintPlaced / blueprintRejected / structureCompleted) for `createWorld(20261203)`
 * driven headlessly like a player: power panel, wood generator, lamp and a rotated cooler completed, 4 wires, a
 * 2-tile stockpile zone, a walled + roofed room in progress; saved at tick 2000 mid-work (11 blueprints, a delivery
 * and two build jobs running, c1 carrying stone). Keep it byte-for-byte; never regenerate it with current code.
 */
import WEEK2_0_V4_SAVE from './fixtures/week2_0-v4-save.json';

// ---------------------------------------------------------------------------
// Test helpers (state construction / driving only — no implementation logic)
// ---------------------------------------------------------------------------

const cfg = SIM_CONFIG;
const SEED = 20261130;
const W0 = createWorld(SEED, cfg);
const WIDTH = W0.map.width;
const HATCH = toTilePos(WIDTH, W0.map.hatchIndex);
const TABLES = [
  'positionById',
  'healthById',
  'lifeById',
  'skillsById',
  'workPrioritiesById',
  'movementById',
  'jobById',
  'carryById',
] as const;

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('unexpected empty value');
  return value;
}

/** Tile relative to the shelter hatch (inside the object-free start clearing when |dx|,|dy| <= 6). */
const at = (dx: number, dy: number): TilePos => ({ x: HATCH.x + dx, y: HATCH.y + dy });
const idxOf = (p: TilePos): TileIndex => toIndex(WIDTH, p.x, p.y);
const centerOf = (p: TilePos): { x: number; y: number } => ({ x: p.x + 0.5, y: p.y + 0.5 });
const bpKey = (kind: StructureKind, p: TilePos): string =>
  `blueprint:${blueprintKey(cfg.build.structures[kind].layer, idxOf(p))}`;

function step(world: WorldState, commands: readonly SimCommand[] = []): { world: WorldState; events: readonly SimEvent[] } {
  return stepWorld(world, commands, cfg);
}

function run(
  world: WorldState,
  ticks: number,
  first: readonly SimCommand[] = [],
): { world: WorldState; events: SimEvent[] } {
  let current = world;
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    const r = step(current, i === 0 ? first : []);
    events.push(...r.events);
    current = r.world;
  }
  return { world: current, events };
}

function runUntil(
  world: WorldState,
  done: (w: WorldState, events: readonly SimEvent[]) => boolean,
  maxTicks: number,
  first: readonly SimCommand[] = [],
): { world: WorldState; events: SimEvent[]; ticks: number } {
  let current = world;
  const events: SimEvent[] = [];
  for (let i = 0; i < maxTicks; i++) {
    const r = step(current, i === 0 ? first : []);
    events.push(...r.events);
    current = r.world;
    expectReservationInvariant(current);
    if (done(current, r.events)) return { world: current, events, ticks: i + 1 };
  }
  throw new Error(`condition not reached within ${maxTicks} ticks`);
}

/** WLD-51 end-of-tick invariant. */
function expectReservationInvariant(w: WorldState): void {
  const holders = new Map<ColonistId, number>();
  for (const [key, id] of Object.entries(w.reservations)) {
    holders.set(id, (holders.get(id) ?? 0) + 1);
    const status = evaluateHealth(
      must(w.healthById[id]),
      [],
      { faction: 'colonist', activity: 'other', hoursSinceCombatEnded: null },
      cfg.health,
    );
    expect(status.alive && !status.incapacitated).toBe(true);
    expect(w.jobById[id]?.reservedKey).toBe(key);
  }
  for (const n of holders.values()) expect(n).toBe(1);
  for (const id of w.colonistIds) {
    const key = w.jobById[id]?.reservedKey;
    if (key !== null && key !== undefined) expect(w.reservations[key]).toBe(id);
  }
}

function withPriorities(w: WorldState, patch: Partial<WorkPriorities>, ids: readonly ColonistId[] = w.colonistIds): WorldState {
  const workPrioritiesById = { ...w.workPrioritiesById };
  for (const id of ids) workPrioritiesById[id] = { ...must(w.workPrioritiesById[id]), ...patch };
  return { ...w, workPrioritiesById };
}

function withItem(
  w: WorldState,
  itemKind: ItemKindId,
  amount: number,
  tile: TileIndex,
  freshness: number | null = null,
): WorldState {
  const id = `i${w.nextItemSeq}`;
  return {
    ...w,
    items: { ...w.items, [id]: { id, seq: w.nextItemSeq, itemKind, amount, tile, freshness } },
    nextItemSeq: w.nextItemSeq + 1,
  };
}

const CLEAN: DirtyFlags = { nav: false, room: false, power: false };
const ALL_DIRTY: DirtyFlags = { nav: true, room: true, power: true };

/** Writes completed structures directly (test setup). dirty=false also rebuilds rooms + nav + the power grid. */
function withBuilt(w: WorldState, kind: StructureKind, tiles: readonly TilePos[], dirty: boolean): WorldState {
  const layer = cfg.build.structures[kind].layer;
  const arr = [...w.map.structures[layer]];
  for (const t of tiles) arr[idxOf(t)] = kind;
  let map: MapState = {
    ...w.map,
    structures: { ...w.map.structures, [layer]: arr },
    dirtyFlags: dirty ? ALL_DIRTY : CLEAN,
  };
  if (dirty) return { ...w, map };
  map = { ...map, ...computeRooms(map, cfg.map, cfg.build) };
  return { ...w, map, nav: buildNav(map, cfg), powerGrid: computePowerGrid(map, cfg.build, cfg.power) };
}

/** Events without their WLD-18 ids (for comparing event contents). */
const noIds = (events: readonly SimEvent[]): SimEventDraft[] =>
  events.map((e) => {
    const { id: _id, ...rest } = e;
    return rest as SimEventDraft;
  });

const eventsOf = <K extends SimEvent['kind']>(events: readonly SimEvent[], kind: K): Extract<SimEvent, { kind: K }>[] =>
  events.filter((e): e is Extract<SimEvent, { kind: K }> => e.kind === kind);

const tileOfColonist = (w: WorldState, id: ColonistId): TileIndex => {
  const p = must(w.positionById[id]);
  return toIndex(WIDTH, Math.floor(p.x), Math.floor(p.y));
};

const manhattan = (a: TileIndex, b: TileIndex): number => {
  const pa = toTilePos(WIDTH, a);
  const pb = toTilePos(WIDTH, b);
  return Math.abs(pa.x - pb.x) + Math.abs(pa.y - pb.y);
};

/** Nearest tree to the hatch (Manhattan, then row-major). */
function nearestTree(map: MapState): TilePos {
  let best = -1;
  map.objects.forEach((o, i) => {
    if (o === 'tree' && (best < 0 || manhattan(i, map.hatchIndex) < manhattan(best, map.hatchIndex))) best = i;
  });
  return toTilePos(WIDTH, best);
}

const WALL_STONE = cfg.build.structures.wall.cost.stone ?? 0;

// ---------------------------------------------------------------------------

describe('world module surface', () => {
  it('implements the WorldApi contract', () => {
    const api: WorldApi = worldModule;
    expect(typeof api.stepWorld).toBe('function');
    expect(typeof api.deserializeSave).toBe('function');
    expect(typeof api.isHourlyDue).toBe('function');
    expect(typeof api.depositToStorage).toBe('function');
  });
});

describe('config spec values', () => {
  it('[F] world & work values', () => {
    expect(WORLD_CONFIG.ticksPerGameHour).toBe(375);
    expect(WORLD_CONFIG.ticksPerRealSecond1x).toBe(10);
    expect(WORLD_CONFIG.colonistCount).toBe(3);
    expect(WORLD_CONFIG.speedOptions).toEqual([1, 3, 6, 12]);
    expect(WORK_CONFIG.workTypeOrder).toEqual(WORK_TYPE_IDS);
    expect(WORK_CONFIG.workTypeOrder[0]).toBe('firefighting');
    expect(WORK_CONFIG.designationWork).toEqual({
      mine: { workType: 'construction', skill: 'construction' },
      deconstruct: { workType: 'construction', skill: 'construction' },
      demolish: { workType: 'construction', skill: 'construction' },
      chop: { workType: 'growing', skill: 'plants' },
    });
    expect(WORK_CONFIG.construction).toEqual({ workType: 'construction', skill: 'construction' });
    expect(WORK_CONFIG.hauling).toEqual({ workType: 'hauling' });
  });

  it('WLD-16 calendar (director decision PR-D, 2026-12-02): [F] 24 game hours per day, [T] day 1 starts at 06:00', () => {
    expect(WORLD_CONFIG.hoursPerGameDay).toBe(24);
    expect(WORLD_CONFIG.startHour).toBe(6);
    expect(WORLD_CONFIG.startHour).toBeGreaterThanOrEqual(0);
    expect(WORLD_CONFIG.startHour).toBeLessThan(WORLD_CONFIG.hoursPerGameDay);
  });

  it('[T] initial values (Claude proposal, 2026-11-30)', () => {
    expect(WORLD_CONFIG.startingStorage).toEqual({ wood: 20, stone: 20, steel: 20, parts: 4 });
    expect(WORK_CONFIG.defaultPriority).toBe(3);
    expect(WORK_CONFIG.carryCapacity).toBe(75);
    expect(WORK_CONFIG.startingSkillLevel).toEqual({ min: 3, max: 6 });
    expect(WORK_CONFIG.minWorkSpeed).toBe(0.1);
  });

  it('[T] W2-0 hourly bucket offsets and event log retention (director W2-0 table, 2026-12-02)', () => {
    expect(WORLD_CONFIG.hourlyOffsets).toEqual({ power: 0, temp: 75, food: 150, needsMood: 225, storyteller: 300 });
    expect(Object.keys(WORLD_CONFIG.hourlyOffsets).sort()).toEqual([...HOURLY_BUCKET_IDS].sort());
    const offsets = HOURLY_BUCKET_IDS.map((b) => WORLD_CONFIG.hourlyOffsets[b]);
    expect(new Set(offsets).size).toBe(offsets.length);
    for (const o of offsets) expect(Number.isInteger(o) && o >= 0 && o < WORLD_CONFIG.ticksPerGameHour).toBe(true);
    expect(WORLD_CONFIG.eventLog).toEqual({ maxEntries: 200, maxAgeHours: 24 });
    expect(WORLD_CONFIG.eventLog.maxAgeHours * WORLD_CONFIG.ticksPerGameHour).toBe(9000);
    expect(SIM_CONFIG.item).toBe(ITEM_CONFIG);
  });

  it('OQ-105 work speed table = 0.20 + 0.16 x level (11 entries)', () => {
    expect(WORK_CONFIG.skillSpeedByLevel.length).toBe(11);
    WORK_CONFIG.skillSpeedByLevel.forEach((v, level) => expect(v).toBeCloseTo(0.2 + 0.16 * level, 12));
    expect(WORK_CONFIG.skillSpeedByLevel[5]).toBe(1);
  });
});

describe('WLD-20 world creation', () => {
  it('WLD-20 initial state', () => {
    expect(W0.seed).toBe(SEED);
    expect(W0.tick).toBe(0);
    expect(W0.paused).toBe(false);
    expect(W0.speed).toBe(WORLD_CONFIG.speedOptions[0]);
    expect(W0.colonistIds).toEqual(['c1', 'c2', 'c3']);
    expect(W0.nextColonistSeq).toBe(4);
    for (const id of W0.colonistIds) {
      expect(W0.positionById[id]).toEqual(centerOf(HATCH));
      expect(W0.healthById[id]).toEqual(createHealthState(cfg.health));
      expect(W0.lifeById[id]).toBe('active');
      expect(W0.jobById[id]).toBeNull();
      expect(W0.carryById[id]).toBeNull();
      expect(W0.movementById[id]).toEqual({ path: [] });
      for (const wt of WORK_TYPE_IDS) expect(W0.workPrioritiesById[id]?.[wt]).toBe(WORK_CONFIG.defaultPriority);
    }
    expect(W0.storage).toEqual(WORLD_CONFIG.startingStorage);
    expect(W0.storageFreshness).toEqual({});
    expect(W0.items).toEqual({});
    expect(W0.reservations).toEqual({});
    expect(W0.nextEventSeq).toBe(1);
    expect(W0.eventLog).toEqual([]);
    expect(W0.map.dirtyFlags).toEqual(CLEAN);
    expect(W0.map.rooms).toEqual([]);
    expect(W0.nav).toEqual(buildNav(W0.map, cfg));
  });

  it('WLD-20 map, then colonist skills (colonist order x SKILL_IDS order) come from the mapGen stream', () => {
    const streams = createRngStreams(SEED);
    const gen = generateMap(streams.mapGen, cfg.map);
    expect(W0.map.terrain).toEqual(gen.map.terrain);
    expect(W0.map.objects).toEqual(gen.map.objects);
    expect(W0.map.hatchIndex).toBe(gen.map.hatchIndex);
    let rng = gen.rng;
    for (const id of ['c1', 'c2', 'c3']) {
      for (const skill of SKILL_IDS) {
        const d = nextInt(rng, WORK_CONFIG.startingSkillLevel.min, WORK_CONFIG.startingSkillLevel.max);
        expect(W0.skillsById[id]?.[skill]).toBe(d.value);
        rng = d.rng;
      }
    }
    expect(W0.rng.mapGen).toEqual(rng);
    expect(W0.rng.combat).toEqual(streams.combat);
    expect(W0.rng.storyteller).toEqual(streams.storyteller);
    expect(W0.rng.wildlife).toEqual(streams.wildlife);
    expect(W0.rng.social).toEqual(streams.social);
  });

  it('WLD-20 the seed is stored uint32-normalized and recreates every unconsumed stream', () => {
    for (const seed of [0, 1, 7, -5, 2 ** 32 + 9, 0xffffffff]) {
      const w = createWorld(seed, cfg);
      expect(w.seed).toBe(seed >>> 0);
      expect(Number.isInteger(w.seed) && w.seed >= 0 && w.seed < 2 ** 32).toBe(true);
      const streams = createRngStreams(w.seed);
      expect(streams).toEqual(createRngStreams(seed));
      expect({ ...w.rng, mapGen: streams.mapGen }).toEqual(streams);
    }
  });

  it('WLD-20/80 deterministic per seed; the saved state is plain JSON', () => {
    expect(createWorld(SEED, cfg)).toEqual(W0);
    expect(createWorld(SEED + 1, cfg).map.objects).not.toEqual(W0.map.objects);
    const save = serializeWorld(W0);
    expect(JSON.parse(JSON.stringify(save))).toEqual(save);
  });
});

describe('WLD-21/22 entity helpers', () => {
  it('WLD-21 spawnColonist adds one id to every table', () => {
    const r = spawnColonist(
      W0,
      { position: { x: 3.5, y: 4.5 }, skills: must(W0.skillsById.c1), health: createHealthState(cfg.health) },
      cfg,
    );
    expect(r.colonistId).toBe('c4');
    expect(r.world.colonistIds).toEqual(['c1', 'c2', 'c3', 'c4']);
    expect(r.world.nextColonistSeq).toBe(5);
    expect(r.world.positionById.c4).toEqual({ x: 3.5, y: 4.5 });
    expect(r.world.lifeById.c4).toBe('active');
    expect(r.world.jobById.c4).toBeNull();
    expect(r.world.carryById.c4).toBeNull();
    expect(r.world.movementById.c4).toEqual({ path: [] });
    for (const table of TABLES) expect(r.world[table]).toHaveProperty('c4');
    expect(W0.colonistIds).toEqual(['c1', 'c2', 'c3']);
  });

  it('WLD-21 removeColonist leaves no ghost data and releases its reservation', () => {
    const w = step(W0, [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0)] }]).world;
    expect(Object.values(w.reservations)).toEqual(['c1']);
    const r = removeColonist(w, 'c1');
    expect(r.colonistIds).toEqual(['c2', 'c3']);
    for (const table of TABLES) expect(r[table]).not.toHaveProperty('c1');
    expect(r.reservations).toEqual({});
    expect(Object.values(r.items).map((i) => [i.itemKind, i.amount, i.freshness])).toEqual([['stone', WALL_STONE, null]]);
    expect(removeColonist(w, 'c99')).toBe(w);
  });

  it('WLD-22 colonist tile = floor of the continuous position', () => {
    expect(getColonistTile(W0, 'c1')).toBe(W0.map.hatchIndex);
  });
});

describe('WLD-30/46 derived speeds (ARCH-11)', () => {
  const full = { sight: 1, consciousness: 1, manipulation: 1, moving: 1 };

  it('WLD-30 move speed = base x (1 - pain) x moving x tile speed', () => {
    expect(getMoveSpeed({ accuracy: 0, moveSpeed: 0 }, full, 1, MOVEMENT_CONFIG)).toBe(MOVEMENT_CONFIG.baseTilesPerTick);
    expect(getMoveSpeed({ accuracy: 0.1, moveSpeed: 0.1 }, { ...full, moving: 0.5 }, 1.1, MOVEMENT_CONFIG)).toBeCloseTo(
      MOVEMENT_CONFIG.baseTilesPerTick * 0.9 * 0.5 * 1.1,
      12,
    );
  });

  it('WLD-46 work speed = max(min, table[level] x manipulation x consciousness)', () => {
    const t = WORK_CONFIG.skillSpeedByLevel;
    expect(getWorkSpeed(5, full, WORK_CONFIG)).toBe(t[5]);
    expect(getWorkSpeed(10, { ...full, manipulation: 0.5 }, WORK_CONFIG)).toBeCloseTo((t[10] ?? 0) * 0.5, 12);
    expect(getWorkSpeed(8, { ...full, manipulation: 0.5, consciousness: 0.5 }, WORK_CONFIG)).toBeCloseTo((t[8] ?? 0) * 0.25, 12);
    expect(getWorkSpeed(10, { ...full, manipulation: 0 }, WORK_CONFIG)).toBe(WORK_CONFIG.minWorkSpeed);
  });
});

describe('WLD-10/13/14/15 ticks, pause, speed, events', () => {
  it('WLD-10/13 one step = one tick; events carry the simulated tick and a cause key', () => {
    const r = step(W0, [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0), { x: -1, y: 0 }] }]);
    expect(r.world.tick).toBe(1);
    expect(noIds(r.events.slice(0, 2))).toEqual([
      { tick: 0, kind: 'blueprintPlaced', causeKey: 'labor', payload: { structure: 'wall', ...at(2, 0) } },
      {
        tick: 0,
        kind: 'blueprintRejected',
        causeKey: 'labor',
        payload: { structure: 'wall', x: -1, y: 0, reason: 'outOfBounds' },
      },
    ]);
    const r2 = step(r.world, [{ type: 'designateHarvest', designation: 'mine', tiles: [at(1, 1)] }]);
    expect(noIds(r2.events)[0]).toEqual({
      tick: 1,
      kind: 'designationRejected',
      causeKey: 'labor',
      payload: { designation: 'mine', ...at(1, 1), reason: 'invalidTarget' },
    });
  });

  it('WLD-10 pause: commands still apply, simulation and tick do not advance', () => {
    const p = step(W0, [{ type: 'togglePause' }]);
    expect(p.world.paused).toBe(true);
    expect(p.world.tick).toBe(0);
    const q = step(p.world, [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0)] }]);
    expect(q.world.tick).toBe(0);
    expect(Object.keys(q.world.map.blueprints)).toHaveLength(1);
    expect(q.world.reservations).toEqual({});
    expect(q.events.map((e) => e.tick)).toEqual([0]);
    const u = step(q.world, [{ type: 'togglePause' }]);
    expect(u.world.paused).toBe(false);
    expect(u.world.tick).toBe(1);
    expect(Object.keys(u.world.reservations)).toHaveLength(1);
  });

  it('WLD-15 setSpeed accepts only speedOptions and never changes simulation results', () => {
    expect(step(W0, [{ type: 'setSpeed', speed: 6 }]).world.speed).toBe(6);
    const bad = step(W0, [{ type: 'setSpeed', speed: 2 }]);
    expect(bad.world.speed).toBe(W0.speed);
    expect(noIds(bad.events)).toEqual([
      { tick: 0, kind: 'commandRejected', causeKey: 'system', payload: { command: 'setSpeed', reason: 'invalidSpeed' } },
    ]);
    const cmds: SimCommand[] = [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0), at(3, 0)] }];
    const a = run(W0, 300, cmds);
    const b = run(W0, 300, [{ type: 'setSpeed', speed: 12 }, ...cmds]);
    // WLD-15 (2026-12-01 v2): the retired 10x option is rejected.
    expect(step(W0, [{ type: 'setSpeed', speed: 10 }]).world.speed).toBe(W0.speed);
    expect({ ...b.world, speed: a.world.speed }).toEqual(a.world);
  });

  it('WLD-14 debugSkipTicks simulates n extra ticks (also while paused)', () => {
    expect(step(W0, [{ type: 'debugSkipTicks', ticks: 10 }]).world.tick).toBe(11);
    const paused = step(W0, [{ type: 'togglePause' }]).world;
    const r = step(paused, [{ type: 'debugSkipTicks', ticks: 10 }]);
    expect(r.world.tick).toBe(10);
    expect(r.world.paused).toBe(true);
    for (const ticks of [0, 2.5]) {
      const bad = step(W0, [{ type: 'debugSkipTicks', ticks }]);
      expect(bad.world.tick).toBe(1);
      expect(bad.events[0]?.payload).toEqual({ command: 'debugSkipTicks', reason: 'invalidTicks' });
    }
  });

  it('WLD-12 debug commands: add resource (clamped at 0), unknown colonist rejected', () => {
    expect(step(W0, [{ type: 'debugAddResource', resource: 'steel', amount: 5 }]).world.storage.steel).toBe(25);
    expect(step(W0, [{ type: 'debugAddResource', resource: 'steel', amount: -999 }]).world.storage.steel).toBe(0);
    const r = step(W0, [{ type: 'debugDamageColonist', colonistId: 'c9', part: 'leg', amount: 5 }]);
    expect(r.events[0]?.payload).toEqual({ command: 'debugDamageColonist', reason: 'unknownColonist' });
  });

  it('ARCH-03 an idle tick keeps unchanged tables by reference', () => {
    const r = step(W0);
    expect(r.world.map).toBe(W0.map);
    expect(r.world.nav).toBe(W0.nav);
    expect(r.world.healthById).toBe(W0.healthById);
    expect(r.world.storage).toBe(W0.storage);
    expect(r.world.reservations).toBe(W0.reservations);
    expect(r.world.eventLog).toBe(W0.eventLog);
    expect(r.world.storageFreshness).toBe(W0.storageFreshness);
    expect(r.world.nextEventSeq).toBe(W0.nextEventSeq);
  });
});

describe('WLD-30~33/52 movement', () => {
  it('WLD-30/31 walks 6 tiles at 0.25 tiles/tick and arrives on tick 24', () => {
    const goal = at(6, 0);
    for (let dx = 1; dx <= 6; dx++) expect(getTileSpeed(W0.map, idxOf(at(dx, 0)), MOVEMENT_CONFIG)).toBe(1);
    const r1 = step(W0, [{ type: 'moveColonist', colonistId: 'c1', ...goal }]);
    expect(r1.world.jobById.c1).toEqual({ kind: 'move', reservedKey: null, goal: idxOf(goal) });
    expect(r1.world.positionById.c1).toEqual({ x: HATCH.x + 0.75, y: HATCH.y + 0.5 });
    const r23 = run(r1.world, 22).world;
    expect(r23.positionById.c1).toEqual({ x: HATCH.x + 0.5 + 0.25 * 23, y: HATCH.y + 0.5 });
    expect(r23.jobById.c1?.kind).toBe('move');
    const r24 = step(r23).world;
    expect(r24.positionById.c1).toEqual(centerOf(goal));
    expect(r24.jobById.c1).toBeNull();
    expect(r24.movementById.c1).toEqual({ path: [] });
  });

  it('WLD-52 moveColonist rejections', () => {
    const rock = W0.map.objects.findIndex((o) => o === 'rockHill');
    const rockPos = toTilePos(WIDTH, rock);
    const enclosed = withBuilt(
      W0,
      'wall',
      [at(2, -1), at(3, -1), at(4, -1), at(2, 0), at(4, 0), at(2, 1), at(3, 1), at(4, 1)],
      false,
    );
    const reasons = (w: WorldState, cmd: SimCommand): unknown => step(w, [cmd]).events[0]?.payload;
    expect(reasons(W0, { type: 'moveColonist', colonistId: 'c9', x: 1, y: 1 })).toEqual({
      command: 'moveColonist',
      reason: 'unknownColonist',
    });
    expect(reasons(W0, { type: 'moveColonist', colonistId: 'c1', x: -1, y: 0 })).toMatchObject({ reason: 'outOfBounds' });
    expect(reasons(W0, { type: 'moveColonist', colonistId: 'c1', ...rockPos })).toMatchObject({ reason: 'impassable' });
    expect(reasons(enclosed, { type: 'moveColonist', colonistId: 'c1', ...at(3, 0) })).toMatchObject({
      reason: 'unreachable',
    });
    const downed = step(W0, [
      { type: 'debugDamageColonist', colonistId: 'c1', part: 'leg', amount: cfg.health.parts.leg.maxHp },
    ]).world;
    expect(reasons(downed, { type: 'moveColonist', colonistId: 'c1', ...at(1, 0) })).toMatchObject({
      reason: 'colonistUnavailable',
    });
    // a non-integer coordinate is not a grid tile
    for (const goal of [{ x: HATCH.x + 0.5, y: HATCH.y }, { x: HATCH.x, y: Number.NaN }]) {
      expect(reasons(W0, { type: 'moveColonist', colonistId: 'c1', ...goal })).toMatchObject({ reason: 'outOfBounds' });
    }
    // stale nav (dirty flags, before the stage-2 rebuild): start and goal both still in no region (-1) -> not connected
    const walled = withBuilt(W0, 'wall', [at(2, 0), at(3, 0)], false);
    const building = [...walled.map.structures.building];
    building[idxOf(at(2, 0))] = null;
    building[idxOf(at(3, 0))] = null;
    const stale: WorldState = {
      ...walled,
      map: { ...walled.map, structures: { ...walled.map.structures, building }, dirtyFlags: ALL_DIRTY },
      positionById: { ...walled.positionById, c1: centerOf(at(2, 0)) },
    };
    expect(stale.nav.regionByTile[idxOf(at(2, 0))]).toBe(-1);
    expect(stale.nav.regionByTile[idxOf(at(3, 0))]).toBe(-1);
    expect(reasons(stale, { type: 'moveColonist', colonistId: 'c1', ...at(3, 0) })).toMatchObject({
      reason: 'unreachable',
    });
  });

  it('WLD-32 re-paths around a wall completed on its route', () => {
    const goal = at(6, 0);
    let w = run(W0, 4, [{ type: 'moveColonist', colonistId: 'c1', ...goal }]).world;
    const wall = at(3, 0);
    w = withBuilt(w, 'wall', [wall], true);
    const r = runUntil(
      w,
      (cur) => {
        expect(tileOfColonist(cur, 'c1')).not.toBe(idxOf(wall));
        return cur.jobById.c1 === null;
      },
      200,
    );
    expect(r.world.positionById.c1).toEqual(centerOf(goal));
  });

  it('WLD-33 completing a wall pushes colonists and items off its tile', () => {
    const t = at(2, 0);
    let w = withPriorities(W0, Object.fromEntries(WORK_TYPE_IDS.map((wt) => [wt, 0])), ['c2', 'c3']);
    w = runUntil(w, (cur) => cur.jobById.c3 === null, 100, [{ type: 'moveColonist', colonistId: 'c3', ...t }]).world;
    expect(tileOfColonist(w, 'c3')).toBe(idxOf(t));
    w = withItem(w, 'steel', 3, idxOf(t));
    const r = runUntil(
      w,
      (_cur, ev) => eventsOf(ev, 'structureCompleted').length > 0,
      3000,
      [{ type: 'placeBlueprints', structure: 'wall', tiles: [t] }],
    );
    const up = { x: t.x, y: t.y - 1 };
    expect(r.world.positionById.c3).toEqual(centerOf(up));
    expect(r.world.jobById.c3).toBeNull();
    expect(Object.values(r.world.items).map((i) => [i.itemKind, i.amount, i.tile])).toEqual([['steel', 3, idxOf(up)]]);
  });
});

describe('WLD-40~44 reservations and job selection', () => {
  it('WLD-43/45 one target -> only c1 reserves it; already at storage -> withdraws the same tick', () => {
    const r = step(W0, [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0)] }]);
    const key = bpKey('wall', at(2, 0));
    expect(r.world.reservations).toEqual({ [key]: 'c1' });
    expect(r.world.jobById.c1).toMatchObject({
      kind: 'deliver',
      reservedKey: key,
      resource: 'stone',
      amount: WALL_STONE,
      stage: 'toSite',
    });
    expect(r.world.carryById.c1).toEqual({ itemKind: 'stone', amount: WALL_STONE, freshness: null });
    expect(r.world.storage.stone).toBe(WORLD_CONFIG.startingStorage.stone - WALL_STONE);
    expect(r.world.jobById.c2).toBeNull();
    expect(r.world.jobById.c3).toBeNull();
  });

  it('WLD-42/43 three targets: colonistIds order, nearest first, one each', () => {
    const tiles = [at(4, 0), at(-2, 0), at(0, -3)];
    const r = step(W0, [{ type: 'placeBlueprints', structure: 'wall', tiles }]);
    expect(r.world.jobById.c1?.reservedKey).toBe(bpKey('wall', at(-2, 0)));
    expect(r.world.jobById.c2?.reservedKey).toBe(bpKey('wall', at(0, -3)));
    expect(r.world.jobById.c3?.reservedKey).toBe(bpKey('wall', at(4, 0)));
    expectReservationInvariant(r.world);
  });

  it('WLD-42 work type order: construction beats growing even when the tree is nearer', () => {
    const tree = nearestTree(W0.map);
    const dTree = manhattan(idxOf(tree), W0.map.hatchIndex);
    const far = W0.map.objects.findIndex(
      (o, i) =>
        o === null &&
        W0.nav.passable[i] === 1 &&
        manhattan(i, W0.map.hatchIndex) > dTree &&
        manhattan(i, W0.map.hatchIndex) <= dTree + 6,
    );
    expect(far).toBeGreaterThanOrEqual(0);
    const cmds: SimCommand[] = [
      { type: 'designateHarvest', designation: 'chop', tiles: [tree] },
      { type: 'placeBlueprints', structure: 'wall', tiles: [toTilePos(WIDTH, far)] },
    ];
    const r = step(W0, cmds);
    expect(r.world.jobById.c1?.kind).toBe('deliver');
    expect(r.world.jobById.c2).toMatchObject({ kind: 'harvest', target: idxOf(tree) });
  });

  it('WLD-42 priorities: 1 before 3, and 0 disables the work type', () => {
    const tree = nearestTree(W0.map);
    const cmds: SimCommand[] = [
      { type: 'designateHarvest', designation: 'chop', tiles: [tree] },
      { type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0)] },
    ];
    const growingFirst = step(withPriorities(W0, { growing: 1 }), cmds).world;
    expect(growingFirst.jobById.c1?.kind).toBe('harvest');
    const noConstruction = step(withPriorities(W0, { construction: 0 }), cmds).world;
    expect(noConstruction.jobById.c1?.kind).toBe('harvest');
    expect(noConstruction.jobById.c2).toBeNull();
    expect(noConstruction.jobById.c3).toBeNull();
  });

  it('WLD-44 delivery amount is limited by available storage', () => {
    const r = step(W0, [
      { type: 'debugAddResource', resource: 'stone', amount: 3 - WORLD_CONFIG.startingStorage.stone },
      { type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0)] },
    ]);
    expect(r.world.carryById.c1).toEqual({ itemKind: 'stone', amount: 3, freshness: null });
    expect(r.world.storage.stone).toBe(0);
    expect(r.world.jobById.c2).toBeNull();
  });

  it('WLD-41/44 delivery uses the first missing resource that storage can supply (regression)', () => {
    const mixed = {
      ...cfg,
      build: {
        ...cfg.build,
        structures: { ...cfg.build.structures, wall: { ...cfg.build.structures.wall, cost: { wood: 2, stone: 5 } } },
      },
    };
    const noWood = stepWorld(W0, [{ type: 'debugAddResource', resource: 'wood', amount: -1000 }], mixed).world;
    const r = stepWorld(noWood, [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0)] }], mixed);
    expect(r.world.jobById.c1).toMatchObject({ kind: 'deliver', resource: 'stone', amount: 5 });
    expect(r.world.carryById.c1).toEqual({ itemKind: 'stone', amount: 5, freshness: null });
  });

  it('WLD-44 hauling takes at most carryCapacity and leaves the rest', () => {
    const tile = idxOf(at(2, 0));
    const w = withItem(W0, 'stone', WORK_CONFIG.carryCapacity + 25, tile);
    const r = runUntil(w, (cur) => cur.carryById.c1 !== null, 100);
    expect(r.world.carryById.c1).toEqual({ itemKind: 'stone', amount: WORK_CONFIG.carryCapacity, freshness: null });
    expect(Object.values(r.world.items).map((i) => [i.amount, i.tile])).toEqual([[25, tile]]);
  });

  it('WLD-41 a roof (no cost) goes straight to building', () => {
    const r = step(W0, [{ type: 'placeBlueprints', structure: 'roof', tiles: [at(2, 0)] }]);
    expect(r.world.jobById.c1).toMatchObject({ kind: 'build', reservedKey: bpKey('roof', at(2, 0)) });
  });

  it('WLD-41 skill hurdle: colonists below it never build', () => {
    const strict = { ...cfg, build: { ...cfg.build, structures: { ...cfg.build.structures, roof: { ...cfg.build.structures.roof, skillHurdle: 11 } } } };
    const r = stepWorld(W0, [{ type: 'placeBlueprints', structure: 'roof', tiles: [at(2, 0)] }], strict);
    expect(r.world.reservations).toEqual({});
  });
});

describe('WLD-45~50 work loop', () => {
  it('WLD-45/47/48 chop -> work ticks per OQ-105 -> wood dropped -> hauled into storage', () => {
    const tree = nearestTree(W0.map);
    let workStart = -1;
    const r = runUntil(
      W0,
      (cur, ev) => {
        if (workStart < 0 && cur.jobById.c1?.kind === 'harvest' && cur.jobById.c1.stage === 'work') workStart = cur.tick - 1;
        return eventsOf(ev, 'itemsStored').length > 0;
      },
      4000,
      [{ type: 'designateHarvest', designation: 'chop', tiles: [tree] }],
    );
    const harvest = eventsOf(r.events, 'harvestCompleted');
    expect(harvest).toHaveLength(1);
    expect(harvest[0]?.payload).toEqual({ designation: 'chop', ...tree, colonistId: 'c1' });
    const speed = getWorkSpeed(
      must(W0.skillsById.c1).plants,
      getCapacities(must(W0.healthById.c1), cfg.health),
      WORK_CONFIG,
    );
    let sum = 0;
    let ticks = 0;
    while (sum < (cfg.map.objects.tree.harvest?.workTicks ?? 0)) {
      sum += speed;
      ticks++;
    }
    expect((harvest[0]?.tick ?? 0) - workStart).toBe(ticks);
    const woodYield = cfg.map.objects.tree.harvest?.yield.wood ?? 0;
    expect(eventsOf(r.events, 'itemsStored')[0]?.payload).toMatchObject({ itemKind: 'wood', amount: woodYield });
    expect(r.world.storage.wood).toBe(WORLD_CONFIG.startingStorage.wood + woodYield);
    expect(r.world.map.objects[idxOf(tree)]).toBeNull();
    expect(r.world.map.designations).toEqual({});
    expect(r.world.items).toEqual({});
  });

  it('WLD-49/50/70 deliver -> build -> structure completed -> caches rebuilt at the end of the same tick', () => {
    const t = at(2, 0);
    const r = runUntil(
      W0,
      (_cur, ev) => eventsOf(ev, 'structureCompleted').length > 0,
      3000,
      [{ type: 'placeBlueprints', structure: 'wall', tiles: [t] }],
    );
    expect(eventsOf(r.events, 'structureCompleted')[0]?.payload).toEqual({ structure: 'wall', ...t, colonistId: 'c1' });
    expect(r.world.map.structures.building[idxOf(t)]).toBe('wall');
    expect(r.world.map.blueprints).toEqual({});
    expect(r.world.storage.stone).toBe(WORLD_CONFIG.startingStorage.stone - WALL_STONE);
    expect(r.world.reservations).toEqual({});
    // WLD-70 stage 6: the completing tick already returns a clean world with fresh caches.
    expect(r.world.map.dirtyFlags).toEqual(CLEAN);
    expect(r.world.nav.passable[idxOf(t)]).toBe(0);
    expect(r.world.nav.regionByTile[idxOf(t)]).toBe(-1);
    expect(r.world.nav).toEqual(buildNav(r.world.map, cfg));
    const rooms = computeRooms(r.world.map, cfg.map, cfg.build);
    expect(r.world.map.roomIdByTile).toEqual(rooms.roomIdByTile);
    expect(r.world.map.rooms).toEqual(rooms.rooms);
  });

  it('WLD-70 a world that enters a tick dirty is rebuilt in stage 2', () => {
    const t = at(2, 0);
    const dirty = withBuilt(W0, 'wall', [t], true);
    expect(dirty.nav.passable[idxOf(t)]).toBe(1);
    const next = step(dirty).world;
    expect(next.map.dirtyFlags).toEqual(CLEAN);
    expect(next.nav.passable[idxOf(t)]).toBe(0);
    expect(next.nav).toEqual(buildNav(next.map, cfg));
  });

  it('WLD-70 stepWorld never returns a dirty world once a tick was simulated (harvest + build loop)', () => {
    const tree = nearestTree(W0.map);
    let w = W0;
    let sawCompletion = false;
    for (let i = 0; i < 1500; i++) {
      const r = step(w, i === 0 ? [
        { type: 'designateHarvest', designation: 'chop', tiles: [tree] },
        { type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0)] },
      ] : []);
      w = r.world;
      if (r.events.some((e) => e.kind === 'harvestCompleted' || e.kind === 'structureCompleted')) sawCompletion = true;
      expect(w.map.dirtyFlags).toEqual(CLEAN);
    }
    expect(sawCompletion).toBe(true);
    expect(w.nav).toEqual(buildNav(w.map, cfg));
  });
});

describe('WLD-32/48/49/51 second leg unreachable after the first leg (regression)', () => {
  // Square ring of tiles at Chebyshev distance r around `center` (center relative to the hatch).
  const ring = (center: TilePos, r: number): TilePos[] => {
    const tiles: TilePos[] = [];
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r) tiles.push({ x: center.x + dx, y: center.y + dy });
      }
    }
    return tiles;
  };
  const idleOthers = withPriorities(W0, Object.fromEntries(WORK_TYPE_IDS.map((wt) => [wt, 0])), ['c2', 'c3']);
  const awayAt = (p: TilePos): WorldState =>
    runUntil(idleOthers, (cur) => cur.jobById.c1 === null, 200, [{ type: 'moveColonist', colonistId: 'c1', ...p }]).world;
  const deliveredStone = (w: WorldState, p: TilePos): number =>
    w.map.blueprints[blueprintKey('building', idxOf(p))]?.delivered.stone ?? 0;

  it('deliver: blueprint sealed off during the trip to the hatch -> no remote delivery, storage kept, job cancelled', () => {
    const bp = at(4, 0);
    const key = bpKey('wall', bp);
    const assigned = step(awayAt(at(-4, 0)), [{ type: 'placeBlueprints', structure: 'wall', tiles: [bp] }]).world;
    expect(assigned.jobById.c1).toMatchObject({ kind: 'deliver', stage: 'toStorage', reservedKey: key });
    expect(must(assigned.movementById.c1).path.length).toBeGreaterThan(0);

    // A wall ring completes around the blueprint while c1 is still walking to the hatch (nav rebuilt next tick).
    const sealed = withBuilt(assigned, 'wall', ring(bp, 2), true);
    const r = runUntil(sealed, (cur) => cur.jobById.c1 === null, 200);
    expect(tileOfColonist(r.world, 'c1')).toBe(W0.map.hatchIndex);
    expect(deliveredStone(r.world, bp)).toBe(0);
    expect(r.world.storage.stone).toBe(WORLD_CONFIG.startingStorage.stone);
    expect(r.world.carryById.c1).toBeNull();
    expect(r.world.movementById.c1).toEqual({ path: [] });
    expect(r.world.reservations).toEqual({});
    expect(r.world.items).toEqual({});

    // The unreachable blueprint is never re-assigned or delivered remotely later.
    const later = run(r.world, 50).world;
    expect(deliveredStone(later, bp)).toBe(0);
    expect(later.storage.stone).toBe(WORLD_CONFIG.startingStorage.stone);
    expect(later.jobById.c1).toBeNull();
    expect(later.reservations).toEqual({});
  });

  it('deliver: a blueprint next to the hatch is still delivered from the hatch without moving', () => {
    const bp = at(1, 0);
    const r = runUntil(idleOthers, (cur) => deliveredStone(cur, bp) === WALL_STONE, 5, [
      { type: 'placeBlueprints', structure: 'wall', tiles: [bp] },
    ]);
    expect(r.world.positionById.c1).toEqual(centerOf(HATCH));
    expect(r.world.storage.stone).toBe(WORLD_CONFIG.startingStorage.stone - WALL_STONE);
  });

  it('haul: hatch sealed off during the trip to the item -> no remote storing, item kept, job cancelled', () => {
    const itemTile = idxOf(at(-5, 4));
    const withSteel = withItem(awayAt(at(-5, 0)), 'steel', 3, itemTile);
    const itemId = must(Object.keys(withSteel.items)[0]);
    const assigned = step(withSteel).world;
    expect(assigned.jobById.c1).toMatchObject({ kind: 'haul', stage: 'toItem', itemId, reservedKey: 'item:' + itemId });
    expect(must(assigned.movementById.c1).path.length).toBeGreaterThan(0);

    // A wall ring completes around the hatch while c1 is still walking to the item (nav rebuilt next tick).
    const sealed = withBuilt(assigned, 'wall', ring(HATCH, 2), true);
    const r = runUntil(sealed, (cur) => cur.jobById.c1 === null, 200);
    expect(tileOfColonist(r.world, 'c1')).toBe(itemTile);
    expect(eventsOf(r.events, 'itemsStored')).toEqual([]);
    expect(r.world.storage.steel).toBe(W0.storage.steel);
    expect(r.world.items).toEqual(withSteel.items);
    expect(r.world.carryById.c1).toBeNull();
    expect(r.world.movementById.c1).toEqual({ path: [] });
    expect(r.world.reservations).toEqual({});

    // Hauling is never re-assigned while the hatch is unreachable.
    const later = run(r.world, 50);
    expect(eventsOf(later.events, 'itemsStored')).toEqual([]);
    expect(later.world.storage.steel).toBe(W0.storage.steel);
    expect(later.world.items).toEqual(withSteel.items);
    expect(later.world.jobById.c1).toBeNull();
    expect(later.world.reservations).toEqual({});
  });

  it('haul: an item on the hatch tile is still stored without moving', () => {
    const w = withItem(idleOthers, 'steel', 3, W0.map.hatchIndex);
    const r = runUntil(w, (_cur, ev) => eventsOf(ev, 'itemsStored').length > 0, 5);
    expect(eventsOf(r.events, 'itemsStored')[0]?.payload).toEqual({ itemKind: 'steel', amount: 3, colonistId: 'c1' });
    expect(r.world.positionById.c1).toEqual(centerOf(HATCH));
    expect(r.world.storage.steel).toBe((W0.storage.steel ?? 0) + 3);
    expect(r.world.items).toEqual({});
  });
});

describe('WLD-51 reservation release invariant', () => {
  const place: SimCommand = { type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0)] };
  const key = bpKey('wall', at(2, 0));
  const carrying = step(W0, [place]).world;
  const stoneItems = (w: WorldState): [number, number][] =>
    Object.values(w.items)
      .filter((i) => i.itemKind === 'stone')
      .map((i) => [i.amount, i.tile]);

  it('WLD-51/61 incapacitation releases reservations and drops the carried stack', () => {
    expect(carrying.reservations).toEqual({ [key]: 'c1' });
    const legHp = cfg.health.parts.leg.maxHp;
    const r = step(carrying, [{ type: 'debugDamageColonist', colonistId: 'c1', part: 'leg', amount: legHp }]);
    expect(r.world.lifeById.c1).toBe('incapacitated');
    expect(r.world.jobById.c1).toBeNull();
    expect(r.world.carryById.c1).toBeNull();
    expect(r.world.reservations).toEqual({});
    expect(stoneItems(r.world)).toEqual([[WALL_STONE, tileOfColonist(r.world, 'c1')]]);
    expect(noIds(eventsOf(r.events, 'colonistIncapacitated'))).toEqual([
      { tick: 1, kind: 'colonistIncapacitated', causeKey: 'injury', payload: { colonistId: 'c1', causes: ['legDestroyed'] } },
    ]);
    const next = step(r.world).world;
    expect(next.reservations[key]).toBe('c2');
    expectReservationInvariant(next);
  });

  it('WLD-51/61 death releases reservations', () => {
    const r = step(carrying, [{ type: 'debugDamageColonist', colonistId: 'c1', part: 'torso', amount: 1000 }]);
    expect(r.world.lifeById.c1).toBe('dead');
    expect(r.world.reservations).toEqual({});
    expect(eventsOf(r.events, 'colonistDied')[0]?.payload).toEqual({ colonistId: 'c1', causes: ['torsoDestroyed'] });
  });

  // Pausing in the same step isolates stage 1: unpaused, stage 3 re-assigns freed targets in the same tick.
  const PAUSE: SimCommand = { type: 'togglePause' };

  it('WLD-51/52 a move order cancels the job and drops what it carries', () => {
    const move: SimCommand = { type: 'moveColonist', colonistId: 'c1', ...at(-3, 0) };
    const r = step(carrying, [PAUSE, move]);
    expect(r.world.jobById.c1?.kind).toBe('move');
    expect(r.world.reservations).toEqual({});
    expect(r.world.carryById.c1).toBeNull();
    expect(stoneItems(r.world)).toEqual([[WALL_STONE, W0.map.hatchIndex]]);
    // regression (WLD-43): unpaused, the freed blueprint is re-assigned to c2 in the same tick
    const live = step(carrying, [move]).world;
    expect(live.jobById.c1?.kind).toBe('move');
    expect(live.reservations[key]).toBe('c2');
    expect(Object.values(live.reservations)).not.toContain('c1');
  });

  it('WLD-51/71 cancelBlueprints and undo cancel jobs that reserve them', () => {
    for (const cmd of [{ type: 'cancelBlueprints', tiles: [at(2, 0)] }, { type: 'undoLastPlacement' }] as SimCommand[]) {
      const r = step(carrying, [PAUSE, cmd]);
      expect(r.world.jobById.c1).toBeNull();
      expect(r.world.reservations).toEqual({});
      expect(r.world.map.blueprints).toEqual({});
      expect(eventsOf(r.events, 'blueprintCancelled')[0]?.payload).toEqual({ structure: 'wall', ...at(2, 0) });
      expect(stoneItems(r.world)).toEqual([[WALL_STONE, W0.map.hatchIndex]]);
      // regression (WLD-43/45): unpaused, c1 picks the dropped stone back up for hauling in the same tick
      const live = step(carrying, [cmd]).world;
      expect(live.jobById.c1?.kind).toBe('haul');
      expect(live.reservations).not.toHaveProperty(key);
    }
  });

  it('WLD-71 cancelling a blueprint drops its delivered resources on its tile', () => {
    const delivered = runUntil(
      W0,
      (cur) => (cur.map.blueprints[blueprintKey('building', idxOf(at(2, 0)))]?.delivered.stone ?? 0) === WALL_STONE,
      500,
      [place],
    ).world;
    const r = step(delivered, [PAUSE, { type: 'cancelBlueprints', tiles: [at(2, 0)] }]);
    expect(stoneItems(r.world)).toEqual([[WALL_STONE, idxOf(at(2, 0))]]);
    expect(r.world.reservations).toEqual({});
  });

  it('WLD-51 cancelDesignations cancels the harvest job', () => {
    const tree = nearestTree(W0.map);
    const w = step(W0, [{ type: 'designateHarvest', designation: 'chop', tiles: [tree] }]).world;
    expect(w.jobById.c1?.kind).toBe('harvest');
    const r = step(w, [{ type: 'cancelDesignations', tiles: [tree] }]);
    expect(r.world.jobById.c1).toBeNull();
    expect(r.world.reservations).toEqual({});
    expect(r.world.map.designations).toEqual({});
  });
});

describe('WLD-60 bleeding', () => {
  it('WLD-60 untended torso wound bleeds weight x lost HP per game hour (375 ticks)', () => {
    const part: BodyPartId = 'torso';
    let w = step(W0, [{ type: 'debugDamageColonist', colonistId: 'c1', part, amount: 10 }]).world;
    w = run(w, WORLD_CONFIG.ticksPerGameHour - 1).world;
    expect(w.healthById.c1?.bloodLoss).toBeCloseTo(10 * cfg.health.parts.torso.bleedWeight, 6);
    expect(w.healthById.c2).toBe(W0.healthById.c2);
  });
});

describe('WLD-80~85 save schema v5', () => {
  /**
   * Director budget for one save: serialized JSON <= 200KB for a late-game base on 160x120 (PR-D 2026-12-02: 150KB;
   * raised to 200KB by the 2026-12-03 W2-1 directive §0 for power / climate state).
   */
  const SAVE_BUDGET_BYTES = 200_000;
  const busy = (): WorldState =>
    run(W0, 200, [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0), at(3, 0)] }]).world;

  type JsonRecord = Record<string, unknown>;
  /** Plain-JSON deep copy (what a save file read back from disk looks like). */
  const json = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
  /** Plain-JSON deep copy viewed as an untyped record. */
  const jsonRecord = <R>(value: unknown): R => JSON.parse(JSON.stringify(value)) as R;

  // Independent oracles for the WLD-81 layer formats (test-side expectations, not the implementation).
  const rleOracle = (layer: readonly unknown[]): { values: unknown[]; runs: number[] } => {
    const values: unknown[] = [];
    const runs: number[] = [];
    layer.forEach((v, i) => {
      if (i > 0 && layer[i - 1] === v) runs[runs.length - 1] = (runs[runs.length - 1] ?? 0) + 1;
      else {
        values.push(v);
        runs.push(1);
      }
    });
    return { values, runs };
  };
  const sparseOracle = (layer: readonly unknown[]): JsonRecord => {
    const out: JsonRecord = {};
    layer.forEach((v, i) => {
      if (v !== null) out[String(i)] = v;
    });
    return out;
  };
  /** The saved (v3 / v4) form of a plain (array-layer) map, built from the oracles: every structure layer present. */
  const compactMapOracle = (map: JsonRecord): JsonRecord => {
    const structures = map.structures as Record<string, unknown[]>;
    const out: JsonRecord = {
      ...map,
      terrain: rleOracle(map.terrain as unknown[]),
      objects: rleOracle(map.objects as unknown[]),
      structures: Object.fromEntries(Object.entries(structures).map(([layer, cells]) => [layer, sparseOracle(cells)])),
    };
    delete out.roomIdByTile;
    delete out.rooms;
    delete out.buildingIdByTile;
    return out;
  };
  const mapValues = (record: unknown, f: (v: JsonRecord) => unknown): JsonRecord =>
    Object.fromEntries(Object.entries(record as Record<string, JsonRecord>).map(([k, v]) => [k, f(v)]));
  /**
   * WLD-85 test-side oracle: the v4 form of a v3 saved world (independent of the implementation). gridDirty ->
   * dirtyFlags, + wire layer / buildings / zones, blueprint rotation 0, item `resource` -> `itemKind` + freshness null,
   * + storageFreshness / nextEventSeq / eventLog.
   */
  const v4WorldOracle = (w3: JsonRecord): JsonRecord => {
    const map: JsonRecord = { ...(w3.map as JsonRecord) };
    const g = map.gridDirty === true;
    delete map.gridDirty;
    map.dirtyFlags = { nav: g, room: g, power: g };
    map.structures = { ...(map.structures as JsonRecord), wire: {} };
    map.buildingsById = {};
    map.nextBuildingSeq = 1;
    map.zonesById = {};
    map.nextZoneSeq = 1;
    map.blueprints = mapValues(map.blueprints, (b) => ({ ...b, rotation: 0 }));
    const toItem = (stack: JsonRecord): JsonRecord => {
      const { resource, ...rest } = stack;
      return { ...rest, itemKind: resource, freshness: null };
    };
    return {
      ...w3,
      map,
      items: mapValues(w3.items, toItem),
      carryById: mapValues(w3.carryById, (c) => (c === null ? null : toItem(c))),
      storageFreshness: {},
      nextEventSeq: 1,
      eventLog: [],
    };
  };
  /**
   * WLD-85 test-side oracle: the v5 form of a v4 saved world — + empty climate, eventLog without the
   * EVENT_LOG_EXCLUDED_KINDS entries (order kept).
   */
  const v5WorldOracle = (w4: JsonRecord): JsonRecord => ({
    ...w4,
    climate: { weather: { rain: null, anomaly: null }, roomTemps: {} },
    eventLog: (w4.eventLog as JsonRecord[]).filter((e) => !(EVENT_LOG_EXCLUDED_KINDS as readonly unknown[]).includes(e.kind)),
  });
  /** The world as an older save restores it: no event history (v4 adds the log empty, WLD-85), no climate (v5). */
  const withoutEventLog = (w: WorldState): WorldState => ({ ...w, eventLog: [], nextEventSeq: 1, climate: createClimateState() });
  /**
   * A week-1-feature world shaped like an older save (test-side downgrade of the v4 fields): v3 = compact layers +
   * seed, v2 = array layers without seed / caches, v1 = the full week-1 world with plain-array caches.
   */
  const legacyWorld = (w: WorldState, version: 1 | 2 | 3): JsonRecord => {
    const world = jsonRecord<JsonRecord & { map: JsonRecord }>(w);
    delete world.climate;
    delete world.powerGrid;
    delete world.storageFreshness;
    delete world.nextEventSeq;
    delete world.eventLog;
    const toResource = (stack: JsonRecord): JsonRecord => {
      const { itemKind, freshness: _f, ...rest } = stack;
      return { ...rest, resource: itemKind };
    };
    world.items = mapValues(world.items, toResource);
    world.carryById = mapValues(world.carryById, (c) => (c === null ? null : toResource(c)));
    const map = world.map;
    const flags = w.map.dirtyFlags;
    delete map.dirtyFlags;
    map.gridDirty = flags.nav || flags.room || flags.power;
    for (const key of ['buildingsById', 'nextBuildingSeq', 'buildingIdByTile', 'zonesById', 'nextZoneSeq']) delete map[key];
    const structures = { ...(map.structures as JsonRecord) };
    delete structures.wire;
    map.structures = structures;
    map.blueprints = mapValues(map.blueprints, (b) => {
      const { rotation: _r, ...rest } = b;
      return rest;
    });
    map.roomIdByTile = Array.from(w.map.roomIdByTile);
    world.nav = {
      width: w.nav.width,
      height: w.nav.height,
      passable: Array.from(w.nav.passable, (p) => p === 1),
      moveCost: Array.from(w.nav.moveCost),
      regionByTile: Array.from(w.nav.regionByTile),
    };
    if (version === 3) {
      delete world.nav;
      world.map = compactMapOracle(map);
      return world;
    }
    delete world.seed;
    if (version === 2) {
      delete world.nav;
      delete map.roomIdByTile;
      delete map.rooms;
    }
    return world;
  };
  /** A late-game base on the current map: walls on a 6-tile room grid (doors mid-wall), floors, roofs over a
   *  50x50 square around the hatch (natural objects skipped), 8 colonists and 60 ground items. */
  const lateBase = (): WorldState => {
    let w = W0;
    const building = [...w.map.structures.building];
    const floor = [...w.map.structures.floor];
    const roof = [...w.map.structures.roof];
    const side = 50;
    const x0 = HATCH.x - side / 2;
    const y0 = HATCH.y - side / 2;
    for (let y = y0; y < y0 + side; y++) {
      for (let x = x0; x < x0 + side; x++) {
        const i = idxOf({ x, y });
        if (w.map.objects[i] !== null) continue;
        const rx = (x - x0) % 6;
        const ry = (y - y0) % 6;
        if (rx === 0 || ry === 0) building[i] = rx === 3 || ry === 3 ? 'door' : 'wall';
        else floor[i] = 'floor';
        roof[i] = 'roof';
      }
    }
    const map: MapState = { ...w.map, structures: { ...w.map.structures, building, floor, roof } };
    const withRooms: MapState = { ...map, ...computeRooms(map, cfg.map, cfg.build) };
    w = { ...w, map: withRooms, nav: buildNav(withRooms, cfg), powerGrid: computePowerGrid(withRooms, cfg.build, cfg.power) };
    while (w.colonistIds.length < 8) {
      w = spawnColonist(w, { position: centerOf(HATCH), skills: must(W0.skillsById.c1), health: createHealthState(cfg.health) }, cfg).world;
    }
    for (let k = 0; k < 60; k++) w = withItem(w, RESOURCE_ORDER[k % RESOURCE_ORDER.length] ?? 'wood', 75, idxOf(at(-30 + k, 40)));
    return w;
  };
  const RESOURCE_ORDER: readonly ItemKindId[] = ['wood', 'stone', 'steel', 'parts'];

  it('WLD-81/85 serializeWorld v5: caches (powerGrid included) dropped, terrain / objects run-length encoded, structures (wire included) sparse, the rest unchanged', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(5);
    const built = withBuilt(
      withBuilt(withBuilt(withBuilt(W0, 'wall', [at(2, 0), at(3, 0)], false), 'floor', [at(2, 1)], false), 'roof', [at(2, 1), at(3, 1)], false),
      'wire',
      [at(3, 0), at(4, 0)],
      false,
    );
    const before = serializeWorld(built);
    const save = serializeWorld(built);
    expect(save.schemaVersion).toBe(5);
    const expected = jsonRecord<JsonRecord & { map: JsonRecord }>(built);
    delete expected.nav;
    delete expected.powerGrid;
    // The TypedArray caches become plain objects through JSON; the oracle needs the plain-array layers only.
    expect(json(save.world)).toEqual({ ...expected, map: compactMapOracle({ ...expected.map, structures: json(built.map.structures) }) });
    expect(save.world.seed).toBe(SEED);
    expect('nav' in save.world).toBe(false);
    expect('powerGrid' in save.world).toBe(false);
    expect(save.world.climate).toEqual(built.climate);
    expect('roomIdByTile' in save.world.map).toBe(false);
    expect('buildingIdByTile' in save.world.map).toBe(false);
    expect('rooms' in save.world.map).toBe(false);
    expect(save.world.map.structures.building).toEqual({ [String(idxOf(at(2, 0)))]: 'wall', [String(idxOf(at(3, 0)))]: 'wall' });
    expect(save.world.map.structures.wire).toEqual({ [String(idxOf(at(3, 0)))]: 'wire', [String(idxOf(at(4, 0)))]: 'wire' });
    expect(Object.keys(save.world.map.structures.roof).map(Number)).toEqual([idxOf(at(2, 1)), idxOf(at(3, 1))]);
    expect(save.world.map.dirtyFlags).toEqual(CLEAN);
    // Pure: the input still has its caches and array layers.
    expect(serializeWorld(built)).toEqual(before);
    expect(built.nav).toEqual(buildNav(built.map, cfg));
  });

  it('WLD-81 encodeRle is canonical; WLD-82 decodeRle inverts it and accepts non-canonical runs', () => {
    expect(encodeRle([])).toEqual({ values: [], runs: [] });
    expect(encodeRle(['a', 'a', null, null, null, 'b', 'a'])).toEqual({ values: ['a', null, 'b', 'a'], runs: [2, 3, 1, 1] });
    for (const layer of [W0.map.terrain, W0.map.objects, [null], ['x', 'x', 'x']]) {
      const input = [...layer];
      const rle = encodeRle(input);
      expect(rle).toEqual(rleOracle(layer));
      expect(input).toEqual(layer); // not mutated
      rle.values.forEach((v, k) => {
        if (k > 0) expect(v).not.toBe(rle.values[k - 1]);
      });
      expect(decodeRle(json(rle), layer.length)).toEqual(layer);
    }
    expect(decodeRle({ values: ['a', 'a'], runs: [1, 2] }, 3)).toEqual(['a', 'a', 'a']);
    expect(decodeRle({ values: [], runs: [] }, 0)).toEqual([]);
  });

  it('WLD-82 decodeRle rejects malformed layers with invalidSave', () => {
    const bad: unknown[] = [
      null,
      7,
      [],
      { values: ['a'] },
      { runs: [1] },
      { values: 'a', runs: [1] },
      { values: ['a'], runs: 1 },
      { values: ['a', 'b'], runs: [3] },
      { values: ['a'], runs: [0] },
      { values: ['a', 'b'], runs: [-1, 4] },
      { values: ['a'], runs: [1.5] },
      { values: ['a'], runs: ['3'] },
      { values: ['a'], runs: [2] },
      { values: ['a'], runs: [4] },
    ];
    for (const layer of bad) expect(() => decodeRle(layer, 3), JSON.stringify(layer)).toThrow('invalidSave');
  });

  it('WLD-84 fillSaveDefaults fills only absent / undefined keys, shallowly, without mutating', () => {
    const value: JsonRecord = { a: null, b: 0, c: false, d: { x: 1 }, e: undefined, extra: 'kept' };
    const defaults = { a: 1, b: 2, c: true, d: { x: 9, y: 9 }, e: 'filled', f: [1] };
    const frozenValue = { ...value };
    const frozenDefaults = json(defaults);
    const out = fillSaveDefaults(value, defaults);
    expect(out).toEqual({ a: null, b: 0, c: false, d: { x: 1 }, e: 'filled', f: [1], extra: 'kept' });
    expect(out).not.toBe(value);
    expect(value).toEqual(frozenValue);
    expect(defaults).toEqual(frozenDefaults);
    expect(fillSaveDefaults({}, {})).toEqual({});
  });

  it('WLD-81 160x120 save JSON stays within the 200KB budget (fresh map and a late-game base)', () => {
    expect([W0.map.width, W0.map.height]).toEqual([cfg.map.width, cfg.map.height]);
    const base = lateBase();
    const counts = (['building', 'floor', 'roof'] as const).map((layer) => base.map.structures[layer].filter((s) => s !== null).length);
    // The late base really is big (natural-object tiles skipped): ~600 walls / doors, > 1,000 floors,
    // > 1,500 roofs, 8 colonists (seed 20261130: 597 / 1,264 / 1,861).
    expect(counts[0]).toBeGreaterThan(500);
    expect(counts[1]).toBeGreaterThan(1000);
    expect(counts[2]).toBeGreaterThan(1500);
    expect(base.colonistIds).toHaveLength(8);
    for (const w of [W0, busy(), base]) {
      const text = JSON.stringify(serializeWorld(w));
      expect(/^[\x20-\x7e]*$/.test(text)).toBe(true); // ASCII only -> string length = UTF-8 bytes
      expect(text.length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
      expect(deserializeSave(JSON.parse(text), cfg)).toEqual(w);
    }
  });

  it('WLD-82 migrateSave rejects invalid and future saves', () => {
    for (const raw of [null, 7, 'x', {}, { schemaVersion: '1', world: {} }, { schemaVersion: 0, world: {} }, { schemaVersion: 1.5, world: {} }]) {
      expect(() => migrateSave(raw)).toThrow('invalidSave');
    }
    expect(() => migrateSave({ schemaVersion: CURRENT_SCHEMA_VERSION + 1, world: {} })).toThrow('unsupportedSchemaVersion');
  });

  it('WLD-82/85 v1, v2 and v3 saves migrate along v1 -> v2 -> v3 -> v4 -> v5, recover the seed and load identically', () => {
    // Mid-work: pending wall blueprints, deliveries in progress (carried stacks) and an event history (W2-1: only
    // milestone kinds are logged, so a debug weather change provides the logged `weatherChanged`; older saves have
    // neither the log nor the climate).
    const w = run(W0, 3, [
      { type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0), at(3, 0), at(4, 0), at(5, 0), at(6, 0)] },
      { type: 'debugSetWeather', weather: 'rain', hours: 1 },
    ]).world;
    expect(Object.keys(w.map.blueprints).length).toBeGreaterThan(0);
    expect(w.colonistIds.some((id) => w.carryById[id] !== null)).toBe(true);
    expect(w.eventLog.length).toBeGreaterThan(0);
    for (const version of [1, 2, 3] as const) {
      const raw: unknown = json({ schemaVersion: version, world: legacyWorld(w, version) });
      const frozen = json(raw);
      const save = migrateSave(raw);
      expect(raw).toEqual(frozen); // input not mutated
      expect(save, `v${version}`).toEqual(json(serializeWorld(withoutEventLog(w))));
      expect(save.world.seed).toBe(SEED);
      expect(deserializeSave(raw, cfg), `v${version}`).toEqual(withoutEventLog(w));
    }
  });

  it('WLD-82 v2 -> v3 recovers seed = (rng.combat.s ^ imul(2, 0x9E3779B9)) >>> 0 for any seed; an existing seed is kept', () => {
    for (const seed of [0, 1, 7, 0xffffffff]) {
      const fake = { ...W0, seed, rng: createRngStreams(seed) };
      const save = migrateSave(json({ schemaVersion: 2, world: legacyWorld(fake, 2) }));
      expect(save.world.seed).toBe(seed);
      expect(save.world.rng).toEqual(createRngStreams(seed));
    }
    const kept = { ...legacyWorld(W0, 2), seed: 12345 };
    expect(migrateSave({ schemaVersion: 2, world: kept }).world.seed).toBe(12345);
  });

  it('WLD-80/82 JSON round trip restores an identical world', () => {
    const w = busy();
    const raw: unknown = json(serializeWorld(w));
    expect(migrateSave(raw)).toEqual(serializeWorld(w));
    expect(deserializeSave(raw, cfg)).toEqual(w);
  });

  it('WLD-82 caches are rebuilt from the saved map with the given config (dirtyFlags kept)', () => {
    const dirty = withBuilt(W0, 'wall', [at(2, 0)], true);
    const restored = deserializeSave(json(serializeWorld(dirty)), cfg);
    expect(restored.map.dirtyFlags).toEqual(ALL_DIRTY);
    expect(restored.map.structures).toEqual(dirty.map.structures);
    expect(restored.nav).toEqual(buildNav(dirty.map, cfg));
    expect(restored.powerGrid).toEqual(computePowerGrid(dirty.map, cfg.build, cfg.power));
    expect(restored.powerGrid.netByTile).toBeInstanceOf(Int32Array);
    const rooms = computeRooms(dirty.map, cfg.map, cfg.build);
    expect(restored.map.roomIdByTile).toEqual(rooms.roomIdByTile);
    expect(restored.map.rooms).toEqual(rooms.rooms);
  });

  it('WLD-84 RNG streams missing from a save are derived from the seed; present streams are kept', () => {
    const w = busy();
    const raw = jsonRecord<JsonRecord & { world: JsonRecord & { rng: JsonRecord } }>(serializeWorld(w));
    delete raw.world.rng.social;
    delete raw.world.rng.wildlife;
    const fresh = createRngStreams(SEED);
    const save = migrateSave(raw);
    expect(save.world.rng).toEqual({ ...w.rng, social: fresh.social, wildlife: fresh.wildlife });
    expect(save.world.rng.mapGen).toEqual(w.rng.mapGen); // a consumed stream is never reset
    expect(deserializeSave(raw, cfg).rng).toEqual(save.world.rng);
  });

  it('WLD-82/84 invalid seeds, rng tables and v3 layers throw invalidSave', () => {
    const v3 = (): JsonRecord & { world: JsonRecord & { map: JsonRecord } } =>
      jsonRecord<JsonRecord & { world: JsonRecord & { map: JsonRecord } }>(serializeWorld(W0));
    const withWorld = (patch: JsonRecord): unknown => {
      const raw = v3();
      return { ...raw, world: { ...raw.world, ...patch } };
    };
    const withMap = (patch: JsonRecord): unknown => {
      const raw = v3();
      return { ...raw, world: { ...raw.world, map: { ...raw.world.map, ...patch } } };
    };
    const noSeed = v3();
    delete noSeed.world.seed;
    const migrateFails: unknown[] = [
      noSeed, // v3 never backfills the seed
      withWorld({ seed: -1 }),
      withWorld({ seed: 1.5 }),
      withWorld({ seed: 2 ** 32 }),
      withWorld({ seed: '1' }),
      withWorld({ rng: null }),
      withWorld({ rng: [] }),
    ];
    for (const raw of migrateFails) {
      expect(() => migrateSave(raw), JSON.stringify(raw).slice(0, 60)).toThrow('invalidSave');
      expect(() => deserializeSave(raw, cfg)).toThrow('invalidSave');
    }
    // v2 seed backfill needs a usable combat stream.
    for (const combat of [null, { s: -1 }, { s: 1.5 }, { s: 2 ** 32 }, {}]) {
      const world = { ...legacyWorld(W0, 2), rng: { ...json(W0.rng), combat } };
      expect(() => migrateSave({ schemaVersion: 2, world }), JSON.stringify(combat)).toThrow('invalidSave');
    }
    // Decoding happens on load: broken RLE or out-of-range sparse keys.
    const n = W0.map.width * W0.map.height;
    const terrain = encodeRle(W0.map.terrain);
    const decodeFails: unknown[] = [
      withMap({ terrain: { values: terrain.values, runs: [...terrain.runs.slice(0, -1), (terrain.runs.at(-1) ?? 0) + 1] } }),
      withMap({ objects: null }),
      withMap({ structures: { building: { [String(n)]: 'wall' }, floor: {}, roof: {}, wire: {} } }),
      withMap({ structures: { building: { '-1': 'wall' }, floor: {}, roof: {}, wire: {} } }),
      withMap({ structures: { building: { abc: 'wall' }, floor: {}, roof: {}, wire: {} } }),
      withMap({ structures: { building: { '1.5': 'wall' }, floor: {}, roof: {}, wire: {} } }),
      withMap({ structures: { building: {}, floor: {}, roof: {}, wire: { [String(n)]: 'wire' } } }),
      withMap({ structures: { building: {}, floor: {}, roof: {} } }),
      withMap({ structures: null }),
      // WLD-85: buildings / zones must be plain objects; a building must fit the grid without overlaps (MAP-52).
      withMap({ buildingsById: null }),
      withMap({ zonesById: [] }),
      withMap({ buildingsById: { 1: { id: 1, kind: 'table', anchorTile: n - 1, rotation: 0, enabled: true, state: {} } } }),
      withMap({ buildingsById: { 1: { id: 1, kind: 'sofa', anchorTile: 0, rotation: 0, enabled: true, state: {} } } }),
    ];
    for (const raw of decodeFails) {
      expect(() => deserializeSave(raw, cfg), JSON.stringify(raw).slice(0, 60)).toThrow('invalidSave');
    }
  });

  // --- Real week-1 v1 save (WLD-82 ruinClusterByTile backfill) -------------------------------------------------

  /** A fresh deep copy of the week-1 save file, as untyped JSON. */
  const week1Save = (): { schemaVersion: number; world: JsonRecord & { map: JsonRecord } } =>
    jsonRecord<{ schemaVersion: number; world: JsonRecord & { map: JsonRecord } }>(WEEK1_V1_SAVE);
  /** The week-1 save with fields of its map replaced. */
  const week1SaveWithMap = (patch: JsonRecord): unknown => {
    const raw = week1Save();
    return { ...raw, world: { ...raw.world, map: { ...raw.world.map, ...patch } } };
  };
  const V1_MAP = week1Save().world.map as unknown as Omit<MapState, 'ruinClusterByTile'>;
  const V1_RUINS: readonly TileIndex[] = V1_MAP.objects.flatMap((o, i) => (o === 'ruin' ? [i] : []));
  const chebyshev = (a: TileIndex, b: TileIndex): number => {
    const pa = toTilePos(V1_MAP.width, a);
    const pb = toTilePos(V1_MAP.width, b);
    return Math.max(Math.abs(pa.x - pb.x), Math.abs(pa.y - pb.y));
  };
  const ascending = (tiles: readonly number[]): number[] => [...tiles].sort((a, b) => a - b);
  const pendingTile = (map: MapState, kind: 'chop' | 'deconstruct'): TileIndex =>
    must(Object.values(map.designations).find((d) => d.kind === kind)).tile;

  it('WLD-82 a real week-1 v1 save (no ruinClusterByTile) migrates with one cluster id per 8-connected ruin component', () => {
    // The fixture really is a week-1 save.
    const raw = week1Save();
    expect(raw.schemaVersion).toBe(1);
    expect(V1_MAP.width * V1_MAP.height).toBe(V1_MAP.objects.length);
    expect('ruinClusterByTile' in raw.world.map).toBe(false);
    expect('seed' in raw.world).toBe(false);
    expect('nav' in raw.world && 'roomIdByTile' in raw.world.map && 'rooms' in raw.world.map).toBe(true);

    const save = migrateSave(raw);
    expect(raw).toEqual(week1Save()); // input not mutated
    expect(save.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect('nav' in save.world).toBe(false);
    expect('roomIdByTile' in save.world.map).toBe(false);
    expect('rooms' in save.world.map).toBe(false);

    // The fixture was made by createWorld(20261130): the seed is recovered exactly (WLD-82 v2 -> v3).
    expect(save.world.seed).toBe(20261130);
    const streams = createRngStreams(20261130);
    const rawRng = raw.world.rng as JsonRecord;
    expect(save.world.rng).toEqual({ ...streams, mapGen: rawRng.mapGen });

    // Everything except the dropped caches, the backfilled ruinClusterByTile, the seed and the compacted layers
    // is the saved value.
    const byTile = save.world.map.ruinClusterByTile;
    const expectedWorld: JsonRecord = { ...raw.world, seed: 20261130 };
    delete expectedWorld.nav;
    const expectedMap = compactMapOracle({ ...raw.world.map, ruinClusterByTile: byTile });
    expect(json(save.world)).toEqual(v5WorldOracle(v4WorldOracle({ ...expectedWorld, map: expectedMap })));

    // MAP-08 invariant: keys = exactly the ruin tiles.
    expect(V1_RUINS.length).toBeGreaterThan(0);
    expect(ascending(Object.keys(byTile).map(Number))).toEqual(V1_RUINS);
    // 8-adjacent ruin tiles share an id.
    for (const a of V1_RUINS) {
      for (const b of V1_RUINS) {
        if (chebyshev(a, b) === 1) expect(byTile[String(a)], `${a}~${b}`).toBe(byTile[String(b)]);
      }
    }
    // Ids are 0, 1, 2, ... by first appearance in ascending tile order (= each component's smallest tile).
    let nextId = 0;
    for (const i of V1_RUINS) {
      const id = must(byTile[String(i)]);
      if (id === nextId) nextId++;
      else expect(id).toBeLessThan(nextId);
    }
    // Known answer for this fixture (components counted independently of the implementation): 25 tiles, 10 clusters.
    const sizes = Array.from({ length: nextId }, (_, id) => V1_RUINS.filter((i) => byTile[String(i)] === id).length);
    expect(sizes).toEqual([4, 2, 4, 2, 1, 4, 2, 2, 2, 2]);

    // A ruinClusterByTile that is not a plain object is backfilled the same way.
    for (const broken of [null, [], 3]) {
      expect(migrateSave(week1SaveWithMap({ ruinClusterByTile: broken })).world.map.ruinClusterByTile).toEqual(byTile);
    }
  });

  it('WLD-82 a loaded week-1 v1 save supports getRuinClusterTiles and completeHarvest (tree, ruin)', () => {
    const w = deserializeSave(week1Save(), cfg);
    const map = w.map;
    expect(map.width).toBe(V1_MAP.width);
    expect(map.terrain).toEqual(V1_MAP.terrain);
    expect(map.objects).toEqual(V1_MAP.objects);
    expect(map.structures).toEqual({ ...V1_MAP.structures, wire: new Array(map.width * map.height).fill(null) });
    expect(w.nav).toEqual(buildNav(map, cfg));
    const rooms = computeRooms(map, cfg.map, cfg.build);
    expect(map.roomIdByTile).toEqual(rooms.roomIdByTile);
    expect(map.rooms).toEqual(rooms.rooms);

    const ruinTile = pendingTile(map, 'deconstruct');
    const treeTile = pendingTile(map, 'chop');
    expect(map.objects[ruinTile]).toBe('ruin');
    expect(map.objects[treeTile]).toBe('tree');

    // MAP-15 on the backfilled clusters.
    const cluster = getRuinClusterTiles(map, ruinTile);
    expect(cluster).toContain(ruinTile);
    expect(cluster.length).toBeGreaterThan(1); // the fixture designates one tile of a 2-tile piece
    expect(cluster).toEqual(ascending(cluster));
    for (const i of cluster) expect(getRuinClusterTiles(map, i)).toEqual(cluster);
    expect(getRuinClusterTiles(map, map.hatchIndex)).toEqual([]);
    expect(getRuinClusterTiles(map, treeTile)).toEqual([]);

    // MAP-26: chopping a tree leaves the cluster record untouched (same reference).
    const chopped = completeHarvest(map, treeTile, cfg.map, cfg.build);
    expect(chopped.map.objects[treeTile]).toBeNull();
    expect(chopped.map.ruinClusterByTile).toBe(map.ruinClusterByTile);

    // MAP-26: deconstructing the ruin removes only its entry; the rest of the cluster keeps the id.
    const clusterId = must(map.ruinClusterByTile[String(ruinTile)]);
    const cleared = completeHarvest(chopped.map, ruinTile, cfg.map, cfg.build);
    expect(cleared.map.objects[ruinTile]).toBeNull();
    expect(cleared.map.ruinClusterByTile[String(ruinTile)]).toBeUndefined();
    expect(getRuinClusterTiles(cleared.map, ruinTile)).toEqual([]);
    const rest = cluster.filter((i) => i !== ruinTile);
    for (const i of rest) {
      expect(cleared.map.ruinClusterByTile[String(i)]).toBe(clusterId);
      expect(getRuinClusterTiles(cleared.map, i)).toEqual(rest);
    }
  });

  it('WLD-82 a loaded week-1 v1 save keeps simulating until its pending chop and deconstruct complete', () => {
    const w = deserializeSave(week1Save(), cfg);
    expect(Object.keys(w.map.designations)).toHaveLength(2);
    const ruinTile = pendingTile(w.map, 'deconstruct');

    const r = runUntil(w, (current) => Object.keys(current.map.designations).length === 0, 3000);
    const done = eventsOf(r.events, 'harvestCompleted').map((e) => e.payload.designation);
    expect([...done].sort()).toEqual(['chop', 'deconstruct']);
    expect(r.world.map.objects[ruinTile]).toBeNull();
    const ruinsNow = r.world.map.objects.flatMap((o, i) => (o === 'ruin' ? [i] : []));
    expect(ruinsNow).toHaveLength(V1_RUINS.length - 1);
    expect(ascending(Object.keys(r.world.map.ruinClusterByTile).map(Number))).toEqual(ruinsNow);
  });

  it('WLD-82 corrupted saves (no map object, unusable v1 / v2 map) throw invalidSave', () => {
    const v2 = (patch: JsonRecord): unknown => {
      const world = legacyWorld(W0, 2) as JsonRecord & { map: JsonRecord };
      return { schemaVersion: 2, world: { ...world, map: { ...world.map, ...patch } } };
    };
    const corrupted: unknown[] = [
      { schemaVersion: CURRENT_SCHEMA_VERSION, world: {} },
      { schemaVersion: CURRENT_SCHEMA_VERSION, world: { map: null } },
      { schemaVersion: CURRENT_SCHEMA_VERSION, world: { map: 7 } },
      { schemaVersion: CURRENT_SCHEMA_VERSION, world: { map: [] } },
      { schemaVersion: 1, world: {} },
      { schemaVersion: 1, world: { map: 'x' } },
      { schemaVersion: 2, world: {} },
      { schemaVersion: 2, world: { map: null } },
      week1SaveWithMap({ objects: null }),
      week1SaveWithMap({ objects: [] }),
      week1SaveWithMap({ width: 0 }),
      week1SaveWithMap({ width: V1_MAP.width + 0.5 }),
      week1SaveWithMap({ height: String(V1_MAP.height) }),
      week1SaveWithMap({ terrain: [] }),
      v2({ terrain: null }),
      v2({ terrain: W0.map.terrain.slice(1) }),
      v2({ objects: 'x' }),
      v2({ structures: null }),
      v2({ structures: { ...W0.map.structures, floor: W0.map.structures.floor.slice(1) } }),
      v2({ structures: { building: W0.map.structures.building, floor: W0.map.structures.floor } }),
      v2({ width: -1 }),
    ];
    for (const raw of corrupted) {
      expect(() => migrateSave(raw), JSON.stringify(raw).slice(0, 80)).toThrow('invalidSave');
      expect(() => deserializeSave(raw, cfg), JSON.stringify(raw).slice(0, 80)).toThrow('invalidSave');
    }
  });

  // --- Real week-1.5 v2 save (PR-D regression: 128x128, schema v2, no seed) -------------------------------------

  const week15Save = (): { schemaVersion: number; world: JsonRecord & { map: JsonRecord } } =>
    jsonRecord<{ schemaVersion: number; world: JsonRecord & { map: JsonRecord } }>(WEEK1_5_V2_SAVE);

  it('WLD-82 a real week-1.5 v2 save (128x128, no seed) migrates to v3: seed recovered, layers compacted, the rest kept', () => {
    const raw = week15Save();
    // The fixture really is a 1.5-week save.
    expect(raw.schemaVersion).toBe(2);
    expect([raw.world.map.width, raw.world.map.height]).toEqual([128, 128]);
    expect('seed' in raw.world).toBe(false);
    expect('nav' in raw.world || 'rooms' in raw.world.map).toBe(false);
    expect(Array.isArray(raw.world.map.terrain)).toBe(true);

    const save = migrateSave(raw);
    expect(raw).toEqual(week15Save()); // input not mutated
    expect(save.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    // Saved from createWorld(1) (the app's default seed at the time).
    expect(save.world.seed).toBe(1);
    expect(json(save.world)).toEqual(v5WorldOracle(v4WorldOracle({ ...raw.world, seed: 1, map: compactMapOracle(raw.world.map) })));

    // v3 / v4 / v5 is far smaller than the v2 file and within the save budget.
    const v2Bytes = JSON.stringify(raw).length;
    const v3Bytes = JSON.stringify(save).length;
    expect(v3Bytes).toBeLessThan(v2Bytes / 4);
    expect(v3Bytes).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
  });

  it('WLD-82/83 the loaded week-1.5 v2 save round-trips through v3 and keeps simulating identically', () => {
    const raw = week15Save();
    const w = deserializeSave(raw, cfg);
    const v2Map = raw.world.map as unknown as MapState;
    expect(w.map.terrain).toEqual(v2Map.terrain);
    expect(w.map.objects).toEqual(v2Map.objects);
    expect(w.map.structures).toEqual({ ...v2Map.structures, wire: new Array(128 * 128).fill(null) });
    expect(w.nav).toEqual(buildNav(w.map, cfg));
    expect(Object.keys(w.map.designations).length).toBeGreaterThan(0);
    expect(Object.keys(w.map.blueprints).length).toBeGreaterThan(0);
    expect(w.colonistIds.some((id) => w.jobById[id] !== null)).toBe(true);

    // v5 round trip of the loaded world is lossless.
    const again = deserializeSave(json(serializeWorld(w)), cfg);
    expect(again).toEqual(w);

    // Both continue identically and the pending work keeps progressing.
    const a = run(w, 3000);
    const b = run(again, 3000);
    expect(b.world).toEqual(a.world);
    expect(b.events).toEqual(a.events);
    expect(eventsOf(a.events, 'harvestCompleted').length).toBeGreaterThan(0);
    expect(eventsOf(a.events, 'structureCompleted').length).toBeGreaterThan(0);
    expectReservationInvariant(a.world);
  });

  // --- W2-0 / W2-1 (WLD-85): v4 / v5 fields, real v3 / v4 saves, the 200KB budget with buildings / zones / events -----

  /**
   * A W2-1 worst-case base: the late base + 20 buildings with every power slot (and a target temperature) filled with
   * long floats, 3 zones, a 60-tile wire line, food items, a full 200-event log of milestone kinds, rain and a
   * temperature for every indoor room.
   */
  const w2Base = (): WorldState => {
    let w = lateBase();
    let map = w.map;
    const kinds = ['bed', 'table', 'researchBench', 'electricStove', 'battery', 'lamp', 'heater', 'woodGenerator', 'solarPanel'] as const;
    let placed = 0;
    for (let k = 0; placed < 20 && k < 400; k++) {
      const kind = kinds[k % kinds.length] ?? 'bed';
      const anchor = at(-40 + (k % 27) * 3, 28 + Math.floor(k / 27) * 4);
      const r = placeBuildingBlueprint(map, kind, anchor, 0, cfg.map, cfg.build);
      if (r.placed === null) continue;
      map = completeBlueprint(r.map, r.placed, cfg.build);
      placed++;
    }
    expect(placed).toBe(20);
    const zoneRect = (x0: number, y0: number): TilePos[] =>
      Array.from({ length: 100 }, (_, k) => at(x0 + (k % 10), y0 + Math.floor(k / 10)));
    map = createZone(map, { kind: 'stockpile', priority: 'high', allowedCategories: ['material', 'rawFood'], deniedItems: [] }, zoneRect(30, -10), cfg.map, cfg.build).map;
    map = createZone(map, { kind: 'stockpile', priority: 'normal', allowedCategories: ['cookedMeal'], deniedItems: ['fineMeal'] }, zoneRect(30, 2), cfg.map, cfg.build).map;
    map = createZone(map, { kind: 'growing', crop: 'rice' }, zoneRect(-42, -10), cfg.map, cfg.build).map;
    expect(Object.keys(map.zonesById)).toHaveLength(3);
    const buildingsById = Object.fromEntries(
      Object.entries(map.buildingsById).map(([id, b], k) => [
        id,
        {
          ...b,
          state: {
            fuel: 12.345678901234,
            overdrive: k % 2 === 0,
            autoRefuel: true,
            heat: 0.123456789012,
            stored: 87.65432101234,
            durability: 0.712345678901,
            broken: false,
            repairRequested: false,
            powered: true,
            shed: false,
            restartTick: 1_234_567,
            output: 9.876543210123,
            targetTemp: 21,
          },
        },
      ]),
    );
    map = { ...map, buildingsById, dirtyFlags: CLEAN, ...computeRooms(map, cfg.map, cfg.build) };
    w = { ...w, map, nav: buildNav(map, cfg) };
    w = withBuilt(w, 'wire', Array.from({ length: 60 }, (_, k) => at(-30 + k, 26)), false);
    const roomTemps = Object.fromEntries(
      w.map.rooms.filter((r) => r.indoor).map((r) => [String(r.id), 18.5 + r.id * 0.0123456789012]),
    );
    expect(Object.keys(roomTemps).length).toBeGreaterThan(5); // every indoor room of the late base (7)
    w = { ...w, climate: { weather: { rain: { untilTick: 1_234_567 }, anomaly: null }, roomTemps } };
    for (let k = 0; k < 30; k++) w = withItem(w, k % 2 === 0 ? 'rice' : 'simpleMeal', k % 2 === 0 ? 75 : 10, idxOf(at(-30 + k, 41)), 1 - k / 97);
    const log: SimEvent[] = Array.from({ length: cfg.world.eventLog.maxEntries }, (_, k): SimEvent => {
      const base = { id: 100_000 + k, tick: 1_000_000 + k * 40 };
      const x = 80 + (k % 20);
      const y = 60 + (k % 9);
      const colonistId = `c${1 + (k % 8)}`;
      switch (k % 4) {
        case 0:
          return { ...base, kind: 'buildingCompleted', causeKey: 'labor', payload: { building: 'electricStove', buildingId: 1000 + k, x, y, colonistId } };
        case 1:
          return { ...base, kind: 'powerShed', causeKey: 'power', payload: { building: 'heater', buildingId: 1000 + k, x, y } };
        case 2:
          return { ...base, kind: 'temperatureIllness', causeKey: 'temp', payload: { colonistId, illness: 'hypothermia', stage: 1 + (k % 3), severity: 0.2500001234 + k / 1000 } };
        default:
          return { ...base, kind: 'roomFormed', causeKey: 'labor', payload: { roomId: k, tileCount: 25, x, y } };
      }
    });
    return { ...w, eventLog: log, nextEventSeq: 100_000 + log.length, storageFreshness: { rice: 0.8123456789 }, storage: { ...w.storage, rice: 140 } };
  };

  it('WLD-81/85 160x120 W2-1 base (late base + 20 slotted buildings, 3 zones, wires, food, room temperatures, a full 200-event log) stays within 200KB', () => {
    const w = w2Base();
    const text = JSON.stringify(serializeWorld(w));
    expect(/^[\x20-\x7e]*$/.test(text)).toBe(true);
    expect(text.length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
    expect(deserializeSave(JSON.parse(text), cfg)).toEqual(w);
  });

  it('WLD-85 buildings (power slots), zones, wires, freshness, climate and the event log survive a save round trip; caches are rebuilt', () => {
    const w = w2Base();
    const restored = deserializeSave(json(serializeWorld(w)), cfg);
    expect(restored).toEqual(w);
    expect(restored.powerGrid).toEqual(computePowerGrid(w.map, cfg.build, cfg.power));
    expect(restored.powerGrid.nets.length).toBeGreaterThan(0);
    expect(restored.map.buildingIdByTile).toBeInstanceOf(Int32Array);
    expect(restored.map.buildingIdByTile).toEqual(w.map.buildingIdByTile);
    expect(restored.nav.passable).toBeInstanceOf(Uint8Array);
  });

  const week15V3Save = (): { schemaVersion: number; world: JsonRecord & { map: JsonRecord } } =>
    jsonRecord<{ schemaVersion: number; world: JsonRecord & { map: JsonRecord } }>(WEEK1_5_V3_SAVE);

  it('WLD-85 a real 1.5-week v3 save (PR-D release, 160x120, mid-work) migrates to v5 exactly as the WLD-85 oracles say', () => {
    const raw = week15V3Save();
    // The fixture really is a PR-D v3 save.
    expect(raw.schemaVersion).toBe(3);
    expect([raw.world.map.width, raw.world.map.height]).toEqual([160, 120]);
    expect(raw.world.seed).toBe(20261202);
    expect(raw.world.map.gridDirty).toBe(false);
    expect('dirtyFlags' in raw.world.map || 'wire' in (raw.world.map.structures as JsonRecord)).toBe(false);
    expect(Object.keys(raw.world.map.blueprints as JsonRecord).length).toBeGreaterThan(0);
    expect(Object.keys(raw.world.map.designations as JsonRecord).length).toBeGreaterThan(0);

    const save = migrateSave(raw);
    expect(raw).toEqual(week15V3Save()); // input not mutated
    expect(save.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(json(save.world)).toEqual(v5WorldOracle(v4WorldOracle(raw.world)));
    expect(Object.values(save.world.map.blueprints).every((b) => b.rotation === 0)).toBe(true);
    expect(save.world.map.dirtyFlags).toEqual(CLEAN);
  });

  it('WLD-83/85 the loaded v3 save round-trips through v5 and keeps simulating identically (work completes)', () => {
    const w = deserializeSave(week15V3Save(), cfg);
    expect(w.nextEventSeq).toBe(1);
    expect(w.eventLog).toEqual([]);
    expect(w.map.structures.wire.every((c) => c === null)).toBe(true);
    expect(w.colonistIds.some((id) => w.jobById[id] !== null)).toBe(true);
    const again = deserializeSave(json(serializeWorld(w)), cfg);
    expect(again).toEqual(w);
    const a = run(w, 2500);
    const b = run(again, 2500);
    expect(b.world).toEqual(a.world);
    expect(b.events).toEqual(a.events);
    expect(eventsOf(a.events, 'harvestCompleted').length).toBeGreaterThan(0);
    expect(eventsOf(a.events, 'structureCompleted').length).toBeGreaterThan(0);
    // Event ids start at 1 on a migrated save and count up.
    expect(a.events[0]?.id).toBe(1);
    expectReservationInvariant(a.world);
  });

  it('WLD-85 v3 -> v4 keeps fields that are already present (fillSaveDefaults) and rejects unusable v3 worlds', () => {
    const raw = week15V3Save();
    const withPresent = {
      ...raw,
      world: { ...raw.world, nextEventSeq: 77, map: { ...raw.world.map, dirtyFlags: { nav: true, room: false, power: false } } },
    };
    const save = migrateSave(withPresent);
    expect(save.world.nextEventSeq).toBe(77);
    expect(save.world.map.dirtyFlags).toEqual({ nav: true, room: false, power: false });
    expect('gridDirty' in save.world.map).toBe(false);
    const v3WithMap = (patch: JsonRecord): unknown => ({ ...raw, world: { ...raw.world, map: { ...raw.world.map, ...patch } } });
    const v3WithWorld = (patch: JsonRecord): unknown => ({ ...raw, world: { ...raw.world, ...patch } });
    for (const bad of [
      v3WithMap({ structures: null }),
      v3WithMap({ blueprints: [] }),
      v3WithWorld({ items: null }),
      v3WithWorld({ carryById: 3 }),
      { ...raw, world: { ...raw.world, map: null } },
    ]) {
      expect(() => migrateSave(bad), JSON.stringify(bad).slice(0, 60)).toThrow('invalidSave');
    }
  });

  // --- Real W2-0 v4 save (W2-1 regression: v4 -> v5) -------------------------------------------------------------

  const week20V4Save = (): { schemaVersion: number; world: JsonRecord & { map: JsonRecord } } =>
    jsonRecord<{ schemaVersion: number; world: JsonRecord & { map: JsonRecord } }>(WEEK2_0_V4_SAVE);

  it('WLD-85 a real W2-0 v4 save (PR #16 release, 160x120, mid-work) migrates to v5: empty climate, log without excluded kinds, the rest kept', () => {
    const raw = week20V4Save();
    // The fixture really is a W2-0 v4 save.
    expect(raw.schemaVersion).toBe(4);
    expect([raw.world.map.width, raw.world.map.height]).toEqual([160, 120]);
    expect(raw.world.seed).toBe(20261203);
    expect(raw.world.tick).toBe(2000);
    expect('climate' in raw.world).toBe(false);
    const buildings = Object.values(raw.world.map.buildingsById as Record<string, JsonRecord>);
    expect(buildings.map((b) => b.kind)).toEqual(['powerPanel', 'woodGenerator', 'lamp', 'cooler']);
    expect(buildings.every((b) => JSON.stringify(b.state) === '{}')).toBe(true);
    const rawLog = raw.world.eventLog as JsonRecord[];
    expect(rawLog).toHaveLength(126);
    expect(new Set(rawLog.map((e) => e.kind))).toEqual(new Set(['blueprintPlaced', 'blueprintRejected', 'structureCompleted']));

    const save = migrateSave(raw);
    expect(raw).toEqual(week20V4Save()); // input not mutated
    expect(save.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(json(save.world)).toEqual(v5WorldOracle(raw.world));
    // Every W2-0 entry is per-tile noise under the W2-1 policy: the migrated log is empty, the id counter is kept.
    expect(save.world.eventLog).toEqual([]);
    expect(save.world.nextEventSeq).toBe(raw.world.nextEventSeq);
    expect(save.world.climate).toEqual(createClimateState());
    expect(JSON.stringify(save).length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
  });

  it('WLD-83/85 the loaded v4 save rebuilds its power grid, round-trips through v5 and keeps simulating identically', () => {
    const w = deserializeSave(week20V4Save(), cfg);
    expect(w.powerGrid).toEqual(computePowerGrid(w.map, cfg.build, cfg.power));
    expect(w.powerGrid.nets.some((n) => n.hasHatch)).toBe(true);
    expect(w.colonistIds.some((id) => w.jobById[id] !== null)).toBe(true);
    const again = deserializeSave(json(serializeWorld(w)), cfg);
    expect(again).toEqual(w);
    const a = run(w, 2500);
    const b = run(again, 2500);
    expect(b.world).toEqual(a.world);
    expect(b.events).toEqual(a.events);
    expect(eventsOf(a.events, 'structureCompleted').length).toBeGreaterThan(0);
    // The hourly power bucket ran on the old buildings (missing slots read as defaults) and the log holds milestones only.
    const lamp = must(Object.values(a.world.map.buildingsById).find((bld) => bld.kind === 'lamp'));
    expect(typeof lamp.state.powered).toBe('boolean');
    for (const e of a.world.eventLog) expect(EVENT_LOG_EXCLUDED_KINDS).not.toContain(e.kind);
    expectReservationInvariant(a.world);
  });

  it('WLD-85 v4 -> v5 keeps a present climate (fillSaveDefaults); a non-array log or a malformed climate is invalidSave', () => {
    const raw = week20V4Save();
    const climate = { weather: { rain: { untilTick: 2450 }, anomaly: null }, roomTemps: { 0: 17.5 } };
    const kept = migrateSave({ ...raw, world: { ...raw.world, climate } });
    expect(kept.world.climate).toEqual(climate);
    const absentLog: JsonRecord = { ...raw.world };
    delete absentLog.eventLog;
    expect(migrateSave({ ...raw, world: absentLog }).world.eventLog).toEqual([]);
    const v4With = (patch: JsonRecord): unknown => ({ ...raw, world: { ...raw.world, ...patch } });
    for (const bad of [
      v4With({ eventLog: {} }),
      v4With({ eventLog: 'x' }),
      v4With({ climate: 3 }),
      v4With({ climate: { weather: null, roomTemps: {} } }),
      v4With({ climate: { weather: { rain: null, anomaly: null }, roomTemps: [] } }),
      { schemaVersion: 5, world: { ...json(serializeWorld(W0)).world, climate: null } },
    ]) {
      expect(() => migrateSave(bad), JSON.stringify(bad).slice(0, 80)).toThrow('invalidSave');
    }
  });
});

describe('WLD-16 game calendar', () => {
  const tph = WORLD_CONFIG.ticksPerGameHour;
  const day = ticksPerGameDay(WORLD_CONFIG);

  it('WLD-16 one game day = hoursPerGameDay x ticksPerGameHour', () => {
    expect(day).toBe(WORLD_CONFIG.hoursPerGameDay * tph);
  });

  it('WLD-16 tick 0 is day 1 at startHour:00; the day rolls over at 00:00', () => {
    const start = WORLD_CONFIG.startHour;
    expect(getGameTime(0, WORLD_CONFIG)).toEqual({ day: 1, hour: start, minute: 0 });
    expect(getGameTime(tph, WORLD_CONFIG)).toEqual({ day: 1, hour: start + 1, minute: 0 });
    const half = Math.floor(tph / 2);
    expect(getGameTime(half, WORLD_CONFIG)).toEqual({ day: 1, hour: start, minute: Math.floor((half * 60) / tph) });
    const midnight = (WORLD_CONFIG.hoursPerGameDay - start) * tph;
    expect(getGameTime(midnight - 1, WORLD_CONFIG)).toEqual({ day: 1, hour: WORLD_CONFIG.hoursPerGameDay - 1, minute: 59 });
    expect(getGameTime(midnight, WORLD_CONFIG)).toEqual({ day: 2, hour: 0, minute: 0 });
    expect(getGameTime(midnight + day * 2 + tph * 7, WORLD_CONFIG)).toEqual({ day: 4, hour: 7, minute: 0 });
  });

  it('WLD-16 startHour 0 starts at midnight; the formula only shifts by startHour hours', () => {
    const midnightStart = { ...WORLD_CONFIG, startHour: 0 };
    expect(getGameTime(0, midnightStart)).toEqual({ day: 1, hour: 0, minute: 0 });
    expect(getGameTime(day, midnightStart)).toEqual({ day: 2, hour: 0, minute: 0 });
    for (const tick of [0, 1, 187, tph - 1, day - 1, day * 3 + 4321]) {
      expect(getGameTime(tick, WORLD_CONFIG)).toEqual(getGameTime(tick + WORLD_CONFIG.startHour * tph, midnightStart));
    }
  });
});

// ---------------------------------------------------------------------------
// W2-0: hourly buckets, event ids / log, buildings, zones, selective rebuild, typed caches, shelter storage
// ---------------------------------------------------------------------------

describe('WLD-17 staggered hourly buckets', () => {
  const tph = WORLD_CONFIG.ticksPerGameHour;

  it('WLD-17 every bucket is due exactly once per game hour, at tick = offset (mod ticksPerGameHour)', () => {
    const hours = 3;
    for (const bucket of HOURLY_BUCKET_IDS) {
      const due: number[] = [];
      for (let tick = 0; tick < hours * tph; tick++) if (isHourlyDue(tick, bucket, WORLD_CONFIG)) due.push(tick);
      const offset = WORLD_CONFIG.hourlyOffsets[bucket];
      expect(due, bucket).toEqual([offset, offset + tph, offset + 2 * tph]);
    }
  });

  it('WLD-17 no two buckets are due on the same tick; the answer is deterministic', () => {
    for (let tick = 0; tick < 2 * tph; tick++) {
      const due = HOURLY_BUCKET_IDS.filter((b) => isHourlyDue(tick, b, WORLD_CONFIG));
      expect(due.length, `tick ${tick}`).toBeLessThanOrEqual(1);
      expect(HOURLY_BUCKET_IDS.filter((b) => isHourlyDue(tick, b, WORLD_CONFIG))).toEqual(due);
    }
  });

  it('WLD-17 reads the offsets from config (ARCH-18)', () => {
    const shifted = { ...WORLD_CONFIG, hourlyOffsets: { ...WORLD_CONFIG.hourlyOffsets, power: 10 } };
    expect(isHourlyDue(10, 'power', shifted)).toBe(true);
    expect(isHourlyDue(0, 'power', shifted)).toBe(false);
    expect(isHourlyDue(10 + tph * 40, 'power', shifted)).toBe(true);
  });
});

describe('WLD-18/19 event ids and the event log', () => {
  it('WLD-18 stage 6 numbers events from nextEventSeq in emission order (command events first) and advances it', () => {
    const r = step(W0, [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0), { x: -1, y: 0 }] }]);
    expect(r.events.map((e) => e.id)).toEqual([1, 2]);
    expect(r.world.nextEventSeq).toBe(3);
    const r2 = step(r.world, [{ type: 'setSpeed', speed: 2 }]);
    expect(r2.events.map((e) => e.id)).toEqual([3]);
    expect(r2.world.nextEventSeq).toBe(4);
    for (const e of [...r.events, ...r2.events]) expect('causeId' in e).toBe(false);
  });

  it('WLD-18 ids stay unique and strictly increasing over a long run, while paused and across skipped ticks', () => {
    const tree = nearestTree(W0.map);
    const paused = step(W0, [{ type: 'togglePause' }]);
    const p2 = step(paused.world, [{ type: 'setSpeed', speed: 2 }, { type: 'debugSkipTicks', ticks: 3 }]);
    expect(p2.world.tick).toBe(3);
    const r = run(step(p2.world, [{ type: 'togglePause' }]).world, 1500, [
      { type: 'designateHarvest', designation: 'chop', tiles: [tree] },
      { type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0), at(3, 0), at(4, 0)] },
    ]);
    const ids = [...p2.events, ...r.events].map((e) => e.id);
    expect(ids.length).toBeGreaterThan(5);
    ids.forEach((id, k) => {
      if (k > 0) expect(id).toBeGreaterThan(ids[k - 1] ?? 0);
    });
    expect(r.world.nextEventSeq).toBe((ids.at(-1) ?? 0) + 1);
  });

  it('WLD-19 stepWorld appends the numbered milestone events to eventLog; excluded kinds are returned but never logged; an idle tick keeps the same log', () => {
    const placed = step(W0, [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0)] }, { type: 'setSpeed', speed: 2 }]);
    expect(placed.events.map((e) => e.kind)).toEqual(['blueprintPlaced', 'commandRejected']);
    expect(placed.world.eventLog).toBe(W0.eventLog);
    expect(placed.world.nextEventSeq).toBe(3);
    const r = step(W0, [{ type: 'debugSetWeather', weather: 'rain', hours: 2 }]);
    expect(r.events.map((e) => e.kind)).toEqual(['weatherChanged']);
    expect(r.world.eventLog).toEqual(r.events);
    const idle = step(withPriorities(r.world, { construction: 0 }));
    expect(idle.events).toEqual([]);
    expect(idle.world.eventLog).toBe(withPriorities(r.world, { construction: 0 }).eventLog);
  });

  it('WLD-19 appendEventLog keeps events younger than maxAgeHours x ticksPerGameHour, then the last maxEntries', () => {
    const conf = { ...WORLD_CONFIG, eventLog: { maxEntries: 4, maxAgeHours: 1 } };
    const tph = conf.ticksPerGameHour;
    const ev = (id: number, tick: number): SimEvent => ({
      id,
      tick,
      kind: 'weatherChanged',
      causeKey: 'temp',
      payload: { weather: 'rain' },
    });
    const noise = (id: number, tick: number): SimEvent => ({
      id,
      tick,
      kind: 'commandRejected',
      causeKey: 'system',
      payload: { command: 'setSpeed', reason: 'invalidSpeed' },
    });
    const log = Object.freeze([ev(1, 0), ev(2, 10), ev(3, tph)]);
    // Age: at tick tph + 10 the event at tick 10 is exactly one hour old -> dropped; tick tph - ... kept.
    expect(appendEventLog(log, [ev(4, tph + 10)], tph + 10, conf).map((e) => e.id)).toEqual([3, 4]);
    expect(appendEventLog(log, [ev(4, tph + 9)], tph + 9, conf).map((e) => e.id)).toEqual([2, 3, 4]);
    // Count: only the last maxEntries survive.
    expect(appendEventLog(log, [ev(4, 20), ev(5, 21), ev(6, 22)], 22, conf).map((e) => e.id)).toEqual([3, 4, 5, 6]);
    // Nothing to add and nothing to prune: the same array; the input is never mutated.
    expect(appendEventLog(log, [], 20, conf)).toBe(log);
    expect(appendEventLog(log, [], tph + 10, conf).map((e) => e.id)).toEqual([3]);
    expect(log.map((e) => e.id)).toEqual([1, 2, 3]);
    // EVENT_LOG_EXCLUDED_KINDS are dropped before pruning; only excluded events and nothing to prune -> the same array.
    expect(appendEventLog(log, [noise(4, 20), ev(5, 21), noise(6, 22)], 22, conf).map((e) => e.id)).toEqual([1, 2, 3, 5]);
    expect(appendEventLog(log, [noise(4, 20)], 20, conf)).toBe(log);
    expect(EVENT_LOG_EXCLUDED_KINDS).toEqual([
      'commandRejected',
      'blueprintPlaced',
      'blueprintRejected',
      'buildingRejected',
      'blueprintCancelled',
      'zoneTileRejected',
      'designationRejected',
      'harvestCompleted',
      'structureCompleted',
      'itemsStored',
    ]);
  });

  it('WLD-19 a long run keeps the log within maxEntries and the age window (pruning at stage 6)', () => {
    const conf: SimConfig = { ...cfg, world: { ...cfg.world, eventLog: { maxEntries: 5, maxAgeHours: 24 } } };
    // Alternating forced weather: one logged weatherChanged per step.
    const flip = (k: number): SimCommand => ({ type: 'debugSetWeather', weather: k % 2 === 0 ? 'rain' : 'clear', hours: 1 });
    let w = W0;
    for (let k = 0; k < 12; k++) w = stepWorld(w, [flip(k)], conf).world;
    expect(w.eventLog.map((e) => e.id)).toEqual([8, 9, 10, 11, 12]);
    const aged: SimConfig = { ...cfg, world: { ...cfg.world, eventLog: { maxEntries: 200, maxAgeHours: 1 } } };
    let v = stepWorld(W0, [flip(0)], aged).world;
    for (let k = 0; k < cfg.world.ticksPerGameHour; k++) v = stepWorld(v, [], aged).world;
    expect(v.eventLog).toEqual([]);
    expect(v.nextEventSeq).toBe(2);
  });
});

describe('WLD-53 buildings: place, deliver, build, displace, cancel, demolish (common blueprint path)', () => {
  const table = cfg.build.buildings.table;
  const anchor = at(2, -1); // footprint (2..3, -1..0) inside the start clearing

  it('WLD-53 placeBuilding: blueprintPlaced at the anchor; a rejected building reports buildingRejected with its reason', () => {
    const r = step(W0, [
      { type: 'placeBuilding', building: 'table', ...anchor, rotation: 0 },
      { type: 'placeBuilding', building: 'table', x: 0, y: 0, rotation: 1 },
    ]);
    expect(noIds(r.events).slice(0, 2)).toEqual([
      { tick: 0, kind: 'blueprintPlaced', causeKey: 'labor', payload: { structure: 'table', ...anchor } },
      {
        tick: 0,
        kind: 'buildingRejected',
        causeKey: 'labor',
        payload: { building: 'table', x: 0, y: 0, rotation: 1, reason: 'invalidRotation' },
      },
    ]);
    expect(r.world.map.lastPlacement).toEqual([blueprintKey('building', idxOf(anchor))]);
  });

  it('WLD-41/49/50/53 colonists deliver and build a 2x2 building from tiles around its footprint; caches rebuilt that tick', () => {
    const extra = { type: 'debugAddResource', resource: 'wood', amount: 100 } as const;
    const r = runUntil(
      W0,
      (_w, ev) => eventsOf(ev, 'buildingCompleted').length > 0,
      4000,
      [extra, { type: 'placeBuilding', building: 'table', ...anchor, rotation: 0 }],
    );
    const done = eventsOf(r.events, 'buildingCompleted')[0];
    const builder = must(done).payload.colonistId;
    // W2-1: a building finishes with buildingCompleted (logged milestone), never structureCompleted.
    expect(must(done).payload).toMatchObject({ building: 'table', buildingId: 1, ...anchor });
    expect(must(done).causeKey).toBe('labor');
    expect(eventsOf(r.events, 'structureCompleted')).toEqual([]);
    expect(r.world.eventLog).toContainEqual(done);
    const footprint = must(getBuildingFootprint(r.world.map, 'table', anchor, 0, cfg.build));
    expect(Object.values(r.world.map.buildingsById)).toEqual([
      { id: 1, kind: 'table', anchorTile: idxOf(anchor), rotation: 0, enabled: true, state: {} },
    ]);
    expect(r.world.storage.wood).toBe(WORLD_CONFIG.startingStorage.wood + 100 - (table.cost.wood ?? 0));
    // The builder worked from an access tile (MAP-54), never from the footprint.
    const builderTile = tileOfColonist(r.world, builder);
    expect(footprint).not.toContain(builderTile);
    expect(footprint.some((t) => manhattan(t, builderTile) === 1)).toBe(true);
    // WLD-70 stage 6: impassable footprint in the nav cache, clean flags.
    expect(r.world.map.dirtyFlags).toEqual(CLEAN);
    for (const t of footprint) expect(r.world.nav.passable[t]).toBe(0);
    expect(r.world.nav).toEqual(buildNav(r.world.map, cfg));
  });

  it('WLD-33 an impassable building pushes colonists / items on its footprint to the nearest access tile (ties: lowest index)', () => {
    // A fully delivered table blueprint one work tick from completion; c2 stands on its bottom-right tile and an
    // item lies on its top-left tile; only c1 may work.
    let w = step(W0, [{ type: 'placeBuilding', building: 'table', ...anchor, rotation: 0 }]).world;
    w = { ...W0, map: w.map };
    const key = blueprintKey('building', idxOf(anchor));
    let map = addDelivery(w.map, key, 'wood', table.cost.wood ?? 0);
    map = addBlueprintWork(map, key, table.workTicks - 0.01);
    w = { ...w, map };
    w = withPriorities(w, Object.fromEntries(WORK_TYPE_IDS.map((t) => [t, 0])) as Partial<WorkPriorities>, ['c2', 'c3']);
    const br = { x: anchor.x + 1, y: anchor.y + 1 };
    w = { ...w, positionById: { ...w.positionById, c2: centerOf(br) } };
    w = withItem(w, 'steel', 4, idxOf(anchor));
    const r = runUntil(w, (_w, ev) => eventsOf(ev, 'buildingCompleted').length > 0, 500);
    // bottom-right tile: right (x+1) and down (y+1) are both 1 away -> the lower index (right) wins.
    expect(r.world.positionById.c2).toEqual(centerOf({ x: br.x + 1, y: br.y }));
    // top-left tile: up and left are both 1 away -> up (lower index).
    expect(Object.values(r.world.items).map((i) => [i.itemKind, i.tile])).toEqual([['steel', idxOf({ x: anchor.x, y: anchor.y - 1 })]]);
  });

  it('WLD-71/53 cancelling a building blueprint from any footprint tile refunds its deliveries at the anchor', () => {
    let w = step(W0, [{ type: 'placeBuilding', building: 'table', ...anchor, rotation: 0 }]).world;
    const key = blueprintKey('building', idxOf(anchor));
    w = { ...w, map: addDelivery(w.map, key, 'wood', 7) };
    const r = step(w, [{ type: 'cancelBlueprints', tiles: [{ x: anchor.x + 1, y: anchor.y + 1 }] }]);
    expect(r.world.map.blueprints[key]).toBeUndefined();
    expect(noIds(eventsOf(r.events, 'blueprintCancelled'))).toEqual([
      { tick: 1, kind: 'blueprintCancelled', causeKey: 'labor', payload: { structure: 'table', ...anchor } },
    ]);
    expect(Object.values(r.world.items).filter((i) => i.itemKind === 'wood').map((i) => [i.amount, i.tile])).toContainEqual([
      7,
      idxOf(anchor),
    ]);
    const undo = step(step(W0, [{ type: 'placeBuilding', building: 'bed', ...anchor, rotation: 1 }]).world, [{ type: 'undoLastPlacement' }]);
    expect(undo.world.map.blueprints).toEqual({});
  });

  it('WLD-47/53 demolishing a building: designate any footprint tile, colonists remove it and the refund drops at the anchor', () => {
    const placed = placeBuildingBlueprint(W0.map, 'table', anchor, 0, cfg.map, cfg.build);
    let map = completeBlueprint(placed.map, must(placed.placed), cfg.build);
    map = { ...map, ...computeRooms(map, cfg.map, cfg.build), dirtyFlags: CLEAN };
    const w: WorldState = { ...W0, map, nav: buildNav(map, cfg) };
    const r = runUntil(
      w,
      (cur) => Object.keys(cur.map.buildingsById).length === 0,
      4000,
      [{ type: 'designateHarvest', designation: 'demolish', tiles: [{ x: anchor.x + 1, y: anchor.y }] }],
    );
    expect(eventsOf(r.events, 'harvestCompleted')[0]?.payload).toMatchObject({ designation: 'demolish', ...anchor });
    const refund = Math.floor((table.cost.wood ?? 0) * cfg.build.demolish.refundRatio);
    const woodMoved =
      Object.values(r.world.items).filter((i) => i.itemKind === 'wood').reduce((a, i) => a + i.amount, 0) +
      (r.world.storage.wood - W0.storage.wood);
    expect(woodMoved).toBe(refund);
    expect(r.world.nav.passable[idxOf(anchor)]).toBe(1);
  });
});

describe('WLD-54 zone commands', () => {
  const STOCK = { kind: 'stockpile', priority: 'normal', allowedCategories: ['material'], deniedItems: [] } as const;

  it('WLD-54 createZone / addZoneTiles / removeZoneTiles / deleteZone; tile rejections as zoneTileRejected', () => {
    const r = step(W0, [{ type: 'createZone', zone: STOCK, tiles: [at(2, 2), at(3, 2), { x: -1, y: 0 }] }]);
    expect(r.world.map.zonesById[1]).toMatchObject({ id: 1, kind: 'stockpile', tiles: [idxOf(at(2, 2)), idxOf(at(3, 2))] });
    expect(noIds(eventsOf(r.events, 'zoneTileRejected'))).toEqual([
      { tick: 0, kind: 'zoneTileRejected', causeKey: 'labor', payload: { zoneId: null, x: -1, y: 0, reason: 'outOfBounds' } },
    ]);
    // W2-1: zoneCreated (logged) after the command's tile rejections, with the accepted tile count.
    expect(r.events.map((e) => e.kind)).toEqual(['zoneTileRejected', 'zoneCreated']);
    expect(noIds(eventsOf(r.events, 'zoneCreated'))).toEqual([
      { tick: 0, kind: 'zoneCreated', causeKey: 'labor', payload: { zoneId: 1, zone: 'stockpile', tileCount: 2 } },
    ]);
    expect(r.world.eventLog.map((e) => e.kind)).toEqual(['zoneCreated']);
    const add = step(r.world, [{ type: 'addZoneTiles', zoneId: 1, tiles: [at(4, 2), at(2, 2)] }]);
    expect(add.world.map.zonesById[1]?.tiles).toEqual([idxOf(at(2, 2)), idxOf(at(3, 2)), idxOf(at(4, 2))]);
    expect(noIds(eventsOf(add.events, 'zoneTileRejected'))).toEqual([
      { tick: 1, kind: 'zoneTileRejected', causeKey: 'labor', payload: { zoneId: 1, ...at(2, 2), reason: 'zoneOccupied' } },
    ]);
    const rem = step(add.world, [{ type: 'removeZoneTiles', zoneId: 1, tiles: [at(2, 2)] }]);
    expect(rem.world.map.zonesById[1]?.tiles).toEqual([idxOf(at(3, 2)), idxOf(at(4, 2))]);
    const del = step(rem.world, [{ type: 'deleteZone', zoneId: 1 }]);
    expect(del.world.map.zonesById).toEqual({});
    // Zones never touch the change flags or the caches.
    expect(del.world.nav).toBe(W0.nav);
    expect(del.world.map.roomIdByTile).toBe(W0.map.roomIdByTile);
  });

  it('WLD-54 invalid settings and unknown zones are rejected as commands and change nothing', () => {
    const bad = step(W0, [
      { type: 'createZone', zone: { kind: 'growing', crop: 'wildBerry' } as never, tiles: [at(2, 2)] },
      { type: 'addZoneTiles', zoneId: 9, tiles: [at(2, 2)] },
      { type: 'removeZoneTiles', zoneId: 9, tiles: [at(2, 2)] },
      { type: 'deleteZone', zoneId: 9 },
    ]);
    expect(bad.world.map.zonesById).toEqual({});
    expect(bad.world.map).toBe(W0.map);
    expect(eventsOf(bad.events, 'commandRejected').map((e) => [e.payload.command, e.payload.reason])).toEqual([
      ['createZone', 'invalidZoneSettings'],
      ['addZoneTiles', 'unknownZone'],
      ['removeZoneTiles', 'unknownZone'],
      ['deleteZone', 'unknownZone'],
    ]);
  });
});

describe('WLD-70/72 selective cache rebuild (dirty flags)', () => {
  const withFlags = (w: WorldState, flags: DirtyFlags): WorldState => ({ ...w, map: { ...w.map, dirtyFlags: flags } });

  it('WLD-72 only the caches whose flag is on are rebuilt; every flag is cleared', () => {
    const roofed = withBuilt(W0, 'roof', [at(2, 2)], false);
    const onlyRoom = step(withFlags(roofed, { nav: false, room: true, power: false })).world;
    expect(onlyRoom.nav).toBe(roofed.nav);
    expect(onlyRoom.powerGrid).toBe(roofed.powerGrid);
    expect(onlyRoom.map.roomIdByTile).not.toBe(roofed.map.roomIdByTile);
    expect(onlyRoom.map.dirtyFlags).toEqual(CLEAN);

    const onlyNav = step(withFlags(roofed, { nav: true, room: false, power: false })).world;
    expect(onlyNav.nav).not.toBe(roofed.nav);
    expect(onlyNav.nav).toEqual(buildNav(roofed.map, cfg));
    expect(onlyNav.map.roomIdByTile).toBe(roofed.map.roomIdByTile);
    expect(onlyNav.map.rooms).toBe(roofed.map.rooms);
    expect(onlyNav.powerGrid).toBe(roofed.powerGrid);

    const onlyPower = step(withFlags(roofed, { nav: false, room: false, power: true })).world;
    expect(onlyPower.nav).toBe(roofed.nav);
    expect(onlyPower.map.roomIdByTile).toBe(roofed.map.roomIdByTile);
    expect(onlyPower.powerGrid).not.toBe(roofed.powerGrid);
    expect(onlyPower.powerGrid).toEqual(computePowerGrid(roofed.map, cfg.build, cfg.power));
    expect(onlyPower.map.dirtyFlags).toEqual(CLEAN);
  });

  it('WLD-72 a completed roof rebuilds only rooms; a completed wire only the power grid; a floor nav + the power grid', () => {
    const build = (kind: StructureKind): { before: WorldState; after: WorldState } => {
      const t = at(2, 2);
      const r = runUntil(W0, (_w, ev) => eventsOf(ev, 'structureCompleted').length > 0, 3000, [
        { type: 'placeBlueprints', structure: kind, tiles: [t] },
      ]);
      // The tick before completion vs the completing tick.
      const before = run(W0, r.ticks - 1, [{ type: 'placeBlueprints', structure: kind, tiles: [t] }]).world;
      return { before, after: r.world };
    };
    const roof = build('roof');
    expect(roof.after.nav).toBe(roof.before.nav);
    expect(roof.after.map.roomIdByTile).not.toBe(roof.before.map.roomIdByTile);
    expect(roof.after.powerGrid).toBe(roof.before.powerGrid);
    const wire = build('wire');
    expect(wire.after.map.structures.wire[idxOf(at(2, 2))]).toBe('wire');
    expect(wire.after.nav).toBe(wire.before.nav);
    expect(wire.after.map.roomIdByTile).toBe(wire.before.map.roomIdByTile);
    expect(wire.after.powerGrid).not.toBe(wire.before.powerGrid);
    expect(wire.after.powerGrid).toEqual(computePowerGrid(wire.after.map, cfg.build, cfg.power));
    expect(wire.after.powerGrid.netByTile[idxOf(at(2, 2))]).toBeGreaterThanOrEqual(0);
    const floor = build('floor');
    expect(floor.after.nav).not.toBe(floor.before.nav);
    expect(floor.after.map.roomIdByTile).toBe(floor.before.map.roomIdByTile);
    expect(floor.after.powerGrid).not.toBe(floor.before.powerGrid);
    for (const r of [roof, wire, floor]) expect(r.after.map.dirtyFlags).toEqual(CLEAN);
  });
});

describe('WLD-73 typed-array nav cache', () => {
  it('WLD-73 nav = Uint8Array passable (MAP-30), Float32Array 1 / tileSpeed, Int32Array regions (PTH-06)', () => {
    const nav = W0.nav;
    expect(nav.passable).toBeInstanceOf(Uint8Array);
    expect(nav.moveCost).toBeInstanceOf(Float32Array);
    expect(nav.regionByTile).toBeInstanceOf(Int32Array);
    const n = W0.map.width * W0.map.height;
    expect([nav.passable.length, nav.moveCost.length, nav.regionByTile.length]).toEqual([n, n, n]);
    for (let i = 0; i < n; i += 37) {
      expect(nav.passable[i]).toBe(isTilePassable(W0.map, i, cfg.map, cfg.build) ? 1 : 0);
      expect(nav.moveCost[i]).toBe(Math.fround(1 / getTileSpeed(W0.map, i, cfg.movement)));
    }
    expect(nav.regionByTile).toEqual(computeRegions(nav));
    expect(W0.map.roomIdByTile).toBeInstanceOf(Int32Array);
    expect(W0.map.buildingIdByTile).toBeInstanceOf(Int32Array);
  });
});

describe('WLD-93/94 item kinds, freshness and the shelter storage', () => {
  it('WLD-94 depositToStorage: materials add counts; perishables also keep a count-weighted freshness', () => {
    const wood = depositToStorage(W0, 'wood', 5, null, cfg);
    expect(wood.storage.wood).toBe(W0.storage.wood + 5);
    expect(wood.storageFreshness).toBe(W0.storageFreshness);
    const rice1 = depositToStorage(W0, 'rice', 10, 0.8, cfg);
    expect(rice1.storage.rice).toBe(10);
    expect(rice1.storageFreshness).toEqual({ rice: 0.8 });
    const rice2 = depositToStorage(rice1, 'rice', 30, 0.4, cfg);
    expect(rice2.storage.rice).toBe(40);
    expect(rice2.storageFreshness.rice).toBeCloseTo((10 * 0.8 + 30 * 0.4) / 40, 12);
    const preserved = depositToStorage(W0, 'preservedMeal', 3, null, cfg);
    expect(preserved.storage.preservedMeal).toBe(3);
    expect(preserved.storageFreshness).toEqual({});
    expect(W0.storage).toEqual(WORLD_CONFIG.startingStorage); // input untouched
  });

  it('WLD-48/93/94 a perishable ground stack is hauled into the shelter with its freshness', () => {
    const t = at(3, 1);
    const w = withItem(W0, 'rice', 20, idxOf(t), 0.5);
    const r = runUntil(w, (_cur, ev) => eventsOf(ev, 'itemsStored').length > 0, 600);
    expect(eventsOf(r.events, 'itemsStored')[0]?.payload).toMatchObject({ itemKind: 'rice', amount: 20 });
    expect(r.world.storage.rice).toBe(20);
    expect(r.world.storageFreshness.rice).toBe(0.5);
    expect(r.world.items).toEqual({});
  });

  it('WLD-93 harvest drops item stacks with initial freshness (materials: null)', () => {
    const tree = nearestTree(W0.map);
    const r = runUntil(
      withPriorities(W0, { hauling: 0 }),
      (_cur, ev) => eventsOf(ev, 'harvestCompleted').length > 0,
      3000,
      [{ type: 'designateHarvest', designation: 'chop', tiles: [tree] }],
    );
    expect(Object.values(r.world.items).map((i) => [i.itemKind, i.freshness])).toEqual([['wood', null]]);
  });
});

describe('W2-1 power / temperature / weather integration (PWR, TMP, WLD-12/13/17/19/30/53/55/56)', () => {
  const tph = cfg.world.ticksPerGameHour;
  const tempOffset = cfg.world.hourlyOffsets.temp;
  const powerOffset = cfg.world.hourlyOffsets.power;
  const noRain: SimConfig = { ...cfg, weather: { ...cfg.weather, rain: { ...cfg.weather.rain, chancePerHour: 0 } } };
  /** WLD-12 debugSetWeather end tick: the first temp-bucket tick at or after `t`. */
  const alignedEnd = (t: number): number => t + ((((tempOffset - t) % tph) + tph) % tph);

  /** Completed buildings written directly (test setup): caches rebuilt, flags clean. */
  const withCompleted = (
    w: WorldState,
    specs: readonly { readonly kind: BuildingKindId; readonly pos: TilePos; readonly rotation?: number }[],
  ): WorldState => {
    let map = w.map;
    for (const spec of specs) {
      const r = placeBuildingBlueprint(map, spec.kind, spec.pos, spec.rotation ?? 0, cfg.map, cfg.build);
      map = completeBlueprint(r.map, must(r.placed), cfg.build);
    }
    map = { ...map, ...computeRooms(map, cfg.map, cfg.build), dirtyFlags: CLEAN };
    return { ...w, map, nav: buildNav(map, cfg), powerGrid: computePowerGrid(map, cfg.build, cfg.power) };
  };
  const buildingOf = (w: WorldState, kind: BuildingKindId): BuildingInstance =>
    must(Object.values(w.map.buildingsById).find((b) => b.kind === kind));
  const slotsOf = (w: WorldState, id: number) => readPowerSlots(must(w.map.buildingsById[id]), cfg.power);
  const withSlots = (w: WorldState, id: number, patch: Parameters<typeof writePowerSlots>[1]): WorldState => ({
    ...w,
    map: { ...w.map, buildingsById: { ...w.map.buildingsById, [id]: writePowerSlots(must(w.map.buildingsById[id]), patch) } },
  });
  /** A 3x3 room (interior dx 3..5, dy 3..5) walled by a ring at dx / dy 2..6. */
  const RING: readonly TilePos[] = Array.from({ length: 5 }, (_, i) => [at(2 + i, 2), at(2 + i, 6), at(2, 2 + i), at(6, 2 + i)]).flat();
  const INTERIOR: readonly TilePos[] = Array.from({ length: 9 }, (_, k) => at(3 + (k % 3), 3 + Math.floor(k / 3)));
  /** The room, roofed, wired to the hatch through its walls, with a heater inside. */
  const heatedRoom = (): WorldState => {
    let w = withBuilt(W0, 'wall', RING, false);
    w = withBuilt(w, 'roof', INTERIOR, false);
    w = withBuilt(w, 'wire', [at(1, 0), at(1, 1), at(1, 2)], false);
    return withCompleted(w, [{ kind: 'heater', pos: at(3, 3) }]);
  };

  it('WLD-20 createWorld: powerGrid derived from the map, empty weather, indoor rooms at the tick-0 outdoor temperature', () => {
    expect(W0.powerGrid).toEqual(computePowerGrid(W0.map, cfg.build, cfg.power));
    const hatchNet = must(W0.powerGrid.nets[must(W0.powerGrid.netByTile[W0.map.hatchIndex])]);
    expect(hatchNet.hasHatch).toBe(true);
    expect(W0.climate.weather).toEqual({ rain: null, anomaly: null });
    const out0 = outdoorTemperature(0, W0.climate.weather, cfg.world, cfg.temp, cfg.weather);
    expect(W0.climate.roomTemps).toEqual(inheritRoomTemperatures(W0.map, {}, W0.map, out0));
  });

  it('PWR-20 the power bucket runs runPowerHour at its offset: the shelter battery powers a wired lamp, a lone lamp is shed', () => {
    let w = withCompleted(W0, [
      { kind: 'lamp', pos: at(3, 0) },
      { kind: 'lamp', pos: at(3, 4) },
    ]);
    w = withBuilt(w, 'wire', [at(1, 0), at(2, 0)], false);
    expect(w.tick % tph).toBe(powerOffset);
    const expected = runPowerHour(
      { map: w.map, grid: w.powerGrid, tick: 0, hourOfDay: getGameTime(0, cfg.world).hour, raining: false, ticksPerGameHour: tph },
      { power: cfg.power, build: cfg.build, rain: cfg.weather.rain },
    );
    const r = step(w);
    expect(r.world.map.buildingsById).toEqual(expected.buildingsById);
    expect(slotsOf(r.world, 1)).toMatchObject({ powered: true, shed: false });
    expect(slotsOf(r.world, 2)).toMatchObject({ powered: false, shed: true, restartTick: cfg.power.loadShed.restartCooldownHours * tph });
    expect(noIds(r.events)).toEqual([
      { tick: 0, kind: 'powerShed', causeKey: 'power', payload: { buildingId: 2, building: 'lamp', ...at(3, 4) } },
    ]);
    expect(r.world.eventLog).toEqual(r.events);
    // Between buckets nothing is recomputed.
    expect(step(r.world).world.map.buildingsById).toBe(r.world.map.buildingsById);
  });

  it('WLD-12 W2-1 building commands: rejections in order, then toggles, repair designation and normalized targets', () => {
    let w = withCompleted(W0, [
      { kind: 'woodGenerator', pos: at(2, 2) },
      { kind: 'heater', pos: at(5, 2) },
      { kind: 'table', pos: at(2, -3) },
      { kind: 'lamp', pos: at(5, -2) },
    ]);
    expect(Object.values(w.map.buildingsById).map((b) => [b.id, b.kind])).toEqual([
      [1, 'woodGenerator'],
      [2, 'heater'],
      [3, 'table'],
      [4, 'lamp'],
    ]);
    // Tick 1: no hourly bucket runs, so only the commands change the buildings.
    w = { ...withSlots(w, 4, { powered: true, output: 0 }), tick: 1 };
    const r = step(w, [
      { type: 'setBuildingEnabled', buildingId: 99, enabled: false },
      { type: 'setBuildingEnabled', buildingId: 3, enabled: false },
      { type: 'setBuildingEnabled', buildingId: 4, enabled: false },
      { type: 'setGeneratorOverdrive', buildingId: 4, overdrive: true },
      { type: 'setGeneratorOverdrive', buildingId: 1, overdrive: true },
      { type: 'setGeneratorAutoRefuel', buildingId: 2, autoRefuel: false },
      { type: 'setGeneratorAutoRefuel', buildingId: 1, autoRefuel: false },
      { type: 'designateRepair', buildingId: 1 },
      { type: 'setTargetTemperature', buildingId: 4, target: 20 },
      { type: 'setTargetTemperature', buildingId: 2, target: Number.NaN },
      { type: 'setTargetTemperature', buildingId: 2, target: 99 },
      { type: 'debugSetWeather', weather: 'snow' as never, hours: 2 },
      { type: 'debugSetWeather', weather: 'rain', hours: 0 },
      { type: 'debugSetWeather', weather: 'rain', hours: 1.5 },
    ]);
    expect(eventsOf(r.events, 'commandRejected').map((e) => [e.payload.command, e.payload.reason])).toEqual([
      ['setBuildingEnabled', 'unknownBuilding'],
      ['setBuildingEnabled', 'notApplicable'],
      ['setGeneratorOverdrive', 'notApplicable'],
      ['setGeneratorAutoRefuel', 'notApplicable'],
      ['designateRepair', 'notBroken'],
      ['setTargetTemperature', 'notApplicable'],
      ['setTargetTemperature', 'invalidTemperature'],
      ['debugSetWeather', 'invalidWeather'],
      ['debugSetWeather', 'invalidTicks'],
      ['debugSetWeather', 'invalidTicks'],
    ]);
    const after = r.world.map.buildingsById;
    expect(after[3]).toBe(w.map.buildingsById[3]);
    expect(must(after[4]).enabled).toBe(false);
    expect(slotsOf(r.world, 4)).toMatchObject({ powered: false, shed: false, output: 0 });
    expect(slotsOf(r.world, 1)).toMatchObject({ overdrive: true, autoRefuel: false, repairRequested: false });
    expect(must(after[2]).state.targetTemp).toBe(normalizeTargetTemperature(99, cfg.temp));
    expect(r.world.climate).toBe(w.climate);

    // A broken building accepts designateRepair; vents are switchable without power (open / closed).
    const broken = withSlots(r.world, 1, { broken: true });
    const rep = step(broken, [{ type: 'designateRepair', buildingId: 1 }]);
    expect(slotsOf(rep.world, 1)).toMatchObject({ broken: true, repairRequested: true });
    expect(eventsOf(rep.events, 'commandRejected')).toEqual([]);
  });

  it('TMP-06 debugSetWeather: the end is aligned to a temp bucket; rain starts at once, an anomaly at its first bucket; expiry reports clear', () => {
    const w1: WorldState = { ...W0, tick: 1 };
    const rainEnd = alignedEnd(1 + 2 * tph);
    const rain = stepWorld(w1, [{ type: 'debugSetWeather', weather: 'rain', hours: 2 }], noRain);
    expect(rain.world.climate.weather).toEqual({ rain: { untilTick: rainEnd }, anomaly: null });
    expect(noIds(rain.events)).toEqual([{ tick: 1, kind: 'weatherChanged', causeKey: 'temp', payload: { weather: 'rain' } }]);
    let w = rain.world;
    const events: SimEvent[] = [];
    while (w.tick <= rainEnd) {
      const r = stepWorld(w, [], noRain);
      events.push(...r.events);
      w = r.world;
    }
    expect(noIds(eventsOf(events, 'weatherChanged'))).toEqual([
      { tick: rainEnd, kind: 'weatherChanged', causeKey: 'temp', payload: { weather: 'clear' } },
    ]);
    expect(w.climate.weather.rain).toBeNull();

    const heatEnd = alignedEnd(1 + 3 * tph);
    const heat = stepWorld(w1, [{ type: 'debugSetWeather', weather: 'heatwave', hours: 3 }], noRain);
    expect(heat.world.climate.weather).toEqual({ rain: null, anomaly: { kind: 'heatwave', startTick: heatEnd - 3 * tph, endTick: heatEnd } });
    expect(eventsOf(heat.events, 'weatherChanged')).toEqual([]);
    const started = run(heat.world, tempOffset - heat.world.tick + 1);
    expect(started.world.tick).toBe(tempOffset + 1);
    expect(noIds(eventsOf(started.events, 'weatherChanged'))).toEqual([
      { tick: tempOffset, kind: 'weatherChanged', causeKey: 'temp', payload: { weather: 'heatwave' } },
    ]);
    const cleared = step(started.world, [{ type: 'debugSetWeather', weather: 'clear', hours: 1 }]);
    expect(cleared.world.climate.weather).toEqual({ rain: null, anomaly: null });
    expect(noIds(eventsOf(cleared.events, 'weatherChanged'))).toEqual([
      { tick: tempOffset + 1, kind: 'weatherChanged', causeKey: 'temp', payload: { weather: 'clear' } },
    ]);
  });

  it('TMP-03/04 the temp bucket rolls rain on the storyteller stream only (advanceWeatherHour oracle)', () => {
    const always: SimConfig = { ...cfg, weather: { ...cfg.weather, rain: { ...cfg.weather.rain, chancePerHour: 1 } } };
    let w = W0;
    for (let t = 0; t < tempOffset; t++) w = stepWorld(w, [], always).world;
    expect(w.tick).toBe(tempOffset);
    expect(w.climate.weather).toEqual({ rain: null, anomaly: null });
    const oracle = advanceWeatherHour(w.climate.weather, tempOffset, w.rng.storyteller, tph, always.weather);
    const r = stepWorld(w, [], always);
    expect(r.world.climate.weather).toEqual(oracle.weather);
    expect(r.world.rng.storyteller).toEqual(oracle.rng);
    expect(isRaining(r.world.climate.weather, tempOffset)).toBe(true);
    expect(getWeatherKind(r.world.climate.weather, tempOffset)).toBe('rain');
    expect(noIds(eventsOf(r.events, 'weatherChanged'))).toEqual([
      { tick: tempOffset, kind: 'weatherChanged', causeKey: 'temp', payload: { weather: 'rain' } },
    ]);
    for (const id of ['mapGen', 'combat', 'wildlife', 'social'] as const) expect(r.world.rng[id]).toEqual(w.rng[id]);
  });

  it('TMP-22/23 the temp bucket exchanges indoor rooms with the outdoors and runs powered heaters (runTemperatureHour oracle)', () => {
    const w = heatedRoom();
    const roomId = must(w.map.roomIdByTile[idxOf(at(4, 4))]);
    expect(w.map.rooms.find((room) => room.id === roomId)?.indoor).toBe(true);
    const heater = buildingOf(w, 'heater');
    expect(w.powerGrid.netByTile[idxOf(at(3, 3))]).toBe(w.powerGrid.netByTile[w.map.hatchIndex]);
    const before = run(w, tempOffset).world;
    expect(slotsOf(before, heater.id)).toMatchObject({ powered: true, shed: false });
    const r = step(before);
    const outdoor = outdoorTemperature(tempOffset, r.world.climate.weather, cfg.world, cfg.temp, cfg.weather);
    const expected = runTemperatureHour(
      { map: before.map, roomTemps: before.climate.roomTemps, outdoorTemp: outdoor, runningDeviceIds: [heater.id] },
      { temp: cfg.temp, build: cfg.build },
    );
    expect(r.world.climate.roomTemps).toEqual(expected);
    expect(must(expected[String(roomId)])).toBeGreaterThan(outdoor);

    // Switched off, the heater is unpowered at once and the next temp bucket only exchanges with the outdoors.
    const off = step(r.world, [{ type: 'setBuildingEnabled', buildingId: heater.id, enabled: false }]).world;
    expect(slotsOf(off, heater.id)).toMatchObject({ powered: false });
    const prev = run(off, tempOffset + tph - off.tick).world;
    expect(prev.tick).toBe(tempOffset + tph);
    const next = step(prev);
    const outdoor2 = outdoorTemperature(tempOffset + tph, next.world.climate.weather, cfg.world, cfg.temp, cfg.weather);
    expect(next.world.climate.roomTemps).toEqual(
      runTemperatureHour(
        { map: prev.map, roomTemps: prev.climate.roomTemps, outdoorTemp: outdoor2, runningDeviceIds: [] },
        { temp: cfg.temp, build: cfg.build },
      ),
    );
  });

  it('TMP-26/27 roomFormed: the rebuild that closes an indoor room reports it once; it starts at the outdoor temperature', () => {
    const walled = withBuilt(W0, 'wall', RING, false);
    const r = step(withBuilt(walled, 'roof', INTERIOR, true));
    const roomId = must(r.world.map.roomIdByTile[idxOf(at(4, 4))]);
    const formed = eventsOf(r.events, 'roomFormed');
    expect(noIds(formed)).toEqual([
      { tick: 0, kind: 'roomFormed', causeKey: 'labor', payload: { roomId, tileCount: INTERIOR.length, ...at(3, 3) } },
    ]);
    const outdoor = outdoorTemperature(0, W0.climate.weather, cfg.world, cfg.temp, cfg.weather);
    // TMP-26 is a per-tile mean: equal to the outdoor temperature up to floating-point rounding (no exact override).
    expect(r.world.climate.roomTemps).toEqual(inheritRoomTemperatures(walled.map, walled.climate.roomTemps, r.world.map, outdoor));
    expect(Object.keys(r.world.climate.roomTemps)).toEqual([String(roomId)]);
    expect(must(r.world.climate.roomTemps[String(roomId)])).toBeCloseTo(outdoor, 9);
    expect(r.world.eventLog).toContainEqual(must(formed[0]));
    // Rebuilding the same rooms forms nothing and keeps the temperature (TMP-26 mean of the previous value).
    const again = step({ ...r.world, map: { ...r.world.map, dirtyFlags: ALL_DIRTY } });
    expect(eventsOf(again.events, 'roomFormed')).toEqual([]);
    const outdoor1 = outdoorTemperature(1, W0.climate.weather, cfg.world, cfg.temp, cfg.weather);
    expect(again.world.climate.roomTemps).toEqual(
      inheritRoomTemperatures(r.world.map, r.world.climate.roomTemps, again.world.map, outdoor1),
    );
    expect(must(again.world.climate.roomTemps[String(roomId)])).toBeCloseTo(must(r.world.climate.roomTemps[String(roomId)]), 9);
  });

  it('TMP-30/32 + HLT-16 outdoors in a cold snap colonists gain hypothermia each temp bucket, report stages and die (causeKey temp)', () => {
    const cold: SimConfig = {
      ...cfg,
      weather: { ...cfg.weather, anomalyRampHours: 1, anomalies: { ...cfg.weather.anomalies, coldSnap: { offsetC: -40 } } },
    };
    const start = stepWorld(W0, [{ type: 'debugSetWeather', weather: 'coldSnap', hours: 48 }], cold);
    const weather = start.world.climate.weather;
    let w = start.world;
    const events: SimEvent[] = [...start.events];
    // Oracle: nobody is indoors (no rooms on the start map), so each colonist feels the outdoor temperature.
    let oracle = must(W0.healthById.c1);
    for (let k = 0; k < 2; k++) {
      const bucket = tempOffset + k * tph;
      while (w.tick <= bucket) {
        const r = stepWorld(w, [], cold);
        events.push(...r.events);
        w = r.world;
      }
      oracle = advanceTemperatureIllness(oracle, outdoorTemperature(bucket, weather, cfg.world, cfg.temp, cold.weather), 1, cfg.temp);
      for (const id of w.colonistIds) expect(must(w.healthById[id]).hypothermia).toBeCloseTo(oracle.hypothermia, 12);
    }
    expect(oracle.hypothermia).toBeGreaterThan(0);
    for (let guard = 0; guard < 24 * tph && w.colonistIds.some((id) => w.lifeById[id] !== 'dead'); guard++) {
      const r = stepWorld(w, [], cold);
      events.push(...r.events);
      w = r.world;
    }
    expect(w.colonistIds.every((id) => w.lifeById[id] === 'dead')).toBe(true);
    const died = eventsOf(events, 'colonistDied');
    expect(died).toHaveLength(w.colonistIds.length);
    for (const e of died) {
      expect(e.causeKey).toBe('temp');
      expect(e.payload.causes).toContain('hypothermia');
    }
    const c1 = eventsOf(events, 'temperatureIllness').filter((e) => e.payload.colonistId === 'c1');
    expect(c1.map((e) => [e.payload.illness, e.payload.stage])).toEqual([
      ['hypothermia', 1],
      ['hypothermia', 2],
      ['hypothermia', 3],
    ]);
    for (const e of c1) {
      expect(e.causeKey).toBe('temp');
      expect(illnessStage(e.payload.severity, cfg.temp)).toBe(e.payload.stage);
    }
    expect(w.eventLog.filter((e) => e.kind === 'colonistDied')).toHaveLength(w.colonistIds.length);
  });

  it('PWR-15/WLD-55 refuel: an idle hauler carries shelter wood to an auto-refuel generator below its threshold', () => {
    const spec = must(cfg.power.fuelGenerators.woodGenerator);
    const w = withCompleted(W0, [{ kind: 'woodGenerator', pos: at(3, 2) }]);
    const gen = buildingOf(w, 'woodGenerator');
    const amount = Math.min(Math.floor(spec.fuelCapacity), cfg.work.carryCapacity, W0.storage.wood);
    const first = step(w);
    expect(Object.values(first.world.jobById).filter((j) => j !== null)).toEqual([
      expect.objectContaining({ kind: 'refuel', reservedKey: `refuel:${gen.id}`, buildingId: gen.id, amount }),
    ]);
    const r = runUntil(first.world, (cur) => slotsOf(cur, gen.id).fuel > 0, 2000);
    expect(r.world.tick).toBeLessThan(tph); // before the next power bucket burns any of it
    expect(slotsOf(r.world, gen.id).fuel).toBe(amount);
    expect(r.world.storage.wood).toBe(W0.storage.wood - amount);
    expect(r.world.reservations).toEqual({});
    expect(r.world.colonistIds.every((id) => r.world.jobById[id] === null && r.world.carryById[id] === null)).toBe(true);
    // At or above refuelBelowRatio x capacity nobody refuels again.
    expect(amount).toBeGreaterThanOrEqual(spec.fuelCapacity * spec.refuelBelowRatio);
    expect(step(r.world).world.reservations).toEqual({});

    // autoRefuel off: nobody refuels.
    const off = run(w, 200, [{ type: 'setGeneratorAutoRefuel', buildingId: gen.id, autoRefuel: false }]).world;
    expect(slotsOf(off, gen.id).fuel).toBe(0);
    expect(off.storage.wood).toBe(W0.storage.wood);
  });

  it('PWR-31/WLD-56 repair: designateRepair on a broken generator; a builder consumes the parts and restores it (buildingRepaired)', () => {
    let w = withCompleted(W0, [{ kind: 'woodGenerator', pos: at(3, 2) }]);
    const gen = buildingOf(w, 'woodGenerator');
    w = withSlots(w, gen.id, { broken: true, heat: 1, durability: 0.4, autoRefuel: false });
    // Without the parts in the shelter nobody takes the repair.
    const noParts: WorldState = { ...w, storage: { ...w.storage, parts: 0 } };
    const idle = run(noParts, 300, [{ type: 'designateRepair', buildingId: gen.id }]).world;
    expect(slotsOf(idle, gen.id)).toMatchObject({ broken: true, repairRequested: true });
    expect(idle.colonistIds.every((id) => idle.jobById[id] === null)).toBe(true);

    const r = runUntil(w, (_c, ev) => eventsOf(ev, 'buildingRepaired').length > 0, 3000, [
      { type: 'designateRepair', buildingId: gen.id },
    ]);
    const done = must(eventsOf(r.events, 'buildingRepaired')[0]);
    expect(done.causeKey).toBe('power');
    expect(done.payload).toMatchObject({ building: 'woodGenerator', buildingId: gen.id, ...at(3, 2) });
    expect(slotsOf(r.world, gen.id)).toMatchObject({ broken: false, repairRequested: false, durability: 1, heat: 0 });
    expect(r.world.storage.parts).toBe(W0.storage.parts - (cfg.power.repair.cost.parts ?? 0));
    expect(r.world.eventLog).toContainEqual(done);
    expect(r.world.reservations).toEqual({});
    // It took at least repair.workTicks / (the fastest work speed) ticks of work.
    expect(r.ticks).toBeGreaterThanOrEqual(cfg.power.repair.workTicks / Math.max(...cfg.work.skillSpeedByLevel));
  });

  it('WLD-30 rain: a colonist stepping onto an unroofed tile moves at outdoorMoveMultiplier x speed; under a roof at full speed', () => {
    const goal = at(5, 0);
    const raining = (w: WorldState): WorldState => ({
      ...w,
      climate: { ...w.climate, weather: { rain: { untilTick: 100_000 }, anomaly: null } },
    });
    const moved = (w: WorldState): number => {
      const r = step(w, [{ type: 'moveColonist', colonistId: 'c1', ...goal }]);
      const a = must(w.positionById.c1);
      const b = must(r.world.positionById.c1);
      return Math.hypot(b.x - a.x, b.y - a.y);
    };
    const clear = moved(W0);
    expect(clear).toBeGreaterThan(0);
    expect(clear).toBeLessThan(0.5);
    expect(moved(raining(W0))).toBeCloseTo(clear * cfg.weather.rain.outdoorMoveMultiplier, 9);
    const roofTiles = Array.from({ length: 21 }, (_, k) => at(-1 + (k % 7), -1 + Math.floor(k / 7)));
    expect(moved(raining(withBuilt(W0, 'roof', roofTiles, false)))).toBeCloseTo(clear, 9);
  });
});
