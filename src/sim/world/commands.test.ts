import { describe, expect, it } from 'vitest';
import { WORLD_CONFIG } from '../../data/worldConfig';
import {
  addBlueprintWork,
  addDelivery,
  blueprintKey,
  completeBlueprint,
  computeRooms,
  deleteZone,
  getBuildingFootprint,
  placeBuildingBlueprint,
  setZoneSettings,
  toTilePos,
} from '../map';
import type { BuildingKindId } from '../map';
import { RESEARCH_NODE_IDS } from '../research/types';
import type { ResearchNodeId } from '../research/types';
import {
  buildNav,
} from './index';
import { WORK_TYPE_IDS } from './types';
import type { ColonistId, Job, SimCommand, SimEvent, WorkPriorities, WorldState } from './types';
import {
  CLEAN,
  HATCH,
  W0,
  WIDTH,
  at,
  centerOf,
  cfg,
  eventsOf,
  expectReservationInvariant,
  idxOf,
  manhattan,
  nearestTree,
  must,
  noIds,
  run,
  runUntil,
  step,
  tileOfColonist,
  withBuildings,
  withBuilt,
  withItem,
  withPriorities,
  withResearch,
  withStorage,
  withZone,
  withoutWork,
} from './testHelpers';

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


// ---------------------------------------------------------------------------
// W2-3 AI-10 / AI-11 work priority and schedule preset commands
// ---------------------------------------------------------------------------

describe('AI-10 setWorkPriority', () => {
  const rejections = (events: readonly SimEvent[]): string[][] =>
    eventsOf(events, 'commandRejected').map((e) => [e.payload.command, e.payload.reason]);

  it('AI-10 success writes workPrioritiesById[id][workType]; the other colonists and columns are kept', () => {
    const r = step(W0, [{ type: 'setWorkPriority', colonistId: 'c1', workType: 'cooking', priority: 1 }]);
    expect(rejections(r.events)).toEqual([]);
    expect(r.world.workPrioritiesById.c1).toEqual({ ...must(W0.workPrioritiesById.c1), cooking: 1 });
    expect(r.world.workPrioritiesById.c2).toBe(W0.workPrioritiesById.c2);
    expect(r.world.workPrioritiesById.c3).toBe(W0.workPrioritiesById.c3);
  });

  it('AI-10 the same value again = the same table object and no event', () => {
    const same = must(W0.workPrioritiesById.c1).growing;
    const r = step(W0, [{ type: 'setWorkPriority', colonistId: 'c1', workType: 'growing', priority: same }]);
    expect(r.events).toEqual([]);
    expect(r.world.workPrioritiesById).toBe(W0.workPrioritiesById);
  });

  it('AI-10 every integer in priorityRange is accepted; locked columns (research) and firefighting are accepted too', () => {
    const { min, max } = cfg.work.priorityRange;
    let w = W0;
    for (let p = min; p <= max; p++) {
      const r = step(w, [{ type: 'setWorkPriority', colonistId: 'c2', workType: 'research', priority: p }]);
      expect(rejections(r.events), String(p)).toEqual([]);
      expect(r.world.workPrioritiesById.c2?.research).toBe(p);
      w = r.world;
    }
    const fire = step(W0, [{ type: 'setWorkPriority', colonistId: 'c2', workType: 'firefighting', priority: 1 }]);
    expect(fire.world.workPrioritiesById.c2?.firefighting).toBe(1);
    for (const t of WORK_TYPE_IDS) {
      const r = step(W0, [{ type: 'setWorkPriority', colonistId: 'c3', workType: t, priority: max }]);
      expect(rejections(r.events), t).toEqual([]);
    }
  });

  it('AI-10 rejection order: unknownColonist -> invalidWorkType -> invalidPriority (non-integer / out of range / NaN); state unchanged', () => {
    const { min, max } = cfg.work.priorityRange;
    const r = step(W0, [
      { type: 'setWorkPriority', colonistId: 'c9', workType: 'mopping' as never, priority: 99 },
      { type: 'setWorkPriority', colonistId: 'c1', workType: 'mopping' as never, priority: 99 },
      { type: 'setWorkPriority', colonistId: 'c1', workType: 'cooking', priority: max + 1 },
      { type: 'setWorkPriority', colonistId: 'c1', workType: 'cooking', priority: min - 1 },
      { type: 'setWorkPriority', colonistId: 'c1', workType: 'cooking', priority: 1.5 },
      { type: 'setWorkPriority', colonistId: 'c1', workType: 'cooking', priority: Number.NaN },
      { type: 'setWorkPriority', colonistId: 'c1', workType: 'cooking', priority: Number.POSITIVE_INFINITY },
    ]);
    expect(rejections(r.events)).toEqual([
      ['setWorkPriority', 'unknownColonist'],
      ['setWorkPriority', 'invalidWorkType'],
      ['setWorkPriority', 'invalidPriority'],
      ['setWorkPriority', 'invalidPriority'],
      ['setWorkPriority', 'invalidPriority'],
      ['setWorkPriority', 'invalidPriority'],
      ['setWorkPriority', 'invalidPriority'],
    ]);
    expect(r.world.workPrioritiesById).toBe(W0.workPrioritiesById);
  });

  it('AI-10 priority 0 on the column of the current job cancels it in the same step (harvest = growing; designation kept)', () => {
    const tree = nearestTree(W0.map);
    const solo = withPriorities(W0, { growing: 0 }, ['c2', 'c3']);
    const w1 = step(solo, [{ type: 'designateHarvest', designation: 'chop', tiles: [tree] }]).world;
    expect(w1.jobById.c1).toMatchObject({ kind: 'harvest', target: idxOf(tree) });
    const r = step(w1, [{ type: 'setWorkPriority', colonistId: 'c1', workType: 'growing', priority: 0 }]);
    expect(rejections(r.events)).toEqual([]);
    expect(r.world.jobById.c1).toBeNull();
    expect(r.world.reservations).toEqual({});
    expect(Object.keys(r.world.map.designations)).toEqual(Object.keys(w1.map.designations));
  });

  it('AI-10 another column, or a non-zero priority on the same column, keeps the running job', () => {
    const tree = nearestTree(W0.map);
    const solo = withPriorities(W0, { growing: 0 }, ['c2', 'c3']);
    const w1 = step(solo, [{ type: 'designateHarvest', designation: 'chop', tiles: [tree] }]).world;
    const key = w1.jobById.c1?.reservedKey;
    const other = step(w1, [{ type: 'setWorkPriority', colonistId: 'c1', workType: 'cooking', priority: 0 }]).world;
    expect(other.jobById.c1).toMatchObject({ kind: 'harvest', reservedKey: key });
    const lower = step(w1, [{ type: 'setWorkPriority', colonistId: 'c1', workType: 'growing', priority: 4 }]).world;
    expect(lower.jobById.c1).toMatchObject({ kind: 'harvest', reservedKey: key });
  });

  it('AI-10 priority 0 cancels even an AI-23 protected stage (haul toStorage): the load drops on the colonist tile', () => {
    const tile = idxOf(at(3, 0));
    const solo = withPriorities(withItem(W0, 'stone', 10, tile), { hauling: 0 }, ['c2', 'c3']);
    const loaded = runUntil(solo, (cur) => cur.carryById.c1 !== null, 100).world;
    expect(loaded.jobById.c1).toMatchObject({ kind: 'haul', stage: 'toStorage' });
    const r = step(loaded, [{ type: 'setWorkPriority', colonistId: 'c1', workType: 'hauling', priority: 0 }]);
    expect(r.world.jobById.c1).toBeNull();
    expect(r.world.carryById.c1).toBeNull();
    const here = tileOfColonist(r.world, 'c1');
    expect(Object.values(r.world.items).filter((i) => i.tile === here && i.itemKind === 'stone').map((i) => i.amount)).toEqual([10]);
  });
});

describe('AI-11 setSchedulePreset', () => {
  it('AI-11 success always writes an entry; the same stored value again = the same table and no event', () => {
    expect(W0.schedulePresetById).toEqual({});
    const night = step(W0, [{ type: 'setSchedulePreset', colonistId: 'c1', preset: 'nightShift' }]);
    expect(eventsOf(night.events, 'commandRejected')).toEqual([]);
    expect(night.world.schedulePresetById).toEqual({ c1: 'nightShift' });
    const again = step(night.world, [{ type: 'setSchedulePreset', colonistId: 'c1', preset: 'nightShift' }]);
    expect(again.events).toEqual([]);
    expect(again.world.schedulePresetById).toBe(night.world.schedulePresetById);
    // The default preset is written explicitly too (sparse table, AI-02).
    const std = step(W0, [{ type: 'setSchedulePreset', colonistId: 'c2', preset: cfg.ai.defaultPreset }]);
    expect(std.world.schedulePresetById).toEqual({ c2: cfg.ai.defaultPreset });
  });

  it('AI-11 rejection order: unknownColonist -> invalidSchedulePreset; state unchanged', () => {
    const r = step(W0, [
      { type: 'setSchedulePreset', colonistId: 'c9', preset: 'siesta' as never },
      { type: 'setSchedulePreset', colonistId: 'c1', preset: 'siesta' as never },
    ]);
    expect(eventsOf(r.events, 'commandRejected').map((e) => [e.payload.command, e.payload.reason])).toEqual([
      ['setSchedulePreset', 'unknownColonist'],
      ['setSchedulePreset', 'invalidSchedulePreset'],
    ]);
    expect(r.world.schedulePresetById).toBe(W0.schedulePresetById);
  });

  it('AI-11 a running job is not touched by a preset change', () => {
    const tree = nearestTree(W0.map);
    const solo = withPriorities(W0, { growing: 0 }, ['c2', 'c3']);
    const w1 = step(solo, [{ type: 'designateHarvest', designation: 'chop', tiles: [tree] }]).world;
    const r = step(w1, [{ type: 'setSchedulePreset', colonistId: 'c1', preset: 'emergencyWork' }]);
    expect(r.world.jobById.c1).toMatchObject({ kind: 'harvest', reservedKey: w1.jobById.c1?.reservedKey });
  });
});

// ---------------------------------------------------------------------------
// W2-4 research commands (RES-12/13), placement guard (WLD-115), bill order / mode commands (OQ-127, RES-41)
// ---------------------------------------------------------------------------

const NODES = cfg.research.nodes;
const nodeWhere = (pred: (id: ResearchNodeId) => boolean): ResearchNodeId => must(RESEARCH_NODE_IDS.find(pred));
/** A node with no prerequisite and no milestone lock (selectable at start). */
const ROOT = nodeWhere((id) => NODES[id].prerequisites.length === 0 && !NODES[id].milestoneLocked);
const ROOT2 = nodeWhere((id) => id !== ROOT && NODES[id].prerequisites.length === 0 && !NODES[id].milestoneLocked);
/** A milestone-locked node whose prerequisites are missing at start (lockedByMilestone must win, RES-12 order). */
const MILESTONE = nodeWhere((id) => NODES[id].milestoneLocked && NODES[id].prerequisites.length > 0);
/** A selectable-later node (prerequisites, no milestone lock). */
const CHILD = nodeWhere((id) => !NODES[id].milestoneLocked && NODES[id].prerequisites.length > 0);
const rejections = (events: readonly SimEvent[]): [string, string][] =>
  eventsOf(events, 'commandRejected').map((e) => [e.payload.command, e.payload.reason]);
/** Paused: commands still apply (WLD-10) but nothing else moves, so unchanged parts keep their identity. */
const PAUSED = step(W0, [{ type: 'togglePause' }]).world;

describe('RES-12 setActiveResearch (W2-4)', () => {
  it('RES-10 / WLD-20 a new world has no research (fixture check)', () => {
    expect(W0.research).toEqual({ completed: [], progressById: {}, activeId: null });
  });

  it('RES-12 selects an available node; the same node again = the same research object and no event', () => {
    const r = step(PAUSED, [{ type: 'setActiveResearch', nodeId: ROOT }]);
    expect(r.world.research).toEqual({ completed: [], progressById: {}, activeId: ROOT });
    expect(r.events).toEqual([]);
    const again = step(r.world, [{ type: 'setActiveResearch', nodeId: ROOT }]);
    expect(again.world.research).toBe(r.world.research);
    expect(again.events).toEqual([]);
  });

  it('RES-12 switching keeps every node RP (progressById untouched); null clears; null again = same object', () => {
    const w = withResearch(PAUSED, { activeId: ROOT, progressById: { [ROOT]: 1.5, [ROOT2]: 2.25 } });
    const switched = step(w, [{ type: 'setActiveResearch', nodeId: ROOT2 }]).world;
    expect(switched.research.activeId).toBe(ROOT2);
    expect(switched.research.progressById).toEqual({ [ROOT]: 1.5, [ROOT2]: 2.25 });
    const cleared = step(switched, [{ type: 'setActiveResearch', nodeId: null }]).world;
    expect(cleared.research).toEqual({ completed: [], progressById: { [ROOT]: 1.5, [ROOT2]: 2.25 }, activeId: null });
    expect(step(cleared, [{ type: 'setActiveResearch', nodeId: null }]).world.research).toBe(cleared.research);
  });

  it('RES-12 rejection order unknownResearch -> alreadyResearched -> lockedByMilestone -> prerequisitesMissing; state unchanged', () => {
    const w = withResearch(PAUSED, { completed: [ROOT] });
    const r = step(w, [
      { type: 'setActiveResearch', nodeId: 'nope' as unknown as ResearchNodeId },
      { type: 'setActiveResearch', nodeId: ROOT },
      { type: 'setActiveResearch', nodeId: MILESTONE },
      { type: 'setActiveResearch', nodeId: CHILD },
    ]);
    expect(rejections(r.events)).toEqual([
      ['setActiveResearch', 'unknownResearch'],
      ['setActiveResearch', 'alreadyResearched'],
      ['setActiveResearch', 'lockedByMilestone'],
      ['setActiveResearch', 'prerequisitesMissing'],
    ]);
    expect(eventsOf(r.events, 'commandRejected').every((e) => e.causeKey === 'system')).toBe(true);
    expect(r.world.research).toBe(w.research);
    // alreadyResearched is judged before lockedByMilestone (a completed milestone node, e.g. after week 4)
    const done = withResearch(PAUSED, { completed: [MILESTONE] });
    expect(rejections(step(done, [{ type: 'setActiveResearch', nodeId: MILESTONE }]).events)).toEqual([
      ['setActiveResearch', 'alreadyResearched'],
    ]);
  });

  it('RES-12 a node becomes selectable once its prerequisites are completed', () => {
    const w = withResearch(PAUSED, { completed: [...NODES[CHILD].prerequisites] });
    const r = step(w, [{ type: 'setActiveResearch', nodeId: CHILD }]);
    expect(rejections(r.events)).toEqual([]);
    expect(r.world.research.activeId).toBe(CHILD);
  });
});

describe('RES-13 debugCompleteResearch (W2-4)', () => {
  it('RES-13 completes the active node: appended, progress entry deleted, active cleared, researchCompleted (labor)', () => {
    const w = withResearch(PAUSED, { activeId: ROOT, progressById: { [ROOT]: 3, [ROOT2]: 4 } });
    const r = step(w, [{ type: 'debugCompleteResearch', nodeId: ROOT }]);
    expect(r.world.research).toEqual({ completed: [ROOT], progressById: { [ROOT2]: 4 }, activeId: null });
    expect(noIds(eventsOf(r.events, 'researchCompleted'))).toEqual([
      { tick: w.tick, kind: 'researchCompleted', causeKey: 'labor', payload: { nodeId: ROOT } },
    ]);
  });

  it('RES-13 completing another node keeps the active one; completion order is kept', () => {
    const w = withResearch(PAUSED, { activeId: ROOT });
    const r = step(w, [
      { type: 'debugCompleteResearch', nodeId: ROOT2 },
      { type: 'debugCompleteResearch', nodeId: ROOT },
    ]);
    expect(r.world.research.completed).toEqual([ROOT2, ROOT]);
    expect(r.world.research.activeId).toBeNull();
    expect(eventsOf(r.events, 'researchCompleted').map((e) => e.payload.nodeId)).toEqual([ROOT2, ROOT]);
  });

  it('RES-13 same rejection order as RES-12; nothing completed', () => {
    const w = withResearch(PAUSED, { completed: [ROOT] });
    const r = step(w, [
      { type: 'debugCompleteResearch', nodeId: 'nope' as unknown as ResearchNodeId },
      { type: 'debugCompleteResearch', nodeId: ROOT },
      { type: 'debugCompleteResearch', nodeId: MILESTONE },
      { type: 'debugCompleteResearch', nodeId: CHILD },
    ]);
    expect(rejections(r.events)).toEqual([
      ['debugCompleteResearch', 'unknownResearch'],
      ['debugCompleteResearch', 'alreadyResearched'],
      ['debugCompleteResearch', 'lockedByMilestone'],
      ['debugCompleteResearch', 'prerequisitesMissing'],
    ]);
    expect(r.world.research).toBe(w.research);
    expect(eventsOf(r.events, 'researchCompleted')).toEqual([]);
  });
});

describe('WLD-115 placeBuilding research guard (command front, before MAP-53)', () => {
  const kinds = Object.keys(cfg.build.buildings) as BuildingKindId[];
  /** A research-locked kind whose required node has no prerequisite (debug-completable at start). */
  const LOCKED = must(
    kinds.find((k) => {
      const req = cfg.build.buildings[k].requiredResearch;
      return req !== null && (RESEARCH_NODE_IDS as readonly string[]).includes(req) && NODES[req as ResearchNodeId].prerequisites.length === 0;
    }),
  );
  const REQ = cfg.build.buildings[LOCKED].requiredResearch as ResearchNodeId;
  const FREE = must(kinds.find((k) => cfg.build.buildings[k].requiredResearch === null && cfg.build.buildings[k].size.w > 1));
  const spot = at(2, 1);

  it('RES-14 config invariant: every requiredResearch is null or a node id (fixture check)', () => {
    for (const k of kinds) {
      const req = cfg.build.buildings[k].requiredResearch;
      if (req !== null) expect(RESEARCH_NODE_IDS as readonly string[]).toContain(req);
    }
  });

  it('WLD-115 a locked kind: buildingRejected researchLocked (labor), the map is untouched (same object)', () => {
    const r = step(PAUSED, [{ type: 'placeBuilding', building: LOCKED, ...spot, rotation: 0 }]);
    expect(noIds(r.events)).toEqual([
      {
        tick: PAUSED.tick,
        kind: 'buildingRejected',
        causeKey: 'labor',
        payload: { building: LOCKED, ...spot, rotation: 0, reason: 'researchLocked' },
      },
    ]);
    expect(r.world.map).toBe(PAUSED.map);
  });

  it('WLD-115 researchLocked is reported before every map reason (out of bounds, bad rotation, occupied)', () => {
    const r = step(PAUSED, [
      { type: 'placeBuilding', building: LOCKED, x: -1, y: 0, rotation: 0 },
      { type: 'placeBuilding', building: LOCKED, ...spot, rotation: 7 as never },
      { type: 'placeBuilding', building: LOCKED, ...HATCH, rotation: 0 },
    ]);
    expect(eventsOf(r.events, 'buildingRejected').map((e) => e.payload.reason)).toEqual([
      'researchLocked',
      'researchLocked',
      'researchLocked',
    ]);
    expect(r.world.map).toBe(PAUSED.map);
  });

  it('WLD-115 once the node is completed the same placement succeeds; unlocked kinds are never checked', () => {
    const unlocked = step(PAUSED, [{ type: 'debugCompleteResearch', nodeId: REQ }]).world;
    const r = step(unlocked, [{ type: 'placeBuilding', building: LOCKED, ...spot, rotation: 0 }]);
    expect(eventsOf(r.events, 'buildingRejected')).toEqual([]);
    expect(eventsOf(r.events, 'blueprintPlaced').map((e) => e.payload.structure)).toEqual([LOCKED]);
    const free = step(PAUSED, [{ type: 'placeBuilding', building: FREE, ...spot, rotation: 0 }]);
    expect(eventsOf(free.events, 'blueprintPlaced').map((e) => e.payload.structure)).toEqual([FREE]);
  });

  it('RES-14 no retroactive check: a locked-kind building / blueprint that already exists stays and can still be cancelled', () => {
    // built directly at map level (as an older save would hold it)
    const built = withBuildings(PAUSED, [{ kind: LOCKED, pos: spot }]);
    const r = step(built.world, [{ type: 'setActiveResearch', nodeId: ROOT }]);
    expect(r.world.map.buildingsById[must(built.ids[0])]?.kind).toBe(LOCKED);
    // a blueprint placed while unlocked, then cancelled: no research check on cancel
    const unlocked = step(PAUSED, [{ type: 'debugCompleteResearch', nodeId: REQ }]).world;
    const placed = step(unlocked, [{ type: 'placeBuilding', building: LOCKED, ...spot, rotation: 0 }]).world;
    const relocked = withResearch(placed, { completed: [] });
    const cancelled = step(relocked, [{ type: 'cancelBlueprints', tiles: [spot] }]);
    expect(eventsOf(cancelled.events, 'buildingRejected')).toEqual([]);
    expect(Object.keys(cancelled.world.map.blueprints)).toEqual([]);
  });
});

describe('OQ-127 / RES-41 setBillMode and moveBill (W2-4 1B)', () => {
  /** A stove east of the hatch (built at map level — WLD-115 guards commands only), c1 alone at work. */
  const stove = (wired = false): { world: WorldState; stoveId: number } => {
    const others: ColonistId[] = W0.colonistIds.filter((id) => id !== 'c1');
    const base = withoutWork(wired ? withBuilt(W0, 'wire', [at(1, 0)], false) : W0, others);
    const b = withBuildings(base, [{ kind: 'electricStove', pos: at(2, 0) }]);
    return { world: b.world, stoveId: must(b.ids[0]) };
  };
  const billsOf = (w: WorldState, id: number) => w.billsByBuildingId[String(id)] ?? [];
  const withThreeBills = (): { world: WorldState; stoveId: number } => {
    const { world, stoveId } = stove();
    const paused = step(world, [{ type: 'togglePause' }]).world;
    const r = step(paused, [
      { type: 'addBill', buildingId: stoveId, recipe: 'simpleMeal', mode: 'doX', target: 1 },
      { type: 'addBill', buildingId: stoveId, recipe: 'simpleMeal', mode: 'doX', target: 2 },
      { type: 'addBill', buildingId: stoveId, recipe: 'fineMeal', mode: 'doX', target: 3 },
    ]);
    return { world: r.world, stoveId };
  };
  const ids = (w: WorldState, id: number): number[] => billsOf(w, id).map((b) => b.id);

  it('setBillMode replaces mode and target together; id, recipe and done are kept', () => {
    const { world, stoveId } = withThreeBills();
    const bills = billsOf(world, stoveId);
    const withDone = {
      ...world,
      billsByBuildingId: { ...world.billsByBuildingId, [String(stoveId)]: bills.map((b) => (b.id === 2 ? { ...b, done: 1 } : b)) },
    };
    const r = step(withDone, [
      { type: 'setBillMode', buildingId: stoveId, billId: 2, mode: 'doUntilX', target: 5 },
      { type: 'setBillMode', buildingId: stoveId, billId: 3, mode: 'forever', target: 0 },
    ]);
    expect(rejections(r.events)).toEqual([]);
    expect(billsOf(r.world, stoveId)).toEqual([
      must(bills[0]),
      { id: 2, recipe: 'simpleMeal', mode: 'doUntilX', target: 5, done: 1 },
      { id: 3, recipe: 'fineMeal', mode: 'forever', target: 0, done: 0 },
    ]);
  });

  it('setBillMode with the same mode and target = the same bills table object and no event', () => {
    const { world, stoveId } = withThreeBills();
    const r = step(world, [{ type: 'setBillMode', buildingId: stoveId, billId: 1, mode: 'doX', target: 1 }]);
    expect(r.events).toEqual([]);
    expect(r.world.billsByBuildingId).toBe(world.billsByBuildingId);
  });

  it('setBillMode rejection order unknownBuilding -> unknownBill -> invalidBill (FOOD-32 isValidBill); state unchanged', () => {
    const { world, stoveId } = withThreeBills();
    const r = step(world, [
      { type: 'setBillMode', buildingId: 999, billId: 7, mode: 'doX', target: 0 },
      { type: 'setBillMode', buildingId: stoveId, billId: 7, mode: 'doX', target: 0 },
      { type: 'setBillMode', buildingId: stoveId, billId: 1, mode: 'doX', target: 0 },
      { type: 'setBillMode', buildingId: stoveId, billId: 1, mode: 'forever', target: 3 },
      { type: 'setBillMode', buildingId: stoveId, billId: 1, mode: 'doUntilX', target: cfg.food.cooking.maxTarget + 1 },
      { type: 'setBillMode', buildingId: stoveId, billId: 1, mode: 'sometimes' as never, target: 1 },
    ]);
    expect(rejections(r.events)).toEqual([
      ['setBillMode', 'unknownBuilding'],
      ['setBillMode', 'unknownBill'],
      ['setBillMode', 'invalidBill'],
      ['setBillMode', 'invalidBill'],
      ['setBillMode', 'invalidBill'],
      ['setBillMode', 'invalidBill'],
    ]);
    expect(r.world.billsByBuildingId).toBe(world.billsByBuildingId);
  });

  it('moveBill moves a bill to toIndex inside the same stove list (others keep their relative order)', () => {
    const { world, stoveId } = withThreeBills();
    expect(ids(world, stoveId)).toEqual([1, 2, 3]);
    expect(ids(step(world, [{ type: 'moveBill', buildingId: stoveId, billId: 3, toIndex: 0 }]).world, stoveId)).toEqual([3, 1, 2]);
    expect(ids(step(world, [{ type: 'moveBill', buildingId: stoveId, billId: 1, toIndex: 1 }]).world, stoveId)).toEqual([2, 1, 3]);
    expect(ids(step(world, [{ type: 'moveBill', buildingId: stoveId, billId: 1, toIndex: 2 }]).world, stoveId)).toEqual([2, 3, 1]);
    const moved = step(world, [{ type: 'moveBill', buildingId: stoveId, billId: 2, toIndex: 0 }]).world;
    expect(billsOf(moved, stoveId)).toEqual([must(billsOf(world, stoveId)[1]), must(billsOf(world, stoveId)[0]), must(billsOf(world, stoveId)[2])]);
  });

  it('moveBill clamps toIndex to 0 .. length - 1; the same resulting order = the same bills table object', () => {
    const { world, stoveId } = withThreeBills();
    expect(ids(step(world, [{ type: 'moveBill', buildingId: stoveId, billId: 1, toIndex: 99 }]).world, stoveId)).toEqual([2, 3, 1]);
    expect(ids(step(world, [{ type: 'moveBill', buildingId: stoveId, billId: 3, toIndex: -5 }]).world, stoveId)).toEqual([3, 1, 2]);
    const same = step(world, [
      { type: 'moveBill', buildingId: stoveId, billId: 1, toIndex: -5 },
      { type: 'moveBill', buildingId: stoveId, billId: 3, toIndex: 2 },
      { type: 'moveBill', buildingId: stoveId, billId: 2, toIndex: 1 },
    ]);
    expect(same.events).toEqual([]);
    expect(same.world.billsByBuildingId).toBe(world.billsByBuildingId);
  });

  it('moveBill rejection order unknownBuilding -> unknownBill -> invalidBill (non-integer toIndex); state unchanged', () => {
    const { world, stoveId } = withThreeBills();
    const r = step(world, [
      { type: 'moveBill', buildingId: 999, billId: 7, toIndex: 0.5 },
      { type: 'moveBill', buildingId: stoveId, billId: 7, toIndex: 0.5 },
      { type: 'moveBill', buildingId: stoveId, billId: 1, toIndex: 0.5 },
      { type: 'moveBill', buildingId: stoveId, billId: 1, toIndex: Number.NaN },
    ]);
    expect(rejections(r.events)).toEqual([
      ['moveBill', 'unknownBuilding'],
      ['moveBill', 'unknownBill'],
      ['moveBill', 'invalidBill'],
      ['moveBill', 'invalidBill'],
    ]);
    expect(r.world.billsByBuildingId).toBe(world.billsByBuildingId);
  });

  it('a running cook job is kept by setBillMode and moveBill (same billId, still cooking)', () => {
    const { world, stoveId } = stove(true);
    const w = withStorage(world, { rice: 10 });
    const cooking = runUntil(w, (x) => x.jobById.c1?.kind === 'cook', 3000, [
      { type: 'addBill', buildingId: stoveId, recipe: 'simpleMeal', mode: 'doX', target: 3 },
      { type: 'addBill', buildingId: stoveId, recipe: 'simpleMeal', mode: 'forever', target: 0 },
    ]).world;
    const job = cooking.jobById.c1;
    expect(job?.kind).toBe('cook');
    const r = step(cooking, [
      { type: 'setBillMode', buildingId: stoveId, billId: 1, mode: 'doUntilX', target: 4 },
      { type: 'moveBill', buildingId: stoveId, billId: 1, toIndex: 1 },
    ]);
    expect(rejections(r.events)).toEqual([]);
    const after = r.world.jobById.c1;
    expect(after?.kind).toBe('cook');
    if (after?.kind === 'cook' && job?.kind === 'cook') expect(after.billId).toBe(job.billId);
    expect(ids(r.world, stoveId)).toEqual([2, 1]);
  });
});

// ---------------------------------------------------------------------------
// W2-4.5 ② zone delete / tile removal / crop change cancels sow jobs aimed at tiles that are no longer a growing tile of
// the job's crop (stage 1, WLD-51), and sowWork re-checks it every work tick. Red until phase 2.
// ---------------------------------------------------------------------------

describe('W2-4.5 ② growing-zone edits cancel stale sow jobs (WLD-54 / WLD-108)', () => {
  const GROWING = cfg.work.growing.workType;
  const PAUSE: SimCommand = { type: 'togglePause' };
  const FIELD = [at(-4, -3), at(-3, -3)];
  type SowJob = Extract<Job, { kind: 'sow' }>;
  const sowJobs = (w: WorldState): { id: ColonistId; job: SowJob }[] =>
    w.colonistIds.flatMap((id) => {
      const j = w.jobById[id];
      return j !== null && j !== undefined && j.kind === 'sow' ? [{ id, job: j }] : [];
    });
  const cropKeys = (w: WorldState): string[] => Object.keys(w.reservations).filter((k) => k.startsWith('crop:'));
  /** c1 alone farms (growing only) a two-tile rice field west of the hatch; returned once c1 holds a sow job. */
  const farming = (): { world: WorldState; zoneId: number } => {
    const w0 = withPriorities(withoutWork(W0, W0.colonistIds), { [GROWING]: 1 }, ['c1']);
    const z = withZone(w0, { kind: 'growing', crop: 'rice' }, FIELD);
    return { world: runUntil(z.world, (x) => sowJobs(x).length > 0, 50).world, zoneId: z.zoneId };
  };

  it('deleteZone: the sow job on its tiles is cancelled in the command stage (crop:<tile> released), nothing is sown', () => {
    const { world, zoneId } = farming();
    const r = step(world, [PAUSE, { type: 'deleteZone', zoneId }]);
    expect(sowJobs(r.world)).toEqual([]);
    expect(cropKeys(r.world)).toEqual([]);
    expectReservationInvariant(r.world);
    const live = run(world, 600, [{ type: 'deleteZone', zoneId }]);
    expect(eventsOf(live.events, 'cropSown')).toEqual([]);
    expect(live.world.cropsByTile).toEqual({});
  });

  it('removeZoneTiles: only the sow job aimed at a removed tile is cancelled', () => {
    const { world, zoneId } = farming();
    const job = must(sowJobs(world)[0]).job;
    const r = step(world, [PAUSE, { type: 'removeZoneTiles', zoneId, tiles: [toTilePos(WIDTH, job.target)] }]);
    expect(sowJobs(r.world)).toEqual([]);
    expect(r.world.reservations[job.reservedKey]).toBeUndefined();
    const other = must(FIELD.find((p) => idxOf(p) !== job.target));
    const kept = step(world, [PAUSE, { type: 'removeZoneTiles', zoneId, tiles: [other] }]);
    expect(sowJobs(kept.world).map((s) => s.job)).toEqual([job]);
  });

  it('setZoneSettings: a crop change (or crop null) cancels sow jobs of the old crop; the same crop keeps them', () => {
    const { world, zoneId } = farming();
    for (const crop of ['sweetPotato', null] as const) {
      const r = step(world, [PAUSE, { type: 'setZoneSettings', zoneId, settings: { kind: 'growing', crop } }]);
      expect(sowJobs(r.world)).toEqual([]);
      expect(cropKeys(r.world)).toEqual([]);
      expectReservationInvariant(r.world);
    }
    const same = step(world, [PAUSE, { type: 'setZoneSettings', zoneId, settings: { kind: 'growing', crop: 'rice' } }]);
    expect(sowJobs(same.world)).toHaveLength(1);
  });

  it('sowWork guard: a target that stopped being a growing tile of job.crop (direct map edit) is cancelled, never sown', () => {
    const { world, zoneId } = farming();
    const working = runUntil(world, (x) => sowJobs(x)[0]?.job.stage === 'work', 600).world;
    const job = must(sowJobs(working)[0]).job;
    const edited: WorldState = { ...working, map: deleteZone(working.map, zoneId) };
    expect(sowJobs(step(edited).world)).toEqual([]); // cancelled at the next work tick
    const gone = run(edited, 3000);
    expect(eventsOf(gone.events, 'cropSown')).toEqual([]);
    expect(gone.world.cropsByTile[String(job.target)]).toBeUndefined();
    const recropped = step({ ...working, map: setZoneSettings(working.map, zoneId, { kind: 'growing', crop: 'sweetPotato' }) });
    expect(sowJobs(recropped.world).filter((s) => s.job.crop === 'rice')).toEqual([]);
    expect(eventsOf(recropped.events, 'cropSown')).toEqual([]);
  });
});
