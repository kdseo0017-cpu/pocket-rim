import { expect } from 'vitest';
import { SIM_CONFIG } from '../../data/worldConfig';
import { evaluateHealth } from '../health';
import type { ItemKindId } from '../items/types';
import { blueprintKey, computeRooms, toIndex, toTilePos } from '../map';
import type { DirtyFlags, MapState, StructureKind, TileIndex, TilePos } from '../map';
import { computePowerGrid } from '../power';
import { buildNav, createWorld, stepWorld } from './index';
import type { ColonistId, SimCommand, SimEvent, SimEventDraft, WorkPriorities, WorldState } from './types';

// ---------------------------------------------------------------------------
// Test helpers (state construction / driving only — no implementation logic)
// ---------------------------------------------------------------------------

export const cfg = SIM_CONFIG;
export const SEED = 20261130;
export const W0 = createWorld(SEED, cfg);
export const WIDTH = W0.map.width;
export const HATCH = toTilePos(WIDTH, W0.map.hatchIndex);
export const TABLES = [
  'positionById',
  'healthById',
  'lifeById',
  'skillsById',
  'workPrioritiesById',
  'movementById',
  'jobById',
  'carryById',
] as const;

export function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('unexpected empty value');
  return value;
}

/** Tile relative to the shelter hatch (inside the object-free start clearing when |dx|,|dy| <= 6). */
export const at = (dx: number, dy: number): TilePos => ({ x: HATCH.x + dx, y: HATCH.y + dy });
export const idxOf = (p: TilePos): TileIndex => toIndex(WIDTH, p.x, p.y);
export const centerOf = (p: TilePos): { x: number; y: number } => ({ x: p.x + 0.5, y: p.y + 0.5 });
export const bpKey = (kind: StructureKind, p: TilePos): string =>
  `blueprint:${blueprintKey(cfg.build.structures[kind].layer, idxOf(p))}`;

export function step(world: WorldState, commands: readonly SimCommand[] = []): { world: WorldState; events: readonly SimEvent[] } {
  return stepWorld(world, commands, cfg);
}

export function run(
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


export function runUntil(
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
export function expectReservationInvariant(w: WorldState): void {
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


export function withPriorities(w: WorldState, patch: Partial<WorkPriorities>, ids: readonly ColonistId[] = w.colonistIds): WorldState {
  const workPrioritiesById = { ...w.workPrioritiesById };
  for (const id of ids) workPrioritiesById[id] = { ...must(w.workPrioritiesById[id]), ...patch };
  return { ...w, workPrioritiesById };
}


export function withItem(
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


export const CLEAN: DirtyFlags = { nav: false, room: false, power: false };
export const ALL_DIRTY: DirtyFlags = { nav: true, room: true, power: true };

/** Writes completed structures directly (test setup). dirty=false also rebuilds rooms + nav + the power grid. */
export function withBuilt(w: WorldState, kind: StructureKind, tiles: readonly TilePos[], dirty: boolean): WorldState {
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
export const noIds = (events: readonly SimEvent[]): SimEventDraft[] =>
  events.map((e) => {
    const { id: _id, ...rest } = e;
    return rest as SimEventDraft;
  });


export const eventsOf = <K extends SimEvent['kind']>(events: readonly SimEvent[], kind: K): Extract<SimEvent, { kind: K }>[] =>
  events.filter((e): e is Extract<SimEvent, { kind: K }> => e.kind === kind);

export const tileOfColonist = (w: WorldState, id: ColonistId): TileIndex => {
  const p = must(w.positionById[id]);
  return toIndex(WIDTH, Math.floor(p.x), Math.floor(p.y));
};


export const manhattan = (a: TileIndex, b: TileIndex): number => {
  const pa = toTilePos(WIDTH, a);
  const pb = toTilePos(WIDTH, b);
  return Math.abs(pa.x - pb.x) + Math.abs(pa.y - pb.y);
};


/** Nearest tree to the hatch (Manhattan, then row-major). */
export function nearestTree(map: MapState): TilePos {
  let best = -1;
  map.objects.forEach((o, i) => {
    if (o === 'tree' && (best < 0 || manhattan(i, map.hatchIndex) < manhattan(best, map.hatchIndex))) best = i;
  });
  return toTilePos(WIDTH, best);
}


export const WALL_STONE = cfg.build.structures.wall.cost.stone ?? 0;
