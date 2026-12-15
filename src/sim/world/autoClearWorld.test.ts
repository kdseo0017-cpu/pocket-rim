/**
 * PR-AC WLD-158 (docs/spec/world.md §4-19; map.md MAP-82 — director 2026-12-15 message AA): a blueprint over a tree /
 * berry bush issues an automatic chop / forage designation; construction waits until the plant is gone (delivery
 * goes on); an automatic forage gathers the berries only when ripe and removes the bush either way; cancel / undo
 * withdraw only the automatic designations and cancel the job holding them; rocks stay `naturalObject`.
 */
import { describe, expect, it } from 'vitest';
import type { ItemKindId } from '../items/types';
import { blueprintKey, getMissingCost, toTilePos } from '../map';
import type { DesignationKind, MapObjectId, TileIndex, TilePos } from '../map';
import type { SimCommand, WorldState } from './types';
import {
  ALL_DIRTY,
  W0,
  cfg,
  eventsOf,
  expectReservationInvariant,
  idxOf,
  manhattan,
  must,
  runUntil,
  step,
  withBuilt,
  withPriorities,
  withoutRaids,
  withoutWork,
} from './testHelpers';

const harvestKind = (id: MapObjectId): DesignationKind => must(cfg.map.objects[id].harvest).designation;
const CHOP = harvestKind('tree');
const FORAGE = harvestKind('berryBush');
const WOOD = must(cfg.map.objects.tree.harvest).yield.wood ?? 0;
const BASE = withoutRaids(W0);

/** The `n` tiles holding object `id` nearest to the hatch (Manhattan, then row-major). */
function nearest(id: MapObjectId, n: number): TilePos[] {
  const tiles: TileIndex[] = [];
  W0.map.objects.forEach((o, i) => {
    if (o === id) tiles.push(i);
  });
  tiles.sort((a, b) => manhattan(a, W0.map.hatchIndex) - manhattan(b, W0.map.hatchIndex) || a - b);
  if (tiles.length < n) throw new Error(`setup: fewer than ${n} ${id}`);
  return tiles.slice(0, n).map((t) => toTilePos(W0.map.width, t));
}

const amountAt = (w: WorldState, tile: TileIndex, kind: ItemKindId): number =>
  Object.values(w.items)
    .filter((i) => i.tile === tile && i.itemKind === kind)
    .reduce((s, i) => s + i.amount, 0);
const hasBuildJob = (w: WorldState): boolean => Object.values(w.jobById).some((j) => j !== null && j.kind === 'build');
const wallOn = (p: TilePos): SimCommand => ({ type: 'placeBlueprints', structure: 'wall', tiles: [p] });

describe('WLD-158 ① construction waits for the plant; the tree is chopped like a player chop', () => {
  it('WLD-158 director scenario: wall over a tree -> automatic chop -> wood at the tree tile -> the wall is built afterwards', () => {
    const [tree] = nearest('tree', 1);
    const t = idxOf(must(tree));
    const placed = step(BASE, [wallOn(must(tree))]);
    expect(eventsOf(placed.events, 'blueprintRejected')).toEqual([]);
    expect(eventsOf(placed.events, 'blueprintPlaced')).toHaveLength(1);
    expect(placed.world.map.designations[String(t)]).toMatchObject({ kind: CHOP, tile: t, autoClear: true });

    let buildWhileTree = false;
    const cut = runUntil(
      placed.world,
      (cur, ev) => {
        if (cur.map.objects[t] === 'tree' && hasBuildJob(cur)) buildWhileTree = true;
        return eventsOf(ev, 'harvestCompleted').length > 0;
      },
      4000,
    );
    expect(buildWhileTree).toBe(false);
    expect(must(eventsOf(cut.events, 'harvestCompleted')[0]).payload).toMatchObject({
      designation: CHOP,
      x: must(tree).x,
      y: must(tree).y,
    });
    expect(cut.world.map.objects[t]).toBeNull();
    expect(amountAt(cut.world, t, 'wood')).toBe(WOOD);

    const built = runUntil(cut.world, (cur) => cur.map.structures.building[t] === 'wall', 4000);
    expect(eventsOf(built.events, 'structureCompleted').map((e) => [e.payload.structure, e.payload.x, e.payload.y])).toEqual([
      ['wall', must(tree).x, must(tree).y],
    ]);
  });

  it('WLD-158 ① fully delivered but the tree remains: no build job, no work; once someone chops it, the wall is built', () => {
    const [tree] = nearest('tree', 1);
    const t = idxOf(must(tree));
    const key = blueprintKey('building', t);
    const noGrowing = withPriorities(BASE, { growing: 0 }); // nobody chops
    const placed = step(noGrowing, [wallOn(must(tree))]).world;
    const delivered = runUntil(
      placed,
      (cur) => Object.keys(getMissingCost(must(cur.map.blueprints[key]), cfg.build)).length === 0,
      3000,
    ).world;
    let buildSeen = false;
    let current = delivered;
    for (let i = 0; i < 300; i++) {
      current = step(current).world;
      if (hasBuildJob(current)) buildSeen = true;
    }
    expect(buildSeen).toBe(false);
    expect(current.map.objects[t]).toBe('tree');
    expect(must(current.map.blueprints[key]).workDone).toBe(0);

    const resumed: WorldState = { ...current, workPrioritiesById: BASE.workPrioritiesById };
    const built = runUntil(resumed, (cur) => cur.map.structures.building[t] === 'wall', 4000);
    expect(
      built.events.filter((e) => e.kind === 'harvestCompleted' || e.kind === 'structureCompleted').map((e) => e.kind),
    ).toEqual(['harvestCompleted', 'structureCompleted']);
  });
});

describe('WLD-158 ② automatic forage = gather the berries if ripe, remove the bush either way', () => {
  it('WLD-158 ② a ripe bush: berries (FoodConfig.forage) at the tile, the bush is gone, no regrow record', () => {
    const [bush] = nearest('berryBush', 1);
    const b = idxOf(must(bush));
    expect(BASE.berryRegrowByTile[String(b)]).toBeUndefined(); // ripe (FOOD-20)
    const placed = step(BASE, [wallOn(must(bush))]);
    expect(placed.world.map.designations[String(b)]).toMatchObject({ kind: FORAGE, tile: b, autoClear: true });
    const cut = runUntil(placed.world, (_cur, ev) => eventsOf(ev, 'harvestCompleted').length > 0, 4000);
    expect(must(eventsOf(cut.events, 'harvestCompleted')[0]).payload).toMatchObject({
      designation: FORAGE,
      x: must(bush).x,
      y: must(bush).y,
    });
    expect(cut.world.map.objects[b]).toBeNull();
    expect(amountAt(cut.world, b, cfg.food.forage.item)).toBe(cfg.food.forage.amount);
    expect(cut.world.berryRegrowByTile[String(b)]).toBeUndefined();
  });

  it('WLD-158 ② an unripe bush: accepted (no regrowing rejection), removed without berries, its regrow record dropped', () => {
    const [bush] = nearest('berryBush', 1);
    const b = idxOf(must(bush));
    const unripe: WorldState = { ...BASE, berryRegrowByTile: { [String(b)]: BASE.tick + 1_000_000 } };
    const placed = step(unripe, [wallOn(must(bush))]);
    expect(eventsOf(placed.events, 'designationRejected')).toEqual([]);
    expect(placed.world.map.designations[String(b)]).toMatchObject({ kind: FORAGE, tile: b, autoClear: true });
    const cut = runUntil(placed.world, (_cur, ev) => eventsOf(ev, 'harvestCompleted').length > 0, 4000);
    expect(cut.world.map.objects[b]).toBeNull();
    expect(amountAt(cut.world, b, cfg.food.forage.item)).toBe(0);
    expect(cut.world.berryRegrowByTile[String(b)]).toBeUndefined();
  });
});

describe('WLD-158 ③ cancel / undo withdraw only the automatic designations', () => {
  it('WLD-158 ③ cancelling the blueprints keeps the player chop and withdraws the automatic one', () => {
    const [a, b] = nearest('tree', 2);
    const ta = idxOf(must(a));
    const r = step(withoutWork(BASE, BASE.colonistIds), [
      { type: 'designateHarvest', designation: 'chop', tiles: [must(a)] },
      { type: 'placeBlueprints', structure: 'wall', tiles: [must(a), must(b)] },
      { type: 'cancelBlueprints', tiles: [must(a), must(b)] },
    ]);
    expect(eventsOf(r.events, 'blueprintCancelled')).toHaveLength(2);
    expect(r.world.map.blueprints).toEqual({});
    expect(r.world.map.designations).toEqual({ [String(ta)]: { kind: 'chop', tile: ta, workDone: 0 } });
  });

  it('WLD-158 ③ the job holding a withdrawn designation is cancelled (cancelBlueprints and undoLastPlacement alike)', () => {
    const [tree] = nearest('tree', 1);
    const t = idxOf(must(tree));
    const solo = withPriorities(withoutWork(BASE, BASE.colonistIds), { growing: 1 }, ['c1']);
    const placed = step(solo, [wallOn(must(tree))]).world;
    expect(placed.jobById.c1).toMatchObject({ kind: 'harvest', target: t });
    expect(placed.reservations[`designation:${t}`]).toBe('c1');
    const commands: SimCommand[] = [{ type: 'cancelBlueprints', tiles: [must(tree)] }, { type: 'undoLastPlacement' }];
    for (const command of commands) {
      const r = step(placed, [command]);
      expect(r.world.map.blueprints, command.type).toEqual({});
      expect(r.world.map.designations, command.type).toEqual({});
      expect(r.world.jobById.c1 ?? null, command.type).toBeNull();
      expect(r.world.reservations, command.type).toEqual({});
      expectReservationInvariant(r.world);
    }
  });
});

describe('WLD-158 ④ rocks and veins are still rejected', () => {
  it('WLD-158 ④ wall / facility commands on a rock hill or a steel vein report naturalObject and designate nothing', () => {
    const [rock] = nearest('rockHill', 1);
    const [vein] = nearest('steelVein', 1);
    expect(cfg.build.buildings.lamp.requiredResearch).toBeNull(); // setup guard (no researchLocked first)
    const r = step(BASE, [
      { type: 'placeBlueprints', structure: 'wall', tiles: [must(rock), must(vein)] },
      { type: 'placeBuilding', building: 'lamp', x: must(rock).x, y: must(rock).y, rotation: 0 },
    ]);
    expect(eventsOf(r.events, 'blueprintRejected').map((e) => e.payload.reason)).toEqual(['naturalObject', 'naturalObject']);
    expect(eventsOf(r.events, 'buildingRejected').map((e) => e.payload.reason)).toEqual(['naturalObject']);
    expect(r.world.map.blueprints).toEqual(BASE.map.blueprints);
    expect(r.world.map.designations).toEqual(BASE.map.designations);
  });
});

describe('WLD-152 / WLD-158 ③ roof collapse withdraws the automatic designation and cancels its job (review fix 2026-12-15)', () => {
  it('the only support wall of a roof blueprint over a tree vanishes: roof blueprint cancelled, chop withdrawn, job cancelled', () => {
    const R = cfg.build.roofSupport.rangeTiles;
    const W = W0.map.width;
    const bare = (i: TileIndex): boolean =>
      W0.map.objects[i] === null && Object.values(W0.map.structures).every((layer) => (layer[i] ?? null) === null);
    const supportNear = (i: TileIndex): boolean => {
      const p = toTilePos(W, i);
      return W0.map.objects.some((o, j) => {
        const q = toTilePos(W, j);
        const close = (p.x - q.x) ** 2 + (p.y - q.y) ** 2 <= R * R;
        return close && ((o !== null && cfg.map.objects[o].roofSupport === true) || W0.map.structures.building[j] !== null);
      });
    };
    // The tree nearest the hatch with no natural / built support within R, and a bare east neighbour for the wall.
    const tree = nearest('tree', 40).find((p) => !supportNear(idxOf(p)) && p.x + 1 < W && bare(idxOf({ x: p.x + 1, y: p.y })));
    if (tree === undefined) throw new Error('setup: no isolated tree with a bare east neighbour');
    const t = idxOf(tree);
    const wallTile = { x: tree.x + 1, y: tree.y };
    const solo = withPriorities(withoutWork(withBuilt(BASE, 'wall', [wallTile], false), BASE.colonistIds), { growing: 1 }, ['c1']);
    const placed = step(solo, [{ type: 'placeBlueprints', structure: 'roof', tiles: [tree] }]);
    expect(eventsOf(placed.events, 'blueprintRejected')).toEqual([]);
    expect(placed.world.map.designations[String(t)]).toMatchObject({ kind: CHOP, autoClear: true });
    expect(placed.world.jobById.c1).toMatchObject({ kind: 'harvest', target: t });

    // The wall goes (demolished / destroyed — written directly here): the next dirty recompute collapses the roof plan.
    const building = [...placed.world.map.structures.building];
    building[idxOf(wallTile)] = null;
    const broken: WorldState = {
      ...placed.world,
      map: { ...placed.world.map, structures: { ...placed.world.map.structures, building }, dirtyFlags: ALL_DIRTY },
    };
    const r = step(broken);
    expect(r.world.map.blueprints).toEqual({});
    expect(r.world.map.designations).toEqual({});
    expect(r.world.map.objects[t]).toBe('tree');
    expect(r.world.jobById.c1 ?? null).toBeNull();
    expect(r.world.reservations).toEqual({});
    expectReservationInvariant(r.world);
  });
});
