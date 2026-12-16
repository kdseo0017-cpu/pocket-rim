import { describe, expect, it } from 'vitest';
import { WORK_CONFIG } from '../../data/workConfig';
import { WORLD_CONFIG } from '../../data/worldConfig';
import {
  blueprintKey,
  computeRooms,
  toTilePos,
} from '../map';
import type { TilePos } from '../map';
import { RESEARCH_NODE_IDS } from '../research/types';
import * as worldModule from './index';
import {
  buildNav,
  depositToStorage,
  getColonistActivity,
  getWorkSpeed,
  stepWorld,
} from './index';
import { WORK_TYPE_IDS } from './types';
import type { ColonistId, Job, ResearchMoodWorldApi, SimCommand, SimEvent, WorldState } from './types';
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
  withBuildings,
  withBuilt,
  withDemolished,
  withItem,
  withNeeds,
  withPriorities,
  withResearch,
  withSkill,
  withStorage,
  withoutWork,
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
    // PR-R MAP-73: the roof is placed only within roofSupport.rangeTiles of a completed support (a wall 3 tiles away).
    expect(step(W0, [{ type: 'placeBlueprints', structure: 'roof', tiles: [at(2, 0)] }]).world.map.blueprints).toEqual(W0.map.blueprints);
    const r = step(withBuilt(W0, 'wall', [at(2, 3)], false), [{ type: 'placeBlueprints', structure: 'roof', tiles: [at(2, 0)] }]);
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
      0, // overhaul R1 WLD-174: no severe injury → no work penalty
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
    // Overhaul R1: a physical hit of maxHp takes the full colonist to hp 0 (hpDepleted).
    const damage: SimCommand = { type: 'debugDamageColonist', colonistId: 'c1', amount: cfg.health.maxHp, damageKind: 'physical' };
    // Regression (PR-W3-2A WLD-137): with doctor work on, the only new reservation is a doctor's `patient:c1` —
    // never one held by the incapacitated colonist.
    const doctored = step(carrying, [damage]).world;
    expect(Object.values(doctored.reservations)).not.toContain('c1');
    expect(Object.keys(doctored.reservations)).toEqual(['patient:c1']);
    // Doctor work off isolates the WLD-51 release itself.
    const r = step(withPriorities(carrying, { doctor: 0 }), [damage]);
    expect(r.world.lifeById.c1).toBe('incapacitated');
    expect(r.world.jobById.c1).toBeNull();
    expect(r.world.carryById.c1).toBeNull();
    expect(r.world.reservations).toEqual({});
    expect(stoneItems(r.world)).toEqual([[WALL_STONE, tileOfColonist(r.world, 'c1')]]);
    expect(noIds(eventsOf(r.events, 'colonistIncapacitated'))).toEqual([
      { tick: 1, kind: 'colonistIncapacitated', causeKey: 'injury', payload: { colonistId: 'c1', causes: ['hpDepleted'] } },
    ]);
    const next = step(r.world).world;
    expect(next.reservations[key]).toBe('c2');
    expectReservationInvariant(next);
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

// ---------------------------------------------------------------------------
// W2-4 WLD-114 research jobs (RES-20~25). Expected red until phase 2.
// ---------------------------------------------------------------------------

describe('WLD-114 research jobs (W2-4)', () => {
  const rmApi = worldModule as unknown as ResearchMoodWorldApi;
  const tph = cfg.world.ticksPerGameHour;
  const S = cfg.research.speed;
  const SESSION = cfg.research.job.sessionHours * tph;
  const ROOT = must(
    RESEARCH_NODE_IDS.find((id) => cfg.research.nodes[id].prerequisites.length === 0 && !cfg.research.nodes[id].milestoneLocked),
  );
  const ROOT2 = must(
    RESEARCH_NODE_IDS.find(
      (id) => id !== ROOT && cfg.research.nodes[id].prerequisites.length === 0 && !cfg.research.nodes[id].milestoneLocked,
    ),
  );
  const RESEARCH = cfg.work.research.workType;
  const benchKey = (id: number): string => `bench:${id}`;
  const researchJob = (w: WorldState, id: ColonistId = 'c1'): Extract<Job, { kind: 'research' }> | null => {
    const j = w.jobById[id];
    return j !== null && j !== undefined && j.kind === 'research' ? j : null;
  };
  /** `who` research only (every other column off, everyone else idle); benches south-east of the hatch; ROOT active. */
  const lab = (who: readonly ColonistId[] = ['c1'], benches = 1): { world: WorldState; benchIds: number[] } => {
    let w = withoutWork(W0, W0.colonistIds);
    w = withPriorities(w, { [RESEARCH]: 1 }, who);
    const specs = [at(3, 2), at(3, 4)].slice(0, benches).map((pos) => ({ kind: 'researchBench' as const, pos }));
    const b = withBuildings(w, specs);
    return { world: withResearch(b.world, { activeId: ROOT }), benchIds: b.ids };
  };
  const working = (w: WorldState, ids: readonly ColonistId[] = ['c1']): WorldState =>
    runUntil(w, (x) => ids.every((id) => researchJob(x, id)?.stage === 'work' && (researchJob(x, id)?.sessionTicks ?? 0) >= 1), 900)
      .world;
  /** RES-20 RP per tick for `id` at its bench, from config (oracle — conditions from the world query). */
  const rpPerTick = (w: WorldState, id: ColonistId, benchId: number): number => {
    const c = must(rmApi.getResearchBenchConditions(w, benchId, cfg));
    const speed = getWorkSpeed(must(w.skillsById[id]).research, 0, WORK_CONFIG);
    return (
      (S.baseRpPerHour *
        speed *
        (c.dirty ? S.dirtyMultiplier : 1)) /
      tph
    );
  };

  it('WLD-114 no active research -> no research job; active -> bench:<id> reserved, stage travel, sessionTicks 0', () => {
    const { world, benchIds } = lab();
    const id = must(benchIds[0]);
    const idle = run(withResearch(world, { activeId: null }), 5).world;
    expect(researchJob(idle)).toBeNull();
    expect(idle.reservations[benchKey(id)]).toBeUndefined();
    const r = step(world);
    expect(r.world.jobById.c1).toEqual({ kind: 'research', reservedKey: benchKey(id), benchId: id, stage: 'travel', sessionTicks: 0 });
    expect(r.world.reservations[benchKey(id)]).toBe('c1');
    expectReservationInvariant(r.world);
  });

  it('WLD-114 one researcher per bench: a second colonist does not take a reserved bench', () => {
    const { world, benchIds } = lab(['c1', 'c2']);
    const r = step(world).world;
    expect(researchJob(r, 'c1')?.benchId).toBe(must(benchIds[0]));
    expect(researchJob(r, 'c2')).toBeNull();
  });

  it('WLD-114 work tick: RP/tick = RES-20 rate / tph on the active node, sessionTicks + 1, research XP (RES-25), activity research', () => {
    const { world, benchIds } = lab();
    const id = must(benchIds[0]);
    const w = working(world);
    // 2단계 보정: getColonistActivity returns { activity, sleepSurface } (WLD-101 contract), not a bare string.
    expect(getColonistActivity(w, 'c1', cfg)).toEqual({ activity: 'research', sleepSurface: null });
    const before = w.research.progressById[ROOT] ?? 0;
    const xpBefore = must(w.skillXpById.c1).research;
    const next = step(w).world;
    expect(next.research.progressById[ROOT] ?? 0).toBeCloseTo(before + rpPerTick(w, 'c1', id), 9);
    expect(must(researchJob(next)).sessionTicks).toBe(must(researchJob(w)).sessionTicks + 1);
    expect(must(next.skillXpById.c1).research).toBeGreaterThan(xpBefore);
    expect(next.workedSkillsById.c1).toContain('research');
  });

  it('R2 연구 작업에 야간 어둠과 기후 노출을 각각 한 번만 적용한다', () => {
    const w = working(lab().world);
    const before = w.research.progressById[ROOT] ?? 0;
    const gain = (world: WorldState) => (step(world).world.research.progressById[ROOT] ?? 0) - before;
    const day = gain(w);
    expect(day).toBeGreaterThan(0);
    const night = { ...w, tick: (cfg.power.lighting.startHour - cfg.world.startHour) * tph + 1 };
    expect(gain(night)).toBeCloseTo(day * cfg.power.lighting.darkWorkMultiplier, 9);
    const healthById = { ...w.healthById, c1: { ...must(w.healthById.c1), climateExposure: cfg.temp.exposure.threshold } };
    expect(gain({ ...night, healthById })).toBeCloseTo(
      day * cfg.power.lighting.darkWorkMultiplier * cfg.temp.exposure.workMultiplier, 9,
    );
  });

  it('WLD-114 the session ends after sessionHours × tph work ticks (reservation released), then the bench is chosen again', () => {
    const { world, benchIds } = lab();
    const id = must(benchIds[0]);
    const w = working(world);
    const job = must(researchJob(w));
    const near: WorldState = { ...w, jobById: { ...w.jobById, c1: { ...job, sessionTicks: SESSION - 1 } } };
    const seen: (number | null)[] = [];
    let x = near;
    for (let i = 0; i < 3; i++) {
      x = step(x).world;
      seen.push(researchJob(x)?.sessionTicks ?? null);
      expectReservationInvariant(x);
    }
    expect(Math.max(...seen.map((n) => n ?? 0))).toBeLessThanOrEqual(SESSION);
    expect(seen.some((n) => n === null || n <= 1)).toBe(true); // released and re-chosen from 0
    expect(researchJob(x)?.benchId ?? id).toBe(id);
  });

  it('RES-24 / WLD-114 completion: researchCompleted (labor), completed + active cleared, job ended, no new research job', () => {
    const { world, benchIds } = lab();
    const id = must(benchIds[0]);
    const w = working(world);
    const cost = cfg.research.nodes[ROOT].cost;
    const ready = withResearch(w, { progressById: { [ROOT]: cost - rpPerTick(w, 'c1', id) / 2 } });
    const r = step(ready);
    expect(eventsOf(r.events, 'researchCompleted').map((e) => [e.causeKey, e.payload.nodeId])).toEqual([['labor', ROOT]]);
    expect(r.world.research).toEqual({ completed: [ROOT], progressById: {}, activeId: null });
    expect(researchJob(r.world)).toBeNull();
    expect(r.world.reservations[benchKey(id)]).toBeUndefined();
    expect(researchJob(run(r.world, 5).world)).toBeNull();
  });

  it('RES-24 same tick, two researchers: the front one completes; the back one ends with no progress and no XP', () => {
    const { world, benchIds } = lab(['c1', 'c2'], 2);
    const w = working(world, ['c1', 'c2']);
    const b1 = must(researchJob(w, 'c1')).benchId;
    expect(benchIds).toContain(b1);
    const cost = cfg.research.nodes[ROOT].cost;
    const ready = withResearch(w, { progressById: { [ROOT]: cost - rpPerTick(w, 'c1', b1) / 2 } });
    const xp2 = must(ready.skillXpById.c2).research;
    const r = step(ready);
    expect(eventsOf(r.events, 'researchCompleted')).toHaveLength(1);
    expect(researchJob(r.world, 'c1')).toBeNull();
    expect(researchJob(r.world, 'c2')).toBeNull();
    expect(Object.keys(r.world.reservations).filter((k) => k.startsWith('bench:'))).toEqual([]);
    expect(must(r.world.skillXpById.c2).research).toBe(xp2);
    expect(r.world.research.progressById).toEqual({});
  });

  it('RES-12 setActiveResearch(null) cancels every research job; switching keeps the job and accrues to the new node', () => {
    const { world, benchIds } = lab();
    const id = must(benchIds[0]);
    const w = working(world);
    const switched = step(w, [{ type: 'setActiveResearch', nodeId: ROOT2 }]).world;
    expect(must(researchJob(switched)).benchId).toBe(id);
    expect(switched.research.progressById[ROOT2] ?? 0).toBeGreaterThan(0);
    expect(switched.research.progressById[ROOT]).toBe(w.research.progressById[ROOT]);
    const cleared = step(switched, [{ type: 'setActiveResearch', nodeId: null }]).world;
    expect(researchJob(cleared)).toBeNull();
    expect(cleared.reservations[benchKey(id)]).toBeUndefined();
    expect(cleared.research.progressById[ROOT2]).toBe(switched.research.progressById[ROOT2]);
  });

  it('WLD-114 work-tick guard (1B): buildingsById[job.benchId] missing -> cancelJob at once, no RP, no XP', () => {
    const { world, benchIds } = lab();
    const id = must(benchIds[0]);
    const w = working(world);
    const { [id]: _gone, ...rest } = w.map.buildingsById;
    const broken: WorldState = { ...w, map: { ...w.map, buildingsById: rest } };
    const r = step(broken).world;
    expect(researchJob(r)).toBeNull();
    expect(r.reservations[benchKey(id)]).toBeUndefined();
    expect(r.research.progressById[ROOT]).toBe(w.research.progressById[ROOT]);
    expect(must(r.skillXpById.c1).research).toBe(must(w.skillXpById.c1).research);
  });
});

// ---------------------------------------------------------------------------
// W2-4.5 ① a completed demolition (WLD-47 / MAP-26) removes the building and, in the same tick, every job aimed at it
// (repair / refuel / cook / sleep bedId / research benchId -> cancelJob, WLD-51) and its billsByBuildingId entry;
// sleepWork also guards a missing bed. Red until phase 2.
// ---------------------------------------------------------------------------

describe('W2-4.5 ① demolition leaves no ghost jobs, reservations or bills', () => {
  const DEMOLISH = cfg.work.designationWork.demolish;
  const RESEARCH = cfg.work.research.workType;
  const COOKING = cfg.work.cooking.workType;
  const ROOT = must(
    RESEARCH_NODE_IDS.find((id) => cfg.research.nodes[id].prerequisites.length === 0 && !cfg.research.nodes[id].milestoneLocked),
  );
  const jobOf = (w: WorldState, id: ColonistId = 'c1'): Job | null => w.jobById[id] ?? null;
  /** c2 alone demolishes: the demolish work type only, skilled (everything else of c2 off). */
  const withDemolisher = (w: WorldState): WorldState =>
    withSkill(withPriorities(withoutWork(w, ['c2']), { [DEMOLISH.workType]: 1 }, ['c2']), 'c2', DEMOLISH.skill, { level: 10 });
  /** Designates the building and runs until its demolition completes; the world is the end of that very tick. */
  const demolishNow = (w: WorldState, id: number): { world: WorldState; events: SimEvent[] } => {
    const anchor = toTilePos(WIDTH, must(w.map.buildingsById[id]).anchorTile);
    const r = runUntil(
      w,
      (_x, ev) => eventsOf(ev, 'harvestCompleted').some((e) => e.payload.designation === 'demolish'),
      8000,
      [{ type: 'designateHarvest', designation: 'demolish', tiles: [anchor] }],
    );
    expect(r.world.map.buildingsById[id]).toBeUndefined();
    return r;
  };
  /** Jobs and reservation keys still naming building `id` (WLD-40 keys + the job fields that point at a building). */
  const ghostsOf = (w: WorldState, id: number): string[] => {
    const out: string[] = [];
    for (const cid of w.colonistIds) {
      const j = jobOf(w, cid);
      if (j === null) continue;
      if ((j.kind === 'repair' || j.kind === 'refuel' || j.kind === 'cook') && j.buildingId === id) out.push(`${cid}:${j.kind}`);
      if (j.kind === 'sleep' && j.bedId === id) out.push(`${cid}:sleep`);
      if (j.kind === 'research' && j.benchId === id) out.push(`${cid}:research`);
    }
    for (const key of Object.keys(w.reservations)) {
      if (/^(bed|bench|stove|repair|refuel):/.test(key) && key.endsWith(`:${id}`)) out.push(key);
    }
    return out;
  };

  it('a bed demolished under its sleeper: the sleep job and bed:<id> end in the completion tick', () => {
    const b = withBuildings(withoutWork(W0, ['c1', 'c3']), [{ kind: 'bed', pos: at(2, -3) }]);
    const bedId = must(b.ids[0]);
    const tired = withNeeds(b.world, { rest: cfg.needs.rest.sleepAtOrBelow - 5 }, ['c1']);
    const asleep = runUntil(tired, (x) => {
      const j = jobOf(x);
      return j?.kind === 'sleep' && j.stage === 'sleep';
    }, 300).world;
    expect(asleep.reservations[`bed:${bedId}`]).toBe('c1');
    const r = demolishNow(withDemolisher(asleep), bedId);
    expect(ghostsOf(r.world, bedId)).toEqual([]);
    expectReservationInvariant(r.world);
  });

  it('a research bench demolished during a session: the research job and bench:<id> end in the completion tick', () => {
    let w = withPriorities(withoutWork(W0, ['c1', 'c3']), { [RESEARCH]: 1 }, ['c1']);
    const b = withBuildings(w, [{ kind: 'researchBench', pos: at(3, 2) }]);
    const benchId = must(b.ids[0]);
    w = withResearch(b.world, { activeId: ROOT });
    const working = runUntil(w, (x) => {
      const j = jobOf(x);
      return j?.kind === 'research' && j.stage === 'work';
    }, 900).world;
    const r = demolishNow(withDemolisher(working), benchId);
    expect(ghostsOf(r.world, benchId)).toEqual([]);
    expectReservationInvariant(r.world);
  });

  it('a stove demolished while cooking: the cook job, stove:<id> and its billsByBuildingId entry go; fetched food is dropped', () => {
    let w = withPriorities(withoutWork(W0, ['c1', 'c3']), { [COOKING]: 1 }, ['c1']);
    w = withBuilt(w, 'wire', [at(1, 0)], false);
    const b = withBuildings(w, [{ kind: 'electricStove', pos: at(2, 0) }]);
    const stoveId = must(b.ids[0]);
    w = withStorage(b.world, { rice: 10 });
    const cooking = runUntil(w, (x) => jobOf(x)?.kind === 'cook', 600, [
      { type: 'addBill', buildingId: stoveId, recipe: 'simpleMeal', mode: 'forever', target: 0 },
    ]).world;
    expect(cooking.billsByBuildingId[String(stoveId)]).toHaveLength(1);
    const r = demolishNow(withDemolisher(cooking), stoveId);
    expect(ghostsOf(r.world, stoveId)).toEqual([]);
    expect(r.world.billsByBuildingId[String(stoveId)]).toBeUndefined();
    expect(Object.keys(r.world.billsByBuildingId)).not.toContain(String(stoveId));
    // WLD-109: rice already picked up is dropped, never lost (10 = shelter + ground + carried + cooked or failed uses)
    const used = eventsOf(r.events, 'mealCooked').length + eventsOf(r.events, 'cookingFailed').length;
    const rice =
      (r.world.storage.rice ?? 0) +
      Object.values(r.world.items).reduce((s, it) => s + (it.itemKind === 'rice' ? it.amount : 0), 0) +
      Object.values(r.world.carryById).reduce((s, c) => s + (c !== null && c.itemKind === 'rice' ? c.amount : 0), 0);
    expect(rice + used * cfg.food.recipes.simpleMeal.ingredients.count).toBe(10);
    expectReservationInvariant(r.world);
  });

  it('an idle stove with bills demolished: its billsByBuildingId entry is deleted (no orphan bills in the save)', () => {
    const b = withBuildings(withoutWork(W0, ['c1', 'c3']), [{ kind: 'electricStove', pos: at(2, 0) }]); // unwired: no cook
    const stoveId = must(b.ids[0]);
    const billed = step(b.world, [
      { type: 'addBill', buildingId: stoveId, recipe: 'simpleMeal', mode: 'forever', target: 0 },
      { type: 'addBill', buildingId: stoveId, recipe: 'fineMeal', mode: 'doX', target: 2 },
    ]).world;
    expect(billed.billsByBuildingId[String(stoveId)]).toHaveLength(2);
    const r = demolishNow(withDemolisher(billed), stoveId);
    expect(r.world.billsByBuildingId[String(stoveId)]).toBeUndefined();
  });

  it('sleepWork guard: a bed that vanished without a demolition job (direct map edit) cancels the sleep at its next tick', () => {
    const b = withBuildings(withoutWork(W0, W0.colonistIds), [{ kind: 'bed', pos: at(2, -3) }]);
    const bedId = must(b.ids[0]);
    const tired = withNeeds(b.world, { rest: cfg.needs.rest.sleepAtOrBelow - 5 }, ['c1']);
    const asleep = runUntil(tired, (x) => {
      const j = jobOf(x);
      return j?.kind === 'sleep' && j.stage === 'sleep';
    }, 300).world;
    const r = step(withDemolished(asleep, bedId)).world;
    expect(ghostsOf(r, bedId)).toEqual([]);
    expectReservationInvariant(r);
  });
});
