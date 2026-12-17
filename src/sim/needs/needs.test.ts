import { describe, expect, it } from 'vitest';
import { AI_CONFIG } from '../../data/aiConfig';
import { ITEM_CONFIG } from '../../data/itemConfig';
import { NEEDS_CONFIG } from '../../data/needsConfig';
import { FOOD_CONFIG } from '../../data/foodConfig';
import { HEALTH_CONFIG } from '../../data/healthConfig';
import { BOUNDARY_SNAP_EPSILON } from '../../data/numericConfig';
import { POWER_CONFIG } from '../../data/powerConfig';
import { WORLD_CONFIG } from '../../data/worldConfig';
import type { FoodItemId } from '../items/types';
import * as needsModule from './index';
import { ACTIVITY_TIERS, FOOD_POLICIES, HUNGER_STATES, MALNUTRITION_STAGES, NEEDS_ACTIVITIES } from './types';
import type {
  ActivityTier,
  FoodCandidate,
  FoodPolicy,
  NeedsActivity,
  NeedsApi,
  NeedsRuntimeConfig,
  NeedsSeverities,
  NeedsState,
  SleepSurface,
} from './types';

/** Phase 1 (W2-2): the implementation does not exist yet; ./index re-exports it in phase 2. */
const api = needsModule as unknown as NeedsApi;
const cfg = NEEDS_CONFIG;
const tph = WORLD_CONFIG.ticksPerGameHour;
const rt: NeedsRuntimeConfig = { needs: cfg, ticksPerGameHour: tph };

const NEEDS_API_FUNCTIONS: readonly (keyof NeedsApi)[] = [
  'createNeedsState',
  'activityTier',
  'advanceNeedsTick',
  'startMeal',
  'eatFood',
  'wantsToEat',
  'continueEating',
  'chooseFood',
  'wantsToSleep',
  'shouldWake',
  'isWellFed',
  'getMalnutritionStage',
  'getNeedsEffects',
  'getHungerState',
];

const FULL: NeedsState = { hunger: 100, rest: 100, recreation: 100, wellFedUntilTick: null, lastMealStartTick: null };
const NONE: NeedsSeverities = { malnutrition: 0, exhaustion: 0 };
const needs = (patch: Partial<NeedsState>): NeedsState => ({ ...FULL, ...patch });

/** Base hunger burn per game hour at a tier (derived from config, never a literal). */
const burnPerHour = (tier: ActivityTier): number => (100 / cfg.hunger.hoursToEmpty) * cfg.hunger.tierMultiplier[tier];
const category = (kind: FoodItemId) => ITEM_CONFIG.items[kind].category;

/** Runs `ticks` ticks of one activity starting at `tick0`. */
function run(
  state: NeedsState,
  severities: NeedsSeverities,
  activity: NeedsActivity,
  ticks: number,
  surface: SleepSurface | null = null,
  tick0 = 0,
): { needs: NeedsState; severities: NeedsSeverities } {
  let current = { needs: state, severities };
  for (let t = 0; t < ticks; t++) {
    current = api.advanceNeedsTick(
      { needs: current.needs, severities: current.severities, activity, sleepSurface: surface, tick: tick0 + t },
      rt,
    );
  }
  return current;
}

/** One meal as the world runs it (pure harness): startMeal, then units while continueEating. */
/**
 * AI-22 (W2-3, replaces NDS-24) test-side model of the world rule: an awake colonist eats on `wantsToEat`; a sleeper only
 * on a critical meal (wantsToEat AND (hunger 0 OR (malnutrition >= 0.40 AND hunger < 15))). Thresholds from aiConfig.
 */
function eatsNow(state: NeedsState, severities: NeedsSeverities, policy: FoodPolicy, tick: number, sleeping: boolean): boolean {
  if (!api.wantsToEat({ needs: state, policy, tick }, rt)) return false;
  if (!sleeping) return true;
  const p = AI_CONFIG.preempt;
  return state.hunger === 0 || (severities.malnutrition >= p.criticalMalnutritionAtOrAbove && state.hunger < p.criticalHungerBelow);
}

function meal(state: NeedsState, kind: FoodItemId, policy: FoodPolicy, tick: number): { needs: NeedsState; granted: boolean; units: number } {
  let current = api.startMeal(state, tick);
  let granted = false;
  let units = 0;
  do {
    const result = api.eatFood(current, kind, policy, tick, category(kind), rt);
    current = result.needs;
    granted = granted || result.wellFedGranted;
    units++;
  } while (api.continueEating(current, cfg));
  return { needs: current, granted, units };
}

describe('NDS config spec values', () => {
  it('[F] director 2026-12-03 (W2-2 kickoff): gauges, tiers, nutrition, policies, well-fed, malnutrition, rest', () => {
    expect(cfg.hunger.hoursToEmpty).toBe(16);
    expect(100 / cfg.hunger.hoursToEmpty).toBe(6.25);
    expect(cfg.hunger.tierMultiplier).toEqual({ sleep: 0.45, rest: 0.7, light: 1, heavy: 1.35 });
    expect(cfg.hunger.hungryBelow).toBe(15);
    // W2-4 1B (NDS-50): the mood values moved to moodConfig.factors (single source, MOOD config spec).
    expect('hungryMood' in cfg.hunger).toBe(false);
    expect('starvingMood' in cfg.hunger).toBe(false);
    // Overhaul R3 FOOD-56: mushroom = raw food, luxury meal = fine meal nutrition.
    expect(cfg.nutrition).toEqual({
      rice: 30,
      sweetPotato: 30,
      wildBerry: 30,
      mushroom: 30,
      simpleMeal: 80,
      fineMeal: 80,
      luxuryMeal: 80,
      preservedMeal: 80,
    });
    expect(cfg.policies.feast.startAtOrBelow).toBe(55);
    expect(cfg.policies.standard.startAtOrBelow).toBe(25);
    expect(cfg.policies.ration.startAtOrBelow).toBe(20);
    expect(cfg.policies.ration.minHoursSinceLastMealStart).toBe(23);
    expect(cfg.policies.feast.minHoursSinceLastMealStart).toBeNull();
    expect(cfg.policies.standard.minHoursSinceLastMealStart).toBeNull();
    // W2-3 1B: the NDS-24 ration wake line is removed (AI-22 critical meal, aiConfig.preempt, replaces it).
    for (const policy of FOOD_POLICIES) expect('wakeAtOrBelow' in cfg.policies[policy], policy).toBe(false);
    expect(FOOD_POLICIES.map((p) => cfg.policies[p].wellFedOnOverflow)).toEqual([true, false, false]);
    expect(cfg.wellFed).toEqual({
      durationHours: 14,
      minOverflow: 15,
      categories: ['cookedMeal'],
      bloodRecoveryMultiplier: 1.25,
      restBurnMultiplier: 0.9,
    });
    expect(cfg.malnutrition.hoursToFull).toBe(72);
    expect(cfg.malnutrition.hoursToRecover).toBe(120);
    expect(cfg.malnutrition.recoveryBurnMultiplier).toBe(1.25);
    expect(cfg.malnutrition.stages).toEqual({
      mild: { from: 0.15, workSpeedPct: -10, moveSpeedPct: -10 },
      severe: { from: 0.4, workSpeedPct: -25, moveSpeedPct: -25 },
      critical: { from: 0.7, workSpeedPct: -50, moveSpeedPct: -50 },
    });
    expect(cfg.rest.hoursToEmpty).toBe(20);
    expect(cfg.rest.bedHoursToFull).toBe(8);
    expect(cfg.rest.sleepAtOrBelow).toBe(25);
    expect(cfg.rest.wakeAtOrAbove).toBe(100);
    expect(cfg.defaultPolicy).toBe('standard');
  });

  it('[F] NDS-04 activity tiers (director list)', () => {
    const byTier: Record<ActivityTier, NeedsActivity[]> = { sleep: [], rest: [], light: [], heavy: [] };
    for (const activity of NEEDS_ACTIVITIES) byTier[cfg.activityTier[activity]].push(activity);
    expect(byTier).toEqual({
      sleep: ['sleep'],
      rest: ['idle', 'eat', 'recreation'],
      light: ['move', 'research', 'cook', 'doctor', 'craft', 'clean'],
      heavy: ['mine', 'chop', 'construct', 'repair', 'plant', 'forage', 'haul', 'firefight', 'hunt'],
    });
    expect(ACTIVITY_TIERS).toEqual(['sleep', 'rest', 'light', 'heavy']);
  });

  it('[F] NDS-21/23 diets: feast / standard cooked only (fine > simple) with the no-cook fallback; ration everything', () => {
    const items = (tiers: readonly { items: readonly FoodItemId[]; spoilingOnly: boolean }[]) =>
      tiers.map((t) => `${t.items.join('+')}${t.spoilingOnly ? '(spoiling)' : ''}`);
    // Overhaul R3 FOOD-56: the luxury meal sits one tier above the fine meal; the mushroom joins the raw tiers.
    const fallback = ['wildBerry', 'rice+sweetPotato+mushroom(spoiling)', 'rice+sweetPotato+mushroom', 'preservedMeal'];
    expect(items(cfg.policies.feast.diet)).toEqual(['luxuryMeal', 'fineMeal', 'simpleMeal']);
    expect(items(cfg.policies.standard.diet)).toEqual(['luxuryMeal', 'fineMeal', 'simpleMeal']);
    expect(items(cfg.policies.feast.fallback)).toEqual(fallback);
    expect(items(cfg.policies.standard.fallback)).toEqual(fallback);
    expect(items(cfg.policies.ration.diet)).toEqual([
      'luxuryMeal',
      'fineMeal',
      'simpleMeal',
      'preservedMeal',
      'wildBerry',
      'rice+sweetPotato+mushroom(spoiling)',
      'rice+sweetPotato+mushroom',
    ]);
    expect(cfg.policies.ration.fallback).toEqual([]);
  });

  it('[T] Claude proposal: floor sleep 0.7, exhaustion 12 h / 12 h, recreation 48 h / +2, meal 80 / 75 ticks; [F] GDD piece 4: spoiling 0.20', () => {
    expect(cfg.rest.floorMultiplier).toBe(0.7);
    expect(cfg.exhaustion).toEqual({ hoursToFull: 12, hoursToRecover: 12 });
    expect(cfg.recreation).toEqual({ hoursToEmpty: 48, restRecoveryPerHour: 2 });
    expect(cfg.meal).toEqual({ satisfiedBelow: 80, eatTicksPerUnit: 75, spoilingAtOrBelow: 0.2 });
  });
});

describe('NDS module', () => {
  it('exports every NeedsApi function (phase 2 implements them under ./ and re-exports from ./index)', () => {
    for (const name of NEEDS_API_FUNCTIONS) expect(typeof (needsModule as Record<string, unknown>)[name], name).toBe('function');
  });

  it('NDS-01 createNeedsState: every gauge full, no buff, never ate', () => {
    expect(api.createNeedsState()).toEqual(FULL);
  });

  it('NDS-04 activityTier reads the config table', () => {
    for (const activity of NEEDS_ACTIVITIES) expect(api.activityTier(activity, cfg)).toBe(cfg.activityTier[activity]);
  });
});

describe('NDS-02/03 hunger burn (4 tiers)', () => {
  it('one game hour burns 6.25 × tier multiplier', () => {
    const cases: Array<[NeedsActivity, ActivityTier]> = [
      ['sleep', 'sleep'],
      ['idle', 'rest'],
      ['eat', 'rest'],
      ['move', 'light'],
      ['cook', 'light'],
      ['mine', 'heavy'],
      ['haul', 'heavy'],
      ['forage', 'heavy'],
    ];
    for (const [activity, tier] of cases) {
      const r = run(FULL, NONE, activity, tph, activity === 'sleep' ? 'bed' : null);
      expect(r.needs.hunger, activity).toBeCloseTo(100 - burnPerHour(tier), 6);
    }
  });

  it('16 hours of light work empty the gauge; it clamps at 0', () => {
    const r = run(FULL, NONE, 'move', cfg.hunger.hoursToEmpty * tph);
    expect(r.needs.hunger).toBeCloseTo(0, 6);
    const more = run(r.needs, r.severities, 'move', tph);
    expect(more.needs.hunger).toBe(0);
  });

  it('never mutates its input and keeps lastMealStartTick', () => {
    const input = Object.freeze(needs({ hunger: 50, lastMealStartTick: 7 }));
    const severities = Object.freeze({ ...NONE });
    const r = api.advanceNeedsTick({ needs: input, severities, activity: 'mine', sleepSurface: null, tick: 10 }, rt);
    expect(input.hunger).toBe(50);
    expect(r.needs.lastMealStartTick).toBe(7);
  });
});

describe('NDS-40~42 malnutrition (accumulate 72 h at 0, recover 120 h, +25% burn while recovering)', () => {
  it('72 hours at hunger 0 take it from 0 to 1 (clamped)', () => {
    const r = run(needs({ hunger: 0 }), NONE, 'idle', cfg.malnutrition.hoursToFull * tph);
    expect(r.severities.malnutrition).toBeCloseTo(1, 6);
    expect(run(r.needs, r.severities, 'idle', tph).severities.malnutrition).toBe(1);
  });

  it('the incapacitation line 0.85 is reached after 0.85 × 72 hours, not instantly', () => {
    const before = run(needs({ hunger: 0 }), NONE, 'idle', Math.floor(0.85 * cfg.malnutrition.hoursToFull * tph) - 1);
    expect(before.severities.malnutrition).toBeLessThan(0.85);
  });

  it('recovers 1 / 120 per hour while hunger > 0, burning hunger 25% faster meanwhile (no instant reset)', () => {
    const r = run(needs({ hunger: 100 }), { malnutrition: 0.5, exhaustion: 0 }, 'idle', tph);
    expect(r.severities.malnutrition).toBeCloseTo(0.5 - 1 / cfg.malnutrition.hoursToRecover, 6);
    expect(r.needs.hunger).toBeCloseTo(100 - burnPerHour('rest') * cfg.malnutrition.recoveryBurnMultiplier, 6);
  });

  it('the gauge stays put while hunger is 0 at the start of the tick even if a meal follows (conditions read inputs)', () => {
    const fed = api.eatFood(needs({ hunger: 0 }), 'fineMeal', 'standard', 0, 'cookedMeal', rt);
    // Eating never touches the severities: malnutrition only recovers gradually afterwards.
    expect(fed.needs.hunger).toBe(cfg.nutrition.fineMeal);
    const r = api.advanceNeedsTick(
      { needs: fed.needs, severities: { malnutrition: 0.6, exhaustion: 0 }, activity: 'idle', sleepSurface: null, tick: 1 },
      rt,
    );
    expect(r.severities.malnutrition).toBeCloseTo(0.6 - 1 / cfg.malnutrition.hoursToRecover / tph, 9);
  });

  it('getMalnutritionStage: inclusive lower bounds', () => {
    const { mild, severe, critical } = cfg.malnutrition.stages;
    expect(api.getMalnutritionStage(0, cfg)).toBe('none');
    expect(api.getMalnutritionStage(mild.from - 1e-9, cfg)).toBe('none');
    expect(api.getMalnutritionStage(mild.from, cfg)).toBe('mild');
    expect(api.getMalnutritionStage(severe.from, cfg)).toBe('severe');
    expect(api.getMalnutritionStage(critical.from, cfg)).toBe('critical');
    expect(api.getMalnutritionStage(1, cfg)).toBe('critical');
    expect(MALNUTRITION_STAGES).toEqual(['none', 'mild', 'severe', 'critical']);
  });
});

describe('NDS-11/12/43 rest, sleep and exhaustion', () => {
  it('awake: -5 per hour whatever the work; bed sleep: +12.5 per hour; floor: × floorMultiplier', () => {
    const perHour = 100 / cfg.rest.hoursToEmpty;
    expect(run(FULL, NONE, 'mine', tph).needs.rest).toBeCloseTo(100 - perHour, 6);
    expect(run(FULL, NONE, 'idle', tph).needs.rest).toBeCloseTo(100 - perHour, 6);
    const tired = needs({ rest: 0 });
    expect(run(tired, NONE, 'sleep', tph, 'bed').needs.rest).toBeCloseTo(100 / cfg.rest.bedHoursToFull, 6);
    expect(run(tired, NONE, 'sleep', tph, 'floor').needs.rest).toBeCloseTo(
      (100 / cfg.rest.bedHoursToFull) * cfg.rest.floorMultiplier,
      6,
    );
    expect(run(tired, NONE, 'sleep', cfg.rest.bedHoursToFull * tph + 10, 'bed').needs.rest).toBe(100);
  });

  it('well-fed burns rest 10% slower until the buff expires (expiry clears wellFedUntilTick)', () => {
    const until = 2 * tph;
    const buffed = needs({ wellFedUntilTick: until });
    const r = run(buffed, NONE, 'move', tph, null, 0);
    expect(r.needs.rest).toBeCloseTo(100 - (100 / cfg.rest.hoursToEmpty) * cfg.wellFed.restBurnMultiplier, 6);
    expect(r.needs.wellFedUntilTick).toBe(until);
    const expired = run(r.needs, r.severities, 'move', tph + 1, null, tph); // the last tick simulated is `until`
    expect(expired.needs.wellFedUntilTick).toBeNull();
  });

  it('wantsToSleep at rest <= 25, shouldWake at rest >= 100', () => {
    expect(api.wantsToSleep(needs({ rest: cfg.rest.sleepAtOrBelow }), cfg)).toBe(true);
    expect(api.wantsToSleep(needs({ rest: cfg.rest.sleepAtOrBelow + 0.01 }), cfg)).toBe(false);
    expect(api.shouldWake(needs({ rest: 99.99 }), cfg)).toBe(false);
    expect(api.shouldWake(needs({ rest: cfg.rest.wakeAtOrAbove }), cfg)).toBe(true);
  });

  it('exhaustion: 12 h at rest 0 -> 1, then 12 h of gradual recovery once rest > 0 (no extra burn)', () => {
    const r = run(needs({ rest: 0 }), NONE, 'move', cfg.exhaustion.hoursToFull * tph);
    expect(r.severities.exhaustion).toBeCloseTo(1, 6);
    const asleep = run(r.needs, r.severities, 'sleep', 1, 'floor');
    expect(asleep.severities.exhaustion).toBe(1); // the first sleeping tick still read rest 0
    const recovering = run(asleep.needs, asleep.severities, 'sleep', tph, 'floor');
    expect(recovering.severities.exhaustion).toBeCloseTo(1 - 1 / cfg.exhaustion.hoursToRecover, 6);
  });
});

describe('NDS-13 recreation (gauge only in W2-2)', () => {
  it('sleep: unchanged; rest tier: +2 per hour; light / heavy: -100 / 48 per hour', () => {
    const half = needs({ recreation: 50 });
    expect(run(half, NONE, 'sleep', tph, 'bed').needs.recreation).toBeCloseTo(50, 9);
    expect(run(half, NONE, 'idle', tph).needs.recreation).toBeCloseTo(50 + cfg.recreation.restRecoveryPerHour, 6);
    expect(run(half, NONE, 'chop', tph).needs.recreation).toBeCloseTo(50 - 100 / cfg.recreation.hoursToEmpty, 6);
  });
});

describe('NDS-10/30 eating and the well-fed buff', () => {
  it('nutrition caps at 100; overflow is thrown away', () => {
    const r = api.eatFood(needs({ hunger: 50 }), 'simpleMeal', 'standard', 0, 'cookedMeal', rt);
    expect(r.needs.hunger).toBe(100);
    expect(r.overflow).toBe(50 + cfg.nutrition.simpleMeal - 100);
    expect(r.wellFedGranted).toBe(false);
    const raw = api.eatFood(needs({ hunger: 10 }), 'rice', 'standard', 0, 'rawFood', rt);
    expect(raw.needs.hunger).toBe(10 + cfg.nutrition.rice);
    expect(raw.overflow).toBe(0);
  });

  it('feast: a cooked meal with overflow >= 15 grants 14 h (replacing a running buff); 14 overflow does not', () => {
    const minHunger = 100 + cfg.wellFed.minOverflow - cfg.nutrition.fineMeal; // 35
    const tick = 1000;
    const yes = api.eatFood(needs({ hunger: minHunger }), 'fineMeal', 'feast', tick, 'cookedMeal', rt);
    expect(yes.wellFedGranted).toBe(true);
    expect(yes.needs.wellFedUntilTick).toBe(tick + cfg.wellFed.durationHours * tph);
    const no = api.eatFood(needs({ hunger: minHunger - 1 }), 'fineMeal', 'feast', tick, 'cookedMeal', rt);
    expect(no.wellFedGranted).toBe(false);
    expect(no.needs.wellFedUntilTick).toBeNull();
    const renewed = api.eatFood(needs({ hunger: 50, wellFedUntilTick: tick + 5 }), 'simpleMeal', 'feast', tick, 'cookedMeal', rt);
    expect(renewed.needs.wellFedUntilTick).toBe(tick + cfg.wellFed.durationHours * tph);
  });

  it('raw food, berries and the preserved meal never grant it; neither do standard / ration meals', () => {
    for (const kind of ['rice', 'wildBerry', 'preservedMeal'] as const) {
      const r = api.eatFood(needs({ hunger: 50 }), kind, 'feast', 0, category(kind), rt);
      expect(r.wellFedGranted, kind).toBe(false);
    }
    // hunger chosen so the cooked meal overflows by exactly minOverflow (20 + 80 = 100 would overflow by 0)
    const hunger = 100 - cfg.nutrition.fineMeal + cfg.wellFed.minOverflow;
    for (const policy of ['standard', 'ration'] as const) {
      const r = api.eatFood(needs({ hunger }), 'fineMeal', policy, 0, 'cookedMeal', rt);
      expect(r.overflow).toBe(cfg.wellFed.minOverflow);
      expect(r.wellFedGranted, policy).toBe(false);
    }
  });

  it('eatFood rejects a non-food kind', () => {
    expect(() => api.eatFood(FULL, 'wood', 'standard', 0, 'material', rt)).toThrow(RangeError);
  });

  it('NDS-25 continueEating while hunger < 80: raw food fills up unit by unit (0 -> 3 units of 30)', () => {
    const r = meal(needs({ hunger: 0 }), 'rice', 'ration', 0);
    expect(r.units).toBe(Math.ceil(cfg.meal.satisfiedBelow / cfg.nutrition.rice));
    expect(api.continueEating(needs({ hunger: cfg.meal.satisfiedBelow - 0.01 }), cfg)).toBe(true);
    expect(api.continueEating(needs({ hunger: cfg.meal.satisfiedBelow }), cfg)).toBe(false);
  });

  it('isWellFed iff tick < wellFedUntilTick', () => {
    expect(api.isWellFed(needs({ wellFedUntilTick: 10 }), 9)).toBe(true);
    expect(api.isWellFed(needs({ wellFedUntilTick: 10 }), 10)).toBe(false);
    expect(api.isWellFed(FULL, 0)).toBe(false);
  });

  it('feast uptime: on a 16 h awake / 8 h bed day the buff covers >= 95% of the ticks after the first grant, sleep included (8 phases)', () => {
    for (let phase = 0; phase < 8; phase++) {
      let state = FULL;
      let severities = NONE;
      let firstGrant: number | null = null;
      let buffed = 0;
      let counted = 0;
      const days = 10;
      for (let t = 0; t < days * 24 * tph; t++) {
        const hour = (t / tph + phase * 3) % 24;
        const sleeping = hour >= 16;
        if (eatsNow(state, severities, 'feast', t, sleeping)) {
          const m = meal(state, 'fineMeal', 'feast', t);
          state = m.needs;
          if (m.granted && firstGrant === null) firstGrant = t;
        }
        const r = api.advanceNeedsTick(
          { needs: state, severities, activity: sleeping ? 'sleep' : 'move', sleepSurface: sleeping ? 'bed' : null, tick: t },
          rt,
        );
        state = r.needs;
        severities = r.severities;
        if (firstGrant !== null && t > firstGrant) {
          counted++;
          if (api.isWellFed(state, t)) buffed++;
        }
      }
      expect(firstGrant, `phase ${phase}`).not.toBeNull();
      expect(buffed / counted, `phase ${phase}`).toBeGreaterThanOrEqual(0.95);
      expect(severities.malnutrition).toBe(0);
    }
  });
});

describe('NDS-20/22 meal decisions (feast 55 / standard 25 / ration 20 + 23 h from the last meal START; W2-3: NDS-24 -> AI-22)', () => {
  it('thresholds are inclusive (awake rule — W2-3: no sleeping input, sleepers are AI-22)', () => {
    for (const policy of FOOD_POLICIES) {
      const at = cfg.policies[policy].startAtOrBelow;
      expect(api.wantsToEat({ needs: needs({ hunger: at }), policy, tick: 0 }, rt), policy).toBe(true);
      expect(api.wantsToEat({ needs: needs({ hunger: at + 0.01 }), policy, tick: 0 }, rt), policy).toBe(false);
      // Hunger 0 is an ordinary awake meal for every policy (whether it wakes a sleeper is AI-22, not wantsToEat).
      expect(api.wantsToEat({ needs: needs({ hunger: 0 }), policy, tick: 0 }, rt), policy).toBe(true);
    }
  });

  it('ration: 23 h counted from the last meal start (null passes), also at hunger 0', () => {
    const minTicks = (cfg.policies.ration.minHoursSinceLastMealStart ?? 0) * tph;
    const start = 500;
    const ate = needs({ hunger: 10, lastMealStartTick: start });
    expect(api.wantsToEat({ needs: needs({ hunger: 10 }), policy: 'ration', tick: 0 }, rt)).toBe(true);
    expect(api.wantsToEat({ needs: ate, policy: 'ration', tick: start + minTicks - 1 }, rt)).toBe(false);
    expect(api.wantsToEat({ needs: ate, policy: 'ration', tick: start + minTicks }, rt)).toBe(true);
    const starving = needs({ hunger: 0, lastMealStartTick: start });
    expect(api.wantsToEat({ needs: starving, policy: 'ration', tick: start + minTicks - 1 }, rt)).toBe(false);
    expect(api.wantsToEat({ needs: starving, policy: 'ration', tick: start + minTicks }, rt)).toBe(true);
  });

  it('startMeal stamps the START tick only', () => {
    const started = api.startMeal(FULL, 42);
    expect(started).toEqual({ ...FULL, lastMealStartTick: 42 });
    expect(FULL.lastMealStartTick).toBeNull();
  });

  it('switch cheese: the 23 h clock and the gauges survive policy switches', () => {
    // Eat under standard at tick T, switch to ration right away: no second meal before T + 23 h.
    const t = 2000;
    const fed = meal(needs({ hunger: 20 }), 'simpleMeal', 'standard', t).needs;
    const hungry = { ...fed, hunger: 5 };
    expect(api.wantsToEat({ needs: hungry, policy: 'ration', tick: t + tph }, rt)).toBe(false);
    // Switching to feast at a high hunger does not make a colonist eat (no overflow farming above 55).
    expect(api.wantsToEat({ needs: needs({ hunger: 56 }), policy: 'feast', tick: 0 }, rt)).toBe(false);
    // A policy never appears in the severities: eating (any policy) leaves malnutrition to its gradual recovery.
    const r = api.advanceNeedsTick(
      { needs: fed, severities: { malnutrition: 0.3, exhaustion: 0 }, activity: 'idle', sleepSurface: null, tick: t + 1 },
      rt,
    );
    expect(r.severities.malnutrition).toBeGreaterThan(0.29);
  });

  it('ration 8-phase monotonicity: meals >= 23 h apart, hunger never rises between meals, same meal count, sleepers woken only by a critical meal (AI-22)', () => {
    const counts: number[] = [];
    let sleepMeals = 0;
    for (let phase = 0; phase < 8; phase++) {
      let state = FULL;
      let severities = NONE;
      const starts: number[] = [];
      for (let t = 0; t < 10 * 24 * tph; t++) {
        const sleeping = (t / tph + phase * 3) % 24 >= 16;
        if (eatsNow(state, severities, 'ration', t, sleeping)) {
          if (sleeping) {
            const critical =
              state.hunger === 0 ||
              (severities.malnutrition >= AI_CONFIG.preempt.criticalMalnutritionAtOrAbove &&
                state.hunger < AI_CONFIG.preempt.criticalHungerBelow);
            expect(critical).toBe(true);
            sleepMeals++;
          }
          starts.push(t);
          state = meal(state, 'rice', 'ration', t).needs;
        }
        const before = state.hunger;
        const r = api.advanceNeedsTick(
          { needs: state, severities, activity: sleeping ? 'sleep' : 'move', sleepSurface: sleeping ? 'bed' : null, tick: t },
          rt,
        );
        expect(r.needs.hunger).toBeLessThanOrEqual(before);
        state = r.needs;
        severities = r.severities;
      }
      for (let k = 1; k < starts.length; k++) {
        expect((starts[k] ?? 0) - (starts[k - 1] ?? 0)).toBeGreaterThanOrEqual(23 * tph);
      }
      counts.push(starts.length);
    }
    expect(new Set(counts).size).toBe(1);
    expect(sleepMeals).toBeGreaterThan(0);
  }, 15_000); // 8 phases x 10 days per tick: ~5 s under a parallel `npm test` (PR #19 review) -> explicit 15 s timeout
});

describe('NDS-21/23 food choice', () => {
  const c = (kind: FoodCandidate['kind'], freshness: number | null, distance: number): FoodCandidate => ({ kind, freshness, distance });

  it('standard: fine > simple; without the fallback flag raw food and preserved meals are ignored', () => {
    const list = [c('rice', 0.9, 1), c('simpleMeal', 0.5, 9), c('fineMeal', 0.9, 20), c('preservedMeal', null, 0)];
    expect(api.chooseFood('standard', list, false, cfg)).toBe(2);
    expect(api.chooseFood('standard', [list[0] as FoodCandidate, list[3] as FoodCandidate], false, cfg)).toBeNull();
  });

  it('standard fallback (no cooked meal, no cook running): berry > spoiling raw > raw > preserved', () => {
    const red = cfg.meal.spoilingAtOrBelow;
    const berries = c('wildBerry', 0.9, 30);
    const spoiling = c('sweetPotato', red, 30);
    const raw = c('rice', 0.9, 1);
    const preserved = c('preservedMeal', null, 0);
    expect(api.chooseFood('standard', [preserved, raw, spoiling, berries], true, cfg)).toBe(3);
    expect(api.chooseFood('standard', [preserved, raw, spoiling], true, cfg)).toBe(2);
    expect(api.chooseFood('standard', [preserved, raw], true, cfg)).toBe(1);
    // NDS-23 the starting 15 preserved meals: the only food of a fresh colony.
    expect(api.chooseFood('standard', [preserved], true, cfg)).toBe(0);
    expect(api.chooseFood('feast', [preserved], true, cfg)).toBe(0);
  });

  it('ration: fine > simple > preserved > berry > spoiling > raw; lowest freshness first, then distance, then index', () => {
    const list = [c('rice', 0.8, 1), c('wildBerry', 0.9, 5), c('preservedMeal', null, 50), c('simpleMeal', 0.7, 40)];
    expect(api.chooseFood('ration', list, false, cfg)).toBe(3);
    expect(api.chooseFood('ration', list.slice(0, 3), false, cfg)).toBe(2);
    expect(api.chooseFood('ration', list.slice(0, 2), false, cfg)).toBe(1);
    const same = [c('simpleMeal', 0.7, 3), c('simpleMeal', 0.4, 9), c('simpleMeal', 0.4, 2), c('simpleMeal', 0.4, 2)];
    expect(api.chooseFood('ration', same, false, cfg)).toBe(2);
    expect(api.chooseFood('ration', [], false, cfg)).toBeNull();
  });

  it('null freshness sorts after every number inside one tier', () => {
    const tierMates = [c('preservedMeal', null, 0), c('preservedMeal', null, 1)];
    expect(api.chooseFood('ration', tierMates, false, cfg)).toBe(0);
  });
});

describe('NDS-42/50 derived effects', () => {
  it('stage modifiers and the well-fed blood multiplier; no mood fields (W2-4 1B: MOOD-10 owns the values)', () => {
    const severe = cfg.malnutrition.stages.severe;
    const e = api.getNeedsEffects(
      needs({ hunger: 10, wellFedUntilTick: 100 }),
      { malnutrition: severe.from, exhaustion: 0 },
      50,
      cfg,
    );
    expect(e).toEqual({
      malnutritionStage: 'severe',
      workSpeedPct: severe.workSpeedPct,
      moveSpeedPct: severe.moveSpeedPct,
      wellFed: true,
      bloodRecoveryMultiplier: cfg.wellFed.bloodRecoveryMultiplier,
    });
    expect('mood' in e).toBe(false);
    expect('moodReasons' in e).toBe(false);

    const starving = api.getNeedsEffects(needs({ hunger: 0 }), NONE, 0, cfg);
    expect(starving.bloodRecoveryMultiplier).toBe(1);
    expect(starving.malnutritionStage).toBe('none');
    expect(starving.workSpeedPct).toBe(0);

    const mild = api.getNeedsEffects(FULL, { malnutrition: cfg.malnutrition.stages.mild.from, exhaustion: 0 }, 0, cfg);
    expect(mild.workSpeedPct).toBe(cfg.malnutrition.stages.mild.workSpeedPct);
    expect(mild.malnutritionStage).toBe('mild');
  });

  it('NDS-50 (W2-4 1B) getHungerState: starving at 0, hungry strictly below hungryBelow, normal from hungryBelow', () => {
    const below = cfg.hunger.hungryBelow;
    expect(HUNGER_STATES).toEqual(['normal', 'hungry', 'starving']);
    expect(api.getHungerState(needs({ hunger: 0 }), cfg)).toBe('starving');
    expect(api.getHungerState(needs({ hunger: 0.001 }), cfg)).toBe('hungry');
    expect(api.getHungerState(needs({ hunger: below - 0.001 }), cfg)).toBe('hungry');
    expect(api.getHungerState(needs({ hunger: below }), cfg)).toBe('normal');
    expect(api.getHungerState(FULL, cfg)).toBe('normal');
    // Input-only: rest / buff / last meal never change the answer.
    expect(api.getHungerState(needs({ hunger: 0, rest: 0, wellFedUntilTick: 10, lastMealStartTick: 3 }), cfg)).toBe('starving');
  });
});


// ---------------------------------------------------------------------------
// W2-4.5 ⑥ IEEE 754 boundary snap (NeedsConfig.boundarySnapEpsilon). A test runtime with tph 1 makes every step a
// decimal 0.1, whose repeated sum misses the boundary by ~1e-16 (premises check the raw residue). Red until phase 2.
// ---------------------------------------------------------------------------

describe('W2-4.5 ⑥ NDS boundary snap (hunger / rest 0·100, malnutrition / exhaustion 0·1)', () => {
  it('[F] every domain config carries the shared BOUNDARY_SNAP_EPSILON = 1e-9 (power / food / needs / health)', () => {
    expect(BOUNDARY_SNAP_EPSILON).toBe(1e-9);
    for (const c of [NEEDS_CONFIG, FOOD_CONFIG, POWER_CONFIG, HEALTH_CONFIG]) expect(c.boundarySnapEpsilon).toBe(BOUNDARY_SNAP_EPSILON);
  });

  /** Every per-tick step is exactly the double 0.1 (tph 1, hours chosen as 10 / 1000, no burn multipliers). */
  const tenth: NeedsRuntimeConfig = {
    ticksPerGameHour: 1,
    needs: {
      ...cfg,
      hunger: { ...cfg.hunger, hoursToEmpty: 1000, tierMultiplier: { sleep: 1, rest: 1, light: 1, heavy: 1 } },
      rest: { ...cfg.rest, hoursToEmpty: 1000, bedHoursToFull: 1000 },
      malnutrition: { ...cfg.malnutrition, hoursToFull: 10, hoursToRecover: 10, recoveryBurnMultiplier: 1 },
      exhaustion: { ...cfg.exhaustion, hoursToFull: 10, hoursToRecover: 10 },
    },
  };
  const STEP = 0.1;
  const runTenth = (state: NeedsState, sev: NeedsSeverities, activity: NeedsActivity, ticks: number, surface: SleepSurface | null = null) => {
    let current = { needs: state, severities: sev };
    for (let t = 0; t < ticks; t++) {
      current = api.advanceNeedsTick(
        { needs: current.needs, severities: current.severities, activity, sleepSurface: surface, tick: t },
        tenth,
      );
    }
    return current;
  };
  /** Premise oracle: the raw IEEE sum the naive arithmetic produces (start ± 0.1, n times). */
  const raw = (start: number, delta: number, n: number): number => {
    let v = start;
    for (let i = 0; i < n; i++) v += delta;
    return v;
  };

  it('hunger 1 burnt by 0.1 ten times is exactly 0, so malnutrition starts growing on the very next tick', () => {
    expect(raw(1, -STEP, 10)).toBeGreaterThan(0); // premise: 1.3877787807814457e-16 without the snap
    const ten = runTenth(needs({ hunger: 1 }), NONE, 'idle', 10);
    expect(ten.needs.hunger).toBe(0);
    const eleven = runTenth(needs({ hunger: 1 }), NONE, 'idle', 11);
    expect(eleven.severities.malnutrition).toBe(STEP);
  });

  it('a bed sleep from rest 99 gaining 0.1 ten times reaches exactly 100 and wakes (NDS-11)', () => {
    expect(raw(99, STEP, 10)).toBeLessThan(100); // premise: 99.99999999999994
    const r = runTenth(needs({ rest: 99 }), NONE, 'sleep', 10, 'bed');
    expect(r.needs.rest).toBe(100);
    expect(api.shouldWake(r.needs, tenth.needs)).toBe(true);
  });

  it('rest 1 burnt by 0.1 ten times is exactly 0, so exhaustion starts growing on the next tick', () => {
    expect(raw(1, -STEP, 10)).toBeGreaterThan(0);
    expect(runTenth(needs({ rest: 1 }), NONE, 'idle', 10).needs.rest).toBe(0);
    expect(runTenth(needs({ rest: 1 }), NONE, 'idle', 11).severities.exhaustion).toBe(STEP);
  });

  it('malnutrition / exhaustion 0.7 + 0.1 × 3 reach exactly 1; recovering 1 - 0.1 × 10 reaches exactly 0', () => {
    expect(raw(0.7, STEP, 3)).toBeLessThan(1); // premise: 0.9999999999999999
    const up = runTenth(needs({ hunger: 0, rest: 0 }), { malnutrition: 0.7, exhaustion: 0.7 }, 'idle', 3);
    expect(up.severities).toEqual({ malnutrition: 1, exhaustion: 1 });
    expect(api.getMalnutritionStage(up.severities.malnutrition, tenth.needs)).toBe('critical');

    expect(raw(1, -STEP, 10)).toBeGreaterThan(0);
    const down = runTenth(needs({ hunger: 100, rest: 100 }), { malnutrition: 1, exhaustion: 1 }, 'idle', 10);
    expect(down.severities).toEqual({ malnutrition: 0, exhaustion: 0 });
  });

  it('values farther than epsilon from a boundary are left untouched (no rounding inside the range)', () => {
    const eps = cfg.boundarySnapEpsilon;
    const r = runTenth(needs({ hunger: STEP + 10 * eps, rest: 100 - STEP - 10 * eps }), NONE, 'sleep', 1, 'bed');
    expect(r.needs.hunger).toBeCloseTo(10 * eps, 15);
    expect(r.needs.hunger).toBeGreaterThan(0);
    expect(r.needs.rest).toBeLessThan(100);
  });
});
