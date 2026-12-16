import { describe, expect, it } from 'vitest';
import { VIEW_CONFIG } from '../data/viewConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import type { ItemKindId } from '../sim/items/types';
import { completeBlueprint, computeRooms, placeBuildingBlueprint, toIndex } from '../sim/map';
import type { BuildingKindId, MapState, TileIndex, TilePos } from '../sim/map';
import { computePowerGrid, writePowerSlots } from '../sim/power';
import { buildNav, createWorld } from '../sim/world';
import type { WorldState } from '../sim/world/types';
import * as uiModule from './needsFood';
import type { BuildingSheetModel, NeedsFoodUiApi } from './types';

// W2-2 phase-1 contract: src/ui/needsFood.ts is a placeholder until phase 2 (the cast keeps typecheck green).
const ui = uiModule as unknown as NeedsFoodUiApi;
const cfg = SIM_CONFIG;
const view = VIEW_CONFIG;
const N = cfg.needs;
const tph = cfg.world.ticksPerGameHour;
const W0 = createWorld(20261203, cfg);
const WIDTH = W0.map.width;
const HATCH: TilePos = { x: W0.map.hatchIndex % WIDTH, y: Math.floor(W0.map.hatchIndex / WIDTH) };

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('unexpected empty value');
  return value;
}
const at = (dx: number, dy: number): TilePos => ({ x: HATCH.x + dx, y: HATCH.y + dy });
const idxOf = (p: TilePos): TileIndex => toIndex(WIDTH, p.x, p.y);
const FRESH = { hunger: 100, rest: 100, recreation: 100, wellFedUntilTick: null, lastMealStartTick: null };
/** World with explicit needs for every colonist (independent of createWorld's phase-2 defaults). */
const BASE: WorldState = { ...W0, needsById: Object.fromEntries(W0.colonistIds.map((id) => [id, FRESH])) };

function withItem(w: WorldState, itemKind: ItemKindId, amount: number, tile: TileIndex, freshness: number | null = null): WorldState {
  const id = `i${w.nextItemSeq}`;
  return { ...w, items: { ...w.items, [id]: { id, seq: w.nextItemSeq, itemKind, amount, tile, freshness } }, nextItemSeq: w.nextItemSeq + 1 };
}
function withBuilding(w: WorldState, kind: BuildingKindId, pos: TilePos): { world: WorldState; id: number } {
  const r = placeBuildingBlueprint(w.map, kind, pos, 0, cfg.map, cfg.build);
  const id = w.map.nextBuildingSeq;
  const map0: MapState = completeBlueprint(r.map, must(r.placed), cfg.build);
  const map = { ...map0, ...computeRooms(map0, cfg.map, cfg.build) };
  return { world: { ...w, map, nav: buildNav(map, cfg), powerGrid: computePowerGrid(map, cfg.build, cfg.power) }, id };
}
describe('W2-2 UI module (P1a-01/03/04/06)', () => {
  it('exports the NeedsFoodUiApi functions', () => {
    for (const fn of ['foodIndicator', 'stoveSheetModel', 'colonistNeedsModel', 'rosterBadge', 'buildingHeaderStatus'] as const) {
      expect(typeof ui[fn]).toBe('function');
    }
    // Overhaul R0 (MAP-91 / WLD-167): the zone lens / sheets / tools are gone with zones.
    for (const gone of ['zoneLensOverlay', 'stockpileSheetModel', 'applyStockpileEdit', 'queueZoneSettings', 'flushZoneSettings', 'growingSheetModel', 'zoneToolCommands', 'defaultZoneSettings']) {
      expect(gone in uiModule, gone).toBe(false);
    }
  });

  it('[T] view config: food days 3 / 1, rest badge below 10 (overhaul R0: no zone lens / presets / debounce)', () => {
    expect(view.signals.foodDays).toEqual({ yellowBelowDays: 3, redBelowDays: 1 });
    for (const gone of ['zoneTools', 'stockpilePresets', 'zoneFilterDebounceMs', 'zoneDefaults']) expect(gone in view, gone).toBe(false);
    expect(view.rosterBadges).toEqual({ restBelow: 10 });
    expect(view.stoveBills).toEqual({ defaultTarget: 5, step: 1 });
  });
});

describe('P1a-01 [식량 n일] food indicator', () => {
  const daily = (living: number): number => living * 24 * (100 / N.hunger.hoursToEmpty) * N.hunger.tierMultiplier.light;

  it('storage + ground food nutrition over the living colonists daily need; levels green / yellow / red', () => {
    const start = ui.foodIndicator(BASE, cfg, view);
    const nutrition = must(BASE.storage.preservedMeal) * N.nutrition.preservedMeal;
    expect(start).toEqual({ nutrition, dailyNeed: daily(3), days: Math.floor(nutrition / daily(3)), level: 'yellow' });
    const rich = withItem(withItem(BASE, 'rice', 30, idxOf(at(3, 3)), 1), 'simpleMeal', 5, idxOf(at(4, 3)), 1);
    const more = nutrition + 30 * N.nutrition.rice + 5 * N.nutrition.simpleMeal;
    expect(ui.foodIndicator(rich, cfg, view)).toMatchObject({ nutrition: more, days: Math.floor(more / daily(3)), level: 'green' });
    const empty: WorldState = { ...BASE, storage: { ...BASE.storage, preservedMeal: 0 } };
    expect(ui.foodIndicator(empty, cfg, view)).toMatchObject({ nutrition: 0, days: 0, level: 'red' });
  });

  it('개편 R1: every colonist eats (a downed one too); no colonists -> days null, green', () => {
    const oneDown: WorldState = { ...BASE, lifeById: { ...BASE.lifeById, c1: 'incapacitated' } };
    expect(ui.foodIndicator(oneDown, cfg, view).dailyNeed).toBe(daily(3));
    const nobody: WorldState = { ...BASE, colonistIds: [] };
    expect(ui.foodIndicator(nobody, cfg, view)).toMatchObject({ dailyNeed: 0, days: null, level: 'green' });
  });
});

describe('P1a-04 stove sheet', () => {
  it('stove: power, hygiene, recipes, bill rows (stock + active), canAddBill; null for other buildings', () => {
    const b = withBuilding(BASE, 'electricStove', at(2, 0));
    const stove = must(b.world.map.buildingsById[b.id]);
    const powered: WorldState = {
      ...b.world,
      map: { ...b.world.map, buildingsById: { ...b.world.map.buildingsById, [b.id]: writePowerSlots(stove, { powered: true }) } },
      storage: { ...b.world.storage, simpleMeal: 3 },
      billsByBuildingId: {
        [String(b.id)]: [
          { id: 1, recipe: 'simpleMeal', mode: 'doUntilX', target: 5, done: 0 },
          { id: 2, recipe: 'fineMeal', mode: 'doX', target: 2, done: 2 },
          { id: 3, recipe: 'preservedMeal', mode: 'forever', target: 0, done: 7 },
        ],
      },
    };
    const w = withItem(powered, 'simpleMeal', 4, idxOf(at(5, 5)), 1);
    const m = must(ui.stoveSheetModel(w, b.id, cfg));
    expect(m).toMatchObject({ id: b.id, kind: 'electricStove', powered: true, hygiene: 'dirty', canAddBill: true });
    expect(m.recipes).toEqual(must(cfg.food.stoves.electricStove).recipes);
    expect(m.bills).toEqual([
      { id: 1, recipe: 'simpleMeal', mode: 'doUntilX', target: 5, done: 0, stock: 7, active: false },
      { id: 2, recipe: 'fineMeal', mode: 'doX', target: 2, done: 2, stock: 0, active: false },
      { id: 3, recipe: 'preservedMeal', mode: 'forever', target: 0, done: 7, stock: must(w.storage.preservedMeal), active: true },
    ]);
    const unpowered = must(ui.stoveSheetModel(b.world, b.id, cfg));
    expect(unpowered.powered).toBe(false);
    expect(unpowered.bills).toEqual([]);
    const bed = withBuilding(BASE, 'bed', at(-3, -3));
    expect(ui.stoveSheetModel(bed.world, bed.id, cfg)).toBeNull();
    expect(ui.stoveSheetModel(BASE, 99, cfg)).toBeNull();
  });
});

describe('P1a-04 colonist needs block / P1a-06 roster badge', () => {
  it('colonistNeedsModel: rounded gauges, malnutrition stage, well-fed hours left, policy (no override since overhaul R0)', () => {
    const tick = 1000;
    const w: WorldState = {
      ...BASE,
      tick,
      needsById: { ...BASE.needsById, c1: { hunger: 42.6, rest: 9.4, recreation: 77.5, wellFedUntilTick: tick + 2 * tph + 1, lastMealStartTick: 10 } },
      healthById: { ...BASE.healthById, c1: { ...must(BASE.healthById.c1), malnutrition: 0.456, exhaustion: 0.004 } },
      foodPolicyById: { c1: 'feast' },
    };
    expect(ui.colonistNeedsModel(w, 'c1', cfg)).toEqual({
      colonistId: 'c1',
      hunger: 43,
      rest: 9,
      recreation: 78,
      malnutritionPct: 46,
      malnutritionStage: 'severe',
      exhaustionPct: 0,
      wellFed: true,
      wellFedHoursLeft: 3,
      policy: 'feast',
      // Overhaul R0 (WLD-167): no ration override — the effective policy is the personal one.
      effectivePolicy: 'feast',
      overridden: false,
    });
    expect(must(ui.colonistNeedsModel(BASE, 'c2', cfg))).toMatchObject({ policy: N.defaultPolicy, overridden: false, wellFed: false, wellFedHoursLeft: 0 });
    expect(ui.colonistNeedsModel(BASE, 'c9', cfg)).toBeNull();
  });

  it('rosterBadge: the most urgent of temp / hunger / rest; ties temp > hunger > rest; dead -> null', () => {
    const withNeeds = (hunger: number, rest: number, hypothermia = 0): WorldState => ({
      ...BASE,
      needsById: { ...BASE.needsById, c1: { ...FRESH, hunger, rest } },
      healthById: { ...BASE.healthById, c1: { ...must(BASE.healthById.c1), hypothermia } },
    });
    expect(ui.rosterBadge(BASE, 'c1', cfg, view)).toBeNull();
    expect(ui.rosterBadge(withNeeds(N.hunger.hungryBelow - 3, 100), 'c1', cfg, view)).toEqual({ kind: 'hunger' });
    expect(ui.rosterBadge(withNeeds(100, view.rosterBadges.restBelow - 1), 'c1', cfg, view)).toEqual({ kind: 'rest' });
    // hunger 0 (u = 1) beats rest 5 (u = 0.5)
    expect(ui.rosterBadge(withNeeds(0, 5), 'c1', cfg, view)).toEqual({ kind: 'hunger' });
    // rest 1 (u = 0.9) beats hunger 12 (u = 0.2)
    expect(ui.rosterBadge(withNeeds(12, 1), 'c1', cfg, view)).toEqual({ kind: 'rest' });
    // hypothermia 0.5 (u = 0.5) ties hunger 7.5 (u = 0.5): temp wins
    expect(ui.rosterBadge(withNeeds(N.hunger.hungryBelow / 2, 100, 0.5), 'c1', cfg, view)).toEqual({ kind: 'temp', illness: 'hypothermia' });
    // 개편 R1: a downed colonist keeps its badge (no dead state).
    const downed: WorldState = { ...withNeeds(0, 0), lifeById: { ...BASE.lifeById, c1: 'incapacitated' } };
    expect(ui.rosterBadge(downed, 'c1', cfg, view)).toEqual(ui.rosterBadge(withNeeds(0, 0), 'c1', cfg, view));
  });
});

describe('W2-1 memo: building sheet header status by role', () => {
  const base: BuildingSheetModel = {
    id: 1,
    kind: 'alarmRadar',
    anchor: 0,
    role: 'consumer',
    enabled: true,
    canToggle: true,
    isVent: false,
    powered: true,
    shed: false,
    broken: false,
    repairRequested: false,
    output: 0,
    consumption: 1,
    generator: null,
    battery: null,
    target: null,
    canTargetUp: false,
    canTargetDown: false,
  };
  const gen = { fuel: 10, fuelCapacity: 50, heat: 0, heatWarn: false, overdrive: false, autoRefuel: true };

  it('first match: broken, off / vent closed, vent open, generator, solar, battery, consumer, none', () => {
    const cases: [Partial<BuildingSheetModel>, ReturnType<NeedsFoodUiApi['buildingHeaderStatus']>][] = [
      [{ broken: true, enabled: false }, 'broken'],
      [{ enabled: false }, 'off'],
      [{ kind: 'vent', role: 'none', isVent: true, enabled: false }, 'ventClosed'],
      [{ kind: 'vent', role: 'none', isVent: true }, 'ventOpen'],
      [{ kind: 'woodGenerator', role: 'fuelGenerator', generator: { ...gen, fuel: 0 }, output: 0 }, 'noFuel'],
      [{ kind: 'woodGenerator', role: 'fuelGenerator', generator: gen, output: 10 }, 'generating'],
      [{ kind: 'woodGenerator', role: 'fuelGenerator', generator: gen, output: 0 }, 'idle'],
      [{ kind: 'solarPanel', role: 'solar', output: 3 }, 'generating'],
      [{ kind: 'solarPanel', role: 'solar', output: 0 }, 'idle'],
      [{ kind: 'battery', role: 'battery', battery: { stored: 5, capacity: 100 } }, 'storing'],
      [{ shed: true, powered: false }, 'shed'],
      [{}, 'powered'],
      [{ powered: false }, 'unpowered'],
      [{ kind: 'bed', role: 'none', canToggle: false, powered: false }, null],
    ];
    for (const [patch, expected] of cases) {
      expect(ui.buildingHeaderStatus({ ...base, ...patch }), JSON.stringify(patch)).toBe(expected);
    }
  });
});
