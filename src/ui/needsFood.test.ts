import { describe, expect, it } from 'vitest';
import { STOCKPILE_PRESET_IDS, VIEW_CONFIG } from '../data/viewConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { ITEM_CATEGORIES, ITEM_KIND_IDS } from '../sim/items/types';
import type { ItemKindId } from '../sim/items/types';
import { completeBlueprint, computeRooms, createZone, placeBuildingBlueprint, toIndex } from '../sim/map';
import type { BuildingKindId, MapState, StockpileSettings, TileIndex, TilePos, ZoneSettings } from '../sim/map';
import { computePowerGrid, writePowerSlots } from '../sim/power';
import { buildNav, createWorld } from '../sim/world';
import type { WorldState } from '../sim/world/types';
import * as uiModule from './needsFood';
import type { BuildingSheetModel, NeedsFoodUiApi, ZoneSettingsQueue } from './types';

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
const row = (dx: number, dy: number, n: number): TilePos[] => Array.from({ length: n }, (_, i) => at(dx + i, dy));
const FRESH = { hunger: 100, rest: 100, recreation: 100, wellFedUntilTick: null, lastMealStartTick: null };
/** World with explicit needs for every colonist (independent of createWorld's phase-2 defaults). */
const BASE: WorldState = { ...W0, needsById: Object.fromEntries(W0.colonistIds.map((id) => [id, FRESH])) };

function withItem(w: WorldState, itemKind: ItemKindId, amount: number, tile: TileIndex, freshness: number | null = null): WorldState {
  const id = `i${w.nextItemSeq}`;
  return { ...w, items: { ...w.items, [id]: { id, seq: w.nextItemSeq, itemKind, amount, tile, freshness } }, nextItemSeq: w.nextItemSeq + 1 };
}
function withZone(w: WorldState, settings: ZoneSettings, tiles: readonly TilePos[]): { world: WorldState; zoneId: number } {
  const r = createZone(w.map, settings, tiles, cfg.map, cfg.build);
  return { world: { ...w, map: r.map }, zoneId: must(r.zoneId) };
}
function withBuilding(w: WorldState, kind: BuildingKindId, pos: TilePos): { world: WorldState; id: number } {
  const r = placeBuildingBlueprint(w.map, kind, pos, 0, cfg.map, cfg.build);
  const id = w.map.nextBuildingSeq;
  const map0: MapState = completeBlueprint(r.map, must(r.placed), cfg.build);
  const map = { ...map0, ...computeRooms(map0, cfg.map, cfg.build) };
  return { world: { ...w, map, nav: buildNav(map, cfg), powerGrid: computePowerGrid(map, cfg.build, cfg.power) }, id };
}
const STOCK: StockpileSettings = {
  kind: 'stockpile',
  priority: 'normal',
  // = the 'all' preset (PR-W3-2A adds the equipment category).
  allowedCategories: ['material', 'rawFood', 'cookedMeal', 'preservedFood', 'equipment'],
  deniedItems: [],
};

describe('W2-2 UI module (P1a-01/03/04/06)', () => {
  it('exports the NeedsFoodUiApi functions', () => {
    for (const fn of [
      'foodIndicator',
      'zoneLensOverlay',
      'stockpileSheetModel',
      'applyStockpileEdit',
      'queueZoneSettings',
      'flushZoneSettings',
      'growingSheetModel',
      'stoveSheetModel',
      'colonistNeedsModel',
      'rosterBadge',
      'buildingHeaderStatus',
      'zoneToolCommands',
    ] as const) {
      expect(typeof ui[fn]).toBe('function');
    }
  });

  it('[T] view config: food days 3 / 1, zone lens, presets, 400 ms debounce, rest badge below 10', () => {
    expect(view.signals.foodDays).toEqual({ yellowBelowDays: 3, redBelowDays: 1 });
    expect(view.zoneTools).toEqual({ lens: 'zone' });
    expect(STOCKPILE_PRESET_IDS).toEqual(['all', 'freezer', 'yard', 'kitchen']);
    expect(view.stockpilePresets.all).toEqual({ categories: [...ITEM_CATEGORIES], priority: null });
    expect(view.zoneFilterDebounceMs).toBe(400);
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

  it('dead colonists do not eat; nobody alive -> days null, green', () => {
    const oneDead: WorldState = { ...BASE, lifeById: { ...BASE.lifeById, c1: 'dead' } };
    expect(ui.foodIndicator(oneDead, cfg, view).dailyNeed).toBe(daily(2));
    const allDead: WorldState = { ...BASE, lifeById: Object.fromEntries(BASE.colonistIds.map((id) => [id, 'dead' as const])) };
    expect(ui.foodIndicator(allDead, cfg, view)).toMatchObject({ dailyNeed: 0, days: null, level: 'green' });
  });
});

describe('UX-04 zone lens / P1a-03 zone tools', () => {
  it('zoneLensOverlay: one entry per zone tile, ascending zone id then tile', () => {
    let w = withZone(BASE, { kind: 'growing', crop: null }, [at(-2, 4), at(-3, 4)]).world;
    w = withZone(w, { ...STOCK, priority: 'high' }, [at(3, 3)]).world;
    expect(ui.zoneLensOverlay(w).tiles).toEqual([
      { tile: idxOf(at(-3, 4)), zoneId: 1, kind: 'growing', priority: null, crop: null },
      { tile: idxOf(at(-2, 4)), zoneId: 1, kind: 'growing', priority: null, crop: null },
      { tile: idxOf(at(3, 3)), zoneId: 2, kind: 'stockpile', priority: 'high', crop: null },
    ]);
    expect(ui.zoneLensOverlay(BASE).tiles).toEqual([]);
  });

  it('zoneToolCommands: stockpile (normal, all categories) / growing (rice) / erase per zone; no tiles -> []', () => {
    const tiles = [at(1, 1), at(2, 1)];
    expect(ui.zoneToolCommands('stockpile', tiles, BASE, view)).toEqual([
      { type: 'createZone', zone: { kind: 'stockpile', priority: 'normal', allowedCategories: [...view.stockpilePresets.all.categories], deniedItems: [] }, tiles },
    ]);
    expect(ui.zoneToolCommands('growing', tiles, BASE, view)).toEqual([{ type: 'createZone', zone: { kind: 'growing', crop: 'rice' }, tiles }]);
    let w = withZone(BASE, STOCK, [at(1, 1), at(2, 1)]).world;
    w = withZone(w, { kind: 'growing', crop: 'rice' }, [at(3, 1)]).world;
    expect(ui.zoneToolCommands('zoneErase', [at(3, 1), at(5, 5), at(2, 1)], w, view)).toEqual([
      { type: 'removeZoneTiles', zoneId: 1, tiles: [at(2, 1)] },
      { type: 'removeZoneTiles', zoneId: 2, tiles: [at(3, 1)] },
    ]);
    expect(ui.zoneToolCommands('stockpile', [], BASE, view)).toEqual([]);
    expect(ui.zoneToolCommands('zoneErase', [at(5, 5)], w, view)).toEqual([]);
  });

  it('[F] AI-44 zoneDefaults: stockpile normal / all preset, growing rice (the W2-2 behaviour, now data)', () => {
    expect(view.zoneDefaults).toEqual({ stockpile: { priority: 'normal', preset: 'all' }, growingCrop: 'rice' });
  });

  it('AI-44 defaultZoneSettings is the one helper and follows the injected view (fresh arrays every call)', () => {
    expect(ui.defaultZoneSettings('stockpile', view)).toEqual({
      kind: 'stockpile',
      priority: 'normal',
      allowedCategories: [...view.stockpilePresets.all.categories],
      deniedItems: [],
    });
    expect(ui.defaultZoneSettings('growing', view)).toEqual({ kind: 'growing', crop: 'rice' });
    const custom = { ...view, zoneDefaults: { stockpile: { priority: 'high', preset: 'yard' }, growingCrop: 'sweetPotato' } } as const;
    expect(ui.defaultZoneSettings('stockpile', custom)).toEqual({
      kind: 'stockpile',
      priority: 'high',
      allowedCategories: [...view.stockpilePresets.yard.categories],
      deniedItems: [],
    });
    expect(ui.defaultZoneSettings('growing', custom)).toEqual({ kind: 'growing', crop: 'sweetPotato' });
    const a = ui.defaultZoneSettings('stockpile', view);
    const b = ui.defaultZoneSettings('stockpile', view);
    if (a.kind !== 'stockpile' || b.kind !== 'stockpile') throw new Error('stockpile expected');
    expect(a.allowedCategories).not.toBe(b.allowedCategories);
    expect(a.allowedCategories).not.toBe(view.stockpilePresets.all.categories);
  });

  it('AI-44 zoneToolCommands uses the injected view (never VIEW_CONFIG directly)', () => {
    const tiles = [at(1, 1)];
    const custom = { ...view, zoneDefaults: { stockpile: { priority: 'low', preset: 'kitchen' }, growingCrop: 'sweetPotato' } } as const;
    expect(ui.zoneToolCommands('stockpile', tiles, BASE, custom)).toEqual([
      { type: 'createZone', zone: ui.defaultZoneSettings('stockpile', custom), tiles },
    ]);
    expect(ui.zoneToolCommands('growing', tiles, BASE, custom)).toEqual([
      { type: 'createZone', zone: { kind: 'growing', crop: 'sweetPotato' }, tiles },
    ]);
  });
});

describe('P1a-04 stockpile sheet (OQ-126 presets, filters, debounce)', () => {
  it('model: preset detection, categories / items, used tiles; null for unknown or growing zones', () => {
    const z = withZone(BASE, STOCK, row(3, 3, 3));
    const w = withItem(z.world, 'wood', 10, idxOf(at(3, 3)));
    const m = must(ui.stockpileSheetModel(w, z.zoneId, cfg, view));
    expect(m).toMatchObject({ zoneId: z.zoneId, priority: 'normal', preset: 'all', tileCount: 3, usedTiles: 1 });
    expect(m.categories).toEqual(ITEM_CATEGORIES.map((category) => ({ category, allowed: true })));
    expect(m.items.map((i) => i.itemKind)).toEqual(ITEM_KIND_IDS);
    expect(m.items.every((i) => i.allowed && i.category === cfg.item.items[i.itemKind].category)).toBe(true);

    const kitchen = withZone(BASE, { ...STOCK, allowedCategories: ['rawFood', 'cookedMeal'] }, [at(3, 3)]);
    expect(must(ui.stockpileSheetModel(kitchen.world, kitchen.zoneId, cfg, view)).preset).toBe('kitchen');
    const freezer = withZone(BASE, { ...STOCK, priority: 'high', allowedCategories: ['rawFood', 'cookedMeal'] }, [at(3, 3)]);
    expect(must(ui.stockpileSheetModel(freezer.world, freezer.zoneId, cfg, view)).preset).toBe('freezer');
    const custom = withZone(BASE, { ...STOCK, deniedItems: ['wildBerry'] }, [at(3, 3)]);
    const cm = must(ui.stockpileSheetModel(custom.world, custom.zoneId, cfg, view));
    expect(cm.preset).toBeNull();
    expect(cm.items.find((i) => i.itemKind === 'wildBerry')?.allowed).toBe(false);

    const g = withZone(BASE, { kind: 'growing', crop: 'rice' }, [at(3, 3)]);
    expect(ui.stockpileSheetModel(g.world, g.zoneId, cfg, view)).toBeNull();
    expect(ui.stockpileSheetModel(BASE, 42, cfg, view)).toBeNull();
  });

  it('applyStockpileEdit: preset / priority / category / item rules (pure, canonical order)', () => {
    const s: StockpileSettings = { ...STOCK, allowedCategories: ['material'], deniedItems: ['stone'] };
    const frozen = JSON.stringify(s);
    expect(ui.applyStockpileEdit(s, { kind: 'preset', preset: 'freezer' }, view)).toEqual({
      ...s,
      priority: 'high',
      allowedCategories: ['rawFood', 'cookedMeal'],
      deniedItems: [],
    });
    expect(ui.applyStockpileEdit(s, { kind: 'preset', preset: 'yard' }, view)).toEqual({ ...s, allowedCategories: ['material'], deniedItems: [] });
    expect(ui.applyStockpileEdit(s, { kind: 'priority', priority: 'low' }, view)).toEqual({ ...s, priority: 'low' });
    expect(ui.applyStockpileEdit(s, { kind: 'category', category: 'rawFood', allowed: true }, view).allowedCategories).toEqual(['material', 'rawFood']);
    expect(ui.applyStockpileEdit(s, { kind: 'category', category: 'material', allowed: false }, view)).toEqual({
      ...s,
      allowedCategories: [],
      deniedItems: [],
    });
    expect(ui.applyStockpileEdit(s, { kind: 'item', itemKind: 'wood', allowed: false }, view).deniedItems).toEqual(['wood', 'stone']);
    expect(ui.applyStockpileEdit(s, { kind: 'item', itemKind: 'stone', allowed: true }, view).deniedItems).toEqual([]);
    // denying a kind whose category is not allowed changes nothing
    expect(ui.applyStockpileEdit(s, { kind: 'item', itemKind: 'rice', allowed: false }, view)).toEqual(s);
    // allowing a kind of a refused category adds the category and denies its siblings
    expect(ui.applyStockpileEdit(s, { kind: 'item', itemKind: 'rice', allowed: true }, view)).toEqual({
      ...s,
      allowedCategories: ['material', 'rawFood'],
      deniedItems: ['stone', 'sweetPotato', 'wildBerry'],
    });
    expect(JSON.stringify(s)).toBe(frozen);
  });

  it('OQ-126 ③ debounce: the last edit per zone is sent once, after the quiet time', () => {
    const d = view.zoneFilterDebounceMs;
    const a: ZoneSettings = { ...STOCK, priority: 'low' };
    const b: ZoneSettings = { ...STOCK, priority: 'high' };
    let q: ZoneSettingsQueue = { pending: [] };
    q = ui.queueZoneSettings(q, 2, a, 1000, view);
    q = ui.queueZoneSettings(q, 1, a, 1100, view);
    q = ui.queueZoneSettings(q, 2, b, 1200, view);
    expect(q.pending).toEqual([
      { zoneId: 1, settings: a, dueMs: 1100 + d },
      { zoneId: 2, settings: b, dueMs: 1200 + d },
    ]);
    const early = ui.flushZoneSettings(q, 1100 + d - 1);
    expect(early.commands).toEqual([]);
    expect(early.queue).toEqual(q);
    const one = ui.flushZoneSettings(q, 1100 + d);
    expect(one.commands).toEqual([{ type: 'setZoneSettings', zoneId: 1, settings: a }]);
    expect(one.queue.pending.map((p) => p.zoneId)).toEqual([2]);
    const all = ui.flushZoneSettings(one.queue, 1200 + d);
    expect(all.commands).toEqual([{ type: 'setZoneSettings', zoneId: 2, settings: b }]);
    expect(all.queue).toEqual({ pending: [] });
  });
});

describe('P1a-04 growing / stove sheets', () => {
  it('growing: crop, planted / mature counts, mean growth %, max frost %; null for stockpiles / unknown', () => {
    const z = withZone(BASE, { kind: 'growing', crop: 'sweetPotato' }, row(-4, 4, 4));
    const tiles = row(-4, 4, 4).map(idxOf);
    const w: WorldState = {
      ...z.world,
      cropsByTile: {
        [String(tiles[0])]: { crop: 'sweetPotato', growth: 1, frost: 0 },
        [String(tiles[1])]: { crop: 'sweetPotato', growth: 0.5, frost: 0.25 },
        [String(tiles[2])]: { crop: 'rice', growth: 0.25, frost: 0.1 },
      },
    };
    expect(ui.growingSheetModel(w, z.zoneId, cfg)).toEqual({
      zoneId: z.zoneId,
      crop: 'sweetPotato',
      tileCount: 4,
      planted: 3,
      mature: 1,
      growthPct: Math.round((100 * (1 + 0.5 + 0.25)) / 3),
      frostPct: 25,
    });
    const s = withZone(BASE, STOCK, [at(3, 3)]);
    expect(ui.growingSheetModel(s.world, s.zoneId, cfg)).toBeNull();
    expect(ui.growingSheetModel(BASE, 42, cfg)).toBeNull();
  });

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
  it('colonistNeedsModel: rounded gauges, malnutrition stage, well-fed hours left, policy vs override', () => {
    const tick = 1000;
    const w: WorldState = {
      ...BASE,
      tick,
      needsById: { ...BASE.needsById, c1: { hunger: 42.6, rest: 9.4, recreation: 77.5, wellFedUntilTick: tick + 2 * tph + 1, lastMealStartTick: 10 } },
      healthById: { ...BASE.healthById, c1: { ...must(BASE.healthById.c1), malnutrition: 0.456, exhaustion: 0.004 } },
      foodPolicyById: { c1: 'feast' },
      rationOverride: { mode: 'survival' },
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
      effectivePolicy: 'ration',
      overridden: true,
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
    const dead: WorldState = { ...withNeeds(0, 0), lifeById: { ...BASE.lifeById, c1: 'dead' } };
    expect(ui.rosterBadge(dead, 'c1', cfg, view)).toBeNull();
  });
});

describe('W2-1 memo: building sheet header status by role', () => {
  const base: BuildingSheetModel = {
    id: 1,
    kind: 'lamp',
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
