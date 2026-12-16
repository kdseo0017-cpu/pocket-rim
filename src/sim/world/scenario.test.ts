/**
 * Week-1 integration scenario (GDD §6-5 "1주차 통과 기준: 방 1개 건설 + 저장/불러오기").
 * Seeded map -> 3 colonists mine rock / chop a tree, haul to the shelter storage, deliver materials and
 * build one 6x6 room (19 walls + 1 door around a 4x4 interior with floor + roof) on their own ->
 * save / load mid-way reproduces the exact same ticks.
 */
import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../../data/worldConfig';
import { evaluateHealth } from '../health';
import { toIndex, toTilePos } from '../map';
import type { TilePos } from '../map';
import { createWorld, deserializeSave, serializeWorld, stepWorld } from './index';
import type { ColonistId, SimCommand, SimEvent, WorldState } from './types';

/**
 * PR-W3-2A (world.md §10 scenario regression, WLD-139 / BNC-04 2-layer split): the week-1 scenario runs with
 * raids off — the first raid (day 2~3, STY-10) would otherwise interrupt the build. Raids are covered by
 * combatWorld.test.ts and the layer-2 bench.
 */
const cfg = { ...SIM_CONFIG, storyteller: { ...SIM_CONFIG.storyteller, raids: { enabled: false } } };
const MAX_TICKS = 40_000;

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('unexpected empty value');
  return value;
}

interface RoomPlan {
  /** The shell (walls · door · floor) and the gathering — placed on tick 0. */
  readonly commands: readonly SimCommand[];
  /** PR-R MAP-73: the roof needs a completed support within rangeTiles, so it is placed once the shell stands. */
  readonly roofCommands: readonly SimCommand[];
  readonly walls: readonly TilePos[];
  readonly door: TilePos;
  readonly interior: readonly TilePos[];
  readonly rocks: readonly TilePos[];
  readonly trees: readonly TilePos[];
}

/** 6x6 outer footprint east of the hatch (inside the object-free start clearing, MAP-05). */
function planRoom(world: WorldState): RoomPlan {
  const { width } = world.map;
  const hatch = toTilePos(width, world.map.hatchIndex);
  const x0 = hatch.x + 1;
  const y0 = hatch.y - 2;
  const door = { x: x0, y: hatch.y };
  const walls: TilePos[] = [];
  const interior: TilePos[] = [];
  for (let y = y0; y < y0 + 6; y++) {
    for (let x = x0; x < x0 + 6; x++) {
      const edge = x === x0 || y === y0 || x === x0 + 5 || y === y0 + 5;
      if (edge && !(x === door.x && y === door.y)) walls.push({ x, y });
      if (!edge) interior.push({ x, y });
    }
  }
  const s = cfg.build.structures;
  const stoneNeed =
    walls.length * (s.wall.cost.stone ?? 0) + interior.length * ((s.floor.cost.stone ?? 0) + (s.roof.cost.stone ?? 0));
  const woodNeed = s.door.cost.wood ?? 0;
  const stoneYield = must(cfg.map.objects.rockHill.harvest?.yield.stone);
  const woodYield = must(cfg.map.objects.tree.harvest?.yield.wood);
  const rockCount = Math.max(1, Math.ceil((stoneNeed - world.storage.stone) / stoneYield));
  const treeCount = Math.max(1, Math.ceil((woodNeed - world.storage.wood) / woodYield));

  const dist = (i: number): number => {
    const p = toTilePos(width, i);
    return Math.abs(p.x - hatch.x) + Math.abs(p.y - hatch.y);
  };
  const byDistance = (a: number, b: number): number => dist(a) - dist(b) || a - b;
  const hasPassableNeighbour = (i: number): boolean => {
    const p = toTilePos(width, i);
    return [
      [0, -1],
      [-1, 0],
      [1, 0],
      [0, 1],
    ].some(([dx, dy]) => {
      const x = p.x + (dx ?? 0);
      const y = p.y + (dy ?? 0);
      return x >= 0 && y >= 0 && x < width && y < world.map.height && world.nav.passable[toIndex(width, x, y)] === 1;
    });
  };
  const rocks = world.map.objects
    .flatMap((o, i) => (o === 'rockHill' && hasPassableNeighbour(i) ? [i] : []))
    .sort(byDistance)
    .slice(0, rockCount)
    .map((i) => toTilePos(width, i));
  const trees = world.map.objects
    .flatMap((o, i) => (o === 'tree' ? [i] : []))
    .sort(byDistance)
    .slice(0, treeCount)
    .map((i) => toTilePos(width, i));

  const commands: SimCommand[] = [
    { type: 'placeBlueprints', structure: 'wall', tiles: walls },
    { type: 'placeBlueprints', structure: 'door', tiles: [door] },
    { type: 'placeBlueprints', structure: 'floor', tiles: interior },
    { type: 'designateHarvest', designation: 'mine', tiles: rocks },
    { type: 'designateHarvest', designation: 'chop', tiles: trees },
  ];
  const roofCommands: SimCommand[] = [{ type: 'placeBlueprints', structure: 'roof', tiles: interior }];
  return { commands, roofCommands, walls, door, interior, rocks, trees };
}

/** WLD-51 end-of-tick invariants + non-negative stocks. */
function checkInvariants(w: WorldState): void {
  for (const [key, id] of Object.entries(w.reservations)) {
    const status = evaluateHealth(
      must(w.healthById[id]),
      [],
      { faction: 'colonist', activity: 'other', hoursSinceCombatEnded: null, downed: w.lifeById[id] === 'incapacitated' },
      cfg.health,
    );
    if (!status.alive || status.incapacitated || w.jobById[id]?.reservedKey !== key) {
      throw new Error(`reservation invariant broken at tick ${w.tick}: ${key} -> ${id}`);
    }
  }
  for (const id of w.colonistIds) {
    const key = w.jobById[id]?.reservedKey;
    if (key !== null && key !== undefined && w.reservations[key] !== id) {
      throw new Error(`job ${id} holds ${key} without reservation at tick ${w.tick}`);
    }
  }
  for (const v of Object.values(w.storage)) if (v < 0) throw new Error(`negative storage at tick ${w.tick}`);
  for (const item of Object.values(w.items)) if (item.amount <= 0) throw new Error(`empty item at tick ${w.tick}`);
}

function runScenario(
  start: WorldState,
  first: readonly SimCommand[],
  stop: (w: WorldState) => boolean,
  maxTicks: number,
): { world: WorldState; events: SimEvent[]; ticks: number } {
  let world = start;
  const events: SimEvent[] = [];
  for (let i = 0; i < maxTicks; i++) {
    const r = stepWorld(world, i === 0 ? first : [], cfg);
    world = r.world;
    events.push(...r.events);
    checkInvariants(world);
    if (stop(world)) return { world, events, ticks: i + 1 };
  }
  return { world, events, ticks: maxTicks };
}

const allDone = (w: WorldState): boolean =>
  Object.keys(w.map.blueprints).length === 0 && Object.keys(w.map.designations).length === 0;

describe('week-1 integration scenario', () => {
  for (const seed of [20261130, 7]) {
    it(`seed ${seed}: 3 colonists gather, haul and build one indoor room on their own`, () => {
      const world0 = createWorld(seed, cfg);
      const plan = planRoom(world0);
      // PR-R MAP-73 (2단계 fixture fix): regression — on tick 0 no wall stands yet, so every roof tile is rejected.
      const early = stepWorld(world0, [...plan.commands, ...plan.roofCommands], cfg).events.filter((e) => e.kind === 'blueprintRejected');
      expect(early.map((e) => e.payload)).toEqual(plan.interior.map((p) => ({ structure: 'roof', x: p.x, y: p.y, reason: 'roofUnsupported' })));
      // The shell first (walls · door · floor and the gathering), then the roof once the walls hold it.
      const shell = runScenario(world0, plan.commands, allDone, MAX_TICKS);
      const roofed = runScenario(shell.world, plan.roofCommands, allDone, MAX_TICKS);
      const result = { world: roofed.world, events: [...shell.events, ...roofed.events], ticks: shell.ticks + roofed.ticks };
      expect(result.ticks).toBeLessThan(MAX_TICKS);

      const { map } = result.world;
      const at = (p: TilePos): number => toIndex(map.width, p.x, p.y);
      for (const p of plan.walls) expect(map.structures.building[at(p)]).toBe('wall');
      expect(map.structures.building[at(plan.door)]).toBe('door');
      for (const p of plan.interior) {
        expect(map.structures.floor[at(p)]).toBe('floor');
        expect(map.structures.roof[at(p)]).toBe('roof');
      }
      for (const p of [...plan.rocks, ...plan.trees]) expect(map.objects[at(p)]).toBeNull();

      const of = (kind: SimEvent['kind']): SimEvent[] => result.events.filter((e) => e.kind === kind);
      expect(of('structureCompleted')).toHaveLength(plan.walls.length + 1 + plan.interior.length * 2);
      expect(of('harvestCompleted')).toHaveLength(plan.rocks.length + plan.trees.length);
      // W2-2 (WLD-100, director 2026-12-03): loose ground stacks are supplies too, so gathered stone / wood may go
      // straight into the blueprints without a hatch deposit. Whatever is stored is still the gathered material.
      const stored = of('itemsStored').map((e) => (e.payload as { itemKind: string }).itemKind);
      for (const kind of stored) expect(['stone', 'wood']).toContain(kind);
      expect(result.events.filter((e) => e.kind === 'commandRejected' || e.kind === 'blueprintRejected')).toEqual([]);

      const workers = new Set<ColonistId>(
        result.events.flatMap((e) =>
          e.kind === 'structureCompleted' || e.kind === 'harvestCompleted' || e.kind === 'itemsStored'
            ? [e.payload.colonistId]
            : [],
        ),
      );
      expect([...workers].sort()).toEqual(['c1', 'c2', 'c3']);

      // Rooms are recomputed at the end of the completing tick (WLD-70 stage 6) and stay valid.
      expect(result.world.map.dirtyFlags).toEqual({ nav: false, room: false, power: false, hvac: false, safeZone: false });
      const settled = stepWorld(result.world, [], cfg).world;
      expect(settled.map.dirtyFlags).toEqual({ nav: false, room: false, power: false, hvac: false, safeZone: false });
      const roomId = settled.map.roomIdByTile[at(must(plan.interior[0]))];
      expect(roomId).toBeGreaterThanOrEqual(0);
      for (const p of plan.interior) expect(settled.map.roomIdByTile[at(p)]).toBe(roomId);
      expect(settled.map.rooms[must(roomId)]).toEqual({ id: roomId, tileCount: 16, roofedCount: 16, indoor: true });
    });
  }

  it('WLD-83 save -> JSON -> load mid-scenario reproduces the following ticks exactly', () => {
    const world0 = createWorld(20261130, cfg);
    const plan = planRoom(world0);
    const mid = runScenario(world0, plan.commands, () => false, 1500).world;
    expect(Object.keys(mid.reservations).length).toBeGreaterThan(0);
    const restored = deserializeSave(JSON.parse(JSON.stringify(serializeWorld(mid))), cfg);
    expect(restored).toEqual(mid);
    const a = runScenario(mid, [], () => false, 1500);
    const b = runScenario(restored, [], () => false, 1500);
    expect(b.world).toEqual(a.world);
    expect(b.events).toEqual(a.events);
    expect(a.world.tick).toBe(3000);
  });

  it('WLD-83 saving on the tick a structure completes still reproduces the next ticks (incl. a move command)', () => {
    const world0 = createWorld(20261130, cfg);
    const plan = planRoom(world0);
    // Step until the tick that completes the first structure; save exactly the world it returned.
    let completedOn: WorldState | null = null;
    let w = world0;
    for (let i = 0; i < MAX_TICKS && completedOn === null; i++) {
      const r = stepWorld(w, i === 0 ? plan.commands : [], cfg);
      w = r.world;
      if (r.events.some((e) => e.kind === 'structureCompleted')) completedOn = w;
    }
    const mid = must(completedOn);
    const restored = deserializeSave(JSON.parse(JSON.stringify(serializeWorld(mid))), cfg);
    expect(restored).toEqual(mid);
    const hatch = toTilePos(mid.map.width, mid.map.hatchIndex);
    const move: SimCommand[] = [{ type: 'moveColonist', colonistId: 'c1', x: hatch.x, y: hatch.y }];
    const a = runScenario(mid, move, () => false, 600);
    const b = runScenario(restored, move, () => false, 600);
    expect(b.world).toEqual(a.world);
    expect(b.events).toEqual(a.events);
  });

  it('ARCH-04/05 same seed + same commands -> identical worlds and events', () => {
    const plan = planRoom(createWorld(7, cfg));
    const a = runScenario(createWorld(7, cfg), plan.commands, () => false, 1200);
    const b = runScenario(createWorld(7, cfg), plan.commands, () => false, 1200);
    expect(b.world).toEqual(a.world);
    expect(b.events).toEqual(a.events);
  });
});
