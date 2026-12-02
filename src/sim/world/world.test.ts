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
  deserializeSave,
  getColonistTile,
  getMoveSpeed,
  getWorkSpeed,
  migrateSave,
  removeColonist,
  serializeWorld,
  spawnColonist,
  stepWorld,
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

describe('WLD-80~83 save schema v2', () => {
  /** Director budget for one save (PR-B, 2026-12-01): serialized JSON <= 500KB. */
  const SAVE_BUDGET_BYTES = 500_000;
  const busy = (): WorldState => run(W0, 200, [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0), at(3, 0)] }]).world;

  it('WLD-81 serializeWorld v2 drops exactly the derived caches', () => {
    const save = serializeWorld(W0);
    expect(CURRENT_SCHEMA_VERSION).toBe(2);
    expect(save.schemaVersion).toBe(2);
    const expected = JSON.parse(JSON.stringify(W0)) as Record<string, unknown> & { map: Record<string, unknown> };
    delete expected.nav;
    delete expected.map.roomIdByTile;
    delete expected.map.rooms;
    expect(save.world).toEqual(expected);
    expect('nav' in save.world).toBe(false);
    expect('roomIdByTile' in save.world.map).toBe(false);
    expect('rooms' in save.world.map).toBe(false);
    // Pure: the input still has its caches.
    expect(W0.nav).toEqual(buildNav(W0.map, cfg));
  });

  it('WLD-81 save JSON stays within the 500KB budget', () => {
    for (const w of [W0, busy()]) {
      const json = JSON.stringify(serializeWorld(w));
      expect(/^[\x20-\x7e]*$/.test(json)).toBe(true); // ASCII only -> string length = UTF-8 bytes
      const bytes = json.length;
      expect(bytes).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
    }
  });

  it('WLD-82 migrateSave rejects invalid and future saves', () => {
    for (const raw of [null, 7, 'x', {}, { schemaVersion: '1', world: {} }, { schemaVersion: 0, world: {} }, { schemaVersion: 1.5, world: {} }]) {
      expect(() => migrateSave(raw)).toThrow('invalidSave');
    }
    expect(() => migrateSave({ schemaVersion: CURRENT_SCHEMA_VERSION + 1, world: {} })).toThrow('unsupportedSchemaVersion');
  });

  it('WLD-82 a v1 save (caches included) migrates to v2 and loads identically', () => {
    const w = busy();
    const v1: unknown = JSON.parse(JSON.stringify({ schemaVersion: 1, world: w }));
    expect(migrateSave(v1)).toEqual(JSON.parse(JSON.stringify(serializeWorld(w))));
    expect(deserializeSave(v1, cfg)).toEqual(w);
  });

  it('WLD-80/82 JSON round trip restores an identical world', () => {
    const w = busy();
    const raw: unknown = JSON.parse(JSON.stringify(serializeWorld(w)));
    expect(migrateSave(raw)).toEqual(serializeWorld(w));
    expect(deserializeSave(raw, cfg)).toEqual(w);
  });

  it('WLD-82 caches are rebuilt from the saved map with the given config (gridDirty kept)', () => {
    const dirty = withBuilt(W0, 'wall', [at(2, 0)], true);
    const restored = deserializeSave(JSON.parse(JSON.stringify(serializeWorld(dirty))), cfg);
    expect(restored.map.gridDirty).toBe(true);
    expect(restored.nav).toEqual(buildNav(dirty.map, cfg));
    const rooms = computeRooms(dirty.map, cfg.map, cfg.build);
    expect(restored.map.roomIdByTile).toEqual(rooms.roomIdByTile);
    expect(restored.map.rooms).toEqual(rooms.rooms);
  });

  // --- Real week-1 v1 save (WLD-82 ruinClusterByTile backfill) -------------------------------------------------

  type JsonRecord = Record<string, unknown>;
  /** A fresh deep copy of the week-1 save file, as untyped JSON. */
  const week1Save = (): { schemaVersion: number; world: JsonRecord & { map: JsonRecord } } =>
    JSON.parse(JSON.stringify(WEEK1_V1_SAVE)) as { schemaVersion: number; world: JsonRecord & { map: JsonRecord } };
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
    expect('nav' in raw.world && 'roomIdByTile' in raw.world.map && 'rooms' in raw.world.map).toBe(true);

    const save = migrateSave(raw);
    expect(raw).toEqual(week1Save()); // input not mutated
    expect(save.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect('nav' in save.world).toBe(false);
    expect('roomIdByTile' in save.world.map).toBe(false);
    expect('rooms' in save.world.map).toBe(false);

    // Everything except the dropped caches and the backfilled ruinClusterByTile is the saved value.
    const byTile = save.world.map.ruinClusterByTile;
    const expectedWorld: JsonRecord = { ...raw.world };
    delete expectedWorld.nav;
    const expectedMap: JsonRecord = { ...raw.world.map, ruinClusterByTile: byTile };
    delete expectedMap.roomIdByTile;
    delete expectedMap.rooms;
    expect(save.world).toEqual({ ...expectedWorld, map: expectedMap });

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

  it('WLD-82 corrupted saves (no map object, unusable v1 map for the backfill) throw invalidSave', () => {
    const corrupted: unknown[] = [
      { schemaVersion: CURRENT_SCHEMA_VERSION, world: {} },
      { schemaVersion: CURRENT_SCHEMA_VERSION, world: { map: null } },
      { schemaVersion: CURRENT_SCHEMA_VERSION, world: { map: 7 } },
      { schemaVersion: CURRENT_SCHEMA_VERSION, world: { map: [] } },
      { schemaVersion: 1, world: {} },
      { schemaVersion: 1, world: { map: 'x' } },
      week1SaveWithMap({ objects: null }),
      week1SaveWithMap({ objects: [] }),
      week1SaveWithMap({ width: 0 }),
      week1SaveWithMap({ width: V1_MAP.width + 0.5 }),
      week1SaveWithMap({ height: String(V1_MAP.height) }),
    ];
    for (const raw of corrupted) {
      expect(() => migrateSave(raw), JSON.stringify(raw).slice(0, 80)).toThrow('invalidSave');
      expect(() => deserializeSave(raw, cfg), JSON.stringify(raw).slice(0, 80)).toThrow('invalidSave');
    }
  });
});
