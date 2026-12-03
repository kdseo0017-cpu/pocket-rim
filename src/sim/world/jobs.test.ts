import { describe, expect, it } from 'vitest';
import { WORK_CONFIG } from '../../data/workConfig';
import { WORLD_CONFIG } from '../../data/worldConfig';
import { getCapacities } from '../health';
import {
  blueprintKey,
  computeRooms,
  toTilePos,
} from '../map';
import type { TilePos } from '../map';
import {
  buildNav,
  depositToStorage,
  getWorkSpeed,
  stepWorld,
} from './index';
import { WORK_TYPE_IDS } from './types';
import type { SimCommand, WorldState } from './types';
import {
  CLEAN,
  HATCH,
  W0,
  WALL_STONE,
  WIDTH,
  at,
  bpKey,
  centerOf,
  cfg,
  eventsOf,
  expectReservationInvariant,
  idxOf,
  manhattan,
  must,
  nearestTree,
  noIds,
  run,
  runUntil,
  step,
  tileOfColonist,
  withBuilt,
  withItem,
  withPriorities,
} from './testHelpers';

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
    expect(preserved.storage.preservedMeal).toBe((W0.storage.preservedMeal ?? 0) + 3);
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

