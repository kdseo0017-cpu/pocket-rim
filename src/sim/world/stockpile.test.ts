import { describe, expect, it } from 'vitest';
import { WORLD_CONFIG } from '../../data/worldConfig';
import { ITEM_KIND_IDS } from '../items/types';
import type { ItemKindId } from '../items/types';
import { toTilePos } from '../map';
import type { TilePos } from '../map';
import * as worldModule from './index';
import type { ColonistId, GroundItem, Job, NeedsFoodWorldApi, SimCommand, SimEvent, WorldState } from './types';
import {
  W0,
  WALL_STONE,
  at,
  cfg,
  eventsOf,
  expectReservationInvariant,
  idxOf,
  must,
  runUntil,
  step,
  withItem,
  withPriorities,
  withStockpile,
  withStorage,
  withoutWork,
} from './testHelpers';

// W2-2 phase-1 contract: the NeedsFoodWorldApi queries join the world module in phase 2 (the cast keeps typecheck green).
const api = worldModule as unknown as NeedsFoodWorldApi & typeof worldModule;
/** Every stockpile category (setZoneSettings fixtures). */
const ALL_CATEGORIES = ['material', 'rawFood', 'cookedMeal', 'preservedFood'] as const;
const rules = cfg.world.storage;
const rank = rules.priorityRank;
const maxStack = (k: ItemKindId): number => cfg.item.items[k].maxStack;

/** Item ids lying on `tiles` (any kind). */
const itemsOn = (w: WorldState, tiles: readonly TilePos[]): GroundItem[] => {
  const set = new Set(tiles.map(idxOf));
  return Object.values(w.items).filter((it) => set.has(it.tile));
};
/** Units of `kind` anywhere: storage + ground + carried. */
const totalOf = (w: WorldState, kind: ItemKindId): number =>
  (w.storage[kind] ?? 0) +
  Object.values(w.items).reduce((s, it) => s + (it.itemKind === kind ? it.amount : 0), 0) +
  Object.values(w.carryById).reduce((s, c) => s + (c !== null && c.itemKind === kind ? c.amount : 0), 0);
const onTiles = (w: WorldState, kind: ItemKindId, tiles: readonly TilePos[]): number =>
  itemsOn(w, tiles).reduce((s, it) => s + (it.itemKind === kind ? it.amount : 0), 0);
const slotKeys = (w: WorldState): string[] => Object.keys(w.reservations).filter((k) => k.startsWith('slot:'));

/** Shelter storage without materials. */
// PR-W3-2A: the shelter emergency kit adds textile (a material) and emergency personal smoke (WLD-90, OQ-325).
const NO_MATERIALS = { wood: 0, stone: 0, steel: 0, parts: 0, textile: 0, emergencySmoke: 0 } as const;
/** An empty shelter (nothing a stockpile would unload out of the hatch, WLD-105). */
const EMPTY = withStorage(W0, { ...NO_MATERIALS, preservedMeal: 0 });

/** A row of `n` tiles starting at (dx, dy) relative to the hatch. */
const row = (dx: number, dy: number, n: number): TilePos[] => Array.from({ length: n }, (_, i) => at(dx + i, dy));

/** Every haul assignment while running: (tick simulated, colonist, item, destination kind). */
function haulAssignments(
  start: WorldState,
  ticks: number,
): { world: WorldState; events: SimEvent[]; assigned: { tick: number; colonistId: ColonistId; job: Extract<Job, { kind: 'haul' }> }[] } {
  let w = start;
  const events: SimEvent[] = [];
  const assigned: { tick: number; colonistId: ColonistId; job: Extract<Job, { kind: 'haul' }> }[] = [];
  for (let i = 0; i < ticks; i++) {
    const before = w;
    const r = step(w);
    events.push(...r.events);
    w = r.world;
    expectReservationInvariant(w);
    for (const id of w.colonistIds) {
      const job = w.jobById[id];
      const prev = before.jobById[id];
      if (job?.kind === 'haul' && !(prev?.kind === 'haul' && prev.itemId === job.itemId)) {
        assigned.push({ tick: before.tick, colonistId: id, job });
      }
    }
  }
  return { world: w, events, assigned };
}

describe('WLD-102 storage rules config (OQ-126, director 2026-12-02)', () => {
  it('[F] ranks low 1 / normal 2 / high 3, hatch fixed low with 8 virtual slots, cooldowns 15 / 60 ticks', () => {
    expect(WORLD_CONFIG.storage).toEqual({
      priorityRank: { low: 1, normal: 2, high: 3 },
      hatchPriority: 'low',
      hatchVirtualSlots: 8,
      stockpileHaulGlobalCooldownTicks: 15,
      stockpileHaulSameKindCooldownTicks: 60,
    });
  });

  it('module exports the W2-2 world queries', () => {
    for (const fn of [
      'getColonistFoodPolicy',
      'getColonistActivity',
      'getSupplyClaims',
      'getStoredPriority',
      'getHatchSlotsUsed',
      'getTileFoodClimate',
    ] as const) {
      expect(typeof api[fn]).toBe('function');
    }
  });
});

describe('WLD-102 effective priority / hatch virtual slots', () => {
  const TILES = row(3, 3, 3);

  it('getStoredPriority: accepted by the zone -> its rank; filtered-out / denied / loose / unknown -> 0', () => {
    const base = EMPTY;
    const cases: { patch: Parameters<typeof withStockpile>[2]; kind: ItemKindId; expected: number }[] = [
      { patch: { priority: 'low' }, kind: 'wood', expected: rank.low },
      { patch: { priority: 'normal' }, kind: 'wood', expected: rank.normal },
      { patch: { priority: 'high' }, kind: 'rice', expected: rank.high },
      { patch: { allowedCategories: ['rawFood'] }, kind: 'wood', expected: 0 },
      { patch: { deniedItems: ['wood'] }, kind: 'wood', expected: 0 },
    ];
    for (const c of cases) {
      const zoned = withStockpile(base, TILES, c.patch).world;
      const w = withItem(zoned, c.kind, 5, idxOf(TILES[0] as TilePos), cfg.item.items[c.kind].spoilageGroup === 'none' ? null : 1);
      const id = `i${zoned.nextItemSeq}`;
      expect(api.getStoredPriority(w, id, cfg)).toBe(c.expected);
    }
    const loose = withItem(base, 'wood', 5, idxOf(at(-3, -3)));
    expect(api.getStoredPriority(loose, `i${base.nextItemSeq}`, cfg)).toBe(0);
    expect(api.getStoredPriority(loose, 'i999', cfg)).toBe(0);
  });

  it('getHatchSlotsUsed: Σ ceil(count / maxStack) over kinds with count > 0', () => {
    // start: wood 20, stone 20, steel 20, parts 4, textile 20, preservedMeal 15, emergencySmoke 3 -> 7 slots
    // (PR-W3-2A WLD-90 shelter emergency kit: + textile, + emergencySmoke)
    expect(api.getHatchSlotsUsed(W0, cfg)).toBe(7);
    expect(api.getHatchSlotsUsed(withStorage(W0, { wood: maxStack('wood') + 1 }), cfg)).toBe(8);
    expect(api.getHatchSlotsUsed(withStorage(W0, { ...NO_MATERIALS, preservedMeal: 0 }), cfg)).toBe(0);
    expect(api.getHatchSlotsUsed(withStorage(W0, { preservedMeal: maxStack('preservedMeal') * 2 }), cfg)).toBe(8);
  });
});

describe('WLD-100 derived supply claims', () => {
  it('none at start', () => {
    expect(api.getSupplyClaims(W0, cfg)).toEqual({ storage: {}, items: {} });
  });

  it('repair cost (any stage), deliver toStorage by source, eat travel 1 unit, cook ingredients not yet fetched', () => {
    const w0 = withItem(withItem(W0, 'stone', 10, idxOf(at(4, 4))), 'rice', 10, idxOf(at(5, 4)), 1);
    const stoneId = `i${W0.nextItemSeq}`;
    const riceId = `i${W0.nextItemSeq + 1}`;
    const jobs: Record<ColonistId, Job | null> = {
      c1: { kind: 'repair', reservedKey: 'repair:9', buildingId: 9, stage: 'work', workDone: 10 },
      c2: {
        kind: 'deliver',
        reservedKey: 'blueprint:building:1',
        blueprintKey: 'building:1',
        target: 1,
        resource: 'stone',
        amount: 4,
        source: { kind: 'item', itemId: stoneId },
        stage: 'toStorage',
      },
      c3: {
        kind: 'cook',
        reservedKey: 'stove:5',
        buildingId: 5,
        billId: 1,
        recipe: 'fineMeal',
        ingredients: [
          { source: { kind: 'item', itemId: riceId }, itemKind: 'rice', amount: 1, freshness: 1 },
          { source: { kind: 'storage' }, itemKind: 'sweetPotato', amount: 1, freshness: null },
        ],
        fetched: 1,
        stage: 'fetch',
        workDone: 0,
      },
    };
    const w: WorldState = { ...w0, jobById: { ...w0.jobById, ...jobs } };
    const claims = api.getSupplyClaims(w, cfg);
    expect(claims.storage).toEqual({ ...cfg.power.repair.cost, sweetPotato: 1 });
    expect(claims.items).toEqual({ [stoneId]: 4 });

    const eating: WorldState = {
      ...w,
      jobById: {
        ...w.jobById,
        c2: {
          kind: 'eat',
          reservedKey: null,
          source: { kind: 'storage' },
          itemKind: 'preservedMeal',
          stage: 'travel',
          progress: 0,
          unitsEaten: 0,
          resumeSleep: false,
          resumeSleepEmergency: false,
          table: null,
          plannedUnits: 1,
        },
      },
    };
    expect(api.getSupplyClaims(eating, cfg)).toEqual({
      storage: { ...cfg.power.repair.cost, sweetPotato: 1, preservedMeal: 1 },
      items: {},
    });
  });
});

describe('WLD-103/104 haul destinations (OQ-126 보완 ①③④)', () => {
  const PILE = row(3, 3, 3);
  const empty = EMPTY;

  it('a loose stack goes to a stockpile slot (normal 2 > hatch low 1), reserving slot:<tile> until drop-off', () => {
    const { world: zoned } = withStockpile(empty, PILE);
    const w = withItem(zoned, 'wood', 10, idxOf(at(-3, -3)));
    const first = step(w).world;
    const job = Object.values(first.jobById).find((j) => j?.kind === 'haul');
    expect(job).toMatchObject({ kind: 'haul', destination: { kind: 'slot' } });
    expect(slotKeys(first)).toHaveLength(1);
    const done = runUntil(first, (x) => onTiles(x, 'wood', PILE) === 10, 2000);
    expect(done.world.storage.wood).toBe(0);
    expect(slotKeys(done.world)).toEqual([]);
  });

  it('WLD-105 hatch -> stockpile unload: accepted kinds leave the shelter, refused ones stay; totals conserved', () => {
    const { world: zoned } = withStockpile(W0, row(1, 3, 6), { allowedCategories: ['material'] });
    const before = { wood: totalOf(zoned, 'wood'), stone: totalOf(zoned, 'stone'), preservedMeal: totalOf(zoned, 'preservedMeal') };
    // done = the hatch holds no material AND nothing is still being carried to a slot (units leave the hatch at pick-up)
    const r = runUntil(
      zoned,
      (x) =>
        (x.storage.wood ?? 0) === 0 &&
        (x.storage.stone ?? 0) === 0 &&
        x.colonistIds.every((id) => x.jobById[id]?.kind !== 'unload' && x.carryById[id] === null),
      3000,
    );
    expect(onTiles(r.world, 'wood', row(1, 3, 6))).toBe(before.wood);
    expect(totalOf(r.world, 'stone')).toBe(before.stone);
    expect(r.world.storage.preservedMeal).toBe(before.preservedMeal);
  });

  it('WLD-105 regression: units leave the hatch when picked up (never counted twice in transit); a cancel conserves them', () => {
    const P = row(1, 3, 6);
    const { world: zoned } = withStockpile(W0, P, { allowedCategories: ['material'] });
    const kinds = ['wood', 'stone'] as const;
    const before = Object.fromEntries(kinds.map((k) => [k, totalOf(zoned, k)])) as Record<(typeof kinds)[number], number>;
    let carrierId: ColonistId | null = null;
    const inTransit = runUntil(
      zoned,
      (x) => {
        // every tick: storage + ground + carried never exceeds (or loses) the starting totals
        for (const k of kinds) expect(totalOf(x, k)).toBe(before[k]);
        carrierId = x.colonistIds.find((id) => x.jobById[id]?.kind === 'unload' && (x.jobById[id] as Extract<Job, { kind: 'unload' }>).stage === 'toSlot') ?? null;
        return carrierId !== null;
      },
      3000,
    ).world;
    const id = must(carrierId as ColonistId | null);
    const job = inTransit.jobById[id] as Extract<Job, { kind: 'unload' }>;
    const carried = must(inTransit.carryById[id]);
    expect(carried.itemKind).toBe(job.itemKind);
    // the carried units are no longer a hatch claim
    expect(api.getSupplyClaims(inTransit, cfg).storage[job.itemKind] ?? 0).toBe(0);
    const pos = must(inTransit.positionById[id]);
    const moved = step(inTransit, [{ type: 'moveColonist', colonistId: id, x: Math.floor(pos.x), y: Math.floor(pos.y) + 1 }]).world;
    expect(moved.carryById[id]).toBeNull();
    for (const k of kinds) expect(totalOf(moved, k)).toBe(before[k]);
  });

  it('G1 no ping-pong: a stored stack never moves to another stockpile of the same priority', () => {
    const A = row(3, 3, 1);
    const B = row(-4, 3, 1);
    let w = withStockpile(empty, A).world;
    w = withStockpile(w, B).world;
    w = withItem(w, 'wood', 10, idxOf(A[0] as TilePos));
    const id = `i${w.nextItemSeq - 1}`;
    const r = haulAssignments(w, 600);
    expect(r.assigned).toEqual([]);
    expect(r.world.items[id]?.tile).toBe(idxOf(A[0] as TilePos));
  });

  it('G1 a stack refused by its zone filter (priority 0) is hauled to the hatch (1)', () => {
    const P = row(3, 3, 2);
    let w = withStockpile(empty, P, { allowedCategories: ['rawFood'] }).world;
    w = withItem(w, 'wood', 10, idxOf(P[0] as TilePos));
    const r = runUntil(w, (x) => (x.storage.wood ?? 0) === 10, 2000);
    expect(onTiles(r.world, 'wood', P)).toBe(0);
  });

  it('G1/G2 low stockpile -> normal stockpile is an improvement; the hatch (low) never takes a low-stored stack', () => {
    const LOW = row(3, 3, 1);
    const NORMAL = row(-5, 3, 1);
    let w = withStockpile(empty, LOW, { priority: 'low' }).world;
    w = withItem(w, 'wood', 10, idxOf(LOW[0] as TilePos));
    const parked = haulAssignments(w, 300);
    expect(parked.assigned).toEqual([]);
    expect(parked.world.storage.wood).toBe(0);
    w = withStockpile(parked.world, NORMAL).world;
    const r = runUntil(w, (x) => onTiles(x, 'wood', NORMAL) === 10, 2000);
    expect(r.world.storage.wood).toBe(0);
  });

  it('G4 mergeStacks: a slot already holding the same kind receives the stack (one stack, amounts added)', () => {
    const S = row(3, 3, 1);
    let w = withStockpile(empty, S).world;
    w = withItem(w, 'wood', 10, idxOf(S[0] as TilePos));
    w = withItem(w, 'wood', 5, idxOf(at(-3, -3)));
    const r = runUntil(w, (x) => onTiles(x, 'wood', S) === 15, 2000);
    expect(itemsOn(r.world, S)).toHaveLength(1);
    expect(itemsOn(r.world, S)[0]?.amount).toBe(15);
  });

  it('G3 a slot holding another kind is not a destination; a full slot neither', () => {
    const S = row(3, 3, 1);
    let w = withStockpile(empty, S, { allowedCategories: ['material'] }).world;
    w = withItem(w, 'stone', maxStack('stone'), idxOf(S[0] as TilePos));
    w = withItem(w, 'wood', 5, idxOf(at(-3, -3)));
    w = withItem(w, 'stone', 5, idxOf(at(-3, -4)));
    const r = runUntil(w, (x) => (x.storage.wood ?? 0) === 5 && (x.storage.stone ?? 0) === 5, 2000);
    expect(itemsOn(r.world, S).map((it) => [it.itemKind, it.amount])).toEqual([['stone', maxStack('stone')]]);
  });

  it('G3 hatch capacity: 8 full virtual slots refuse every kind that would need a new slot', () => {
    const full = withStorage(W0, {
      wood: maxStack('wood') * 2,
      stone: maxStack('stone') * 2,
      steel: maxStack('steel') * 2,
      parts: maxStack('parts') * 2,
      textile: 0,
      emergencySmoke: 0,
      preservedMeal: 0,
    });
    expect(api.getHatchSlotsUsed(full, cfg)).toBe(rules.hatchVirtualSlots);
    const w = withItem(withItem(full, 'rice', 5, idxOf(at(-3, -3)), 1), 'wood', 5, idxOf(at(3, -3)));
    const r = haulAssignments(w, 600);
    expect(r.assigned).toEqual([]);
    expect(r.world.storage).toEqual(full.storage);
  });

  it('G3 hatch capacity counts hauls already on their way (two stacks of a new kind, room for one slot)', () => {
    const seven = withStorage(W0, {
      wood: maxStack('wood') * 2,
      stone: maxStack('stone') * 2,
      steel: maxStack('steel') * 2,
      parts: maxStack('parts'),
      textile: 0,
      emergencySmoke: 0,
      preservedMeal: 0,
    });
    expect(api.getHatchSlotsUsed(seven, cfg)).toBe(rules.hatchVirtualSlots - 1);
    const big = maxStack('rice');
    let w = withItem(seven, 'rice', big, idxOf(at(-3, -3)), 1);
    w = withItem(w, 'rice', big, idxOf(at(3, -3)), 1);
    const r = haulAssignments(w, 1500);
    expect(r.assigned).toHaveLength(1);
    expect(r.world.storage.rice).toBe(big);
    expect(api.getHatchSlotsUsed(r.world, cfg)).toBe(rules.hatchVirtualSlots);
  });

  it('WLD-51/104 cancelling a haul (move order) releases its slot reservation', () => {
    const { world: zoned } = withStockpile(empty, PILE);
    const w = withItem(zoned, 'wood', 10, idxOf(at(-5, -5)));
    const first = step(w).world;
    const hauler = must(first.colonistIds.find((id) => first.jobById[id]?.kind === 'haul'));
    expect(slotKeys(first)).toHaveLength(1);
    const moved = step(first, [{ type: 'moveColonist', colonistId: hauler, x: at(2, -2).x, y: at(2, -2).y }]).world;
    expectReservationInvariant(moved);
    expect(Object.entries(moved.reservations).filter(([k, id]) => k.startsWith('slot:') && id === hauler)).toEqual([]);
  });
});

describe('WLD-105 stockpile -> stockpile cooldowns (OQ-126 보완 ②)', () => {
  const LOW = row(3, 3, 3);
  const NORMAL = row(-5, 3, 3);
  const empty = EMPTY;

  it('same kind: assignments at least 60 ticks apart; the last tick is recorded per kind', () => {
    let w = withStockpile(empty, LOW, { priority: 'low' }).world;
    w = withStockpile(w, NORMAL).world;
    for (const t of LOW) w = withItem(w, 'wood', 10, idxOf(t));
    const r = haulAssignments(w, 400);
    expect(r.assigned).toHaveLength(3);
    const ticks = r.assigned.map((a) => a.tick);
    for (let i = 1; i < ticks.length; i++) {
      expect(must(ticks[i]) - must(ticks[i - 1])).toBeGreaterThanOrEqual(rules.stockpileHaulSameKindCooldownTicks);
    }
    expect(r.world.stockpileHaul.lastTickByKind.wood).toBe(ticks[2]);
    expect(r.world.stockpileHaul.lastTick).toBe(ticks[2]);
  });

  it('different kinds: at least 15 ticks apart (global cooldown)', () => {
    let w = withStockpile(empty, LOW, { priority: 'low' }).world;
    w = withStockpile(w, NORMAL).world;
    const kinds: ItemKindId[] = ['wood', 'stone', 'steel'];
    LOW.forEach((t, i) => {
      w = withItem(w, must(kinds[i]), 10, idxOf(t));
    });
    const r = haulAssignments(w, 200);
    expect(r.assigned).toHaveLength(3);
    const ticks = r.assigned.map((a) => a.tick);
    for (let i = 1; i < ticks.length; i++) {
      const gap = must(ticks[i]) - must(ticks[i - 1]);
      expect(gap).toBeGreaterThanOrEqual(rules.stockpileHaulGlobalCooldownTicks);
      expect(gap).toBeLessThan(rules.stockpileHaulSameKindCooldownTicks);
    }
  });

  it('loose -> stockpile hauls are never throttled (all three assigned on the first tick)', () => {
    let w = withStockpile(empty, NORMAL).world;
    for (const t of row(3, -3, 3)) w = withItem(w, 'wood', 10, idxOf(t));
    const r = haulAssignments(w, 1);
    expect(r.assigned.map((a) => a.tick)).toEqual([0, 0, 0]);
    expect(r.assigned.map((a) => a.job.destination.kind)).toEqual(['slot', 'slot', 'slot']);
    expect(r.world.stockpileHaul).toEqual({ lastTick: null, lastTickByKind: {} });
  });
});

describe('WLD-100 supplies come from the hatch and from every ground stack', () => {
  it('construction is supplied from a stockpile stack when the hatch has none', () => {
    const P = row(3, 3, 1);
    let w = withStockpile(EMPTY, P).world;
    w = withItem(w, 'stone', 10, idxOf(P[0] as TilePos));
    const r = runUntil(
      w,
      (_x, ev) => eventsOf(ev, 'structureCompleted').length > 0,
      3000,
      [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(-3, 2)] }],
    );
    expect(onTiles(r.world, 'stone', P)).toBe(10 - WALL_STONE);
  });

  it('a loose stack outside a stockpile can still be used directly as a supply', () => {
    // director 2026-12-03 (W2-2 stage-1 review): no stockpile, hauling off -> the loose stack itself supplies the wall
    let w = withPriorities(EMPTY, { hauling: 0 });
    const LOOSE = at(-3, -3);
    w = withItem(w, 'stone', 10, idxOf(LOOSE));
    const looseId = `i${EMPTY.nextItemSeq}`;
    expect(api.getStoredPriority(w, looseId, cfg)).toBe(0);
    const r = runUntil(
      w,
      (_x, ev) => eventsOf(ev, 'structureCompleted').length > 0,
      3000,
      [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(-3, 2)] }],
    );
    const delivers = eventsOf(r.events, 'structureCompleted');
    expect(delivers).toHaveLength(1);
    expect(onTiles(r.world, 'stone', [LOOSE])).toBe(10 - WALL_STONE);
    expect(totalOf(r.world, 'stone')).toBe(10 - WALL_STONE);
  });
});

describe('WLD-12 debugAddResource overflow / MAP-62 setZoneSettings command', () => {
  const eight = withStorage(W0, {
    wood: maxStack('wood') * 2 - 10,
    stone: maxStack('stone') * 2,
    steel: maxStack('steel') * 2,
    parts: maxStack('parts') * 2,
    preservedMeal: 0,
  });

  it('what does not fit in the 8 virtual slots drops as a stack on the hatch tile', () => {
    const w = withoutWork(eight, eight.colonistIds);
    const r = step(w, [{ type: 'debugAddResource', resource: 'wood', amount: 15 }]);
    expect(r.world.storage.wood).toBe(maxStack('wood') * 2);
    const dropped = Object.values(r.world.items).filter((it) => it.tile === w.map.hatchIndex);
    expect(dropped.map((it) => [it.itemKind, it.amount])).toEqual([['wood', 5]]);
    // fits entirely -> no drop (regression of the W1 behaviour)
    const fits = step(w, [{ type: 'debugAddResource', resource: 'wood', amount: 10 }]);
    expect(fits.world.storage.wood).toBe(maxStack('wood') * 2);
    expect(Object.keys(fits.world.items)).toEqual(Object.keys(w.items));
  });

  it('setZoneSettings: unknownZone / invalidZoneSettings (kind change) reject; a valid edit applies', () => {
    const { world: zoned, zoneId } = withStockpile(withoutWork(W0, W0.colonistIds), row(3, 3, 2));
    const bad = step(zoned, [
      { type: 'setZoneSettings', zoneId: 99, settings: { kind: 'growing', crop: 'rice' } },
      { type: 'setZoneSettings', zoneId, settings: { kind: 'growing', crop: 'rice' } },
    ]);
    expect(eventsOf(bad.events, 'commandRejected').map((e) => e.payload.reason)).toEqual(['unknownZone', 'invalidZoneSettings']);
    const ok = step(zoned, [
      {
        type: 'setZoneSettings',
        zoneId,
        settings: { kind: 'stockpile', priority: 'high', allowedCategories: ['rawFood'], deniedItems: [] },
      },
    ]);
    expect(ok.world.map.zonesById[zoneId]).toMatchObject({ priority: 'high', allowedCategories: ['rawFood'] });
    expect(eventsOf(ok.events, 'commandRejected')).toEqual([]);
  });

  it('a filter edit that refuses stored stacks makes them haulable to the hatch', () => {
    const P = row(3, 3, 1);
    const z = withStockpile(EMPTY, P);
    const w = withItem(z.world, 'wood', 10, idxOf(P[0] as TilePos));
    const r = runUntil(
      w,
      (x) => (x.storage.wood ?? 0) === 10,
      2000,
      [{ type: 'setZoneSettings', zoneId: z.zoneId, settings: { kind: 'stockpile', priority: 'normal', allowedCategories: ['rawFood'], deniedItems: [] } }],
    );
    expect(onTiles(r.world, 'wood', P)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// W2-4.5 ② a stockpile tile that stops accepting an item (deleteZone / removeZoneTiles / setZoneSettings filter) cancels,
// in the command stage, every haul / unload heading to it (slot:<tile> released at once, the load dropped — WLD-51).
// Red until phase 2.
// ---------------------------------------------------------------------------

describe('W2-4.5 ② zone edits cancel hauls / unloads aimed at slots that no longer accept the item', () => {
  const PAUSE: SimCommand = { type: 'togglePause' };
  const PILE = row(3, 3, 3);
  const slotOf = (j: Job | null | undefined): number | null => {
    if (j === null || j === undefined) return null;
    if (j.kind === 'haul') return j.destination.kind === 'slot' ? j.destination.tile : null;
    return j.kind === 'unload' ? j.tile : null;
  };
  const slotJobs = (w: WorldState): number[] => w.colonistIds.flatMap((id) => {
    const t = slotOf(w.jobById[id]);
    return t === null ? [] : [t];
  });
  /** One loose wood stack hauled toward PILE: just assigned (toItem) or already carried (toStorage). */
  const hauling = (carrying: boolean): { world: WorldState; zoneId: number; hauler: ColonistId; tile: number } => {
    const z = withStockpile(EMPTY, PILE);
    const w = withItem(z.world, 'wood', 10, idxOf(at(-5, -5)));
    const r = runUntil(
      w,
      (x) => x.colonistIds.some((id) => {
        const j = x.jobById[id];
        return j?.kind === 'haul' && j.destination.kind === 'slot' && j.stage === (carrying ? 'toStorage' : 'toItem');
      }),
      2000,
    ).world;
    const hauler = must(r.colonistIds.find((id) => slotOf(r.jobById[id]) !== null));
    return { world: r, zoneId: z.zoneId, hauler, tile: must(slotOf(r.jobById[hauler])) };
  };
  const expectCancelled = (before: WorldState, after: WorldState, hauler: ColonistId): void => {
    expect(slotJobs(after)).toEqual([]);
    expect(slotKeys(after)).toEqual([]);
    expect(after.jobById[hauler] ?? null).toBeNull();
    expect(after.carryById[hauler] ?? null).toBeNull();
    expect(totalOf(after, 'wood')).toBe(totalOf(before, 'wood'));
    expectReservationInvariant(after);
  };

  it('deleteZone: the haul is cancelled at once, before and after pick-up (slot released, the load dropped)', () => {
    for (const carrying of [false, true]) {
      const { world, zoneId, hauler } = hauling(carrying);
      expectCancelled(world, step(world, [PAUSE, { type: 'deleteZone', zoneId }]).world, hauler);
    }
  });

  it('removeZoneTiles: removing the destination tile cancels it; removing another tile keeps it', () => {
    const { world, zoneId, hauler, tile } = hauling(true);
    expectCancelled(world, step(world, [PAUSE, { type: 'removeZoneTiles', zoneId, tiles: [toTilePos(world.map.width, tile)] }]).world, hauler);
    const other = must(PILE.find((p) => idxOf(p) !== tile));
    const kept = step(world, [PAUSE, { type: 'removeZoneTiles', zoneId, tiles: [other] }]).world;
    expect(slotJobs(kept)).toEqual([tile]);
  });

  it('setZoneSettings: a filter refusing the item (category or denied item) cancels it; a priority-only edit keeps it', () => {
    const { world, zoneId, hauler, tile } = hauling(true);
    const base = { kind: 'stockpile' as const, priority: 'normal' as const, allowedCategories: [...ALL_CATEGORIES], deniedItems: [] as ItemKindId[] };
    for (const settings of [
      { ...base, allowedCategories: ['rawFood' as const] },
      { ...base, deniedItems: ['wood' as const] },
    ]) {
      expectCancelled(world, step(world, [PAUSE, { type: 'setZoneSettings', zoneId, settings }]).world, hauler);
    }
    const kept = step(world, [PAUSE, { type: 'setZoneSettings', zoneId, settings: { ...base, priority: 'high' } }]).world;
    expect(slotJobs(kept)).toEqual([tile]);
  });

  it('WLD-105 unload: deleting the target zone cancels it whether still at the hatch or carrying (units conserved)', () => {
    const P = row(1, 3, 6);
    for (const stage of ['toStorage', 'toSlot'] as const) {
      const z = withStockpile(W0, P, { allowedCategories: ['material'] });
      const w = runUntil(
        z.world,
        (x) => x.colonistIds.some((id) => {
          const j = x.jobById[id];
          return j?.kind === 'unload' && j.stage === stage;
        }),
        3000,
      ).world;
      const before = Object.fromEntries((['wood', 'stone'] as const).map((k) => [k, totalOf(w, k)]));
      const r = step(w, [PAUSE, { type: 'deleteZone', zoneId: z.zoneId }]).world;
      expect(slotJobs(r)).toEqual([]);
      expect(slotKeys(r)).toEqual([]);
      for (const k of ['wood', 'stone'] as const) expect(totalOf(r, k)).toBe(before[k]);
      expectReservationInvariant(r);
    }
  });
});

// ---------------------------------------------------------------------------
// W2-4.5 ⑤ supply.ts indexing (performance only): every query must return exactly what the WLD-100 / 102 / 103 / 105
// rules give, in the same order with the same ties. Oracles below transcribe the rules; green before and after.
// ---------------------------------------------------------------------------

describe('W2-4.5 ⑤ supply queries equal their rule oracles on a crowded world (order and ties included)', () => {
  const rank = cfg.world.storage.priorityRank;
  const hatchRank = rank[cfg.world.storage.hatchPriority];
  const Z1 = row(3, 3, 4); // normal, everything
  const Z2 = row(3, 5, 3); // high, materials only
  const Z3 = row(-6, 3, 3); // low, raw food without rice
  const Z4 = row(-6, 5, 2); // normal, everything
  const crowded = (): WorldState => {
    let w = withoutWork(EMPTY, EMPTY.colonistIds);
    w = withStockpile(w, Z1).world;
    w = withStockpile(w, Z2, { priority: 'high', allowedCategories: ['material'] }).world;
    w = withStockpile(w, Z3, { priority: 'low', allowedCategories: ['rawFood'], deniedItems: ['rice'] }).world;
    w = withStockpile(w, Z4).world;
    const t = (p: TilePos | undefined): number => idxOf(must(p));
    w = withItem(w, 'wood', 10, t(Z1[0]));
    w = withItem(w, 'wood', maxStack('wood'), t(Z1[1]));
    w = withItem(w, 'stone', 5, t(Z1[2]));
    w = withItem(w, 'rice', 7, t(Z3[0]), 1);
    w = withItem(w, 'wildBerry', 3, t(Z3[1]), 1);
    w = withItem(w, 'sweetPotato', 4, t(Z4[0]), 1);
    w = withItem(w, 'wood', 4, idxOf(at(-2, -6)));
    w = withItem(w, 'stone', 20, idxOf(at(6, -4)));
    w = withItem(w, 'rice', 2, idxOf(at(0, -5)), 1);
    w = withItem(w, 'wood', 3, idxOf(at(5, 6)));
    w = withStorage(w, { wood: 30, rice: 5 });
    // a reserved slot and a reserved stack (data only: no invariant check in this test)
    return { ...w, reservations: { [`slot:${t(Z2[0])}`]: 'c1', [`item:i${EMPTY.nextItemSeq + 6}`]: 'c2' } };
  };
  const dist = (a: number, b: number): number => {
    const pa = toTilePos(WIDTH_, a);
    const pb = toTilePos(WIDTH_, b);
    return Math.abs(pa.x - pb.x) + Math.abs(pa.y - pb.y);
  };
  const WIDTH_ = W0.map.width;
  const accepts = (z: { allowedCategories: readonly string[]; deniedItems: readonly string[] }, k: ItemKindId): boolean =>
    z.allowedCategories.includes(cfg.item.items[k].category) && !z.deniedItems.includes(k);
  const zoneAt = (w: WorldState, tile: number) =>
    Object.values(w.map.zonesById).find((z) => z.kind === 'stockpile' && z.tiles.includes(tile)) ?? null;
  const storedPriority = (w: WorldState, item: GroundItem): number => {
    const z = zoneAt(w, item.tile);
    return z !== null && z.kind === 'stockpile' && accepts(z, item.itemKind) ? rank[z.priority] : 0;
  };
  /** WLD-103 slot rule oracle (zones by id, tiles in zone order). */
  const slotChoices = (w: WorldState, kind: ItemKindId, maxAmount: number, from: number, region: number, ignored: string | null) => {
    const out: { tile: number; amount: number; priority: number }[] = [];
    for (const z of Object.values(w.map.zonesById).sort((a, b) => a.id - b.id)) {
      if (z.kind !== 'stockpile' || !accepts(z, kind) || rank[z.priority] <= from) continue;
      for (const tile of z.tiles) {
        if (w.reservations[`slot:${tile}`] !== undefined || w.nav.regionByTile[tile] !== region) continue;
        const here = Object.values(w.items).filter((it) => it.tile === tile && it.id !== ignored);
        if (here.some((it) => it.itemKind !== kind)) continue;
        const room = maxStack(kind) - here.reduce((s, it) => s + it.amount, 0);
        const amount = Math.min(maxAmount, room);
        if (room > 0 && amount >= 1) out.push({ tile, amount, priority: rank[z.priority] });
      }
    }
    return out;
  };
  const better = <T extends { tile: number; priority: number }>(a: T | null, b: T, origin: number): T => {
    if (a === null) return b;
    if (a.priority !== b.priority) return a.priority > b.priority ? a : b;
    const da = dist(origin, a.tile);
    const db = dist(origin, b.tile);
    if (da !== db) return da < db ? a : b;
    return a.tile <= b.tile ? a : b;
  };

  it('getStockpileZoneAt / getStoredPriority', () => {
    const w = crowded();
    for (const p of [...Z1, ...Z2, ...Z3, ...Z4, at(0, 0), at(-2, -6)]) {
      expect(api.getStockpileZoneAt(w, idxOf(p))).toEqual(zoneAt(w, idxOf(p)));
    }
    for (const item of Object.values(w.items)) expect(api.getStoredPriority(w, item.id, cfg)).toBe(storedPriority(w, item));
  });

  it('listSupplySources: the hatch first, then unreserved stacks by seq with availability = amount − claim', () => {
    const w = crowded();
    const claims = { storage: { wood: 12 }, items: { [`i${EMPTY.nextItemSeq}`]: 4, [`i${EMPTY.nextItemSeq + 7}`]: 20 } };
    for (const kind of ITEM_KIND_IDS) {
      const expected: unknown[] = [];
      const hatch = (w.storage[kind] ?? 0) - ((claims.storage as Partial<Record<ItemKindId, number>>)[kind] ?? 0);
      if (hatch > 0) expected.push({ source: { kind: 'storage' }, available: hatch, tile: w.map.hatchIndex, item: null });
      for (const it of Object.values(w.items).filter((x) => x.itemKind === kind).sort((a, b) => a.seq - b.seq)) {
        if (w.reservations[`item:${it.id}`] !== undefined) continue;
        const available = it.amount - ((claims.items as Record<string, number>)[it.id] ?? 0);
        if (available > 0) expected.push({ source: { kind: 'item', itemId: it.id }, available, tile: it.tile, item: it });
      }
      expect(api.listSupplySources(w, kind, claims, null), kind).toEqual(expected);
    }
  });

  it('findHaulDestination: hatch vs slots by priority, then distance from the stack, then tile', () => {
    const w = crowded();
    for (const item of Object.values(w.items).sort((a, b) => a.seq - b.seq)) {
      const from = storedPriority(w, item);
      const region = must(w.nav.regionByTile[item.tile]);
      const maxAmount = Math.min(item.amount, cfg.work.carryCapacity);
      type Dest = { destination: unknown; slotKey: string | null; amount: number; priority: number; tile: number };
      let best: Dest | null = null;
      if (from < hatchRank && w.nav.regionByTile[w.map.hatchIndex] === region) {
        const amount = Math.min(maxAmount, api.hatchRoomFor(w, item.itemKind, cfg));
        if (amount >= 1) best = { destination: { kind: 'storage' }, slotKey: null, amount, priority: hatchRank, tile: w.map.hatchIndex };
      }
      for (const s of slotChoices(w, item.itemKind, maxAmount, from, region, item.id)) {
        best = better<Dest>(best, { destination: { kind: 'slot', tile: s.tile }, slotKey: `slot:${s.tile}`, ...s }, item.tile);
      }
      expect(api.findHaulDestination(w, item, from, region, cfg), item.id).toEqual(best);
    }
  });

  it('findStockpileSlot: the best slot above the hatch for every kind, from several origins', () => {
    const w = crowded();
    const region = must(w.nav.regionByTile[w.map.hatchIndex]);
    for (const kind of ITEM_KIND_IDS) {
      for (const origin of [w.map.hatchIndex, idxOf(at(-6, 6)), idxOf(at(6, 6))]) {
        let best: { tile: number; amount: number; priority: number } | null = null;
        for (const s of slotChoices(w, kind, cfg.work.carryCapacity, hatchRank, region, null)) best = better(best, s, origin);
        expect(api.findStockpileSlot(w, kind, cfg.work.carryCapacity, origin, hatchRank, region, cfg), `${kind}@${origin}`).toEqual(best);
      }
    }
  });
});
