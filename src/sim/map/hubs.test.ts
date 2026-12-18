/**
 * 개편 R5 hubs (docs/spec/map.md §4-13 MAP-120 ~ MAP-126): invulnerable / relocatableOnly buildings (combat locker,
 * power panel), the atomic `[이설]` blueprint and the combat locker tier upgrade. The [F] / [T] values are pinned ONLY
 * in the 'config spec' block; every other test derives its numbers from buildConfig.
 *
 * Geometry (16 x 12 soil map): locker (2x4, rotation 0) at (2,2) → tiles x 2..3, y 2..5; power panel (1x1) at (10,2);
 * bed (1x2) at (12,2); a rock hill at (8,9); a wall at (8,7).
 */
import { describe, expect, it } from 'vitest';
import * as mapApi from './index';
import {
  cancelBlueprints,
  completeBlueprint,
  completeHubBlueprint,
  damageStructureAt,
  designate,
  findHubBlueprintKey,
  getBlueprintWork,
  getHubTier,
  getMissingCost,
  getStructureHealthAt,
  getTileTraversal,
  placeBuildingBlueprint,
  placeHubUpgradeBlueprint,
  placeRelocationBlueprint,
} from './index';
import { bcfg, blankRows, deepFreeze, makeMap, mcfg, withBuilding, withStructures } from './testHelpers';
import { BUILDING_KIND_IDS } from './types';
import type { BuildingId, BuildingInstance, MapHubApi, MapState } from './types';

// Contract conformance: the module exports every MapHubApi function with its declared signature.
const API: MapHubApi = mapApi;

const W = 16;
const H = 12;
const ix = (x: number, y: number): number => y * W + x;
const ROWS = blankRows(W, H).map((row, y) => (y === 9 ? `${row.slice(0, 8)}R${row.slice(9)}` : row));
const BASE = withStructures(makeMap(ROWS), [['wall', 8, 7]]);
const WITH_LOCKER = withBuilding(BASE, 'combatLocker', 2, 2);
const LOCKER_ID: BuildingId = WITH_LOCKER.nextBuildingSeq - 1;
const WITH_PANEL = withBuilding(WITH_LOCKER, 'powerPanel', 10, 2);
const PANEL_ID: BuildingId = WITH_PANEL.nextBuildingSeq - 1;
const FULL = withBuilding(WITH_PANEL, 'bed', 12, 2);
const BED_ID: BuildingId = FULL.nextBuildingSeq - 1;
const LOCKER_TILES = [ix(2, 2), ix(3, 2), ix(2, 3), ix(3, 3), ix(2, 4), ix(3, 4), ix(2, 5), ix(3, 5)];
const PANEL_TILE = ix(10, 2);

const locker = (m: MapState): BuildingInstance => m.buildingsById[LOCKER_ID]!;
const tilesOf = (m: MapState, id: BuildingId): number[] =>
  Array.from(m.buildingIdByTile).flatMap((b, i) => (b === id ? [i] : []));
/** A copy of `m` whose locker state has `patch` (test setup). */
const withLockerState = (m: MapState, patch: Record<string, number | string | boolean | null>): MapState =>
  deepFreeze({
    ...m,
    buildingsById: { ...m.buildingsById, [LOCKER_ID]: { ...locker(m), state: { ...locker(m).state, ...patch } } },
  });
/** Live building count of the hub kinds (spec invulnerable / relocatableOnly). */
const hubCount = (m: MapState): number =>
  Object.values(m.buildingsById).filter((b) => bcfg.buildings[b.kind].relocatableOnly === true).length;

// ---------------------------------------------------------------------------

describe('개편 R5 config spec — hubs (the only place these values are pinned)', () => {
  it('MAP-120 [F] combatLocker and powerPanel are invulnerable + relocatableOnly; no other building is', () => {
    for (const kind of BUILDING_KIND_IDS) {
      const spec = bcfg.buildings[kind];
      const hub = kind === 'combatLocker' || kind === 'powerPanel';
      expect(spec.invulnerable === true, kind).toBe(hub);
      expect(spec.relocatableOnly === true, kind).toBe(hub);
    }
  });

  it('MAP-123 / 125 [T] relocation work ratio and locker tiers; [F] T2 needs the power panel and no parts', () => {
    expect(bcfg.relocation).toEqual({ workRatio: 0.5 });
    expect(bcfg.lockerTiers).toEqual({
      kinds: ['combatLocker'],
      maxTierAct1: 2,
      requiresPowerPanelTiers: [2],
      tiers: {
        2: { cost: { stone: 20, steel: 30 }, workTicks: 300 },
        3: { cost: { stone: 30, steel: 50 }, workTicks: 400 },
      },
    });
    // DAG ④-1: the T2 upgrade costs no parts.
    expect(bcfg.lockerTiers.tiers[2]!.cost.parts ?? 0).toBe(0);
  });

  it('MAP-125 / WLD-201 [F] combat locker initial state: tier 1 + two empty craft slots; T1 locker spec', () => {
    const spec = bcfg.buildings.combatLocker;
    expect(spec.initialState).toEqual({
      tier: 1,
      craft0Recipe: null,
      craft1Recipe: null,
      craft0Count: 0,
      craft1Count: 0,
      craft0WorkDone: 0,
      craft1WorkDone: 0,
    });
    expect(spec).toMatchObject({
      size: { w: 2, h: 4 },
      rotatable: true,
      conductsPower: true,
      dynamicLoad: 'combatLocker',
      cost: { wood: 20, stone: 10 },
      maxPerBase: 1,
    });
    for (const kind of BUILDING_KIND_IDS) {
      if (kind !== 'combatLocker') expect(bcfg.buildings[kind].initialState, kind).toBeUndefined();
    }
  });
});

describe('MAP-125 completion state and getHubTier', () => {
  it('MAP-125 a completed combat locker gets a copy of spec.initialState (tier 1); other buildings get {}', () => {
    expect(locker(FULL).state).toEqual(bcfg.buildings.combatLocker.initialState);
    expect(locker(FULL).state).not.toBe(bcfg.buildings.combatLocker.initialState);
    expect(getHubTier(locker(FULL))).toBe(1);
    expect(FULL.buildingsById[BED_ID]!.state).toEqual({});
    expect(FULL.buildingsById[PANEL_ID]!.state).toEqual({});
  });

  it('MAP-125 getHubTier reads an integer state.tier in 1..3, else 1', () => {
    expect(getHubTier(locker(withLockerState(FULL, { tier: 2 })))).toBe(2);
    expect(getHubTier(locker(withLockerState(FULL, { tier: 3 })))).toBe(3);
    for (const bad of [0, 4, 1.5, -1, 'x', null, true]) {
      expect(getHubTier(locker(withLockerState(FULL, { tier: bad }))), String(bad)).toBe(1);
    }
    expect(getHubTier(FULL.buildingsById[BED_ID]!)).toBe(1);
  });
});

describe('MAP-121 invulnerable', () => {
  it('MAP-121 damageStructureAt on a hub tile: applied 0, destroyed null, the same map (no structureHp entry)', () => {
    for (const tile of [ix(2, 2), ix(3, 5), PANEL_TILE]) {
      const r = damageStructureAt(FULL, tile, 1_000_000, mcfg, bcfg);
      expect(r.map, String(tile)).toBe(FULL);
      expect(r.applied).toBe(0);
      expect(r.destroyed).toBeNull();
      expect(r.cancelledBlueprints).toEqual([]);
      expect(Object.keys(r.map.structureHp)).toEqual([]);
    }
  });

  it('MAP-121 getStructureHealthAt on a hub = null (no HP feature); an ordinary building keeps its HP', () => {
    expect(getStructureHealthAt(FULL, ix(2, 3), bcfg)).toBeNull();
    expect(getStructureHealthAt(FULL, PANEL_TILE, bcfg)).toBeNull();
    expect(getStructureHealthAt(FULL, ix(12, 2), bcfg)).not.toBeNull();
  });

  it('MAP-121 enemy traversal through an impassable hub = blocked (never breakable)', () => {
    for (const tile of [...LOCKER_TILES, PANEL_TILE]) {
      expect(getTileTraversal(FULL, tile, 'enemy', mcfg, bcfg), String(tile)).toBe('blocked');
    }
  });
});

describe('MAP-122 demolish refused', () => {
  it('MAP-122 demolish on a relocatableOnly building → relocateOnly; other tiles of the same call are unaffected', () => {
    const r = designate(FULL, 'demolish', [{ x: 2, y: 3 }, { x: 8, y: 7 }, { x: 10, y: 2 }], mcfg, bcfg);
    expect(r.added).toEqual([ix(8, 7)]);
    expect(r.rejected).toEqual([
      { tile: { x: 2, y: 3 }, reason: 'relocateOnly' },
      { tile: { x: 10, y: 2 }, reason: 'relocateOnly' },
    ]);
    expect(r.map.designations[String(ix(2, 2))]).toBeUndefined();
  });

  it('MAP-122 relocateOnly is checked right after outOfBounds', () => {
    const r = designate(FULL, 'demolish', [{ x: -1, y: 0 }, { x: 3, y: 5 }], mcfg, bcfg);
    expect(r.rejected).toEqual([
      { tile: { x: -1, y: 0 }, reason: 'outOfBounds' },
      { tile: { x: 3, y: 5 }, reason: 'relocateOnly' },
    ]);
  });
});

describe('MAP-123 [이설] blueprint', () => {
  it('MAP-123 accepted: a relocation blueprint at "building:<anchor>"; the building itself is untouched', () => {
    const r = placeRelocationBlueprint(FULL, LOCKER_ID, { x: 5, y: 2 }, 0, mcfg, bcfg);
    expect(r.rejected).toBeNull();
    const key = `building:${ix(5, 2)}`;
    expect(r.placed).toBe(key);
    expect(r.map.blueprints[key]).toEqual({
      kind: 'combatLocker',
      tile: ix(5, 2),
      rotation: 0,
      delivered: {},
      workDone: 0,
      relocateFromBuildingId: LOCKER_ID,
    });
    expect(r.map.lastPlacement).toEqual([key]);
    expect(r.map.dirtyFlags).toEqual(FULL.dirtyFlags);
    expect(r.map.buildingsById[LOCKER_ID]).toBe(locker(FULL));
    expect(tilesOf(r.map, LOCKER_ID)).toEqual(tilesOf(FULL, LOCKER_ID));
    expect(findHubBlueprintKey(r.map, LOCKER_ID)).toBe(key);
    expect(findHubBlueprintKey(FULL, LOCKER_ID)).toBeNull();
  });

  it('MAP-123 maxPerBase is never checked (the locker is the base\'s only one and still relocates)', () => {
    expect(bcfg.buildings.combatLocker.maxPerBase).toBe(1);
    expect(placeBuildingBlueprint(FULL, 'combatLocker', { x: 5, y: 2 }, 0, mcfg, bcfg).rejected).toBe('maxPerBase');
    expect(placeRelocationBlueprint(FULL, LOCKER_ID, { x: 5, y: 2 }, 0, mcfg, bcfg).rejected).toBeNull();
  });

  it('MAP-123 cost {} and work = spec.workTicks × relocation.workRatio', () => {
    const r = placeRelocationBlueprint(FULL, PANEL_ID, { x: 10, y: 5 }, 0, mcfg, bcfg);
    const bp = r.map.blueprints[r.placed!]!;
    expect(getMissingCost(bp, bcfg)).toEqual({});
    expect(getBlueprintWork(bp, bcfg)).toBe(bcfg.buildings.powerPanel.workTicks * bcfg.relocation.workRatio);
  });

  it('MAP-123 notRelocatable: unknown id or a building without relocatableOnly', () => {
    expect(placeRelocationBlueprint(FULL, 999, { x: 5, y: 2 }, 0, mcfg, bcfg)).toEqual({
      map: FULL,
      placed: null,
      rejected: 'notRelocatable',
    });
    expect(placeRelocationBlueprint(FULL, BED_ID, { x: 5, y: 2 }, 0, mcfg, bcfg).rejected).toBe('notRelocatable');
  });

  it('MAP-123 hubBusy: a relocation or upgrade blueprint already points at the building (checked before invalidRotation)', () => {
    const first = placeRelocationBlueprint(FULL, PANEL_ID, { x: 10, y: 5 }, 0, mcfg, bcfg).map;
    const again = placeRelocationBlueprint(first, PANEL_ID, { x: 11, y: 5 }, 1, mcfg, bcfg);
    expect(again).toEqual({ map: first, placed: null, rejected: 'hubBusy' });
    const upgrading = placeHubUpgradeBlueprint(FULL, LOCKER_ID, { powerPanelCompleted: true }, bcfg).map;
    expect(placeRelocationBlueprint(upgrading, LOCKER_ID, { x: 5, y: 2 }, 0, mcfg, bcfg).rejected).toBe('hubBusy');
  });

  it('MAP-123 invalidRotation (non-rotatable power panel) before outOfBounds', () => {
    expect(placeRelocationBlueprint(FULL, PANEL_ID, { x: -5, y: 0 }, 1, mcfg, bcfg).rejected).toBe('invalidRotation');
  });

  it('MAP-123 outOfBounds before overlapsSource', () => {
    expect(placeRelocationBlueprint(FULL, LOCKER_ID, { x: 2, y: H - 2 }, 0, mcfg, bcfg).rejected).toBe('outOfBounds');
  });

  it('MAP-123 overlapsSource: the new footprint shares >= 1 tile with the current one (rotation included)', () => {
    expect(placeRelocationBlueprint(FULL, LOCKER_ID, { x: 3, y: 2 }, 0, mcfg, bcfg).rejected).toBe('overlapsSource');
    expect(placeRelocationBlueprint(FULL, LOCKER_ID, { x: 2, y: 2 }, 1, mcfg, bcfg).rejected).toBe('overlapsSource');
    expect(placeRelocationBlueprint(FULL, PANEL_ID, { x: 10, y: 2 }, 0, mcfg, bcfg).rejected).toBe('overlapsSource');
  });

  it('MAP-123 then the MAP-53 reasons: naturalObject → layerOccupied → blueprintExists', () => {
    expect(placeRelocationBlueprint(FULL, PANEL_ID, { x: 8, y: 9 }, 0, mcfg, bcfg).rejected).toBe('naturalObject');
    expect(placeRelocationBlueprint(FULL, PANEL_ID, { x: 8, y: 7 }, 0, mcfg, bcfg).rejected).toBe('layerOccupied');
    expect(placeRelocationBlueprint(FULL, PANEL_ID, { x: 12, y: 3 }, 0, mcfg, bcfg).rejected).toBe('layerOccupied');
    const other = placeBuildingBlueprint(FULL, 'bed', { x: 14, y: 6 }, 0, mcfg, bcfg).map;
    expect(placeRelocationBlueprint(other, PANEL_ID, { x: 14, y: 7 }, 0, mcfg, bcfg).rejected).toBe('blueprintExists');
  });

  it('MAP-123 pure: inputs are never mutated', () => {
    const frozen = deepFreeze(FULL);
    expect(() => placeRelocationBlueprint(frozen, LOCKER_ID, { x: 5, y: 2 }, 0, mcfg, bcfg)).not.toThrow();
  });
});

describe('MAP-124 relocation completion transaction', () => {
  const placed = placeRelocationBlueprint(FULL, LOCKER_ID, { x: 6, y: 2 }, 1, mcfg, bcfg);
  const KEY = placed.placed!;
  const LOADED = withLockerState(placed.map, { tier: 2, craft0Recipe: 'parts', craft0Count: 3, craft0WorkDone: 120 });
  const LOADED_DISABLED = deepFreeze({
    ...LOADED,
    buildingsById: { ...LOADED.buildingsById, [LOCKER_ID]: { ...locker(LOADED), enabled: false } },
  });

  it('MAP-124 the same BuildingInstance id · kind · enabled · state moves to the new anchor / rotation', () => {
    const r = completeHubBlueprint(LOADED_DISABLED, KEY, bcfg);
    const moved = locker(r.map);
    expect(moved).toEqual({
      ...locker(LOADED_DISABLED),
      anchorTile: ix(6, 2),
      rotation: 1,
    });
    expect(moved.state).toEqual(locker(LOADED_DISABLED).state);
    expect(r.relocated).toEqual({ buildingId: LOCKER_ID, fromTile: ix(2, 2), toTile: ix(6, 2) });
    expect(r.upgraded).toBeNull();
  });

  it('MAP-124 buildingIdByTile: old footprint cleared, new footprint (rotated 4x2) filled; nextBuildingSeq kept', () => {
    const r = completeHubBlueprint(LOADED, KEY, bcfg);
    const expected: number[] = [];
    for (let y = 2; y < 4; y++) for (let x = 6; x < 10; x++) expected.push(ix(x, y));
    expect(tilesOf(r.map, LOCKER_ID)).toEqual(expected.sort((a, b) => a - b));
    for (const t of LOCKER_TILES) expect(r.map.buildingIdByTile[t], String(t)).toBe(-1);
    expect(r.map.nextBuildingSeq).toBe(LOADED.nextBuildingSeq);
    expect(r.map.buildingIdByTile).not.toBe(LOADED.buildingIdByTile);
  });

  it('MAP-124 dirty nav · room · power raised, blueprint removed, lastPlacement unchanged', () => {
    const r = completeHubBlueprint(LOADED, KEY, bcfg);
    expect(r.map.dirtyFlags).toMatchObject({ nav: true, room: true, power: true });
    expect(r.map.blueprints[KEY]).toBeUndefined();
    expect(findHubBlueprintKey(r.map, LOCKER_ID)).toBeNull();
    expect(r.map.lastPlacement).toEqual(LOADED.lastPlacement);
  });

  it('MAP-124 completeBlueprint on a hub blueprint = completeHubBlueprint(...).map', () => {
    expect(completeBlueprint(LOADED, KEY, bcfg)).toEqual(completeHubBlueprint(LOADED, KEY, bcfg).map);
  });

  it('MAP-124 unknown key → the same map object; a pointed building that vanished → blueprint removed only', () => {
    const none = completeHubBlueprint(LOADED, 'building:0', bcfg);
    expect(none).toEqual({ map: LOADED, relocated: null, upgraded: null });
    expect(none.map).toBe(LOADED);
    const orphan = deepFreeze({ ...LOADED, blueprints: { ...LOADED.blueprints, [KEY]: { ...LOADED.blueprints[KEY]!, relocateFromBuildingId: 999 } } });
    const r = completeHubBlueprint(orphan, KEY, bcfg);
    expect(r.relocated).toBeNull();
    expect(r.upgraded).toBeNull();
    expect(r.map.blueprints[KEY]).toBeUndefined();
    expect(r.map.buildingsById).toEqual(orphan.buildingsById);
  });

  it('MAP-124 cancelling a relocation blueprint loses nothing (the building and its state stay)', () => {
    const c = cancelBlueprints(LOADED, [{ x: 6, y: 2 }], bcfg);
    expect(c.cancelled).toHaveLength(1);
    expect(c.map.buildingsById[LOCKER_ID]).toEqual(locker(LOADED));
    expect(tilesOf(c.map, LOCKER_ID)).toEqual(LOCKER_TILES.slice().sort((a, b) => a - b));
  });

  it('MAP-124 pure: frozen inputs', () => {
    expect(() => completeHubBlueprint(deepFreeze(LOADED), KEY, bcfg)).not.toThrow();
  });
});

describe('MAP-125 locker tier upgrade', () => {
  it('MAP-125 accepted: upgrade blueprint on the locker anchor; cost / work from lockerTiers.tiers[tier + 1]', () => {
    const r = placeHubUpgradeBlueprint(FULL, LOCKER_ID, { powerPanelCompleted: true }, bcfg);
    expect(r.rejected).toBeNull();
    const key = `building:${locker(FULL).anchorTile}`;
    expect(r.placed).toBe(key);
    const bp = r.map.blueprints[key]!;
    expect(bp).toEqual({
      kind: 'combatLocker',
      tile: locker(FULL).anchorTile,
      rotation: locker(FULL).rotation,
      delivered: {},
      workDone: 0,
      upgradeBuildingId: LOCKER_ID,
      upgradeTier: 2,
    });
    expect(getMissingCost(bp, bcfg)).toEqual(bcfg.lockerTiers.tiers[2]!.cost);
    expect(getBlueprintWork(bp, bcfg)).toBe(bcfg.lockerTiers.tiers[2]!.workTicks);
    expect(r.map.lastPlacement).toEqual([key]);
    expect(r.map.dirtyFlags).toEqual(FULL.dirtyFlags);
    expect(findHubBlueprintKey(r.map, LOCKER_ID)).toBe(key);
  });

  it('MAP-125 notUpgradable: not a completed tiered hub (power panel, bed, unknown id)', () => {
    for (const id of [PANEL_ID, BED_ID, 999]) {
      expect(placeHubUpgradeBlueprint(FULL, id, { powerPanelCompleted: true }, bcfg), String(id)).toEqual({
        map: FULL,
        placed: null,
        rejected: 'notUpgradable',
      });
    }
  });

  it('MAP-125 hubBusy before tierMax', () => {
    const relocating = placeRelocationBlueprint(withLockerState(FULL, { tier: 2 }), LOCKER_ID, { x: 6, y: 2 }, 0, mcfg, bcfg).map;
    expect(placeHubUpgradeBlueprint(relocating, LOCKER_ID, { powerPanelCompleted: true }, bcfg).rejected).toBe('hubBusy');
  });

  it('MAP-125 tierMax: tier >= lockerTiers.maxTierAct1 (T3 is act 2), checked before requiresPowerPanel', () => {
    const max = withLockerState(FULL, { tier: bcfg.lockerTiers.maxTierAct1 });
    expect(placeHubUpgradeBlueprint(max, LOCKER_ID, { powerPanelCompleted: false }, bcfg).rejected).toBe('tierMax');
  });

  it('MAP-125 requiresPowerPanel: the next tier is in requiresPowerPanelTiers and no completed power panel', () => {
    expect(bcfg.lockerTiers.requiresPowerPanelTiers).toContain(2);
    expect(placeHubUpgradeBlueprint(FULL, LOCKER_ID, { powerPanelCompleted: false }, bcfg).rejected).toBe('requiresPowerPanel');
  });

  it('MAP-125 completion: state.tier = upgradeTier, the rest of the state kept, dirty power, building not moved', () => {
    const loaded = withLockerState(FULL, { craft1Recipe: 'empAmmo', craft1Count: 4, craft1WorkDone: 50 });
    const r0 = placeHubUpgradeBlueprint(loaded, LOCKER_ID, { powerPanelCompleted: true }, bcfg);
    const r = completeHubBlueprint(r0.map, r0.placed!, bcfg);
    expect(locker(r.map).state).toEqual({ ...locker(loaded).state, tier: 2 });
    expect(locker(r.map).anchorTile).toBe(locker(loaded).anchorTile);
    expect(r.map.dirtyFlags.power).toBe(true);
    expect(r.map.blueprints[r0.placed!]).toBeUndefined();
    expect(r.upgraded).toEqual({ buildingId: LOCKER_ID, tier: 2 });
    expect(r.relocated).toBeNull();
    expect(getHubTier(locker(r.map))).toBe(2);
  });
});

describe('MAP-126 hub count invariant (DAG ③-1)', () => {
  it('MAP-126 no map call turns a hub kind 1 → 0: damage, demolish, relocation completion and cancel', () => {
    const before = hubCount(FULL);
    expect(before).toBe(2);
    let m = FULL;
    for (const tile of [...LOCKER_TILES, PANEL_TILE]) m = damageStructureAt(m, tile, 1_000_000, mcfg, bcfg).map;
    expect(hubCount(m)).toBe(before);
    m = designate(m, 'demolish', [{ x: 2, y: 2 }, { x: 10, y: 2 }], mcfg, bcfg).map;
    expect(hubCount(m)).toBe(before);
    const reloc = placeRelocationBlueprint(m, LOCKER_ID, { x: 6, y: 2 }, 0, mcfg, bcfg);
    expect(hubCount(cancelBlueprints(reloc.map, [{ x: 6, y: 2 }], bcfg).map)).toBe(before);
    const done = completeHubBlueprint(reloc.map, reloc.placed!, bcfg).map;
    expect(hubCount(done)).toBe(before);
    expect(done.buildingsById[LOCKER_ID]?.kind).toBe('combatLocker');
  });
});

describe('MapHubApi conformance', () => {
  it('exports every MapHubApi function', () => {
    expect(Object.keys(API).length).toBeGreaterThan(0);
    for (const name of ['getHubTier', 'findHubBlueprintKey', 'placeRelocationBlueprint', 'placeHubUpgradeBlueprint', 'completeHubBlueprint'] as const) {
      expect(typeof API[name], name).toBe('function');
    }
  });
});
