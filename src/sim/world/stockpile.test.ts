import { describe, expect, it } from 'vitest';
import { WORLD_CONFIG } from '../../data/worldConfig';
import { ITEM_KIND_IDS } from '../items/types';
import type { ItemKindId } from '../items/types';
import type { TilePos } from '../map';
import * as worldModule from './index';
import type { ColonistId, Job, NeedsFoodWorldApi, SimEvent, WorldState } from './types';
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
  withStorage,
  withoutWork,
} from './testHelpers';

// Overhaul R0 (WLD-166): stockpile zones are deleted — the hatch is the only haul destination (no slot priority, no
// hatch -> stockpile unload, no stockpile cooldowns). The W2-2 supply / hatch-capacity rules (WLD-100~102) stay.
const api = worldModule as unknown as NeedsFoodWorldApi & typeof worldModule;
const rules = cfg.world.storage;
const maxStack = (k: ItemKindId): number => cfg.item.items[k].maxStack;

/** Units of `kind` anywhere: storage + ground + carried. */
const totalOf = (w: WorldState, kind: ItemKindId): number =>
  (w.storage[kind] ?? 0) +
  Object.values(w.items).reduce((s, it) => s + (it.itemKind === kind ? it.amount : 0), 0) +
  Object.values(w.carryById).reduce((s, c) => s + (c !== null && c.itemKind === kind ? c.amount : 0), 0);
const onTiles = (w: WorldState, kind: ItemKindId, tiles: readonly TilePos[]): number => {
  const set = new Set(tiles.map((p) => idxOf(p)));
  return Object.values(w.items).reduce((s, it) => s + (set.has(it.tile) && it.itemKind === kind ? it.amount : 0), 0);
};

/** Shelter storage without materials. */
// PR-W3-2A: the shelter emergency kit adds textile (a material) and emergency personal smoke (WLD-90, OQ-325).
const NO_MATERIALS = { wood: 0, stone: 0, steel: 0, parts: 0, textile: 0, emergencySmoke: 0 } as const;
/** An empty shelter. */
const EMPTY = withStorage(W0, { ...NO_MATERIALS, preservedMeal: 0 });

/** Every haul assignment while running: (tick simulated, colonist, job). */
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

describe('WLD-102 storage rules config (overhaul R0 WLD-166)', () => {
  it('[F] the hatch has 8 virtual slots; R3 WLD-191 rank table / G5 cooldowns / WLD-193 cooling hold', () => {
    expect(WORLD_CONFIG.storage).toEqual({
      hatchVirtualSlots: 8,
      rank: { hatch: { perishable: 2, nonPerishable: 1 }, ground: { perishable: 0, nonPerishable: 0 } },
      cooldownTicks: { global: 15, perKind: 60 },
      cooling: { fillHours: 1, drainHours: 5 },
    });
  });

  it('module exports the W2-2 world queries; the stockpile queries are gone', () => {
    for (const fn of ['getColonistFoodPolicy', 'getColonistActivity', 'getSupplyClaims', 'getHatchSlotsUsed'] as const) {
      expect(typeof api[fn]).toBe('function');
    }
    // Overhaul R3 WLD-190: the shelf-index / storage-rank / cooling queries; the food-climate query is gone (FOOD-53).
    for (const fn of ['computeShelfIndex', 'getStorageRank', 'isTileCooled', 'inProgressCookCount'] as const) {
      expect(typeof worldModule[fn], fn).toBe('function');
    }
    expect('getTileFoodClimate' in worldModule).toBe(false);
    for (const gone of ['getStoredPriority', 'getStockpileZoneAt', 'findStockpileSlot', 'stockpileAccepts']) {
      expect(gone in worldModule, gone).toBe(false);
    }
  });

  it('WLD-102 getHatchSlotsUsed: Σ ceil(count / maxStack) over kinds with count > 0', () => {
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
        },
      },
    };
    expect(api.getSupplyClaims(eating, cfg)).toEqual({
      storage: { ...cfg.power.repair.cost, sweetPotato: 1, preservedMeal: 1 },
      items: {},
    });
  });
});

describe('WLD-103 / WLD-166 haul destination = the hatch only', () => {
  it('a loose stack is hauled into the hatch (itemsStored), holding only its item:<id> reservation', () => {
    const LOOSE = at(-3, -3);
    const w = withItem(EMPTY, 'wood', 10, idxOf(LOOSE));
    const first = step(w).world;
    const hauler = must(first.colonistIds.find((id) => first.jobById[id]?.kind === 'haul'));
    expect(first.jobById[hauler]).toEqual({
      kind: 'haul',
      reservedKey: `item:i${EMPTY.nextItemSeq}`,
      itemId: `i${EMPTY.nextItemSeq}`,
      stage: 'toItem',
      destination: { kind: 'storage' }, // R3 WLD-190: no rack on the map -> the hatch
      slotKey: null,
    });
    expect(Object.keys(first.reservations).filter((k) => !k.startsWith('item:'))).toEqual([]);
    const r = runUntil(first, (x) => (x.storage.wood ?? 0) === 10, 2000);
    expect(onTiles(r.world, 'wood', [LOOSE])).toBe(0);
    expect(eventsOf(r.events, 'itemsStored').reduce((n, e) => n + e.payload.amount, 0)).toBe(10);
    expect(totalOf(r.world, 'wood')).toBe(10);
  });

  it('the hatch never sends stock back out (no unload job): a full shelter with no ground stack stays idle', () => {
    const r = haulAssignments(withoutWork(W0, []), 300);
    expect(r.assigned).toEqual([]);
    expect(r.world.storage).toEqual(W0.storage);
    for (const id of r.world.colonistIds) expect(r.world.jobById[id]?.kind ?? null).not.toBe('unload');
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

  it('WLD-51 cancelling a haul (move order) releases its item reservation', () => {
    const w = withItem(EMPTY, 'wood', 10, idxOf(at(-5, -5)));
    const first = step(w).world;
    const hauler = must(first.colonistIds.find((id) => first.jobById[id]?.kind === 'haul'));
    const moved = step(first, [{ type: 'moveColonist', colonistId: hauler, x: at(2, -2).x, y: at(2, -2).y }]).world;
    expectReservationInvariant(moved);
    expect(Object.values(moved.reservations).filter((id) => id === hauler)).toEqual([]);
  });
});

describe('WLD-100 supplies come from the hatch and from every ground stack', () => {
  it('a loose ground stack can be used directly as a supply', () => {
    // director 2026-12-03 (W2-2 stage-1 review): hauling off -> the loose stack itself supplies the wall
    let w = withPriorities(EMPTY, { hauling: 0 });
    const LOOSE = at(-3, -3);
    w = withItem(w, 'stone', 10, idxOf(LOOSE));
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

describe('WLD-12 debugAddResource overflow', () => {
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

});

describe('W2-4.5 ⑤ supply queries equal their rule oracles on a crowded world (order and ties included)', () => {
  const crowded = (): WorldState => {
    let w = withoutWork(EMPTY, EMPTY.colonistIds);
    w = withItem(w, 'wood', 10, idxOf(at(3, 3)));
    w = withItem(w, 'wood', maxStack('wood'), idxOf(at(4, 3)));
    w = withItem(w, 'stone', 5, idxOf(at(5, 3)));
    w = withItem(w, 'rice', 7, idxOf(at(-6, 3)), 1);
    w = withItem(w, 'wildBerry', 3, idxOf(at(-5, 3)), 1);
    w = withItem(w, 'sweetPotato', 4, idxOf(at(-6, 5)), 1);
    w = withItem(w, 'wood', 4, idxOf(at(-2, -6)));
    w = withItem(w, 'stone', 20, idxOf(at(6, -4)));
    w = withItem(w, 'rice', 2, idxOf(at(0, -5)), 1);
    w = withItem(w, 'wood', 3, idxOf(at(5, 6)));
    w = withStorage(w, { wood: 30, rice: 5 });
    // a reserved stack (data only: no invariant check in this test)
    return { ...w, reservations: { [`item:i${EMPTY.nextItemSeq + 6}`]: 'c2' } };
  };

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

  it('findHaulDestination: the hatch (same region, room >= 1) with min(stack, carryCapacity, hatch room)', () => {
    const w = crowded();
    for (const item of Object.values(w.items).sort((a, b) => a.seq - b.seq)) {
      const region = must(w.nav.regionByTile[item.tile]);
      const amount = Math.min(item.amount, cfg.work.carryCapacity, api.hatchRoomFor(w, item.itemKind, cfg));
      const expected =
        w.nav.regionByTile[w.map.hatchIndex] === region && amount >= 1 ? { amount, tile: w.map.hatchIndex } : null;
      expect(api.findHaulDestination(w, item, region, cfg), item.id).toEqual(expected);
      expect(api.findHaulDestination(w, item, region + 1, cfg), `${item.id} other region`).toBeNull();
    }
  });
});
