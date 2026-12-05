import { describe, expect, it } from 'vitest';
import { AI_CONFIG } from '../../data/aiConfig';
import { NEEDS_CONFIG } from '../../data/needsConfig';
import { ORDERS_CONFIG } from '../../data/ordersConfig';
import { WORK_CONFIG } from '../../data/workConfig';
import { WORLD_CONFIG } from '../../data/worldConfig';
import type { FoodPolicy, NeedsState } from '../needs/types';
import { createRng, nextChance, nextFloat, nextInt } from '../rng';
import type { RngDraw, RngState } from '../rng/types';
import * as aiModule from './index';
import {
  FORCED_NEED_LAYERS,
  MEAL_NEED_LAYERS,
  NEED_LAYER_IDS,
  OCCUPATION_BUCKET_IDS,
  SCHEDULE_PRESET_IDS,
  SCHEDULE_SLOTS,
  SKILL_IDS,
  SKILL_TALENTS,
  SLEEP_NEED_LAYERS,
} from './types';
import type {
  AiApi,
  AiConfig,
  AiRuntimeConfig,
  GeneratedColonist,
  NeedLayerId,
  NeedLayerInput,
  OccupationKey,
  SchedulePresetId,
  ScheduleSlot,
  SkillId,
  SkillProgress,
  SkillTalent,
} from './types';

/** Phase 1 (W2-3): the implementation does not exist yet; ./index re-exports it in phase 2. */
const api = aiModule as unknown as AiApi;
const cfg = AI_CONFIG;
const tph = WORLD_CONFIG.ticksPerGameHour;
const rt: AiRuntimeConfig = { ai: cfg, needs: NEEDS_CONFIG, ticksPerGameHour: tph };

const AI_API_FUNCTIONS: readonly (keyof AiApi)[] = [
  'getScheduleSlot',
  'getNeedLayers',
  'isSoftPreemptProtected',
  'shouldEndEmergencySleep',
  'getSkillCap',
  'getSkillCapBuffer',
  'getWorkTickXp',
  'gainSkillXp',
  'decaySkillHour',
  'addWorkedSkill',
  'generateColonistProfile',
];

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

/** Clock hours of `preset` whose slot is `slot`, ascending. */
function hoursOf(preset: SchedulePresetId, slot: ScheduleSlot): number[] {
  return cfg.presets[preset].flatMap((s, h) => (s === slot ? [h] : []));
}

/** Inclusive integer range helper for the AI-01 table. */
function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, k) => from + k);
}

describe('AI module surface (W2-3)', () => {
  it('exports every AiApi function', () => {
    for (const name of AI_API_FUNCTIONS) expect(typeof (aiModule as Record<string, unknown>)[name], name).toBe('function');
  });

  it('id lists: layers / forced / meal / sleep / talents / buckets / slots / presets', () => {
    expect(NEED_LAYER_IDS).toEqual(['criticalMeal', 'criticalSleep', 'warningMeal', 'normalMeal', 'normalSleep', 'recreationRest']);
    expect(FORCED_NEED_LAYERS).toEqual(['criticalMeal', 'criticalSleep', 'warningMeal']);
    expect(MEAL_NEED_LAYERS).toEqual(['criticalMeal', 'warningMeal', 'normalMeal']);
    expect(SLEEP_NEED_LAYERS).toEqual(['criticalSleep', 'normalSleep']);
    expect(SKILL_TALENTS).toEqual(['none', 'passion', 'genius']);
    expect(SCHEDULE_SLOTS).toEqual(['sleep', 'anything', 'work', 'recreation']);
    expect(SCHEDULE_PRESET_IDS).toEqual(['standard', 'nightShift', 'conserve', 'emergencyWork']);
    expect(OCCUPATION_BUCKET_IDS).toEqual(['constCraft', 'craftRes', 'resMed', 'medShoot', 'shootCook', 'cookPlant', 'plantConst', 'prodigy']);
    expect(SKILL_IDS).toEqual(['shooting', 'construction', 'crafting', 'plants', 'cooking', 'medicine', 'research']);
  });
});

// ---------------------------------------------------------------------------
// Config spec (the ONLY place the [F] / [T] values are pinned)
// ---------------------------------------------------------------------------

describe('aiConfig spec (ai.md §6)', () => {
  it('[F] AI-01 default preset standard; every preset has hoursPerGameDay slots; emergencyWork id = ORD-10 presetId', () => {
    expect(cfg.defaultPreset).toBe('standard');
    expect(Object.keys(cfg.presets).sort()).toEqual([...SCHEDULE_PRESET_IDS].sort());
    for (const p of SCHEDULE_PRESET_IDS) {
      expect(cfg.presets[p], p).toHaveLength(WORLD_CONFIG.hoursPerGameDay);
      for (const s of cfg.presets[p]) expect(SCHEDULE_SLOTS).toContain(s);
    }
    expect(ORDERS_CONFIG.emergencyWork.presetId).toBe('emergencyWork');
    expect(SCHEDULE_PRESET_IDS).toContain(ORDERS_CONFIG.emergencyWork.presetId);
  });

  it('[T] AI-01 preset time layout (director 2026-12-04)', () => {
    expect(hoursOf('standard', 'sleep')).toEqual([...range(0, 5), 22, 23]);
    expect(hoursOf('standard', 'anything')).toEqual([6, 12]);
    expect(hoursOf('standard', 'work')).toEqual([...range(7, 11), ...range(13, 18)]);
    expect(hoursOf('standard', 'recreation')).toEqual([19, 20, 21]);

    expect(hoursOf('nightShift', 'sleep')).toEqual(range(10, 17));
    expect(hoursOf('nightShift', 'anything')).toEqual([0, 18]);
    expect(hoursOf('nightShift', 'work')).toEqual([...range(1, 6), ...range(19, 23)]);
    expect(hoursOf('nightShift', 'recreation')).toEqual([7, 8, 9]);

    expect(hoursOf('conserve', 'sleep')).toEqual([...range(0, 6), 21, 22, 23]);
    expect(hoursOf('conserve', 'anything')).toEqual([7, 11, 12, 16]);
    expect(hoursOf('conserve', 'work')).toEqual([8, 9, 10, 13, 14, 15]);
    expect(hoursOf('conserve', 'recreation')).toEqual([17, 18, 19, 20]);

    expect(hoursOf('emergencyWork', 'sleep')).toEqual([1, 2, 3, 4]);
    expect(hoursOf('emergencyWork', 'anything')).toEqual([]);
    expect(hoursOf('emergencyWork', 'work')).toEqual([0, ...range(5, 23)]);
    expect(hoursOf('emergencyWork', 'recreation')).toEqual([]);
  });

  it('[T] AI-03/05 slot thresholds: sleep slot < 75, recreation resume >= 90 / pre-empt < 85 (pre-empt line below resume line)', () => {
    expect(cfg.schedule).toEqual({ sleepSlotStartBelow: 75, recreationSlotResumeAtOrAbove: 90, recreationSlotPreemptBelow: 85 });
    expect(cfg.schedule.recreationSlotPreemptBelow).toBeLessThan(cfg.schedule.recreationSlotResumeAtOrAbove);
  });

  it('[F] AI-20/21 layer thresholds; critical malnutrition = the NDS-42 severe stage start', () => {
    expect(cfg.preempt).toEqual({
      criticalMalnutritionAtOrAbove: 0.4,
      criticalHungerBelow: 15,
      warningHungerBelow: 15,
      emergencyExhaustionAtOrAbove: 0.85,
      emergencyWakeRestAtOrAbove: 25,
    });
    expect(cfg.preempt.criticalMalnutritionAtOrAbove).toBe(NEEDS_CONFIG.malnutrition.stages.severe.from);
    // AI-20: the 1-2 hunger line is below every policy start line, so the policy start line never blocks it.
    for (const p of ['feast', 'standard', 'ration'] as const) {
      expect(cfg.preempt.criticalHungerBelow).toBeLessThanOrEqual(NEEDS_CONFIG.policies[p].startAtOrBelow);
      expect(cfg.preempt.warningHungerBelow).toBeLessThanOrEqual(NEEDS_CONFIG.policies[p].startAtOrBelow);
    }
  });

  it('[F] AI-30 skills 0..12, talents ×1/×2/×4 · cap 6/9/12 · decay from 8/10; [T] xpToNext / 100 XP·h / 30·60 decay', () => {
    expect(cfg.skill.maxLevel).toBe(12);
    expect(cfg.skill.xpToNext).toEqual([1000, 2600, 5200, 8800, 13000, 16000, 19000, 22000, 27000, 33000, 46000, 68000]);
    expect(cfg.skill.xpToNext).toHaveLength(cfg.skill.maxLevel);
    expect(cfg.skill.baseXpPerHour).toBe(100);
    expect(cfg.skill.decayFloorRatio).toBe(0.9);
    expect(cfg.skill.talents).toEqual({
      none: { xpMultiplier: 1, levelCap: 6, decay: null },
      passion: { xpMultiplier: 2, levelCap: 9, decay: { fromLevel: 8, xpPerHour: 30 } },
      genius: { xpMultiplier: 4, levelCap: 12, decay: { fromLevel: 10, xpPerHour: 60 } },
    });
    // AI-33 cap buffers 16,000 / 27,000 / 68,000; AI-34 floors 19,800 / 29,700.
    const buffer = (t: SkillTalent): number => cfg.skill.xpToNext[cfg.skill.talents[t].levelCap - 1] ?? NaN;
    expect(SKILL_TALENTS.map(buffer)).toEqual([16000, 27000, 68000]);
    expect(Math.floor((cfg.skill.xpToNext[7] ?? NaN) * cfg.skill.decayFloorRatio)).toBe(19800);
    expect(Math.floor((cfg.skill.xpToNext[9] ?? NaN) * cfg.skill.decayFloorRatio)).toBe(29700);
    // AI-30 / WLD-46: the speed table covers 0..maxLevel.
    expect(WORK_CONFIG.skillSpeedByLevel).toHaveLength(cfg.skill.maxLevel + 1);
  });

  it('[T] AI-31 eight buckets in table order, weight 10, symmetric main / sub, occupation keys in spec order', () => {
    const g = cfg.generation;
    expect(Object.keys(g.buckets)).toEqual([...OCCUPATION_BUCKET_IDS]);
    const general = OCCUPATION_BUCKET_IDS.map((id) => g.buckets[id]).flatMap((b) => (b.kind === 'general' ? [[b.main, b.sub]] : []));
    expect(general).toEqual([
      ['construction', 'crafting'],
      ['crafting', 'research'],
      ['research', 'medicine'],
      ['medicine', 'shooting'],
      ['shooting', 'cooking'],
      ['cooking', 'plants'],
      ['plants', 'construction'],
    ]);
    expect(g.buckets.prodigy.kind).toBe('prodigy');
    for (const id of OCCUPATION_BUCKET_IDS) expect(g.buckets[id].weight, id).toBe(10);
    // Every skill is a main skill once and a sub skill once.
    for (const s of SKILL_IDS) {
      expect(general.filter(([m]) => m === s), s).toHaveLength(1);
      expect(general.filter(([, sub]) => sub === s), s).toHaveLength(1);
    }
    const keys: Record<string, readonly OccupationKey[]> = Object.fromEntries(
      OCCUPATION_BUCKET_IDS.map((id) => [id, g.buckets[id].occupationKeys]),
    );
    expect(keys).toEqual({
      constCraft: ['siteForeman', 'carpenter', 'shipWelder', 'facilityRepairer'],
      craftRes: ['mechanic', 'precisionTechnician', 'gearModder', 'ironworksMaster'],
      resMed: ['ecologySurveyor', 'fieldResearcher', 'geologist', 'soilAnalyst'],
      medShoot: ['fieldMedic', 'rescuer', 'countryDoctor', 'erNurse'],
      shootCook: ['hunter', 'forestRanger', 'poachingWarden', 'campKeeper'],
      cookPlant: ['headChef', 'cafeteriaCook', 'baker', 'lodgeKeeper'],
      plantConst: ['farmhand', 'lumberjack', 'greenhouseKeeper', 'orchardKeeper'],
      prodigy: ['autodidact', 'unknownApprentice', 'wanderingTrainee', 'frontierMigrant'],
    });
    expect(new Set(Object.values(keys).flat()).size).toBe(32);
  });

  it('[T] AI-31/32 generation numbers; [R] age 21~48; [F] genius flaw id', () => {
    const g = cfg.generation;
    expect(g.ageRange).toEqual({ min: 21, max: 48 });
    expect(g.general).toEqual({
      mainLevel: { min: 4, max: 6 },
      subLevel: { min: 2, max: 4 },
      otherLevelWeights: [0.45, 0.3, 0.15, 0.1],
      firstTalentMinLevel: 2,
      firstTalentCandidates: 2,
      geniusChance: 0.08,
    });
    expect(g.prodigy).toEqual({
      mainLevel: { min: 1, max: 2 },
      otherLevelWeights: [0.5, 0.35, 0.15],
      doubleGeniusChance: 0.06,
      geniusChance: 0.3,
    });
    expect(g.extraPassion).toEqual({ minLevel: 2, coefficient: 0.035, max: 0.85 });
    expect(g.geniusFlawTraitId).toBe('pending_genius_flaw');
    const sum = (w: readonly number[]): number => w.reduce((a, b) => a + b, 0);
    expect(sum(g.general.otherLevelWeights)).toBeCloseTo(1, 12);
    expect(sum(g.prodigy.otherLevelWeights)).toBeCloseTo(1, 12);
    // Generated levels never exceed the lowest cap (none 6), so a fresh colonist is never above its cap.
    expect(g.general.mainLevel.max).toBeLessThanOrEqual(cfg.skill.talents.none.levelCap);
  });
});

// ---------------------------------------------------------------------------
// AI-02 schedule slot
// ---------------------------------------------------------------------------

describe('AI-02 getScheduleSlot', () => {
  it('AI-02 slot = presets[preset][hour] for every preset and hour', () => {
    for (const p of SCHEDULE_PRESET_IDS) {
      for (let h = 0; h < WORLD_CONFIG.hoursPerGameDay; h++) {
        expect(api.getScheduleSlot(p, h, cfg), `${p} ${h}`).toBe(cfg.presets[p][h]);
      }
    }
  });

  it('AI-02 spot checks against the AI-01 table', () => {
    expect(api.getScheduleSlot('standard', 6, cfg)).toBe('anything');
    expect(api.getScheduleSlot('standard', 7, cfg)).toBe('work');
    expect(api.getScheduleSlot('standard', 19, cfg)).toBe('recreation');
    expect(api.getScheduleSlot('standard', 22, cfg)).toBe('sleep');
    expect(api.getScheduleSlot('nightShift', 0, cfg)).toBe('anything');
    expect(api.getScheduleSlot('emergencyWork', 0, cfg)).toBe('work');
    expect(api.getScheduleSlot('emergencyWork', 1, cfg)).toBe('sleep');
  });
});

// ---------------------------------------------------------------------------
// AI-20 need layers
// ---------------------------------------------------------------------------

interface LayerCase {
  readonly hunger?: number;
  readonly rest?: number;
  readonly recreation?: number;
  readonly malnutrition?: number;
  readonly exhaustion?: number;
  readonly policy?: FoodPolicy;
  readonly tick?: number;
  readonly lastMealStartTick?: number | null;
  readonly preset?: SchedulePresetId;
  readonly slot?: ScheduleSlot;
}

/** Everyone satisfied, standard policy, standard preset, `anything` slot, unless overridden. */
function layerInput(c: LayerCase = {}): NeedLayerInput {
  const needs: NeedsState = {
    hunger: c.hunger ?? 100,
    rest: c.rest ?? 100,
    recreation: c.recreation ?? 100,
    wellFedUntilTick: null,
    lastMealStartTick: c.lastMealStartTick ?? null,
  };
  return {
    needs,
    severities: { malnutrition: c.malnutrition ?? 0, exhaustion: c.exhaustion ?? 0 },
    policy: c.policy ?? 'standard',
    tick: c.tick ?? 0,
    preset: c.preset ?? 'standard',
    slot: c.slot ?? 'anything',
  };
}

const layers = (c: LayerCase = {}): readonly NeedLayerId[] => api.getNeedLayers(layerInput(c), rt);

describe('AI-20 getNeedLayers', () => {
  const P = cfg.preempt;
  const S = cfg.schedule;
  const sleepLine = NEEDS_CONFIG.rest.sleepAtOrBelow;
  const startOf = (p: FoodPolicy): number => NEEDS_CONFIG.policies[p].startAtOrBelow;

  it('AI-20 a satisfied colonist has no layer', () => {
    expect(layers()).toEqual([]);
    for (const slot of SCHEDULE_SLOTS) expect(layers({ slot, rest: 100, recreation: 100 }), slot).toEqual([]);
  });

  it('AI-20 1-2 criticalMeal: hunger 0 (every policy that may eat) turns on 1-2, 2-1 and 2-2', () => {
    for (const policy of ['feast', 'standard', 'ration'] as const) {
      expect(layers({ hunger: 0, policy }), policy).toEqual(['criticalMeal', 'warningMeal', 'normalMeal']);
    }
  });

  it('AI-20 1-2 criticalMeal: malnutrition >= 0.40 AND hunger < 15 (boundaries)', () => {
    const justBelow = P.criticalHungerBelow - 0.01;
    expect(layers({ hunger: justBelow, malnutrition: P.criticalMalnutritionAtOrAbove })).toEqual([
      'criticalMeal',
      'warningMeal',
      'normalMeal',
    ]);
    // malnutrition just under the line: warning meal only.
    expect(layers({ hunger: justBelow, malnutrition: P.criticalMalnutritionAtOrAbove - 0.0001 })).toEqual(['warningMeal', 'normalMeal']);
    // hunger exactly at the line: neither critical nor warning (both are strict <), but still a normal meal.
    expect(layers({ hunger: P.criticalHungerBelow, malnutrition: 0.9 })).toEqual(['normalMeal']);
  });

  it('AI-20 2-1 warningMeal = hunger < 15; 2-2 normalMeal = the NDS-20 policy start line', () => {
    expect(layers({ hunger: P.warningHungerBelow - 0.01 })).toEqual(['warningMeal', 'normalMeal']);
    expect(layers({ hunger: startOf('standard') })).toEqual(['normalMeal']);
    expect(layers({ hunger: startOf('standard') + 0.01 })).toEqual([]);
    expect(layers({ hunger: startOf('feast'), policy: 'feast' })).toEqual(['normalMeal']);
    expect(layers({ hunger: startOf('feast') + 0.01, policy: 'feast' })).toEqual([]);
    expect(layers({ hunger: startOf('ration') + 0.01, policy: 'ration' })).toEqual([]);
  });

  it('AI-20 / NDS-22 ration: no meal layer (not even 1-2) until 23 h after the last meal start', () => {
    const gap = (NEEDS_CONFIG.policies.ration.minHoursSinceLastMealStart ?? NaN) * tph;
    const tick = 100_000;
    expect(layers({ hunger: 0, policy: 'ration', tick, lastMealStartTick: tick - gap + 1 })).toEqual([]);
    expect(layers({ hunger: 0, policy: 'ration', tick, lastMealStartTick: tick - gap })).toEqual([
      'criticalMeal',
      'warningMeal',
      'normalMeal',
    ]);
    expect(layers({ hunger: 0, policy: 'ration', tick, lastMealStartTick: null })).toEqual([
      'criticalMeal',
      'warningMeal',
      'normalMeal',
    ]);
    // feast / standard have no gap rule.
    expect(layers({ hunger: 0, policy: 'standard', tick, lastMealStartTick: tick - 1 })).toEqual([
      'criticalMeal',
      'warningMeal',
      'normalMeal',
    ]);
  });

  it('AI-20 1-3 criticalSleep (non-emergency presets) = rest exactly 0; 2-3 normalSleep = rest <= 25 outside the work slot', () => {
    for (const preset of ['standard', 'nightShift', 'conserve'] as const) {
      expect(layers({ rest: 0, preset }), preset).toEqual(['criticalSleep', 'normalSleep']);
    }
    expect(layers({ rest: 0.01 })).toEqual(['normalSleep']);
    expect(layers({ rest: sleepLine })).toEqual(['normalSleep']);
    expect(layers({ rest: sleepLine + 0.01 })).toEqual([]);
    expect(layers({ rest: sleepLine, slot: 'recreation', recreation: 100 })).toEqual(['normalSleep']);
  });

  it('AI-20 1-3 emergencyWork: criticalSleep = exhaustion >= 0.85 (rest 0 alone is not critical)', () => {
    const line = P.emergencyExhaustionAtOrAbove;
    expect(layers({ preset: 'emergencyWork', slot: 'work', rest: 0, exhaustion: line - 0.01 })).toEqual([]);
    expect(layers({ preset: 'emergencyWork', slot: 'work', rest: 0, exhaustion: line })).toEqual(['criticalSleep']);
    expect(layers({ preset: 'emergencyWork', slot: 'work', rest: 60, exhaustion: line })).toEqual(['criticalSleep']);
    expect(layers({ preset: 'emergencyWork', slot: 'sleep', rest: 0, exhaustion: line })).toEqual(['criticalSleep', 'normalSleep']);
    // Exhaustion does not make a non-emergency preset critical.
    expect(layers({ preset: 'standard', slot: 'work', rest: 10, exhaustion: 0.99 })).toEqual([]);
  });

  it('AI-04 work slot suppresses only 2-3: rest 20 -> nothing, rest 0 -> 1-3; meal layers stay on', () => {
    expect(layers({ slot: 'work', rest: 20 })).toEqual([]);
    expect(layers({ slot: 'work', rest: 0 })).toEqual(['criticalSleep']);
    expect(layers({ slot: 'work', hunger: 0 })).toEqual(['criticalMeal', 'warningMeal', 'normalMeal']);
    expect(layers({ slot: 'work', recreation: 0 })).toEqual([]);
  });

  it('AI-03 sleep slot: 2-3 when rest < 75 (74.99 on, 75 off)', () => {
    expect(layers({ slot: 'sleep', rest: S.sleepSlotStartBelow - 0.01 })).toEqual(['normalSleep']);
    expect(layers({ slot: 'sleep', rest: S.sleepSlotStartBelow })).toEqual([]);
    // Outside the sleep slot the 75 line does nothing.
    expect(layers({ slot: 'anything', rest: S.sleepSlotStartBelow - 0.01 })).toEqual([]);
  });

  it('AI-05 recreation slot: 2-4 recreationRest while recreation < 90 (89.99 on, 90 off); other slots never', () => {
    expect(layers({ slot: 'recreation', recreation: S.recreationSlotResumeAtOrAbove - 0.01 })).toEqual(['recreationRest']);
    expect(layers({ slot: 'recreation', recreation: S.recreationSlotPreemptBelow })).toEqual(['recreationRest']);
    expect(layers({ slot: 'recreation', recreation: S.recreationSlotResumeAtOrAbove })).toEqual([]);
    for (const slot of ['sleep', 'anything', 'work'] as const) expect(layers({ slot, recreation: 0, rest: 100 }), slot).toEqual([]);
  });

  it('AI-20 every layer on at once is returned highest first (NEED_LAYER_IDS order)', () => {
    expect(layers({ hunger: 0, malnutrition: 0.9, rest: 0, recreation: 0, slot: 'recreation' })).toEqual(NEED_LAYER_IDS);
    expect(layers({ hunger: 10, rest: 10, recreation: 10, slot: 'recreation' })).toEqual(['warningMeal', 'normalMeal', 'normalSleep', 'recreationRest']);
  });

  it('AI-20 getNeedLayers is pure (frozen input, same answer twice)', () => {
    const input = deepFreeze(layerInput({ hunger: 0, rest: 0, slot: 'recreation', recreation: 0 }));
    const a = api.getNeedLayers(input, rt);
    expect(api.getNeedLayers(input, rt)).toEqual(a);
  });
});

// ---------------------------------------------------------------------------
// AI-23 protection · AI-21 emergency wake
// ---------------------------------------------------------------------------

describe('AI-23 isSoftPreemptProtected', () => {
  it('AI-23 protection table (cook / repair / haul / unload / deliver / refuel)', () => {
    const cases: ReadonlyArray<readonly [Parameters<AiApi['isSoftPreemptProtected']>[0], boolean]> = [
      [{ kind: 'cook', stage: 'fetch', fetched: 0 }, false],
      [{ kind: 'cook', stage: 'fetch', fetched: 1 }, true],
      [{ kind: 'cook', stage: 'toStove', fetched: 2 }, true],
      [{ kind: 'cook', stage: 'work', fetched: 0 }, true],
      [{ kind: 'repair', stage: 'travel' }, false],
      [{ kind: 'repair', stage: 'work' }, true],
      [{ kind: 'haul', stage: 'toItem' }, false],
      [{ kind: 'haul', stage: 'toStorage' }, true],
      [{ kind: 'unload', stage: 'toStorage' }, false],
      [{ kind: 'unload', stage: 'toSlot' }, true],
      [{ kind: 'deliver', stage: 'toStorage' }, false],
      [{ kind: 'deliver', stage: 'toSite' }, true],
      [{ kind: 'refuel', stage: 'toStorage' }, false],
      [{ kind: 'refuel', stage: 'toSite' }, true],
    ];
    for (const [job, want] of cases) expect(api.isSoftPreemptProtected(job), JSON.stringify(job)).toBe(want);
  });

  it('AI-23 every other job / stage is never protected (harvest / build / sow / harvestCrop / eat / sleep / move)', () => {
    for (const kind of ['harvest', 'build', 'sow', 'harvestCrop']) {
      for (const stage of ['travel', 'work']) expect(api.isSoftPreemptProtected({ kind, stage }), `${kind} ${stage}`).toBe(false);
    }
    expect(api.isSoftPreemptProtected({ kind: 'eat', stage: 'eat' })).toBe(false);
    expect(api.isSoftPreemptProtected({ kind: 'sleep', stage: 'sleep' })).toBe(false);
    expect(api.isSoftPreemptProtected({ kind: 'move' })).toBe(false);
    // `fetched` only matters for cook.
    expect(api.isSoftPreemptProtected({ kind: 'harvest', stage: 'travel', fetched: 3 })).toBe(false);
  });
});

describe('AI-21 shouldEndEmergencySleep', () => {
  const P = cfg.preempt;
  it('AI-21 ends when slot != sleep AND rest >= 25 AND exhaustion < 0.85 (boundaries)', () => {
    const wake = (rest: number, exhaustion: number, slot: ScheduleSlot): boolean =>
      api.shouldEndEmergencySleep({ rest, exhaustion, slot }, cfg);
    for (const slot of ['anything', 'work', 'recreation'] as const) {
      expect(wake(P.emergencyWakeRestAtOrAbove, P.emergencyExhaustionAtOrAbove - 0.01, slot), slot).toBe(true);
    }
    expect(wake(P.emergencyWakeRestAtOrAbove - 0.01, 0, 'work')).toBe(false);
    expect(wake(100, P.emergencyExhaustionAtOrAbove, 'work')).toBe(false);
    expect(wake(100, 0, 'sleep')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// AI-30/33 caps · XP
// ---------------------------------------------------------------------------

const progress = (level: number, xp: number): SkillProgress => ({ level, xp });
const capOf = (t: SkillTalent): number => cfg.skill.talents[t].levelCap;
const xpTo = (level: number): number => cfg.skill.xpToNext[level] ?? NaN;
const bufferOf = (t: SkillTalent): number => xpTo(capOf(t) - 1);

describe('AI-30/33 caps and work XP', () => {
  it('AI-30 getSkillCap / AI-33 getSkillCapBuffer = xpToNext[cap - 1]', () => {
    for (const t of SKILL_TALENTS) {
      expect(api.getSkillCap(t, cfg), t).toBe(capOf(t));
      expect(api.getSkillCapBuffer(t, cfg), t).toBe(bufferOf(t));
    }
  });

  it('AI-33 getWorkTickXp = baseXpPerHour / ticksPerGameHour × multiplier; one game hour of work = 100 × multiplier', () => {
    for (const t of SKILL_TALENTS) {
      const perTick = api.getWorkTickXp(t, rt);
      expect(perTick, t).toBeCloseTo((cfg.skill.baseXpPerHour / tph) * cfg.skill.talents[t].xpMultiplier, 12);
      let sum = 0;
      for (let k = 0; k < tph; k++) sum += perTick;
      expect(sum, t).toBeCloseTo(cfg.skill.baseXpPerHour * cfg.skill.talents[t].xpMultiplier, 6);
    }
  });
});

describe('AI-33 gainSkillXp', () => {
  it('AI-33 below the cap: xp accumulates and carries over level-ups (several at once)', () => {
    expect(api.gainSkillXp(progress(0, 0), 'none', 500, cfg)).toEqual(progress(0, 500));
    expect(api.gainSkillXp(progress(0, xpTo(0) - 100), 'none', 200, cfg)).toEqual(progress(1, 100));
    expect(api.gainSkillXp(progress(0, 0), 'none', xpTo(0) + xpTo(1) + 10, cfg)).toEqual(progress(2, 10));
    expect(api.gainSkillXp(progress(0, 0), 'none', xpTo(0), cfg)).toEqual(progress(1, 0));
  });

  it('AI-33 reaching the cap clamps the remainder to the cap buffer on the same tick', () => {
    // none 5 -> 6 (cap) with a huge gain: level stops at 6, xp = buffer 16,000.
    expect(api.gainSkillXp(progress(5, 0), 'none', 100_000, cfg)).toEqual(progress(capOf('none'), bufferOf('none')));
    // A small remainder below the buffer is kept.
    expect(api.gainSkillXp(progress(5, xpTo(5) - 10), 'none', 30, cfg)).toEqual(progress(6, 20));
    // passion 8 -> 9 (cap) and genius 11 -> 12 (cap).
    expect(api.gainSkillXp(progress(8, 0), 'passion', 1_000_000, cfg)).toEqual(progress(capOf('passion'), bufferOf('passion')));
    expect(api.gainSkillXp(progress(11, 0), 'genius', 1_000_000, cfg)).toEqual(progress(capOf('genius'), bufferOf('genius')));
  });

  it('AI-33 at the cap XP still accumulates up to the buffer (never a level above the cap)', () => {
    expect(api.gainSkillXp(progress(6, 0), 'none', 300, cfg)).toEqual(progress(6, 300));
    expect(api.gainSkillXp(progress(6, bufferOf('none') - 1), 'none', 5, cfg)).toEqual(progress(6, bufferOf('none')));
    expect(api.gainSkillXp(progress(6, bufferOf('none')), 'none', 100, cfg)).toEqual(progress(6, bufferOf('none')));
    expect(api.gainSkillXp(progress(12, 0), 'genius', 1_000_000, cfg)).toEqual(progress(12, bufferOf('genius')));
  });

  it('AI-33 a level above the cap (defensive) is kept and treated as the cap: xp clamped to the buffer, no level-up', () => {
    expect(api.gainSkillXp(progress(8, 0), 'none', 500, cfg)).toEqual(progress(8, 500));
    expect(api.gainSkillXp(progress(8, 15_990), 'none', 1_000_000, cfg)).toEqual(progress(8, bufferOf('none')));
  });

  it('AI-33 gainSkillXp is pure', () => {
    const p = deepFreeze(progress(3, 100));
    const out = api.gainSkillXp(p, 'passion', 50, cfg);
    expect(out).toEqual(progress(3, 150));
    expect(p).toEqual(progress(3, 100));
  });
});

// ---------------------------------------------------------------------------
// AI-34 decay
// ---------------------------------------------------------------------------

describe('AI-34 decaySkillHour', () => {
  const decayOf = (t: 'passion' | 'genius'): { readonly fromLevel: number; readonly xpPerHour: number } => {
    const d = cfg.skill.talents[t].decay;
    if (d === null) throw new Error('decay expected');
    return d;
  };
  const floorAt = (level: number): number => Math.floor(xpTo(level) * cfg.skill.decayFloorRatio);

  it('AI-34 exemptions return the input object itself: none / worked / below fromLevel', () => {
    const p6 = progress(6, 0);
    expect(api.decaySkillHour(p6, 'none', false, cfg)).toBe(p6);
    const p9 = progress(9, 100);
    expect(api.decaySkillHour(p9, 'passion', true, cfg)).toBe(p9);
    const p7 = progress(decayOf('passion').fromLevel - 1, 100);
    expect(api.decaySkillHour(p7, 'passion', false, cfg)).toBe(p7);
    const g9 = progress(decayOf('genius').fromLevel - 1, 0);
    expect(api.decaySkillHour(g9, 'genius', false, cfg)).toBe(g9);
  });

  it('AI-34 xp -= xpPerHour inside the level', () => {
    expect(api.decaySkillHour(progress(8, 100), 'passion', false, cfg)).toEqual(progress(8, 100 - decayOf('passion').xpPerHour));
    expect(api.decaySkillHour(progress(10, 100), 'genius', false, cfg)).toEqual(progress(10, 100 - decayOf('genius').xpPerHour));
  });

  it('AI-34 dropping below fromLevel stops at floor(xpToNext[level] × 0.9): passion 8/0 -> 7/19,800 · genius 10/0 -> 9/29,700', () => {
    expect(api.decaySkillHour(progress(8, 0), 'passion', false, cfg)).toEqual(progress(7, floorAt(7)));
    expect(api.decaySkillHour(progress(10, 0), 'genius', false, cfg)).toEqual(progress(9, floorAt(9)));
    expect(floorAt(7)).toBe(19800);
    expect(floorAt(9)).toBe(29700);
  });

  it('AI-34 continuous subtraction above fromLevel: passion 9/20 -> 8/26,990 · genius 12/30 -> 11/67,970 · genius 11/59 -> 10/45,999', () => {
    expect(api.decaySkillHour(progress(9, 20), 'passion', false, cfg)).toEqual(progress(8, xpTo(8) + 20 - decayOf('passion').xpPerHour));
    expect(xpTo(8) + 20 - decayOf('passion').xpPerHour).toBe(26990);
    expect(api.decaySkillHour(progress(12, 30), 'genius', false, cfg)).toEqual(progress(11, xpTo(11) + 30 - decayOf('genius').xpPerHour));
    expect(xpTo(11) + 30 - decayOf('genius').xpPerHour).toBe(67970);
    expect(api.decaySkillHour(progress(11, 59), 'genius', false, cfg)).toEqual(progress(10, xpTo(10) + 59 - decayOf('genius').xpPerHour));
    expect(xpTo(10) + 59 - decayOf('genius').xpPerHour).toBe(45999);
  });

  it('AI-34 repeated decay walks down and stops at the floor (then exempt)', () => {
    let p = progress(8, 100);
    const seen: SkillProgress[] = [];
    for (let h = 0; h < 6; h++) {
      p = api.decaySkillHour(p, 'passion', false, cfg);
      seen.push(p);
    }
    expect(seen).toEqual([progress(8, 70), progress(8, 40), progress(8, 10), progress(7, 19800), progress(7, 19800), progress(7, 19800)]);
    expect(api.decaySkillHour(seen[4] as SkillProgress, 'passion', false, cfg)).toBe(seen[4]);
  });

  it('AI-34 continuous subtraction is guarded by max(0, ...) and drops at most one level per hour (tuned huge decay)', () => {
    const huge: AiConfig = {
      ...cfg,
      skill: {
        ...cfg.skill,
        talents: { ...cfg.skill.talents, passion: { ...cfg.skill.talents.passion, decay: { fromLevel: 8, xpPerHour: 1_000_000 } } },
      },
    };
    expect(api.decaySkillHour(progress(9, 20), 'passion', false, huge)).toEqual(progress(8, 0));
    expect(api.decaySkillHour(progress(8, 20), 'passion', false, huge)).toEqual(progress(7, floorAt(7)));
  });

  it('AI-34 decaySkillHour is pure', () => {
    const p = deepFreeze(progress(9, 20));
    api.decaySkillHour(p, 'passion', false, cfg);
    expect(p).toEqual(progress(9, 20));
  });
});

describe('AI-33 addWorkedSkill', () => {
  it('AI-33 adds in SKILL_IDS order without duplicates; already present -> the same array', () => {
    expect(api.addWorkedSkill([], 'cooking')).toEqual(['cooking']);
    expect(api.addWorkedSkill(['research'], 'shooting')).toEqual(['shooting', 'research']);
    expect(api.addWorkedSkill(['construction', 'research'], 'plants')).toEqual(['construction', 'plants', 'research']);
    const worked = deepFreeze(['construction', 'plants'] as SkillId[]);
    expect(api.addWorkedSkill(worked, 'plants')).toBe(worked);
    expect(api.addWorkedSkill(worked, 'cooking')).toEqual(['construction', 'plants', 'cooking']);
    expect(worked).toEqual(['construction', 'plants']);
  });
});

// ---------------------------------------------------------------------------
// AI-31/32 generation (test-side oracle of the documented draw order)
// ---------------------------------------------------------------------------

/** WLD-02 weighted pick from one float (same definition as the rng test oracle). */
function weightedIndex(f: number, weights: readonly number[]): number {
  const total = weights.reduce((a, b) => a + b, 0);
  const t = f * total;
  let sum = 0;
  for (let i = 0; i < weights.length; i++) {
    sum += weights[i] ?? 0;
    if (sum > t) return i;
  }
  throw new Error('weightedIndex: no index');
}

interface OracleTrace {
  /** General: the first talent was picked among tied boundary skills by nextInt. */
  readonly tieDraw: boolean;
}

/** Test-side oracle of AiApi.generateColonistProfile (AI-31/32 draw order as documented in ai/types.ts). */
function oracleGenerate(rng0: RngState, config: AiConfig): RngDraw<GeneratedColonist> & { readonly trace: OracleTrace } {
  const g = config.generation;
  let rng = rng0;
  const float = (): number => {
    const d = nextFloat(rng);
    rng = d.rng;
    return d.value;
  };
  const int = (min: number, max: number): number => {
    const d = nextInt(rng, min, max);
    rng = d.rng;
    return d.value;
  };
  const chance = (p: number): boolean => {
    const d = nextChance(rng, p);
    rng = d.rng;
    return d.value;
  };
  const weighted = (w: readonly number[]): number => weightedIndex(float(), w);
  const pick = <T>(list: readonly T[], index: number): T => {
    const v = list[index];
    if (v === undefined) throw new Error('oracle: index out of range');
    return v;
  };

  const bucketId = pick(OCCUPATION_BUCKET_IDS, weighted(OCCUPATION_BUCKET_IDS.map((id) => g.buckets[id].weight)));
  const bucket = g.buckets[bucketId];
  const occupationKey = pick(bucket.occupationKeys, int(0, bucket.occupationKeys.length - 1));
  const age = int(g.ageRange.min, g.ageRange.max);

  const skills = Object.fromEntries(SKILL_IDS.map((s) => [s, 0])) as Record<SkillId, number>;
  const talents = Object.fromEntries(SKILL_IDS.map((s) => [s, 'none'])) as Record<SkillId, SkillTalent>;
  const extraPassions = (exclude: readonly SkillId[]): void => {
    const e = g.extraPassion;
    for (const s of SKILL_IDS) {
      if (exclude.includes(s) || skills[s] < e.minLevel) continue;
      if (chance(Math.min(e.max, skills[s] * skills[s] * e.coefficient))) talents[s] = 'passion';
    }
  };
  let flawTraitId: string | null = null;
  let tieDraw = false;

  if (bucket.kind === 'general') {
    const gen = g.general;
    skills[bucket.main] = int(gen.mainLevel.min, gen.mainLevel.max);
    skills[bucket.sub] = int(gen.subLevel.min, gen.subLevel.max);
    for (const s of SKILL_IDS) {
      if (s !== bucket.main && s !== bucket.sub) skills[s] = weighted(gen.otherLevelWeights);
    }
    const eligible = SKILL_IDS.filter((s) => skills[s] >= gen.firstTalentMinLevel);
    const levelsDesc = [...new Set(eligible.map((s) => skills[s]))].sort((a, b) => b - a);
    const chosen: SkillId[] = [];
    for (const level of levelsDesc) {
      const left = gen.firstTalentCandidates - chosen.length;
      if (left <= 0) break;
      const tied = eligible.filter((s) => skills[s] === level);
      if (tied.length <= left) {
        chosen.push(...tied);
      } else {
        tieDraw = true;
        const remaining = [...tied];
        for (let k = 0; k < left; k++) {
          const idx = int(0, remaining.length - 1);
          chosen.push(pick(remaining, idx));
          remaining.splice(idx, 1);
        }
      }
    }
    const candidates = SKILL_IDS.filter((s) => chosen.includes(s));
    const first = pick(candidates, weighted(candidates.map((s) => skills[s] * skills[s])));
    talents[first] = chance(gen.geniusChance) ? 'genius' : 'passion';
    extraPassions([first]);
    flawTraitId = SKILL_IDS.some((s) => talents[s] === 'genius') ? g.geniusFlawTraitId : null;
  } else {
    const pro = g.prodigy;
    const main = pick(SKILL_IDS, int(0, SKILL_IDS.length - 1));
    skills[main] = int(pro.mainLevel.min, pro.mainLevel.max);
    for (const s of SKILL_IDS) if (s !== main) skills[s] = weighted(pro.otherLevelWeights);
    const others = SKILL_IDS.filter((s) => s !== main);
    const top = Math.max(...others.map((s) => skills[s]));
    const ties = others.filter((s) => skills[s] === top);
    const second = ties.length === 1 ? pick(ties, 0) : pick(ties, int(0, ties.length - 1));
    const f = float();
    if (f < pro.doubleGeniusChance) {
      talents[main] = 'genius';
      talents[second] = 'genius';
      flawTraitId = g.geniusFlawTraitId;
    } else if (f < pro.doubleGeniusChance + pro.geniusChance) {
      talents[main] = 'genius';
      talents[second] = 'passion';
    } else {
      talents[main] = 'passion';
      talents[second] = 'passion';
    }
    extraPassions([main, second]);
  }

  return {
    value: { profile: { bucketId, occupationKey, age, flawTraitId }, skills, talents },
    rng,
    trace: { tieDraw },
  };
}

const talentCount = (c: GeneratedColonist): number => SKILL_IDS.filter((s) => c.talents[s] !== 'none').length;
const geniusCount = (c: GeneratedColonist): number => SKILL_IDS.filter((s) => c.talents[s] === 'genius').length;

describe('AI-31/32 generateColonistProfile', () => {
  it('AI-31/32 matches the documented draw order exactly (300 seeds, three colonists chained per stream)', () => {
    for (let seed = 1; seed <= 300; seed++) {
      let rng = createRng(seed * 7919);
      for (let k = 0; k < 3; k++) {
        const want = oracleGenerate(rng, cfg);
        const got = api.generateColonistProfile(rng, cfg);
        expect(got.value, `seed ${seed} #${k}`).toEqual(want.value);
        expect(got.rng, `seed ${seed} #${k}`).toEqual(want.rng);
        rng = got.rng;
      }
    }
  });

  it('AI-32 edge: a prodigy whose other six skills are all 0 draws the second talent among six ties', () => {
    let found = 0;
    for (let seed = 1; seed <= 200_000 && found < 3; seed++) {
      const rng = createRng(seed);
      const want = oracleGenerate(rng, cfg);
      const c = want.value;
      if (c.profile.bucketId !== 'prodigy') continue;
      if (SKILL_IDS.filter((s) => c.skills[s] === 0).length !== 6) continue;
      found++;
      const got = api.generateColonistProfile(rng, cfg);
      expect(got.value, `seed ${seed}`).toEqual(c);
      expect(got.rng, `seed ${seed}`).toEqual(want.rng);
      // Main + a level-0 second talent.
      expect(talentCount(got.value)).toBe(2);
    }
    expect(found).toBe(3);
  });

  it('AI-32 edge: a general colonist with a tie at the candidate boundary draws among the tied skills', () => {
    let found = 0;
    for (let seed = 1; seed <= 20_000 && found < 5; seed++) {
      const rng = createRng(seed);
      const want = oracleGenerate(rng, cfg);
      if (!want.trace.tieDraw) continue;
      found++;
      const got = api.generateColonistProfile(rng, cfg);
      expect(got.value, `seed ${seed}`).toEqual(want.value);
      expect(got.rng, `seed ${seed}`).toEqual(want.rng);
    }
    expect(found).toBe(5);
  });

  it('AI-31/32 invariants over 5,000 colonists', () => {
    let rng = createRng(20261205);
    const g = cfg.generation;
    for (let k = 0; k < 5000; k++) {
      const d = api.generateColonistProfile(rng, cfg);
      rng = d.rng;
      const c = d.value;
      const bucket = g.buckets[c.profile.bucketId];
      expect(OCCUPATION_BUCKET_IDS).toContain(c.profile.bucketId);
      expect(bucket.occupationKeys).toContain(c.profile.occupationKey);
      expect(Number.isInteger(c.profile.age)).toBe(true);
      expect(c.profile.age).toBeGreaterThanOrEqual(g.ageRange.min);
      expect(c.profile.age).toBeLessThanOrEqual(g.ageRange.max);
      expect(Object.keys(c.skills).sort()).toEqual([...SKILL_IDS].sort());
      expect(Object.keys(c.talents).sort()).toEqual([...SKILL_IDS].sort());
      for (const s of SKILL_IDS) {
        expect(Number.isInteger(c.skills[s])).toBe(true);
        expect(c.skills[s]).toBeLessThanOrEqual(capOf(c.talents[s]));
      }
      if (bucket.kind === 'general') {
        expect(c.skills[bucket.main]).toBeGreaterThanOrEqual(g.general.mainLevel.min);
        expect(c.skills[bucket.main]).toBeLessThanOrEqual(g.general.mainLevel.max);
        expect(c.skills[bucket.sub]).toBeGreaterThanOrEqual(g.general.subLevel.min);
        expect(c.skills[bucket.sub]).toBeLessThanOrEqual(g.general.subLevel.max);
        for (const s of SKILL_IDS) {
          if (s !== bucket.main && s !== bucket.sub) expect(c.skills[s]).toBeLessThan(g.general.otherLevelWeights.length);
          // General talents need level >= 2 (first-talent candidates and extra passions).
          if (c.talents[s] !== 'none') expect(c.skills[s]).toBeGreaterThanOrEqual(g.extraPassion.minLevel);
        }
        expect(talentCount(c)).toBeGreaterThanOrEqual(1);
        expect(geniusCount(c)).toBeLessThanOrEqual(1);
        expect(c.profile.flawTraitId).toBe(geniusCount(c) === 1 ? g.geniusFlawTraitId : null);
      } else {
        for (const s of SKILL_IDS) expect(c.skills[s]).toBeLessThanOrEqual(g.prodigy.mainLevel.max);
        expect(SKILL_IDS.some((s) => c.skills[s] >= g.prodigy.mainLevel.min)).toBe(true);
        expect(talentCount(c)).toBeGreaterThanOrEqual(2);
        // Below level 2 only the two base talents can exist.
        expect(SKILL_IDS.filter((s) => c.talents[s] !== 'none' && c.skills[s] < g.extraPassion.minLevel).length).toBeLessThanOrEqual(2);
        expect(c.profile.flawTraitId).toBe(geniusCount(c) === 2 ? g.geniusFlawTraitId : null);
      }
    }
  });

  it('AI-32 distribution matches the director reference (20,000 colonists, ±1.5 pp)', () => {
    let rng = createRng(4242);
    const n = 20_000;
    const byCount = [0, 0, 0, 0];
    let genius = 0;
    let flaw = 0;
    const buckets = new Map<string, number>();
    for (let k = 0; k < n; k++) {
      const d = api.generateColonistProfile(rng, cfg);
      rng = d.rng;
      const t = talentCount(d.value);
      const slot = Math.min(t, 4) - 1;
      byCount[slot] = (byCount[slot] ?? 0) + 1;
      if (geniusCount(d.value) > 0) genius++;
      if (d.value.profile.flawTraitId !== null) flaw++;
      buckets.set(d.value.profile.bucketId, (buckets.get(d.value.profile.bucketId) ?? 0) + 1);
    }
    const pct = (x: number): number => (x / n) * 100;
    // Director Monte Carlo (200,000 colonists, 2026-12-04): 1 talent 37.9 % · 2 51.7 % · 3 9.4 % · 4+ 1.0 %,
    // genius 11.5 %, flaw slot 7.7 %.
    const ref = [37.9, 51.7, 9.4, 1.0];
    byCount.forEach((c, i) => expect(Math.abs(pct(c) - (ref[i] ?? NaN)), `talents ${i + 1}`).toBeLessThan(1.5));
    expect(Math.abs(pct(genius) - 11.5)).toBeLessThan(1.5);
    expect(Math.abs(pct(flaw) - 7.7)).toBeLessThan(1.5);
    for (const id of OCCUPATION_BUCKET_IDS) expect(Math.abs(pct(buckets.get(id) ?? 0) - 12.5), id).toBeLessThan(1.5);
  });

  it('AI-31 generateColonistProfile is pure and deterministic', () => {
    const rng = deepFreeze(createRng(99));
    const a = api.generateColonistProfile(rng, cfg);
    const b = api.generateColonistProfile(rng, cfg);
    expect(a).toEqual(b);
    expect(rng).toEqual(createRng(99));
  });
});
