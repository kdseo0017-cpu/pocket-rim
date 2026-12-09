import { expect } from 'vitest';
import { SIM_CONFIG } from '../../data/worldConfig';
import { evaluateHealth } from '../health';
import type { ItemKindId } from '../items/types';
import {
  blueprintKey,
  completeBlueprint,
  completeHarvest,
  computeRooms,
  createZone,
  designate,
  getAccessTiles,
  getBuildingFootprint,
  placeBuildingBlueprint,
  toIndex,
  toTilePos,
} from '../map';
import type {
  BuildingId,
  BuildingInstance,
  BuildingKindId,
  DirtyFlags,
  MapState,
  StructureKind,
  TileIndex,
  TilePos,
  ZoneId,
  ZoneSettings,
} from '../map';
import type { SchedulePresetId, SkillTalent, SkillId } from '../ai/types';
import type { MoodState } from '../mood/types';
import type { NeedsState } from '../needs/types';
import { computePowerGrid, writePowerSlots } from '../power';
import type { PowerSlots } from '../power/types';
import type { ResearchState } from '../research/types';
import { buildNav, createWorld, stepWorld } from './index';
import type {
  ColonistId,
  Job,
  SimCommand,
  SimEvent,
  SimEventDraft,
  TargetKey,
  WorkPriorities,
  WorldState,
} from './types';
import { SKILL_IDS, WORK_TYPE_IDS } from './types';

// ---------------------------------------------------------------------------
// Test helpers (state construction / driving only — no implementation logic)
// ---------------------------------------------------------------------------

export const cfg = SIM_CONFIG;
export const SEED = 20261130;
export const W0 = createWorld(SEED, cfg);
export const WIDTH = W0.map.width;
export const HATCH = toTilePos(WIDTH, W0.map.hatchIndex);
/** WLD-21 tables that hold an entry for every colonist (W2-2 needsById, W2-3 AI tables included). */
export const TABLES = [
  'positionById',
  'healthById',
  'lifeById',
  'skillsById',
  'workPrioritiesById',
  'movementById',
  'jobById',
  'carryById',
  'needsById',
  'skillTalentsById',
  'skillXpById',
  'profileById',
  'workedSkillsById',
  'moodById',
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


/**
 * Reservation keys a job holds: `reservedKey` plus, for a haul job, its WLD-104 `slotKey` (W2-2: a haul toward a
 * stockpile slot holds `item:<id>` until pick-up and `slot:<tile>` until drop-off), and for a WLD-137 rescue
 * (PR-W3-2A) its target bed `bed:<id>` next to `patient:<id>`.
 */
export function jobKeys(job: Job | null | undefined): TargetKey[] {
  if (job === null || job === undefined) return [];
  const keys: TargetKey[] = [];
  if (job.reservedKey !== null) keys.push(job.reservedKey);
  if (job.kind === 'haul' && job.slotKey !== null) keys.push(job.slotKey);
  if (job.kind === 'rescue') keys.push('bed:' + job.bedId);
  return keys;
}

/** WLD-51 end-of-tick invariant (W2-2: a holder may hold every key of jobKeys(job), WLD-104). */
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
    expect(jobKeys(w.jobById[id])).toContain(key);
  }
  for (const [id, n] of holders) expect(n).toBe(jobKeys(w.jobById[id]).length);
  for (const id of w.colonistIds) {
    for (const key of jobKeys(w.jobById[id])) expect(w.reservations[key]).toBe(id);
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


// ---------------------------------------------------------------------------
// W2-2 setup helpers (needs / food / stockpile). State writers only — no implementation logic.
// ---------------------------------------------------------------------------

/** Completed buildings written directly (test setup): caches rebuilt, flags clean. Returns the new building ids. */
export function withBuildings(
  w: WorldState,
  specs: readonly { readonly kind: BuildingKindId; readonly pos: TilePos; readonly rotation?: number }[],
): { world: WorldState; ids: BuildingId[] } {
  let map = w.map;
  const ids: BuildingId[] = [];
  for (const spec of specs) {
    const r = placeBuildingBlueprint(map, spec.kind, spec.pos, spec.rotation ?? 0, cfg.map, cfg.build);
    const id = map.nextBuildingSeq;
    map = completeBlueprint(r.map, must(r.placed), cfg.build);
    ids.push(id);
  }
  map = { ...map, ...computeRooms(map, cfg.map, cfg.build), dirtyFlags: CLEAN };
  return { world: { ...w, map, nav: buildNav(map, cfg), powerGrid: computePowerGrid(map, cfg.build, cfg.power) }, ids };
}

/** A zone created directly through MAP-61 createZone (every tile must be accepted). */
export function withZone(w: WorldState, settings: ZoneSettings, tiles: readonly TilePos[]): { world: WorldState; zoneId: ZoneId } {
  const r = createZone(w.map, settings, tiles, cfg.map, cfg.build);
  expect(r.rejected).toEqual([]);
  return { world: { ...w, map: r.map }, zoneId: must(r.zoneId) };
}

/** A stockpile zone (default: normal priority, every category, nothing denied). */
export function withStockpile(
  w: WorldState,
  tiles: readonly TilePos[],
  patch: Partial<Omit<Extract<ZoneSettings, { kind: 'stockpile' }>, 'kind'>> = {},
): { world: WorldState; zoneId: ZoneId } {
  return withZone(
    w,
    {
      kind: 'stockpile',
      priority: 'normal',
      // = the 'all' preset (PR-W3-2A adds the equipment category).
      allowedCategories: ['material', 'rawFood', 'cookedMeal', 'preservedFood', 'equipment'],
      deniedItems: [],
      ...patch,
    },
    tiles,
  );
}

export function withNeeds(w: WorldState, patch: Partial<NeedsState>, ids: readonly ColonistId[] = w.colonistIds): WorldState {
  const needsById = { ...w.needsById };
  for (const id of ids) needsById[id] = { ...must(w.needsById[id]), ...patch };
  return { ...w, needsById };
}

/** Replaces shelter storage counts (missing kinds unchanged; 0 deletes a non-material kind's freshness). */
export function withStorage(w: WorldState, patch: Readonly<Partial<Record<ItemKindId, number>>>): WorldState {
  const storage: Record<string, number> = { ...w.storage };
  const storageFreshness: Partial<Record<ItemKindId, number>> = { ...w.storageFreshness };
  for (const [kind, n] of Object.entries(patch) as [ItemKindId, number][]) {
    storage[kind] = n;
    if (n === 0) delete storageFreshness[kind];
    else if (cfg.item.items[kind].spoilageGroup !== 'none' && storageFreshness[kind] === undefined) {
      storageFreshness[kind] = 1;
    }
  }
  return { ...w, storage: storage as WorldState['storage'], storageFreshness };
}

/** Every work type disabled for `ids` (they still eat and sleep: needs jobs ignore work priorities, WLD-106/107). */
export function withoutWork(w: WorldState, ids: readonly ColonistId[]): WorldState {
  const none = Object.fromEntries(WORK_TYPE_IDS.map((t) => [t, 0])) as WorkPriorities;
  return withPriorities(w, none, ids);
}

/**
 * PR-W3-2A (world.md §10 scenario regression): a calm storyteller — the first raid counts as launched and nothing
 * is pending, so no raid is ever scheduled (STY-10 draws the first raid only while raidsLaunched === 0; later ones
 * follow a raid end). For long non-combat tests stepped with the shared `cfg` (raids enabled).
 */
export function withoutRaids(w: WorldState): WorldState {
  return { ...w, storyteller: { ...w.storyteller, raidsLaunched: 1, nextRaidTick: null, plannedRaid: null } };
}


// ---------------------------------------------------------------------------
// W2-3 setup helpers (schedules / skills). State writers only — no implementation logic.
// ---------------------------------------------------------------------------

/** World tick moved to `hour`:00 (day 1 when hour >= startHour, else day 2), so getGameTime(tick).hour === hour. */
export function atHour(w: WorldState, hour: number): WorldState {
  const { startHour, hoursPerGameDay, ticksPerGameHour } = cfg.world;
  return { ...w, tick: ((hour - startHour + hoursPerGameDay) % hoursPerGameDay) * ticksPerGameHour };
}

/** schedulePresetById entries written directly (test setup; the command path is tested separately). */
export function withSchedule(w: WorldState, preset: SchedulePresetId, ids: readonly ColonistId[] = w.colonistIds): WorldState {
  const schedulePresetById = { ...w.schedulePresetById };
  for (const id of ids) schedulePresetById[id] = preset;
  return { ...w, schedulePresetById };
}

/**
 * One skill's level / XP / talent written directly for one colonist (the other skills and tables kept; a missing
 * talent or XP table entry starts from all 'none' / 0).
 */
export function withSkill(
  w: WorldState,
  id: ColonistId,
  skill: SkillId,
  patch: { readonly level?: number; readonly xp?: number; readonly talent?: SkillTalent },
): WorldState {
  const skills = { ...must(w.skillsById[id]) };
  if (patch.level !== undefined) skills[skill] = patch.level;
  const talents: Record<SkillId, SkillTalent> = {
    ...(Object.fromEntries(SKILL_IDS.map((s) => [s, 'none'])) as Record<SkillId, SkillTalent>),
    ...w.skillTalentsById[id],
  };
  if (patch.talent !== undefined) talents[skill] = patch.talent;
  const xp: Record<SkillId, number> = {
    ...(Object.fromEntries(SKILL_IDS.map((s) => [s, 0])) as Record<SkillId, number>),
    ...w.skillXpById[id],
  };
  if (patch.xp !== undefined) xp[skill] = patch.xp;
  return {
    ...w,
    skillsById: { ...w.skillsById, [id]: skills },
    skillTalentsById: { ...w.skillTalentsById, [id]: talents },
    skillXpById: { ...w.skillXpById, [id]: xp },
  };
}

// ---------------------------------------------------------------------------
// W2-4 setup helpers (research / mood / buildings). State writers and test oracles only — no implementation logic.
// ---------------------------------------------------------------------------

/** world.research patched directly (test setup; the command path is tested separately). */
export function withResearch(w: WorldState, patch: Partial<ResearchState>): WorldState {
  return { ...w, research: { ...w.research, ...patch } };
}

/** One building's instance fields patched directly (e.g. `enabled`). */
export function withBuildingPatch(w: WorldState, id: BuildingId, patch: Partial<BuildingInstance>): WorldState {
  const building = must(w.map.buildingsById[id]);
  return { ...w, map: { ...w.map, buildingsById: { ...w.map.buildingsById, [id]: { ...building, ...patch } } } };
}

/** PWR-05 slots written directly (default: powered — what the hourly balance would write for a supplied consumer). */
export function withSlots(w: WorldState, id: BuildingId, patch: Partial<PowerSlots> = { powered: true }): WorldState {
  const building = must(w.map.buildingsById[id]);
  return { ...w, map: { ...w.map, buildingsById: { ...w.map.buildingsById, [id]: writePowerSlots(building, patch) } } };
}

/** One colonist's MoodState patched directly (missing entry: an error — spawn writes it, WLD-116). */
export function withMood(w: WorldState, id: ColonistId, patch: Partial<MoodState>): WorldState {
  return { ...w, moodById: { ...w.moodById, [id]: { ...must(w.moodById[id]), ...patch } } };
}

/** MAP-54 access tiles of a completed building (ascending). */
export function accessTilesOf(w: WorldState, id: BuildingId): readonly TileIndex[] {
  const b = must(w.map.buildingsById[id]);
  const footprint = must(getBuildingFootprint(w.map, b.kind, toTilePos(WIDTH, b.anchorTile), b.rotation, cfg.build));
  return getAccessTiles(w.map, footprint, cfg.map, cfg.build);
}

/** Tiles of an axis-aligned rectangle (inclusive), relative to the hatch, row-major. */
export function rect(dx0: number, dy0: number, dx1: number, dy1: number): TilePos[] {
  const out: TilePos[] = [];
  for (let dy = dy0; dy <= dy1; dy++) for (let dx = dx0; dx <= dx1; dx++) out.push(at(dx, dy));
  return out;
}

/** The wall ring of a rectangle (its border tiles), relative to the hatch. */
export function ringOf(dx0: number, dy0: number, dx1: number, dy1: number): TilePos[] {
  return rect(dx0, dy0, dx1, dy1).filter((p) => p.x === HATCH.x + dx0 || p.x === HATCH.x + dx1 || p.y === HATCH.y + dy0 || p.y === HATCH.y + dy1);
}

/** A completed building removed as a finished demolition would (MAP-26 designate + completeHarvest; refund dropped). */
export function withDemolished(w: WorldState, id: BuildingId): WorldState {
  const b = must(w.map.buildingsById[id]);
  const d = designate(w.map, 'demolish', [toTilePos(WIDTH, b.anchorTile)], cfg.map);
  let map = completeHarvest(d.map, b.anchorTile, cfg.map, cfg.build).map;
  map = { ...map, ...computeRooms(map, cfg.map, cfg.build), dirtyFlags: CLEAN };
  return { ...w, map, nav: buildNav(map, cfg), powerGrid: computePowerGrid(map, cfg.build, cfg.power) };
}
