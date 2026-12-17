/**
 * Overhaul R3 (docs/spec/foodLogistics.md — SSOT Q2 / Q9-4, DAG v2.1 PR-R3): 1×1 fields and racks, logistics plan A,
 * binary spoilage, the colony-wide 4-row meal target, the freezer cold hold, tile-module power, debris auto-clear guard.
 * R3 1B: RED until stage 2.
 */
import { describe, expect, it } from 'vitest';
import { buildCombatGrid } from '../combat';
import { RECIPE_IDS } from '../food/types';
import type { RecipeId } from '../food/types';
import type { ItemKindId } from '../items/types';
import { blueprintKey, getStructureHealthAt, placeBlueprints, toTilePos } from '../map';
import type { StructureKind, TileIndex, TilePos } from '../map';
import { emptyBuffer } from '../temp';
import type { TileBufferState } from '../temp/types';
import {
  computeShelfIndex,
  deserializeSave,
  getStorageRank,
  inProgressCookCount,
  isTileCooled,
  serializeWorld,
} from './index';
import type { ColonistId, Job, SimCommand, SimEvent, StoragePlace, WorldState } from './types';
import {
  HATCH,
  W0,
  WIDTH,
  at,
  cfg,
  eventsOf,
  expectReservationInvariant,
  idxOf,
  manhattan,
  must,
  run,
  runUntil,
  step,
  withBuilt,
  withBuildings,
  withItem,
  withPriorities,
  withSlots,
  withStorage,
  withoutRaids,
  withoutWork,
} from './testHelpers';

const tph = cfg.world.ticksPerGameHour;
const foodOffset = cfg.world.hourlyOffsets.food;
const rtStep = cfg.world.realtime.ticksPerStep;
const rules = cfg.world.storage;
const rt = { food: cfg.food, item: cfg.item };
const BASE = withoutRaids(W0);
const NO_MATERIALS = { wood: 0, stone: 0, steel: 0, parts: 0, textile: 0, emergencySmoke: 0 } as const;
/** An empty shelter, no raids. */
const EMPTY = withStorage(BASE, { ...NO_MATERIALS, preservedMeal: 0 });
const ZERO_TARGETS = { luxuryMeal: 0, fineMeal: 0, simpleMeal: 0, preservedMeal: 0 } as const;
const mealCmds = (t: Readonly<Partial<Record<RecipeId, number>>>): SimCommand[] =>
  RECIPE_IDS.map((meal) => ({ type: 'setMealTarget', meal, target: t[meal] ?? 0 }));
const until = (w: WorldState, tick: number): { world: WorldState; events: SimEvent[] } => run(w, tick - w.tick);
const others = (w: WorldState, keep: ColonistId = 'c1'): ColonistId[] => w.colonistIds.filter((id) => id !== keep);
const solo = (w: WorldState): WorldState => withoutWork(w, others(w));
const kindAt = (w: WorldState, p: TilePos): StructureKind | null => w.map.structures.building[idxOf(p)] ?? null;

/** `n` tiles in one row near the hatch on bare soil: no object, no structure on any layer, no blueprint / designation. */
function soilRow(w: WorldState, n: number, from = 4): TilePos[] {
  const free = (p: TilePos): boolean => {
    const i = idxOf(p);
    return (
      w.map.terrain[i] === 'soil' &&
      w.map.objects[i] === null &&
      (['building', 'floor', 'roof', 'wire'] as const).every((l) => (w.map.structures[l][i] ?? null) === null) &&
      w.map.designations[String(i)] === undefined &&
      Object.values(w.map.blueprints).every((b) => b.tile !== i)
    );
  };
  for (let r = from; r < 25; r++) {
    for (const dy of [r, -r]) {
      for (let dx = -12; dx <= 12 - n; dx++) {
        const row = Array.from({ length: n }, (_, k) => at(dx + k, dy));
        if (row.every(free)) return row;
      }
    }
  }
  throw new Error(`setup: no soil row of ${n}`);
}
/** The first tile near the hatch whose terrain is not soil and that holds nothing. */
function rockTile(w: WorldState): TilePos {
  const best: TileIndex[] = [];
  w.map.terrain.forEach((t, i) => {
    if (t !== 'soil' && w.map.objects[i] === null && (w.map.structures.building[i] ?? null) === null) best.push(i);
  });
  best.sort((a, b) => manhattan(a, w.map.hatchIndex) - manhattan(b, w.map.hatchIndex) || a - b);
  return toTilePos(WIDTH, must(best[0]));
}
/** A buffer with the given tile values (activeBits in step). */
function bufferOf(values: Readonly<Record<number, number>>): TileBufferState {
  const size = emptyBuffer(WIDTH * W0.map.height);
  const vals = new Float32Array(size.values.length);
  const bits = new Uint32Array(size.activeBits.length);
  for (const [k, v] of Object.entries(values)) {
    const t = Number(k);
    vals[t] = v;
    if (v > 0) bits[t >>> 5] = (bits[t >>> 5] ?? 0) | (1 << (t & 31));
  }
  return { values: vals, activeBits: bits };
}
/** Every haul / unload assignment while running: (tick, colonist, job). */
type LogisticsJob = Extract<Job, { kind: 'haul' | 'unload' }>;
function logisticsAssignments(start: WorldState, ticks: number): { world: WorldState; assigned: { tick: number; before: WorldState; job: LogisticsJob }[] } {
  let w = start;
  const assigned: { tick: number; before: WorldState; job: LogisticsJob }[] = [];
  for (let i = 0; i < ticks; i++) {
    const before = w;
    w = step(w).world;
    for (const id of w.colonistIds) {
      const job = w.jobById[id];
      const prev = before.jobById[id];
      if (job === null || job === undefined || (job.kind !== 'haul' && job.kind !== 'unload')) continue;
      const same =
        prev !== null &&
        prev !== undefined &&
        prev.kind === job.kind &&
        (job.kind === 'haul' ? prev.kind === 'haul' && prev.itemId === job.itemId : prev.kind === 'unload' && prev.tile === job.tile);
      if (!same) assigned.push({ tick: before.tick, before, job });
    }
  }
  return { world: w, assigned };
}
/** Source and destination places of a logistics assignment (evaluated on the world it was assigned from). */
function placesOf(before: WorldState, job: LogisticsJob): { kind: ItemKindId; src: StoragePlace; dest: StoragePlace } {
  if (job.kind === 'unload') return { kind: job.itemKind, src: { kind: 'storage' }, dest: { kind: 'tile', tile: job.tile } };
  const item = must(before.items[job.itemId]);
  const dest: StoragePlace = job.destination.kind === 'storage' ? { kind: 'storage' } : { kind: 'tile', tile: job.destination.tile };
  return { kind: item.itemKind, src: { kind: 'tile', tile: item.tile }, dest };
}
const isFreezer = (w: WorldState, p: StoragePlace): boolean =>
  p.kind === 'tile' && w.map.structures.building[p.tile] === 'freezerRack';

// ---------------------------------------------------------------------------
// Config spec (MAP-110 / PWR-60 / WLD-191) — the only place these values are pinned.
// ---------------------------------------------------------------------------

describe('MAP-110 R3 structure specs [F]/[T]', () => {
  const S = cfg.build.structures;
  it('fields: no maxHp, cost {}, work 0, passable, fieldSite, crop rice / sweetPotato, no power (DAG invariant ④)', () => {
    for (const [kind, crop] of [
      ['riceField', 'rice'],
      ['sweetPotatoField', 'sweetPotato'],
    ] as const) {
      const s = S[kind];
      expect(s.layer).toBe('building');
      expect(s.maxHp).toBeUndefined();
      expect(s.cost).toEqual({});
      expect(s.workTicks).toBe(0);
      expect(s.fieldSite).toBe(true);
      expect(s.crop).toBe(crop);
      expect(s.conductsPower ?? false).toBe(false);
      expect(s.shelf).toBeUndefined();
      expect(s.tilePower).toBeUndefined();
    }
  });

  it('racks: shelf ranks (storage 1/2, freezer 3/null + cooling), tile power (freezer 4 W priority key freezerRack, mushroom 10 W manual)', () => {
    expect(S.storageRack.shelf).toEqual({ perishableRank: 1, nonPerishableRank: 2, cooling: false });
    expect(S.freezerRack.shelf).toEqual({ perishableRank: 3, nonPerishableRank: null, cooling: true });
    expect(S.mushroomRack.shelf).toBeUndefined();
    expect(S.freezerRack.tilePower).toEqual({ demand: 4, shedKey: 'freezerRack', manualToggle: false });
    expect(S.mushroomRack.tilePower).toEqual({ demand: 10, shedKey: 'mushroomRack', manualToggle: true });
    expect(S.mushroomRack.crop).toBe('mushroom');
    expect([S.storageRack.roomFixture, S.freezerRack.roomFixture, S.mushroomRack.roomFixture]).toEqual(['other', 'freezerRack', 'other']);
    for (const k of ['storageRack', 'freezerRack', 'mushroomRack'] as const) expect(S[k].maxHp).toBeGreaterThan(0);
    expect(cfg.power.loadShed.priority.freezerRack).toBe(2);
    expect(cfg.power.loadShed.priority.mushroomRack).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// MAP-111 fields: instant placement, rejections, demolish, invariant ④.
// ---------------------------------------------------------------------------

describe('MAP-111 fields are placed at once (no blueprint, cost 0, work 0)', () => {
  it('placeBlueprints riceField on soil writes the structure the same tick; Undo removes it', () => {
    const tiles = soilRow(BASE, 3);
    const r = step(BASE, [{ type: 'placeBlueprints', structure: 'riceField', tiles }]);
    expect(eventsOf(r.events, 'blueprintRejected')).toEqual([]);
    for (const p of tiles) expect(kindAt(r.world, p)).toBe('riceField');
    expect(Object.keys(r.world.map.blueprints).filter((k) => tiles.some((p) => k === blueprintKey('building', idxOf(p))))).toEqual([]);
    expect(r.world.storage).toEqual(BASE.storage);
    // MAP-28 building-layer flags (raised by the placement itself; the step's stage 6 rebuild clears them).
    expect(placeBlueprints(BASE.map, 'riceField', tiles, cfg.map, cfg.build).map.dirtyFlags.nav).toBe(true);
    const undone = step(r.world, [{ type: 'undoLastPlacement' }]).world;
    for (const p of tiles) expect(kindAt(undone, p)).toBeNull();
  });

  it('fieldSiteInvalid: non-soil terrain, a floor under it, a roof blueprint over it; the other way round a floor blueprint on a field', () => {
    const rock = rockTile(BASE);
    const [floored, roofed, field] = soilRow(BASE, 3);
    let w = withBuilt(BASE, 'floor', [must(floored)], false);
    // a roof blueprint over the tile (written directly: an unsupported roof could not be placed on open soil)
    const roofKey = blueprintKey('roof', idxOf(must(roofed)));
    w = { ...w, map: { ...w.map, blueprints: { ...w.map.blueprints, [roofKey]: { kind: 'roof', tile: idxOf(must(roofed)), rotation: 0, delivered: {}, workDone: 0 } } } };
    w = withBuilt(w, 'riceField', [must(field)], false);
    const r = step(w, [
      { type: 'placeBlueprints', structure: 'riceField', tiles: [rock] },
      { type: 'placeBlueprints', structure: 'riceField', tiles: [must(floored)] },
      { type: 'placeBlueprints', structure: 'sweetPotatoField', tiles: [must(roofed)] },
      { type: 'placeBlueprints', structure: 'floor', tiles: [must(field)] },
    ]);
    expect(eventsOf(r.events, 'blueprintRejected').map((e) => [e.payload.structure, e.payload.reason])).toEqual([
      ['riceField', 'fieldSiteInvalid'],
      ['riceField', 'fieldSiteInvalid'],
      ['sweetPotatoField', 'fieldSiteInvalid'],
      ['floor', 'fieldSiteInvalid'],
    ]);
  });

  it('a tree tile is naturalObject (no automatic chop for a field)', () => {
    const trees: TileIndex[] = [];
    BASE.map.objects.forEach((o, i) => {
      if (o === 'tree') trees.push(i);
    });
    trees.sort((a, b) => manhattan(a, BASE.map.hatchIndex) - manhattan(b, BASE.map.hatchIndex) || a - b);
    const tree = toTilePos(WIDTH, must(trees[0]));
    const r = step(BASE, [{ type: 'placeBlueprints', structure: 'riceField', tiles: [tree] }]);
    expect(eventsOf(r.events, 'blueprintRejected').map((e) => e.payload.reason)).toEqual(['naturalObject']);
    expect(r.world.map.designations[String(idxOf(tree))]).toBeUndefined();
  });

  it('demolish on a field ends at once: structure and crop gone, no refund', () => {
    const [p] = soilRow(BASE, 1);
    const tile = idxOf(must(p));
    const w: WorldState = { ...withBuilt(BASE, 'riceField', [must(p)], false), cropsByTile: { [String(tile)]: { crop: 'rice', growth: 0.6 } } };
    const r = step(w, [{ type: 'designateHarvest', designation: 'demolish', tiles: [must(p)] }]);
    expect(kindAt(r.world, must(p))).toBeNull();
    expect(r.world.cropsByTile[String(tile)]).toBeUndefined();
    expect(r.world.map.designations[String(tile)]).toBeUndefined();
    expect(r.world.storage).toEqual(w.storage);
  });

  it('DAG invariant ④: a field has no HP entry, enemy break HP 0, open traversal', () => {
    const tiles = soilRow(BASE, 2);
    const w = withBuilt(BASE, 'sweetPotatoField', tiles, false);
    const grid = buildCombatGrid(w.map, cfg.map, cfg.build, cfg.combat);
    for (const p of tiles) {
      const i = idxOf(p);
      expect(getStructureHealthAt(w.map, i, cfg.build)).toBeNull();
      expect(Object.keys(w.map.structureHp).filter((k) => k === String(i) || k.endsWith(`:${i}`))).toEqual([]);
      expect(grid.enemyBreakMaxHp[i]).toBe(0);
      expect(grid.passable[i]).toBe(1);
    }
  });
});

// ---------------------------------------------------------------------------
// MAP-111 hint 1: setFieldCrop.
// ---------------------------------------------------------------------------

describe('MAP-111 setFieldCrop tab switch (DAG hint 1)', () => {
  const [A, B] = soilRow(BASE, 2);
  const tileA = idxOf(must(A));
  const tileB = idxOf(must(B));
  const fields: WorldState = {
    ...withBuilt(withoutWork(BASE, BASE.colonistIds), 'riceField', [must(A), must(B)], false),
    cropsByTile: { [String(tileA)]: { crop: 'rice', growth: 0.7 } },
  };

  it('another crop: only the structure key changes the same tick and the progress entry is deleted (no flags)', () => {
    const r = step(fields, [{ type: 'setFieldCrop', tiles: [must(A), must(B)], crop: 'sweetPotato' }]);
    expect(eventsOf(r.events, 'commandRejected')).toEqual([]);
    expect([kindAt(r.world, must(A)), kindAt(r.world, must(B))]).toEqual(['sweetPotatoField', 'sweetPotatoField']);
    expect(r.world.cropsByTile[String(tileA)]).toBeUndefined();
    expect(r.world.map.structures.floor).toBe(fields.map.structures.floor);
    expect(r.world.map.dirtyFlags).toEqual(fields.map.dirtyFlags);
    void tileB;
  });

  it('the same crop changes nothing (crop entry and map kept)', () => {
    const r = step(fields, [{ type: 'setFieldCrop', tiles: [must(A)], crop: 'rice' }]);
    expect(eventsOf(r.events, 'commandRejected')).toEqual([]);
    expect(r.world.map.structures.building).toBe(fields.map.structures.building);
    expect(r.world.cropsByTile[String(tileA)]).toEqual({ crop: 'rice', growth: 0.7 });
  });

  it('rejections in order invalidCrop -> outOfBounds -> notField, the whole batch untouched', () => {
    const wall = soilRow(BASE, 1, 8);
    const w = withBuilt(fields, 'wall', wall, false);
    const r = step(w, [
      { type: 'setFieldCrop', tiles: [must(A)], crop: 'mushroom' }, // no fieldSite kind grows mushrooms
      { type: 'setFieldCrop', tiles: [must(A)], crop: 'pizza' as 'rice' },
      { type: 'setFieldCrop', tiles: [must(A), { x: -1, y: 0 }], crop: 'sweetPotato' },
      { type: 'setFieldCrop', tiles: [must(A), must(wall[0])], crop: 'sweetPotato' },
    ]);
    expect(eventsOf(r.events, 'commandRejected').map((e) => [e.payload.command, e.payload.reason])).toEqual([
      ['setFieldCrop', 'invalidCrop'],
      ['setFieldCrop', 'invalidCrop'],
      ['setFieldCrop', 'outOfBounds'],
      ['setFieldCrop', 'notField'],
    ]);
    expect(kindAt(r.world, must(A))).toBe('riceField');
    expect(r.world.cropsByTile[String(tileA)]).toEqual({ crop: 'rice', growth: 0.7 });
  });

  it('a sow job on a switched tile is cancelled (reservation released)', () => {
    const empty: WorldState = { ...withBuilt(solo(BASE), 'riceField', [must(A)], false), cropsByTile: {} };
    const sowing = runUntil(empty, (x) => x.jobById.c1?.kind === 'sow', 600).world;
    expect(sowing.jobById.c1).toMatchObject({ kind: 'sow', target: tileA, crop: 'rice' });
    const r = step(sowing, [{ type: 'setFieldCrop', tiles: [must(A)], crop: 'sweetPotato' }]);
    expect(r.world.jobById.c1?.kind === 'sow' && r.world.jobById.c1.crop === 'rice').toBe(false);
    expectReservationInvariant(r.world);
  });
});

// ---------------------------------------------------------------------------
// FOOD-51 sow / harvest.
// ---------------------------------------------------------------------------

describe('FOOD-51 sow and harvest on crop tiles', () => {
  const [P] = soilRow(BASE, 1);
  const tile = idxOf(must(P));

  it('an empty rice field gets a sow job (crop:<tile>); done -> { crop: rice, growth: 0 }', () => {
    const w: WorldState = { ...withBuilt(solo(BASE), 'riceField', [must(P)], false), cropsByTile: {} };
    const first = runUntil(w, (x) => x.jobById.c1?.kind === 'sow', 600).world;
    expect(first.jobById.c1).toMatchObject({ kind: 'sow', reservedKey: `crop:${tile}`, target: tile, crop: 'rice' });
    const sown = runUntil(first, (x) => x.cropsByTile[String(tile)] !== undefined, 3000).world;
    expect(sown.cropsByTile[String(tile)]).toEqual({ crop: 'rice', growth: 0 });
    expectReservationInvariant(sown);
  });

  it('a mature crop is harvested: harvestYield units dropped on the tile (freshness 1), entry removed, then sown again', () => {
    const w: WorldState = {
      ...withBuilt(solo(BASE), 'riceField', [must(P)], false),
      cropsByTile: { [String(tile)]: { crop: 'rice', growth: 1 } },
    };
    const r = runUntil(w, (x) => x.cropsByTile[String(tile)] === undefined, 3000);
    const dropped = Object.values(r.world.items).filter((it) => it.tile === tile && it.itemKind === 'rice');
    expect(dropped.map((it) => [it.amount, it.freshness])).toEqual([[cfg.food.crops.rice.harvestYield, 1]]);
    expect(eventsOf(r.events, 'mealCooked')).toEqual([]);
  });

  it('a mushroom rack is sown even unpowered (growth is what needs power)', () => {
    const w: WorldState = { ...withBuilt(solo(BASE), 'mushroomRack', [must(P)], false), cropsByTile: {} };
    const r = runUntil(w, (x) => x.cropsByTile[String(tile)] !== undefined, 3000);
    expect(r.world.cropsByTile[String(tile)]).toEqual({ crop: 'mushroom', growth: 0 });
  });
});

// ---------------------------------------------------------------------------
// FOOD-53 binary spoilage in the world (DAG invariant ①).
// ---------------------------------------------------------------------------

describe('FOOD-53 binary spoilage on racks (DAG invariant ①)', () => {
  const [FREEZER, EMPTY_FREEZER, STORAGE_RACK, GROUND] = soilRow(BASE, 4);
  const T = (p: TilePos | undefined): TileIndex => idxOf(must(p));

  const shelved = (): WorldState => {
    let w = withoutWork(BASE, BASE.colonistIds);
    w = withBuilt(w, 'freezerRack', [must(FREEZER), must(EMPTY_FREEZER)], false);
    w = withBuilt(w, 'storageRack', [must(STORAGE_RACK)], false);
    w = withStorage(w, { rice: 5 });
    w = { ...w, storageFreshness: { ...w.storageFreshness, rice: 1 } };
    for (const p of [FREEZER, EMPTY_FREEZER, STORAGE_RACK, GROUND]) w = withItem(w, 'rice', 5, T(p), 1);
    return { ...w, coolingBuffer: bufferOf({ [T(FREEZER)]: 1 }) };
  };

  it('isTileCooled: freezer rack with cold hold > 0 only', () => {
    const w = shelved();
    expect(isTileCooled(w, T(FREEZER), cfg)).toBe(true);
    expect(isTileCooled(w, T(EMPTY_FREEZER), cfg)).toBe(false);
    expect(isTileCooled(w, T(STORAGE_RACK), cfg)).toBe(false);
    expect(isTileCooled(w, T(GROUND), cfg)).toBe(false);
  });

  it('one food bucket: freezer (hold > 0) unchanged; drained freezer, storage rack, ground, hatch lose 1 / shelfLife', () => {
    const before = until(shelved(), foodOffset).world;
    expect(before.coolingBuffer.values[T(FREEZER)]).toBeGreaterThan(0); // premise (drains slowly while unpowered)
    const after = step(before).world;
    const loss = 1 / must(cfg.food.spoilage.shelfLifeHours.long);
    const freshAt = (p: TilePos | undefined): number | null =>
      must(Object.values(after.items).find((it) => it.tile === T(p) && it.itemKind === 'rice')).freshness;
    expect(freshAt(FREEZER)).toBe(1);
    for (const p of [EMPTY_FREEZER, STORAGE_RACK, GROUND]) expect(freshAt(p)).toBeCloseTo(1 - loss, 12);
    expect(must(after.storageFreshness.rice)).toBeCloseTo(1 - loss, 12);
    void rt;
  });
});

// ---------------------------------------------------------------------------
// WLD-190 shelf index / WLD-191 storage rank.
// ---------------------------------------------------------------------------

describe('WLD-190 computeShelfIndex', () => {
  it('freezer and storage rack tiles, each by Manhattan distance to the hatch then tile index', () => {
    const freezers = [at(6, 0), at(-6, 0), at(0, 5), at(4, 4)];
    const racks = [at(7, 1), at(-3, -3)];
    let w = withBuilt(BASE, 'freezerRack', freezers, false);
    w = withBuilt(w, 'storageRack', racks, false);
    w = withBuilt(w, 'mushroomRack', [at(8, 8)], false);
    const order = (ps: TilePos[]): number[] =>
      ps.map((p) => idxOf(p)).sort((a, b) => manhattan(a, w.map.hatchIndex) - manhattan(b, w.map.hatchIndex) || a - b);
    const idx = computeShelfIndex(w.map, cfg);
    expect(Array.from(idx.freezerTiles)).toEqual(order(freezers));
    expect(Array.from(idx.storageTiles)).toEqual(order(racks));
    expect(idx.freezerTiles).toBeInstanceOf(Int32Array);
  });

  it('the world keeps it in step: createWorld and a load rebuild it; it is never saved', () => {
    const w = withBuilt(BASE, 'freezerRack', [at(6, 0)], true);
    const next = step(w).world;
    expect(Array.from(next.shelfIndex.freezerTiles)).toEqual([idxOf(at(6, 0))]);
    const save = serializeWorld(next);
    expect(save.world).not.toHaveProperty('shelfIndex');
    expect(Array.from(deserializeSave(JSON.parse(JSON.stringify(save)), cfg).shelfIndex.freezerTiles)).toEqual([idxOf(at(6, 0))]);
  });
});

describe('WLD-191 getStorageRank table', () => {
  it('freezer 3 / -, hatch 2 / 1, storage rack 1 / 2, anything else 0 / 0', () => {
    let w = withBuilt(BASE, 'freezerRack', [at(6, 0)], false);
    w = withBuilt(w, 'storageRack', [at(7, 0)], false);
    w = withBuilt(w, 'mushroomRack', [at(8, 0)], false);
    const [sp] = soilRow(w, 1);
    w = withBuilt(w, 'riceField', [must(sp)], false);
    const rank = (place: StoragePlace, kind: ItemKindId): number => getStorageRank(w.map, place, kind, cfg);
    const tile = (p: TilePos): StoragePlace => ({ kind: 'tile', tile: idxOf(p) });
    expect([rank(tile(at(6, 0)), 'rice'), rank(tile(at(6, 0)), 'wood'), rank(tile(at(6, 0)), 'preservedMeal')]).toEqual([3, 0, 0]);
    expect([rank({ kind: 'storage' }, 'rice'), rank({ kind: 'storage' }, 'wood')]).toEqual([
      rules.rank.hatch.perishable,
      rules.rank.hatch.nonPerishable,
    ]);
    expect([rank(tile(at(7, 0)), 'simpleMeal'), rank(tile(at(7, 0)), 'steel')]).toEqual([1, 2]);
    expect([rank(tile(at(8, 0)), 'rice'), rank(tile(must(sp)), 'rice'), rank(tile(at(-5, -5)), 'wood')]).toEqual([0, 0, 0]);
  });
});

// ---------------------------------------------------------------------------
// WLD-191 logistics plan A (DAG invariant ②).
// ---------------------------------------------------------------------------

describe('WLD-191 logistics plan A (DAG invariant ②)', () => {
  const FREEZERS = [at(3, 2), at(4, 2)];
  const RACKS = [at(3, 3), at(4, 3)];
  const racked = (w: WorldState): WorldState => withBuilt(withBuilt(w, 'freezerRack', FREEZERS, false), 'storageRack', RACKS, false);

  it('a ground rice stack goes to a freezer rack, a ground wood stack to a storage rack (slot:<tile> held)', () => {
    let w = racked(EMPTY);
    w = withItem(w, 'rice', 10, idxOf(at(-6, -6)), 1);
    w = withItem(w, 'wood', 10, idxOf(at(-6, -7)));
    const r = logisticsAssignments(w, 1500);
    const dests = r.assigned.map(({ before, job }) => [placesOf(before, job).kind, placesOf(before, job).dest]);
    expect(dests).toContainEqual(['rice', { kind: 'tile', tile: idxOf(must(FREEZERS[0])) }]);
    expect(dests).toContainEqual(['wood', { kind: 'tile', tile: idxOf(must(RACKS[0])) }]);
    const haul = r.assigned.find(({ job }) => job.kind === 'haul' && job.destination.kind === 'shelf');
    expect(must(haul).job).toMatchObject({ slotKey: expect.stringMatching(/^slot:\d+$/) });
    expectReservationInvariant(r.world);
  });

  it('hatch stock is unloaded to racks: perishables -> freezer, non-perishables -> storage rack, never the reverse', () => {
    const w = racked(withStorage(EMPTY, { rice: 20, steel: 20, preservedMeal: 10 }));
    const r = logisticsAssignments(w, 3000);
    expect(r.assigned.some(({ job }) => job.kind === 'unload')).toBe(true);
    for (const { before, job } of r.assigned) {
      const { kind, src, dest } = placesOf(before, job);
      const perishable = cfg.item.items[kind].spoilageGroup !== 'none';
      if (!perishable) expect(isFreezer(before, dest), `${kind} -> freezer`).toBe(false);
      expect(getStorageRank(before.map, dest, kind, cfg)).toBeGreaterThan(getStorageRank(before.map, src, kind, cfg));
    }
  });

  it('no oscillation: over many ticks no kind ever moves A -> B and later B -> A', () => {
    let w = racked(withStorage(EMPTY, { rice: 30, wood: 30, simpleMeal: 8 }));
    for (const [k, n, dx] of [
      ['sweetPotato', 12, -5],
      ['stone', 12, -6],
      ['fineMeal', 4, -7],
    ] as const) {
      w = withItem(w, k, n, idxOf(at(dx, 5)), cfg.item.items[k].spoilageGroup === 'none' ? null : 1);
    }
    const r = logisticsAssignments(w, 6000);
    const moves = new Set<string>();
    const key = (p: StoragePlace): string => (p.kind === 'storage' ? 'hatch' : String(p.tile));
    for (const { before, job } of r.assigned) {
      const { kind, src, dest } = placesOf(before, job);
      moves.add(`${kind}|${key(src)}|${key(dest)}`);
    }
    for (const m of moves) {
      const [kind, a, b] = m.split('|');
      expect(moves.has(`${kind}|${b}|${a}`), m).toBe(false);
    }
  });

  it('a non-perishable stack dropped on a freezer rack (rank 0 there) is moved away', () => {
    const w = withItem(racked(EMPTY), 'steel', 5, idxOf(must(FREEZERS[0])));
    const r = runUntil(w, (x) => !Object.values(x.items).some((it) => it.tile === idxOf(must(FREEZERS[0]))), 3000);
    expect(Object.values(r.world.items).some((it) => it.itemKind === 'steel' && it.tile === idxOf(must(FREEZERS[0])))).toBe(false);
  });

  it('G5 cooldown: moves from rank >= 1 are 15 ticks apart overall and 60 ticks apart per kind; ground moves are free', () => {
    const w = racked(withStorage(EMPTY, { rice: 60, wood: 60, steel: 60 }));
    const r = logisticsAssignments(w, 4000);
    const ranked = r.assigned.filter(({ before, job }) => getStorageRank(before.map, placesOf(before, job).src, placesOf(before, job).kind, cfg) >= 1);
    expect(ranked.length).toBeGreaterThan(2);
    for (let i = 1; i < ranked.length; i++) {
      expect(must(ranked[i]).tick - must(ranked[i - 1]).tick).toBeGreaterThanOrEqual(rules.cooldownTicks.global);
    }
    const lastByKind = new Map<ItemKindId, number>();
    for (const { tick, before, job } of ranked) {
      const k = placesOf(before, job).kind;
      const last = lastByKind.get(k);
      if (last !== undefined) expect(tick - last).toBeGreaterThanOrEqual(rules.cooldownTicks.perKind);
      lastByKind.set(k, tick);
    }
    expect(r.world.logisticsCooldown.lastTick).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// WLD-192 repair from the hatch + storage racks.
// ---------------------------------------------------------------------------

describe('WLD-192 repair cost from the hatch and storage racks', () => {
  it('no parts in the hatch, parts on a storage rack: the repair is taken and the rack stack pays', () => {
    let w = withBuilt(EMPTY, 'storageRack', [at(3, 3)], false);
    w = withItem(w, 'parts', 3, idxOf(at(3, 3)));
    const b = withBuildings(w, [{ kind: 'woodGenerator', pos: at(-5, 3) }]);
    const gen = must(b.ids[0]);
    const broken = withSlots(b.world, gen, { broken: true, heat: 1, durability: 0.4, autoRefuel: false });
    const r = runUntil(broken, (_x, ev) => eventsOf(ev, 'buildingRepaired').length > 0, 4000, [{ type: 'designateRepair', buildingId: gen }]);
    expect(eventsOf(r.events, 'buildingRepaired')).toHaveLength(1);
    const left = Object.values(r.world.items).filter((it) => it.itemKind === 'parts').reduce((s, it) => s + it.amount, 0);
    expect(left).toBe(3 - (cfg.power.repair.cost.parts ?? 0));
  });

  it('a ground parts stack (rank 0) does not count', () => {
    let w = withItem(EMPTY, 'parts', 3, idxOf(at(-8, -8)));
    w = withPriorities(w, { hauling: 0 } as never);
    const b = withBuildings(w, [{ kind: 'woodGenerator', pos: at(-5, 3) }]);
    const gen = must(b.ids[0]);
    const broken = withSlots(b.world, gen, { broken: true, autoRefuel: false });
    const r = run(broken, 300, [{ type: 'designateRepair', buildingId: gen }]);
    expect(eventsOf(r.events, 'buildingRepaired')).toEqual([]);
    expect(Object.values(r.world.jobById).some((j) => j !== null && j.kind === 'repair')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// WLD-193 cold hold, PWR-60 tile modules.
// ---------------------------------------------------------------------------

describe('WLD-193 freezer cold hold / PWR-60 tile-module power', () => {
  const RACK = at(2, 0);
  const wired = (kind: StructureKind): WorldState => withBuilt(withBuilt(withoutWork(BASE, BASE.colonistIds), 'wire', [at(1, 0)], false), kind, [RACK], false);
  const h = rtStep / tph;

  it('a powered freezer rack fills by h / fillHours per power step; tileModulePower records it powered', () => {
    const r = run(wired('freezerRack'), rtStep);
    expect(r.world.tileModulePower[String(idxOf(RACK))]).toMatchObject({ powered: true });
    expect(r.world.coolingBuffer.values[idxOf(RACK)]).toBeCloseTo(h / rules.cooling.fillHours, 6);
    expect(isTileCooled(r.world, idxOf(RACK), cfg)).toBe(true);
  });

  it('an unpowered freezer rack drains by h / drainHours per step and reaches 0 after drainHours', () => {
    const w: WorldState = { ...withBuilt(withoutWork(BASE, BASE.colonistIds), 'freezerRack', [RACK], false), coolingBuffer: bufferOf({ [idxOf(RACK)]: 1 }) };
    const one = run(w, rtStep).world;
    expect(one.coolingBuffer.values[idxOf(RACK)]).toBeCloseTo(1 - h / rules.cooling.drainHours, 6);
    const gone = run(w, rules.cooling.drainHours * tph + rtStep).world;
    expect(gone.coolingBuffer.values[idxOf(RACK)]).toBe(0);
    expect(isTileCooled(gone, idxOf(RACK), cfg)).toBe(false);
  });

  it('a tile without a freezer rack keeps no cold hold', () => {
    const w: WorldState = { ...withoutWork(BASE, BASE.colonistIds), coolingBuffer: bufferOf({ [idxOf(at(9, 9))]: 0.5 }) };
    expect(run(w, rtStep).world.coolingBuffer.values[idxOf(at(9, 9))]).toBe(0);
  });

  it('setTileModuleEnabled: a mushroom rack switches off at once (disabledTileModules, unpowered); a freezer rack is notToggleable', () => {
    const w = withBuilt(wired('mushroomRack'), 'freezerRack', [at(2, 1)], false);
    const on = run(w, rtStep).world;
    expect(on.tileModulePower[String(idxOf(RACK))]).toMatchObject({ powered: true });
    const r = step(on, [
      { type: 'setTileModuleEnabled', tiles: [at(2, 1)], enabled: false },
      { type: 'setTileModuleEnabled', tiles: [{ x: -1, y: 0 }], enabled: false },
      { type: 'setTileModuleEnabled', tiles: [RACK], enabled: false },
    ]);
    expect(eventsOf(r.events, 'commandRejected').map((e) => e.payload.reason)).toEqual(['notToggleable', 'outOfBounds']);
    expect(r.world.map.disabledTileModules[String(idxOf(RACK))]).toBe(true);
    expect(r.world.tileModulePower[String(idxOf(RACK))]).toMatchObject({ powered: false });
    const back = step(r.world, [{ type: 'setTileModuleEnabled', tiles: [RACK], enabled: true }]).world;
    expect(back.map.disabledTileModules[String(idxOf(RACK))]).toBeUndefined();
  });

  it('a switched-off mushroom rack shrinks its mushroom (factor −0.5) in the food bucket', () => {
    const tile = idxOf(RACK);
    let w = step(wired('mushroomRack'), [{ type: 'setTileModuleEnabled', tiles: [RACK], enabled: false }]).world;
    w = { ...w, cropsByTile: { [String(tile)]: { crop: 'mushroom', growth: 0.5 } } };
    const before = until(w, foodOffset + (w.tick > foodOffset ? tph : 0)).world;
    const after = step(before).world;
    const spec = cfg.food.crops.mushroom;
    expect(must(after.cropsByTile[String(tile)]).growth).toBeCloseTo(0.5 + spec.factorByCondition.unpowered / (spec.growDays * 24), 12);
  });

  it('removing the rack drops its tileModulePower entry', () => {
    const on = run(wired('freezerRack'), rtStep).world;
    const gone = { ...on, map: { ...on.map, structures: { ...on.map.structures, building: on.map.structures.building.map((k, i) => (i === idxOf(RACK) ? null : k)) }, dirtyFlags: { ...on.map.dirtyFlags, power: true, nav: true, room: true } } };
    const r = run(gone, rtStep).world;
    expect(r.tileModulePower[String(idxOf(RACK))]).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// WLD-193 / WLD-195 save.
// ---------------------------------------------------------------------------

describe('WLD-193 / WLD-195 save', () => {
  const RACK = at(2, 0);
  const world = (): WorldState => {
    let w = withBuilt(withBuilt(BASE, 'wire', [at(1, 0)], false), 'freezerRack', [RACK], false);
    w = withBuilt(w, 'freezerRack', [at(5, 5)], false);
    w = withItem(w, 'rice', 7, idxOf(at(5, 5)), 0.5);
    return { ...w, coolingBuffer: bufferOf({ [idxOf(RACK)]: 0.37, [idxOf(at(5, 5))]: 0.01 }) };
  };

  it('coolingBuffer is saved sparse (raw values) and rebuilt with its bits', () => {
    const w = world();
    const save = serializeWorld(w);
    expect(save.world.coolingBuffer).toEqual({ [idxOf(RACK)]: Math.fround(0.37), [idxOf(at(5, 5))]: Math.fround(0.01) });
    expect(deserializeSave(JSON.parse(JSON.stringify(save)), cfg).coolingBuffer).toEqual(w.coolingBuffer);
  });

  it('DAG invariant 7: save -> load -> run equals run without saving (state and events)', () => {
    const w = world();
    const direct = run(w, 2 * tph);
    const loaded = run(deserializeSave(JSON.parse(JSON.stringify(serializeWorld(w))), cfg), 2 * tph);
    expect(loaded.events).toEqual(direct.events);
    expect(serializeWorld(loaded.world)).toEqual(serializeWorld(direct.world));
  });

  it('WLD-195 missing or malformed R3 fields -> invalidSave (no crash)', () => {
    const save = JSON.parse(JSON.stringify(serializeWorld(world()))) as { world: Record<string, unknown> & { map: Record<string, unknown> } };
    const bad: [string, (s: typeof save) => void][] = [
      ['coolingBuffer missing', (s) => delete s.world.coolingBuffer],
      ['coolingBuffer > 1', (s) => (s.world.coolingBuffer = { 5: 1.5 })],
      ['mealTargets missing', (s) => delete s.world.mealTargets],
      ['mealTargets key missing', (s) => (s.world.mealTargets = { fineMeal: 1, simpleMeal: 1, preservedMeal: 0 })],
      ['mealTargets over max', (s) => (s.world.mealTargets = { luxuryMeal: cfg.food.cooking.maxTarget + 1, fineMeal: 1, simpleMeal: 1, preservedMeal: 0 })],
      ['tileModulePower missing', (s) => delete s.world.tileModulePower],
      ['tileModulePower bad', (s) => (s.world.tileModulePower = { 5: { powered: 'yes', restartTick: 0 } })],
      ['logisticsCooldown missing', (s) => delete s.world.logisticsCooldown],
      ['disabledTileModules missing', (s) => delete s.world.map.disabledTileModules],
      ['disabledTileModules false', (s) => (s.world.map.disabledTileModules = { 5: false })],
      ['crop unknown', (s) => (s.world.cropsByTile = { 5: { crop: 'wheat', growth: 0.5 } })],
      ['crop growth > 1', (s) => (s.world.cropsByTile = { 5: { crop: 'rice', growth: 1.5 } })],
    ];
    for (const [name, patch] of bad) {
      const s = JSON.parse(JSON.stringify(save)) as typeof save;
      patch(s);
      expect(() => deserializeSave(s, cfg), name).toThrow('invalidSave');
    }
  });
});

// ---------------------------------------------------------------------------
// FOOD-56 4-row target in the world (DAG invariant ③).
// ---------------------------------------------------------------------------

describe('FOOD-56 4-row target in the world (DAG invariant ③)', () => {
  const twoStoves = (): WorldState => {
    const base = withBuilt(withBuilt(BASE, 'wire', [at(1, 0), at(1, 1), at(1, 2)], false), 'wire', [at(2, 2)], false);
    const b = withBuildings(base, [
      { kind: 'electricStove', pos: at(2, 0) },
      { kind: 'electricStove', pos: at(3, 2) },
    ]);
    return { ...withStorage(b.world, { rice: 20, sweetPotato: 20 }), mealTargets: ZERO_TARGETS };
  };

  it('two powered stoves, simple target 1: exactly one cook job; inProgressCookCount counts it', () => {
    const r = runUntil(twoStoves(), (x) => Object.values(x.jobById).some((j) => j !== null && j.kind === 'cook'), 600, mealCmds({ simpleMeal: 1 }));
    const after = step(r.world).world;
    const cooks = Object.values(after.jobById).filter((j) => j !== null && j.kind === 'cook');
    expect(cooks).toHaveLength(1);
    expect(inProgressCookCount(after, 'simpleMeal')).toBe(1);
    expect(inProgressCookCount(after, 'fineMeal')).toBe(0);
  });

  it('order 호화 → 일반 → 간편 → 보존: with fine 1 and simple 1 and one free stove per tick, fine is taken first', () => {
    const r = runUntil(twoStoves(), (x) => Object.values(x.jobById).some((j) => j !== null && j.kind === 'cook'), 600, mealCmds({ fineMeal: 1, simpleMeal: 1 }));
    const first = Object.values(r.world.jobById).filter((j): j is Extract<Job, { kind: 'cook' }> => j !== null && j.kind === 'cook');
    expect(first.map((j) => j.recipe)).toContain('fineMeal');
  });

  it('stock counts the hatch and every ground stack: stock >= target -> no cook', () => {
    let w = withStorage(twoStoves(), { simpleMeal: 1 });
    w = withItem(w, 'simpleMeal', 1, idxOf(at(-4, 4)), 1);
    const r = run(w, 600, mealCmds({ simpleMeal: 2 }));
    expect(eventsOf(r.events, 'mealCooked')).toEqual([]);
  });

  it('FOOD-55 a luxury target without a kitchen never cooks luxury', () => {
    const w = withStorage(twoStoves(), { mushroom: 10, wildBerry: 10 });
    const r = run(w, 1500, mealCmds({ luxuryMeal: 1 }));
    expect(eventsOf(r.events, 'mealCooked').filter((e) => e.payload.recipe === 'luxuryMeal')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// MAP-112 debris auto-clear with the raid guard (DAG hint 2).
// ---------------------------------------------------------------------------

describe('MAP-112 debris under a blueprint (DAG hint 2)', () => {
  const withDebris = (w: WorldState, p: TilePos): WorldState => {
    const objects = [...w.map.objects];
    objects[idxOf(p)] = 'debris';
    return { ...w, map: { ...w.map, objects } };
  };
  /** An active raid with no enemies on the map (combat.raid only — the guard reads isDebrisFrozen). */
  const raiding = (w: WorldState): WorldState => ({
    ...w,
    combat: {
      ...w.combat,
      raid: { raidId: 1, startedAtTick: w.tick, morale: { raidId: 1, initialPower: 1, commanderKillIds: [], retreatTriggered: false }, mopUpTriggered: false },
    },
  });

  it('no raid: a wall blueprint on debris gets an autoClear deconstruct; the debris is cleared, then the wall is built', () => {
    const [p] = soilRow(BASE, 1);
    const w = withDebris(BASE, must(p));
    const placed = step(w, [{ type: 'placeBlueprints', structure: 'wall', tiles: [must(p)] }]);
    expect(eventsOf(placed.events, 'blueprintRejected')).toEqual([]);
    expect(placed.world.map.designations[String(idxOf(must(p)))]).toMatchObject({ kind: 'deconstruct', autoClear: true });
    const built = runUntil(placed.world, (x) => x.map.structures.building[idxOf(must(p))] === 'wall', 6000).world;
    expect(built.map.objects[idxOf(must(p))]).toBeNull();
  });

  it('raid active: no deconstruct, deliver or build job ever targets that blueprint; after the raid the deconstruct comes first', () => {
    const [p] = soilRow(BASE, 1);
    const tile = idxOf(must(p));
    const key = blueprintKey('building', tile);
    const placed = step(withDebris(BASE, must(p)), [{ type: 'placeBlueprints', structure: 'wall', tiles: [must(p)] }]).world;
    let w = raiding(placed);
    const touches = (j: Job | null | undefined): boolean =>
      j !== null &&
      j !== undefined &&
      ((j.kind === 'harvest' && j.target === tile) || ((j.kind === 'deliver' || j.kind === 'build') && j.blueprintKey === key));
    for (let i = 0; i < 600; i++) {
      w = raiding(step(w).world); // keep the raid on
      for (const id of w.colonistIds) expect(touches(w.jobById[id]), `tick ${w.tick}`).toBe(false);
    }
    expect(w.map.objects[tile]).toBe('debris');
    // raid over: the first job that touches the blueprint is the deconstruct of the debris
    let after: WorldState = { ...w, combat: { ...w.combat, raid: null } };
    let first: Job | null = null;
    for (let i = 0; i < 3000 && first === null; i++) {
      after = step(after).world;
      for (const id of after.colonistIds) {
        const j = after.jobById[id];
        if (first === null && touches(j)) first = j ?? null;
      }
    }
    expect(first).toMatchObject({ kind: 'harvest', target: tile });
    void HATCH;
  });
});
