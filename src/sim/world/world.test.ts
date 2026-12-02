import { describe, expect, it } from 'vitest';
import { MOVEMENT_CONFIG } from '../../data/movementConfig';
import { WORK_CONFIG } from '../../data/workConfig';
import { SIM_CONFIG, WORLD_CONFIG } from '../../data/worldConfig';
import { createHealthState, evaluateHealth, getCapacities } from '../health';
import type { BodyPartId } from '../health';
import { blueprintKey, completeHarvest, computeRooms, generateMap, getRuinClusterTiles, getTileSpeed, toIndex, toTilePos } from '../map';
import type { MapState, ResourceId, StructureKind, TileIndex, TilePos } from '../map';
import { createRngStreams, nextInt } from '../rng';
import * as worldModule from './index';
import {
  buildNav,
  createWorld,
  decodeRle,
  deserializeSave,
  encodeRle,
  fillSaveDefaults,
  getColonistTile,
  getGameTime,
  getMoveSpeed,
  getWorkSpeed,
  migrateSave,
  removeColonist,
  serializeWorld,
  spawnColonist,
  stepWorld,
  ticksPerGameDay,
} from './index';
import { CURRENT_SCHEMA_VERSION, SKILL_IDS, WORK_TYPE_IDS } from './types';
import type { ColonistId, SimCommand, SimEvent, WorkPriorities, WorldApi, WorldState } from './types';
/**
 * A real week-1 save (ARCH-13 regression, PR #11 independent review): `JSON.stringify(serializeWorld(w))` written by
 * the week-1 release code (commit f4aa9f6 = PR #9 merge: schema v1, 56x56 map, caches included, no
 * `map.ruinClusterByTile`) for `createWorld(20261130)` + `designateHarvest` deconstruct (one tile of a 2-tile ruin
 * piece) and chop (nearest reachable tree) at tick 0, saved at tick 31 with both designations still pending.
 * Keep it byte-for-byte; never regenerate it with current code.
 */
import WEEK1_V1_SAVE from './fixtures/week1-v1-save.json';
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

function withItem(w: WorldState, resource: ResourceId, amount: number, tile: TileIndex): WorldState {
  const id = `i${w.nextItemSeq}`;
  return {
    ...w,
    items: { ...w.items, [id]: { id, seq: w.nextItemSeq, resource, amount, tile } },
    nextItemSeq: w.nextItemSeq + 1,
  };
}

/** Writes completed structures directly (test setup). dirty=false also rebuilds rooms + nav. */
function withBuilt(w: WorldState, kind: StructureKind, tiles: readonly TilePos[], dirty: boolean): WorldState {
  const layer = cfg.build.structures[kind].layer;
  const arr = [...w.map.structures[layer]];
  for (const t of tiles) arr[idxOf(t)] = kind;
  let map: MapState = { ...w.map, structures: { ...w.map.structures, [layer]: arr }, gridDirty: dirty };
  if (dirty) return { ...w, map };
  map = { ...map, ...computeRooms(map, cfg.map, cfg.build) };
  return { ...w, map, nav: buildNav(map, cfg) };
}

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
    expect(W0.items).toEqual({});
    expect(W0.reservations).toEqual({});
    expect(W0.map.gridDirty).toBe(false);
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

  it('WLD-20 deterministic per seed, plain JSON', () => {
    expect(createWorld(SEED, cfg)).toEqual(W0);
    expect(createWorld(SEED + 1, cfg).map.objects).not.toEqual(W0.map.objects);
    expect(JSON.parse(JSON.stringify(W0))).toEqual(W0);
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
    expect(Object.values(r.items).map((i) => [i.resource, i.amount])).toEqual([['stone', WALL_STONE]]);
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
    expect(r.events.slice(0, 2)).toEqual([
      { tick: 0, kind: 'blueprintPlaced', causeKey: 'labor', payload: { structure: 'wall', ...at(2, 0) } },
      {
        tick: 0,
        kind: 'blueprintRejected',
        causeKey: 'labor',
        payload: { structure: 'wall', x: -1, y: 0, reason: 'outOfBounds' },
      },
    ]);
    const r2 = step(r.world, [{ type: 'designateHarvest', designation: 'mine', tiles: [at(1, 1)] }]);
    expect(r2.events[0]).toEqual({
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
    expect(bad.events).toEqual([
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
    // stale nav (gridDirty, before the stage-2 rebuild): start and goal both still in no region (-1) -> not connected
    const walled = withBuilt(W0, 'wall', [at(2, 0), at(3, 0)], false);
    const building = [...walled.map.structures.building];
    building[idxOf(at(2, 0))] = null;
    building[idxOf(at(3, 0))] = null;
    const stale: WorldState = {
      ...walled,
      map: { ...walled.map, structures: { ...walled.map.structures, building }, gridDirty: true },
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
    expect(Object.values(r.world.items).map((i) => [i.resource, i.amount, i.tile])).toEqual([['steel', 3, idxOf(up)]]);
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
    expect(r.world.carryById.c1).toEqual({ resource: 'stone', amount: WALL_STONE });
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
        W0.nav.passable[i] === true &&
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
    expect(r.world.carryById.c1).toEqual({ resource: 'stone', amount: 3 });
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
    expect(r.world.carryById.c1).toEqual({ resource: 'stone', amount: 5 });
  });

  it('WLD-44 hauling takes at most carryCapacity and leaves the rest', () => {
    const tile = idxOf(at(2, 0));
    const w = withItem(W0, 'stone', WORK_CONFIG.carryCapacity + 25, tile);
    const r = runUntil(w, (cur) => cur.carryById.c1 !== null, 100);
    expect(r.world.carryById.c1).toEqual({ resource: 'stone', amount: WORK_CONFIG.carryCapacity });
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
    expect(eventsOf(r.events, 'itemsStored')[0]?.payload).toMatchObject({ resource: 'wood', amount: woodYield });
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
    expect(r.world.map.gridDirty).toBe(false);
    expect(r.world.nav.passable[idxOf(t)]).toBe(false);
    expect(r.world.nav.regionByTile[idxOf(t)]).toBe(-1);
    expect(r.world.nav).toEqual(buildNav(r.world.map, cfg));
    const rooms = computeRooms(r.world.map, cfg.map, cfg.build);
    expect(r.world.map.roomIdByTile).toEqual(rooms.roomIdByTile);
    expect(r.world.map.rooms).toEqual(rooms.rooms);
  });

  it('WLD-70 a world that enters a tick dirty is rebuilt in stage 2', () => {
    const t = at(2, 0);
    const dirty = withBuilt(W0, 'wall', [t], true);
    expect(dirty.nav.passable[idxOf(t)]).toBe(true);
    const next = step(dirty).world;
    expect(next.map.gridDirty).toBe(false);
    expect(next.nav.passable[idxOf(t)]).toBe(false);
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
      expect(w.map.gridDirty).toBe(false);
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
    expect(eventsOf(r.events, 'itemsStored')[0]?.payload).toEqual({ resource: 'steel', amount: 3, colonistId: 'c1' });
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
      .filter((i) => i.resource === 'stone')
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
    expect(eventsOf(r.events, 'colonistIncapacitated')).toEqual([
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

describe('WLD-80~84 save schema v3', () => {
  /** Director budget for one save (PR-D, 2026-12-02): serialized JSON <= 150KB for a late-game base on 160x120. */
  const SAVE_BUDGET_BYTES = 150_000;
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
  /** The v3 saved form of a plain (array-layer) map, built from the oracles. */
  const compactMapOracle = (map: JsonRecord): JsonRecord => {
    const structures = map.structures as Record<string, unknown[]>;
    const out: JsonRecord = {
      ...map,
      terrain: rleOracle(map.terrain as unknown[]),
      objects: rleOracle(map.objects as unknown[]),
      structures: {
        building: sparseOracle(structures.building ?? []),
        floor: sparseOracle(structures.floor ?? []),
        roof: sparseOracle(structures.roof ?? []),
      },
    };
    delete out.roomIdByTile;
    delete out.rooms;
    return out;
  };
  /** A world shaped like an older save: no `seed`, plain array layers (v2) or full world (v1). */
  const legacyWorld = (w: WorldState, version: 1 | 2): JsonRecord => {
    const world = jsonRecord<JsonRecord & { map: JsonRecord }>(w);
    delete world.seed;
    if (version === 2) {
      delete world.nav;
      delete world.map.roomIdByTile;
      delete world.map.rooms;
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
    const map: MapState = { ...w.map, structures: { building, floor, roof } };
    const withRooms: MapState = { ...map, ...computeRooms(map, cfg.map, cfg.build) };
    w = { ...w, map: withRooms, nav: buildNav(withRooms, cfg) };
    while (w.colonistIds.length < 8) {
      w = spawnColonist(w, { position: centerOf(HATCH), skills: must(W0.skillsById.c1), health: createHealthState(cfg.health) }, cfg).world;
    }
    for (let k = 0; k < 60; k++) w = withItem(w, RESOURCE_ORDER[k % RESOURCE_ORDER.length] ?? 'wood', 75, idxOf(at(-30 + k, 40)));
    return w;
  };
  const RESOURCE_ORDER: readonly ResourceId[] = ['wood', 'stone', 'steel', 'parts'];

  it('WLD-81 serializeWorld v3: caches dropped, terrain / objects run-length encoded, structures sparse, the rest unchanged', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(3);
    const built = withBuilt(withBuilt(withBuilt(W0, 'wall', [at(2, 0), at(3, 0)], false), 'floor', [at(2, 1)], false), 'roof', [at(2, 1), at(3, 1)], false);
    const before = json(built);
    const save = serializeWorld(built);
    expect(save.schemaVersion).toBe(3);
    const expected = jsonRecord<JsonRecord & { map: JsonRecord }>(built);
    delete expected.nav;
    expect(json(save.world)).toEqual({ ...expected, map: compactMapOracle(expected.map) });
    expect(save.world.seed).toBe(SEED);
    expect('nav' in save.world).toBe(false);
    expect('roomIdByTile' in save.world.map).toBe(false);
    expect('rooms' in save.world.map).toBe(false);
    expect(save.world.map.structures.building).toEqual({ [String(idxOf(at(2, 0)))]: 'wall', [String(idxOf(at(3, 0)))]: 'wall' });
    expect(Object.keys(save.world.map.structures.roof).map(Number)).toEqual([idxOf(at(2, 1)), idxOf(at(3, 1))]);
    // Pure: the input still has its caches and array layers.
    expect(json(built)).toEqual(before);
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

  it('WLD-81 160x120 save JSON stays within the 150KB budget (fresh map and a late-game base)', () => {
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

  it('WLD-82 v1 and v2 saves (no seed) migrate along v1 -> v2 -> v3, recover the seed and load identically', () => {
    const w = busy();
    for (const version of [1, 2] as const) {
      const raw: unknown = json({ schemaVersion: version, world: legacyWorld(w, version) });
      const frozen = json(raw);
      const save = migrateSave(raw);
      expect(raw).toEqual(frozen); // input not mutated
      expect(save).toEqual(json(serializeWorld(w)));
      expect(save.world.seed).toBe(SEED);
      expect(deserializeSave(raw, cfg)).toEqual(w);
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

  it('WLD-82 caches are rebuilt from the saved map with the given config (gridDirty kept)', () => {
    const dirty = withBuilt(W0, 'wall', [at(2, 0)], true);
    const restored = deserializeSave(json(serializeWorld(dirty)), cfg);
    expect(restored.map.gridDirty).toBe(true);
    expect(restored.map.structures).toEqual(dirty.map.structures);
    expect(restored.nav).toEqual(buildNav(dirty.map, cfg));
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
      withMap({ structures: { building: { [String(n)]: 'wall' }, floor: {}, roof: {} } }),
      withMap({ structures: { building: { '-1': 'wall' }, floor: {}, roof: {} } }),
      withMap({ structures: { building: { abc: 'wall' }, floor: {}, roof: {} } }),
      withMap({ structures: { building: { '1.5': 'wall' }, floor: {}, roof: {} } }),
      withMap({ structures: { building: {}, floor: {} } }),
      withMap({ structures: null }),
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
    expect(json(save.world)).toEqual({ ...expectedWorld, map: expectedMap });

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
    expect(map.structures).toEqual(V1_MAP.structures);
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
    expect(json(save.world)).toEqual({ ...raw.world, seed: 1, map: compactMapOracle(raw.world.map) });

    // v3 is far smaller than the v2 file and within the save budget.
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
    expect(w.map.structures).toEqual(v2Map.structures);
    expect(w.nav).toEqual(buildNav(w.map, cfg));
    expect(Object.keys(w.map.designations).length).toBeGreaterThan(0);
    expect(Object.keys(w.map.blueprints).length).toBeGreaterThan(0);
    expect(w.colonistIds.some((id) => w.jobById[id] !== null)).toBe(true);

    // v3 round trip of the loaded world is lossless.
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
