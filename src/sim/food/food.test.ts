import { describe, expect, it } from 'vitest';
import { FOOD_CONFIG } from '../../data/foodConfig';
import { ITEM_CONFIG } from '../../data/itemConfig';
import { SIM_CONFIG } from '../../data/worldConfig';
import { completeBlueprint, computeRooms, placeBuildingBlueprint, toIndex } from '../map';
import type { BuildingInstance, MapState, StructureKind, TilePos } from '../map/types';
import { createRngStreams, nextChance } from '../rng';
import type { RngState } from '../rng/types';
import { createWorld } from '../world';
import * as foodModule from './index';
import { BILL_MODES, RECIPE_IDS } from './types';
import type { Bill, CropState, FoodApi, FoodRuntimeConfig, IngredientCandidate } from './types';

/** Phase 1 (W2-2): the implementation does not exist yet; ./index re-exports it in phase 2. */
const api = foodModule as unknown as FoodApi;
const cfg = FOOD_CONFIG;
const rt: FoodRuntimeConfig = { food: cfg, item: ITEM_CONFIG };
const sim = SIM_CONFIG;

const FOOD_API_FUNCTIONS: readonly (keyof FoodApi)[] = [
  'cropGrowthFactor',
  'advanceCropHour',
  'getHarvestYield',
  'getSowWork',
  'getHarvestWork',
  'isBerryReady',
  'spoilageBand',
  'spoilagePerHour',
  'isBillActive',
  'isValidBill',
  'chooseIngredients',
  'getStoveHygiene',
  'rollCookingFailure',
];

const crop = (patch: Partial<CropState> = {}): CropState => ({ crop: 'rice', growth: 0, frost: 0, ...patch });
const bill = (patch: Partial<Bill>): Bill => ({ id: 1, recipe: 'simpleMeal', mode: 'doX', target: 3, done: 0, ...patch });

describe('FOOD config spec values', () => {
  it('[F] OQ-107 crops: rice T 3.0 days L 1 Y 1; sweet potato T 1.5 L 1 Y 0.5 (cold tolerant: slower growth, slower frost)', () => {
    expect(cfg.crops.rice).toMatchObject({ item: 'rice', growDays: 3, laborMultiplier: 1, yieldMultiplier: 1 });
    expect(cfg.crops.sweetPotato).toMatchObject({ item: 'sweetPotato', growDays: 1.5, laborMultiplier: 1, yieldMultiplier: 0.5 });
    expect(cfg.crops.sweetPotato.coldGrowthMultiplier).toBeGreaterThan(cfg.crops.rice.coldGrowthMultiplier);
    expect(cfg.crops.sweetPotato.frostBelow).toBeLessThan(cfg.crops.rice.frostBelow);
    expect(cfg.crops.sweetPotato.frostHoursToKill).toBeGreaterThan(cfg.crops.rice.frostHoursToKill);
    expect(cfg.crops.sweetPotato.growTemp.max).toBeGreaterThan(cfg.crops.rice.growTemp.max);
  });

  it('[F] forage wild berries, the bush regrows after 72 h', () => {
    expect(cfg.forage.item).toBe('wildBerry');
    expect(cfg.forage.regrowHours).toBe(72);
  });

  it('[F] OQ-123 recipes: simple = 1 rice or sweet potato; fine = rice + sweet potato; preserved = 2 different (no berries anywhere)', () => {
    expect(RECIPE_IDS).toEqual(['simpleMeal', 'fineMeal', 'preservedMeal']);
    expect(cfg.recipes.simpleMeal.ingredients).toEqual({ count: 1, distinctKinds: false, allowed: ['rice', 'sweetPotato'] });
    expect(cfg.recipes.fineMeal.ingredients).toEqual({ count: 2, distinctKinds: true, allowed: ['rice', 'sweetPotato'] });
    // GDD pieces 1 / 3 (W2-2 stage-1 review): the preserved meal never takes wild berries.
    expect(cfg.recipes.preservedMeal.ingredients).toEqual({ count: 2, distinctKinds: true, allowed: ['rice', 'sweetPotato'] });
    for (const id of RECIPE_IDS) expect(cfg.recipes[id].ingredients.allowed).not.toContain('wildBerry');
    for (const id of RECIPE_IDS) expect(cfg.recipes[id].product).toBe(id);
    expect(cfg.stoves.electricStove?.recipes).toEqual(RECIPE_IDS);
    expect(BILL_MODES).toEqual(['doX', 'doUntilX', 'forever']);
    expect(cfg.cooking.dirtyTerrains).toEqual(['soil']);
  });

  it('[F] spoilage: short 72 h / long 480 h / none; > 10 °C 1×, 0 < T <= 10 0.25×, <= 0 0×; outdoors 1.5×, hatch 1×', () => {
    expect(cfg.spoilage.shelfLifeHours).toEqual({ none: null, long: 480, short: 72 });
    expect(cfg.spoilage.roomAbove).toBe(10);
    expect(cfg.spoilage.chilledAbove).toBe(0);
    expect(cfg.spoilage.bandMultiplier).toEqual({ room: 1, chilled: 0.25, frozen: 0 });
    expect(cfg.spoilage.exposureMultiplier).toEqual({ roofed: 1, outdoor: 1.5, shelter: 1 });
    expect(cfg.spoilage.shelterBand).toBe('room');
  });

  it('[T] director scale: base yield 2, forage 4; Claude proposal: sow / harvest 75, cook 300 / 450 / 600, dirty failure 20%, 10 bills, target <= 99', () => {
    expect(cfg.farming).toEqual({ baseYield: 2, sowWorkTicks: 75, harvestWorkTicks: 75 });
    expect(cfg.forage.amount).toBe(4);
    expect(RECIPE_IDS.map((r) => cfg.recipes[r].workTicks)).toEqual([300, 450, 600]);
    expect(cfg.cooking.dirtyFailChance).toBe(0.2);
    expect(cfg.stoves.electricStove?.maxBills).toBe(10);
    expect(cfg.cooking.maxTarget).toBe(99);
  });
});

describe('FOOD module', () => {
  it('exports every FoodApi function (phase 2 implements them under ./ and re-exports from ./index)', () => {
    for (const name of FOOD_API_FUNCTIONS) expect(typeof (foodModule as Record<string, unknown>)[name], name).toBe('function');
  });
});

describe('FOOD-11/12 crop growth and frost', () => {
  it('growth factor: full inside growTemp, cold multiplier between frostBelow and growTemp.min, 0 when freezing or too hot', () => {
    for (const id of ['rice', 'sweetPotato'] as const) {
      const spec = cfg.crops[id];
      expect(api.cropGrowthFactor(id, spec.growTemp.min, cfg), id).toBe(1);
      expect(api.cropGrowthFactor(id, spec.growTemp.max, cfg), id).toBe(1);
      expect(api.cropGrowthFactor(id, spec.growTemp.max + 0.1, cfg), id).toBe(0);
      expect(api.cropGrowthFactor(id, spec.growTemp.min - 0.1, cfg), id).toBe(spec.coldGrowthMultiplier);
      expect(api.cropGrowthFactor(id, spec.frostBelow, cfg), id).toBe(spec.coldGrowthMultiplier);
      expect(api.cropGrowthFactor(id, spec.frostBelow - 0.1, cfg), id).toBe(0);
    }
    expect(api.cropGrowthFactor('sweetPotato', cfg.crops.sweetPotato.growTemp.min - 1, cfg)).toBeGreaterThan(0);
  });

  it('24 h a day: rice matures after 3 × 24 game hours at a warm temperature, sweet potato after 1.5 × 24', () => {
    for (const id of ['rice', 'sweetPotato'] as const) {
      let state = crop({ crop: id });
      const hours = cfg.crops[id].growDays * 24;
      for (let h = 0; h < hours - 1; h++) state = api.advanceCropHour(state, 20, cfg).crop ?? state;
      expect(state.growth, id).toBeLessThan(1);
      state = api.advanceCropHour(state, 20, cfg).crop ?? state;
      expect(state.growth, id).toBeCloseTo(1, 9);
      const more = api.advanceCropHour(state, 20, cfg).crop;
      expect(more?.growth, id).toBe(1);
    }
  });

  it('frost accumulates below frostBelow and recovers gradually above it (never an instant reset)', () => {
    const rice = cfg.crops.rice;
    const cold = api.advanceCropHour(crop({ growth: 0.5 }), rice.frostBelow - 1, cfg);
    expect(cold.died).toBe(false);
    expect(cold.crop?.frost).toBeCloseTo(1 / rice.frostHoursToKill, 12);
    expect(cold.crop?.growth).toBe(0.5); // freezing: no growth
    const warm = api.advanceCropHour(crop({ growth: 0.5, frost: 0.5 }), 20, cfg);
    expect(warm.crop?.frost).toBeCloseTo(0.5 - 1 / rice.frostRecoveryHours, 12);
    const clean = api.advanceCropHour(crop({ frost: 1e-6 }), 20, cfg);
    expect(clean.crop?.frost).toBe(0);
  });

  it('frost 100% kills the crop: rice after frostHoursToKill hours of freezing', () => {
    let state: CropState | null = crop({ growth: 0.3 });
    let hours = 0;
    while (state !== null) {
      const r = api.advanceCropHour(state, cfg.crops.rice.frostBelow - 5, cfg);
      hours++;
      expect(r.died).toBe(r.crop === null);
      state = r.crop;
      if (hours > 1000) throw new Error('never died');
    }
    // 72 additions of 1/72 may stay a hair below 1 in floating point: allow the next hour.
    expect(hours).toBeGreaterThanOrEqual(cfg.crops.rice.frostHoursToKill);
    expect(hours).toBeLessThanOrEqual(cfg.crops.rice.frostHoursToKill + 1);
  });

  it('never mutates its input', () => {
    const input = Object.freeze(crop({ growth: 0.2, frost: 0.2 }));
    api.advanceCropHour(input, -20, cfg);
    expect(input).toEqual(crop({ growth: 0.2, frost: 0.2 }));
  });
});

describe('FOOD-13/14 harvest yield and labour', () => {
  it('yield = floor(baseYield × Y × (1 - frost))', () => {
    const base = cfg.farming.baseYield;
    expect(api.getHarvestYield(crop({ growth: 1 }), cfg)).toBe(Math.floor(base * cfg.crops.rice.yieldMultiplier));
    expect(api.getHarvestYield(crop({ crop: 'sweetPotato', growth: 1 }), cfg)).toBe(
      Math.floor(base * cfg.crops.sweetPotato.yieldMultiplier),
    );
    expect(api.getHarvestYield(crop({ growth: 1, frost: 0.5 }), cfg)).toBe(Math.floor(base * 0.5));
    expect(api.getHarvestYield(crop({ growth: 1, frost: 0.99 }), cfg)).toBe(0);
  });

  it('per-day output ratio follows the GDD: sweet potato = rice (half the yield in half the time)', () => {
    const perDay = (id: 'rice' | 'sweetPotato') =>
      api.getHarvestYield(crop({ crop: id, growth: 1 }), cfg) / cfg.crops[id].growDays;
    expect(perDay('sweetPotato')).toBeCloseTo(perDay('rice'), 9);
  });

  it('sow / harvest work = base × L', () => {
    for (const id of ['rice', 'sweetPotato'] as const) {
      expect(api.getSowWork(id, cfg)).toBe(cfg.farming.sowWorkTicks * cfg.crops[id].laborMultiplier);
      expect(api.getHarvestWork(id, cfg)).toBe(cfg.farming.harvestWorkTicks * cfg.crops[id].laborMultiplier);
    }
  });
});

describe('FOOD-20 wild berry regrowth', () => {
  it('a bush is ready without an entry or once its tick has come', () => {
    expect(api.isBerryReady({}, 5, 0)).toBe(true);
    expect(api.isBerryReady({ '5': 100 }, 5, 99)).toBe(false);
    expect(api.isBerryReady({ '5': 100 }, 5, 100)).toBe(true);
    expect(api.isBerryReady({ '5': 100 }, 6, 0)).toBe(true);
  });
});

describe('FOOD-40~42 spoilage', () => {
  it('bands: > 10 room, (0, 10] chilled, <= 0 frozen', () => {
    expect(api.spoilageBand(10.01, cfg)).toBe('room');
    expect(api.spoilageBand(10, cfg)).toBe('chilled');
    expect(api.spoilageBand(0.01, cfg)).toBe('chilled');
    expect(api.spoilageBand(0, cfg)).toBe('frozen');
    expect(api.spoilageBand(-30, cfg)).toBe('frozen');
  });

  it('per hour = 1 / shelf life × band × exposure; non-perishables 0', () => {
    expect(api.spoilagePerHour('simpleMeal', 20, 'roofed', rt)).toBeCloseTo(1 / 72, 12);
    expect(api.spoilagePerHour('rice', 20, 'roofed', rt)).toBeCloseTo(1 / 480, 12);
    expect(api.spoilagePerHour('rice', 20, 'outdoor', rt)).toBeCloseTo(1.5 / 480, 12);
    expect(api.spoilagePerHour('fineMeal', 5, 'roofed', rt)).toBeCloseTo(0.25 / 72, 12);
    expect(api.spoilagePerHour('fineMeal', 5, 'outdoor', rt)).toBeCloseTo((0.25 * 1.5) / 72, 12);
    expect(api.spoilagePerHour('fineMeal', 0, 'outdoor', rt)).toBe(0);
    expect(api.spoilagePerHour('preservedMeal', 40, 'outdoor', rt)).toBe(0);
    expect(api.spoilagePerHour('wood', 40, 'outdoor', rt)).toBe(0);
  });

  it('the shelter hatch always spoils at room speed × 1.0 whatever the temperature', () => {
    for (const t of [-20, 5, 35]) {
      expect(api.spoilagePerHour('wildBerry', t, 'shelter', rt)).toBeCloseTo(1 / 480, 12);
    }
  });

  it('a cooked meal kept at room temperature under a roof is gone after exactly 3 days', () => {
    const perHour = api.spoilagePerHour('simpleMeal', 22, 'roofed', rt);
    expect(perHour * 72).toBeCloseTo(1, 9);
    const outdoor = api.spoilagePerHour('simpleMeal', 22, 'outdoor', rt);
    expect(outdoor * 48).toBeCloseTo(1, 9); // ×1.5 => 2 days
  });
});

describe('FOOD-32 bills', () => {
  it('isBillActive: doX until done, doUntilX while the stock is below target, forever always', () => {
    expect(api.isBillActive(bill({ mode: 'doX', target: 3, done: 2 }), 99)).toBe(true);
    expect(api.isBillActive(bill({ mode: 'doX', target: 3, done: 3 }), 0)).toBe(false);
    expect(api.isBillActive(bill({ mode: 'doUntilX', target: 5 }), 4)).toBe(true);
    expect(api.isBillActive(bill({ mode: 'doUntilX', target: 5 }), 5)).toBe(false);
    expect(api.isBillActive(bill({ mode: 'forever', target: 0 }), 1000)).toBe(true);
  });

  it('isValidBill: stove recipes only, integer targets in [1, maxTarget] (forever = 0)', () => {
    const max = cfg.cooking.maxTarget;
    expect(api.isValidBill('electricStove', 'fineMeal', 'doX', 1, cfg)).toBe(true);
    expect(api.isValidBill('electricStove', 'preservedMeal', 'doUntilX', max, cfg)).toBe(true);
    expect(api.isValidBill('electricStove', 'simpleMeal', 'forever', 0, cfg)).toBe(true);
    expect(api.isValidBill('electricStove', 'simpleMeal', 'forever', 1, cfg)).toBe(false);
    expect(api.isValidBill('electricStove', 'simpleMeal', 'doX', 0, cfg)).toBe(false);
    expect(api.isValidBill('electricStove', 'simpleMeal', 'doX', max + 1, cfg)).toBe(false);
    expect(api.isValidBill('electricStove', 'simpleMeal', 'doUntilX', 1.5, cfg)).toBe(false);
    expect(api.isValidBill('bed', 'simpleMeal', 'doX', 1, cfg)).toBe(false);
  });
});

describe('FOOD-33 ingredient choice', () => {
  const c = (kind: IngredientCandidate['kind'], freshness: number | null, amount: number, distance: number): IngredientCandidate => ({
    kind,
    freshness,
    amount,
    distance,
  });

  it('simple meal: one rice or sweet potato, lowest freshness first; berries never', () => {
    const list = [c('wildBerry', 0.1, 9, 0), c('rice', 0.9, 4, 1), c('sweetPotato', 0.5, 2, 10)];
    expect(api.chooseIngredients('simpleMeal', list, cfg)).toEqual([{ index: 2, amount: 1 }]);
    expect(api.chooseIngredients('simpleMeal', [c('wildBerry', 0.1, 9, 0)], cfg)).toBeNull();
    expect(api.chooseIngredients('simpleMeal', [c('rice', 0.9, 0, 0)], cfg)).toBeNull();
  });

  it('fine meal: one of each kind, each the preferred stack of its kind; missing kind -> null', () => {
    const list = [c('rice', 0.3, 5, 1), c('rice', 0.2, 1, 2), c('sweetPotato', 0.9, 2, 3)];
    expect(api.chooseIngredients('fineMeal', list, cfg)).toEqual([
      { index: 1, amount: 1 },
      { index: 2, amount: 1 },
    ]);
    expect(api.chooseIngredients('fineMeal', [c('rice', 0.3, 5, 1), c('rice', 0.2, 1, 2)], cfg)).toBeNull();
  });

  it('preserved meal: two different kinds of rice / sweet potato (berries never); ties by distance, then index', () => {
    const list = [c('rice', 0.6, 3, 4), c('wildBerry', 0.1, 3, 0), c('sweetPotato', 0.7, 3, 9), c('rice', 0.6, 3, 2)];
    expect(api.chooseIngredients('preservedMeal', list, cfg)).toEqual([
      { index: 3, amount: 1 },
      { index: 2, amount: 1 },
    ]);
    // regression (W2-2 stage-1 review): berries are no substitute for a missing second kind
    expect(api.chooseIngredients('preservedMeal', [c('rice', 0.6, 3, 4), c('wildBerry', 0.5, 3, 9)], cfg)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// FOOD-35 / 36 hygiene (floor-based lite, OQ-123) and the food stream
// ---------------------------------------------------------------------------

const W0 = createWorld(20261203, sim);
const WIDTH = W0.map.width;
const HX = W0.map.hatchIndex % WIDTH;
const HY = Math.floor(W0.map.hatchIndex / WIDTH);
const at = (dx: number, dy: number): TilePos => ({ x: HX + dx, y: HY + dy });
const idx = (p: TilePos): number => toIndex(WIDTH, p.x, p.y);

function must<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error('unexpected empty value');
  return v;
}
function withStructures(map: MapState, kind: StructureKind, tiles: readonly TilePos[]): MapState {
  const layer = sim.build.structures[kind].layer;
  const arr = [...map.structures[layer]];
  for (const t of tiles) arr[idx(t)] = kind;
  return { ...map, structures: { ...map.structures, [layer]: arr } };
}
function withTerrain(map: MapState, terrain: 'soil' | 'rockFloor', tiles: readonly TilePos[]): MapState {
  const arr = [...map.terrain];
  for (const t of tiles) arr[idx(t)] = terrain;
  return { ...map, terrain: arr };
}
function withStove(map: MapState, pos: TilePos): { map: MapState; stove: BuildingInstance } {
  const r = placeBuildingBlueprint(map, 'electricStove', pos, 0, sim.map, sim.build);
  const done = completeBlueprint(r.map, must(r.placed), sim.build);
  const stove = must(Object.values(done.buildingsById).find((b) => b.kind === 'electricStove'));
  return { map: done, stove };
}
const rooms = (map: MapState): MapState => ({ ...map, ...computeRooms(map, sim.map, sim.build) });

/** 3x3 interior (dx 3..5, dy 3..5) inside a wall ring at 2..6, roofed. */
const RING: readonly TilePos[] = Array.from({ length: 5 }, (_, i) => [at(2 + i, 2), at(2 + i, 6), at(2, 2 + i), at(6, 2 + i)]).flat();
const INTERIOR: readonly TilePos[] = Array.from({ length: 9 }, (_, k) => at(3 + (k % 3), 3 + Math.floor(k / 3)));

describe('FOOD-35 stove hygiene (soil without a floor = dirty)', () => {
  it('outdoors: only the stove footprint counts', () => {
    const soil = withTerrain(W0.map, 'soil', [at(-6, 4), at(-5, 4), at(-4, 4)]);
    const outdoor = withStove(soil, at(-6, 4));
    expect(api.getStoveHygiene(rooms(outdoor.map), outdoor.stove, cfg, sim.build)).toBe('dirty');
    const floored = withStove(withStructures(soil, 'floor', [at(-6, 4), at(-5, 4)]), at(-6, 4));
    expect(api.getStoveHygiene(rooms(floored.map), floored.stove, cfg, sim.build)).toBe('normal');
    const rock = withStove(withTerrain(W0.map, 'rockFloor', [at(-6, 4), at(-5, 4)]), at(-6, 4));
    expect(api.getStoveHygiene(rooms(rock.map), rock.stove, cfg, sim.build)).toBe('normal');
  });

  it('indoors: every tile of the room counts (one bare soil tile makes the kitchen dirty)', () => {
    let map = withTerrain(W0.map, 'soil', INTERIOR);
    map = withStructures(map, 'wall', RING);
    map = withStructures(map, 'roof', INTERIOR);
    const allFloored = withStove(withStructures(map, 'floor', INTERIOR), at(3, 3));
    expect(api.getStoveHygiene(rooms(allFloored.map), allFloored.stove, cfg, sim.build)).toBe('normal');
    const oneBare = withStove(withStructures(map, 'floor', INTERIOR.slice(0, 8)), at(3, 3));
    expect(api.getStoveHygiene(rooms(oneBare.map), oneBare.stove, cfg, sim.build)).toBe('dirty');
  });
});

describe('FOOD-36 cooking failure roll (food stream, WLD-03 k = 5)', () => {
  const rng: RngState = createRngStreams(20261203).colonist;

  it('a clean stove never draws', () => {
    const r = api.rollCookingFailure('normal', rng, cfg);
    expect(r.failed).toBe(false);
    expect(r.rng).toBe(rng);
  });

  it('a dirty stove draws exactly one nextChance(dirtyFailChance)', () => {
    const expected = nextChance(rng, cfg.cooking.dirtyFailChance);
    const r = api.rollCookingFailure('dirty', rng, cfg);
    expect(r).toEqual({ failed: expected.value, rng: expected.rng });
  });

  it('about 20% of dirty cooks fail over many rolls (deterministic per seed)', () => {
    let state = rng;
    let failed = 0;
    const n = 2000;
    for (let i = 0; i < n; i++) {
      const r = api.rollCookingFailure('dirty', state, cfg);
      if (r.failed) failed++;
      state = r.rng;
    }
    expect(failed / n).toBeGreaterThan(cfg.cooking.dirtyFailChance - 0.03);
    expect(failed / n).toBeLessThan(cfg.cooking.dirtyFailChance + 0.03);
  });
});

// ---------------------------------------------------------------------------
// W2-4.5 ⑥ IEEE 754 boundary snap (FoodConfig.boundarySnapEpsilon): crop growth reaching 1. Red until phase 2.
// (Item freshness reaching 0 is a world food-bucket rule: needsFood.test.ts › FOOD-40~42 spoilage.)
// ---------------------------------------------------------------------------

describe('W2-4.5 ⑥ FOOD-11 growth boundary snap', () => {
  /** growDays × 24 = 10 exactly, so one full-speed hour adds the double 0.1. */
  const tenth = { ...cfg, crops: { ...cfg.crops, rice: { ...cfg.crops.rice, growDays: 10 / 24 } } };
  const warm = (cfg.crops.rice.growTemp.min + cfg.crops.rice.growTemp.max) / 2;

  it('ten full-speed hours of 0.1 from growth 0 reach exactly 1 (mature, FOOD-13 harvestable)', () => {
    expect(tenth.crops.rice.growDays * 24).toBe(10);
    expect(api.cropGrowthFactor('rice', warm, tenth)).toBe(1);
    let raw = 0;
    for (let i = 0; i < 10; i++) raw = Math.min(1, raw + 0.1);
    expect(raw).toBeLessThan(1); // premise: 0.9999999999999999 without the snap

    let state = crop();
    for (let i = 0; i < 10; i++) state = must(api.advanceCropHour(state, warm, tenth).crop);
    expect(state.growth).toBe(1);
    expect(state.frost).toBe(0);
  });

  it('growth farther than epsilon below 1 is not rounded up', () => {
    const r = must(api.advanceCropHour(crop({ growth: 0.9 - 10 * cfg.boundarySnapEpsilon }), warm, tenth).crop);
    expect(r.growth).toBeLessThan(1);
  });
});
