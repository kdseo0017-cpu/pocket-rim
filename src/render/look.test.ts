/**
 * PR-2.5B-1 (ART_PIPELINE v4.0 §3.5 · §4 단계 1, master DB B-01~B-03): `facilityLook` read-only state snapshot and
 * the four-signal `facilityVisualState`. Roles come from the registries (getPowerRole, ARCH-18), never from kind ids;
 * every threshold / capacity is read from the configs.
 *
 * PR-2.5B-2 (B-05 v3.4, master DB v4.0 Block 2 / 3): `colonistAppearances` (deterministic composite outfit, ROLE_RULES,
 * squad-unique shirt colours) and the extended `colonistLooks` (facing, onSoil, thermal, moodEmote, tool).
 */

import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../data/worldConfig';
import { BUILDING_KIND_IDS, ROTATIONS } from '../sim/map/types';
import type { BuildingId, BuildingInstance, BuildingKindId, BuildingStateValue } from '../sim/map/types';
import { getPowerRole } from '../sim/power';
import type { PowerRole } from '../sim/power/types';
import { createWorld } from '../sim/world';
import type { Job, WorldState } from '../sim/world/types';
import { colonistAppearances, colonistLooks, facilityLook, facilityVisualState } from './look';
import type { ColonistAppearance, ColonistLook, ColonistRoleId, FacilityLook, UnitTone } from './types';
import {
  BODY_TYPE_IDS,
  BODY_TYPES,
  COLONIST_ACCESSORY_IDS,
  COLONIST_ROLE_IDS,
  COLONIST_TOOL_IDS,
  COLONIST_TRAIT_IDS,
  FACILITY_VISUAL_STATES,
  HEADGEAR_IDS,
  MOOD_EMOTES,
  OUTFIT_IDS,
  ROLE_BY_OCCUPATION_BUCKET,
  ROLE_RULES,
} from './types';
import { VIEW_CONFIG } from '../data/viewConfig';
import { HAIR_PALETTES, HAT_PALETTES, PANTS_PALETTES, SHIRT_PALETTES, SKIN_PALETTES } from './visuals/palette';
import { OCCUPATION_BUCKET_IDS } from '../sim/ai/types';
import type { ColonistProfile, OccupationBucketId } from '../sim/ai/types';
import { getColonistMoodFactors, getColonistTile } from '../sim/world';
import type { ColonistId } from '../sim/world/types';

const cfg = SIM_CONFIG;
const W0 = createWorld(20261206, cfg);
const [C1, C2] = W0.colonistIds;
if (C1 === undefined || C2 === undefined) throw new Error('need two colonists');

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('missing value');
  return value;
}

const roleOf = (kind: BuildingKindId): PowerRole => getPowerRole(kind, cfg.power, cfg.build);
const kindsWithRole = (role: PowerRole): BuildingKindId[] => BUILDING_KIND_IDS.filter((k) => roleOf(k) === role);
/** 개편 R5: consumers with a fixed draw (the dynamic-load combat locker has its own look rule — PWR-72). */
const CONSUMERS = kindsWithRole('consumer').filter((k) => cfg.build.buildings[k].dynamicLoad !== 'combatLocker');
const LOCKER_KINDS = BUILDING_KIND_IDS.filter((k) => cfg.build.buildings[k].dynamicLoad === 'combatLocker');
const GENERATORS = kindsWithRole('fuelGenerator');
const BATTERIES = kindsWithRole('battery');
const NON_CONSUMERS = BUILDING_KIND_IDS.filter((k) => roleOf(k) !== 'consumer');
const NON_GENERATORS = BUILDING_KIND_IDS.filter((k) => roleOf(k) !== 'fuelGenerator');
const NO_FILL = BUILDING_KIND_IDS.filter((k) => roleOf(k) !== 'fuelGenerator' && roleOf(k) !== 'battery');

interface BuildingOver {
  readonly id?: BuildingId;
  readonly rotation?: BuildingInstance['rotation'];
  readonly enabled?: boolean;
  readonly state?: Readonly<Record<string, BuildingStateValue>>;
}

function building(kind: BuildingKindId, over: BuildingOver = {}): BuildingInstance {
  return {
    id: over.id ?? 7,
    kind,
    anchorTile: W0.map.hatchIndex + 3,
    rotation: over.rotation ?? 0,
    enabled: over.enabled ?? true,
    state: over.state ?? {},
  };
}

const look = (b: BuildingInstance, world: WorldState = W0): FacilityLook => facilityLook(world, b, cfg);
const withJobs = (jobs: Readonly<Record<string, Job>>): WorldState => ({ ...W0, jobById: { ...W0.jobById, ...jobs } });

const cookJob = (buildingId: BuildingId, stage: 'fetch' | 'toStove' | 'work'): Job => ({
  kind: 'cook',
  reservedKey: `stove:${buildingId}`,
  buildingId,
 
  recipe: 'simpleMeal',
  ingredients: [],
  fetched: 0,
  stage,
  workDone: 0,
});
const researchJob = (benchId: BuildingId, stage: 'travel' | 'work'): Job => ({
  kind: 'research',
  reservedKey: `bench:${benchId}`,
  benchId,
  stage,
  sessionTicks: 0,
});
const repairJob = (buildingId: BuildingId): Job => ({ kind: 'repair', reservedKey: `repair:${buildingId}`, buildingId, stage: 'work', workDone: 0 });

describe('PR-2.5B-1 facilityLook: read-only state snapshot of a completed building (B-01~B-03)', () => {
  it('the registries give every power role a kind (fixture sanity)', () => {
    expect(CONSUMERS.length).toBeGreaterThan(0);
    expect(GENERATORS.length).toBeGreaterThan(0);
    expect(BATTERIES.length).toBeGreaterThan(0);
    expect(NON_CONSUMERS.length).toBeGreaterThan(0);
    expect(NO_FILL.length).toBeGreaterThan(0);
    // 12 week-2 kinds + the PR-W3-1 combat locker (director 2026-12-08) + the PR-W3-2A alarm radar (MAP-58),
    // minus the lamp and the table (overhaul R0).
    // + the 개편 R7 old-world relay (MAP-127).
    expect(BUILDING_KIND_IDS).toHaveLength(12);
  });

  it('rotation and enabled are copied from the instance for all 10 kinds', () => {
    for (const kind of BUILDING_KIND_IDS) {
      for (const rotation of ROTATIONS) {
        for (const enabled of [true, false]) {
          const l = look(building(kind, { rotation, enabled }));
          expect(l.rotation, `${kind} r${rotation}`).toBe(rotation);
          expect(l.enabled, `${kind} enabled ${enabled}`).toBe(enabled);
        }
      }
    }
  });

  it('powered / shed: a consumer reads its slots (missing slots = PWR-05 defaults: unpowered, not shed)', () => {
    for (const kind of CONSUMERS) {
      expect(look(building(kind, { state: { powered: true, shed: false } })), kind).toMatchObject({ powered: true, shed: false });
      expect(look(building(kind, { state: { powered: false, shed: true } })), kind).toMatchObject({ powered: false, shed: true });
      expect(look(building(kind, { state: { powered: false, shed: false } })), kind).toMatchObject({ powered: false, shed: false });
      expect(look(building(kind)), `${kind} defaults`).toMatchObject({ powered: false, shed: false });
    }
  });

  it('개편 R5 PWR-72 a combat locker is a consumer drawn off only when shed (powered = !shed — no demand is not a blackout)', () => {
    expect(LOCKER_KINDS.length).toBeGreaterThan(0);
    for (const kind of LOCKER_KINDS) {
      expect(roleOf(kind), kind).toBe('consumer');
      expect(look(building(kind, { state: { powered: false, shed: false } })), kind).toMatchObject({ powered: true, shed: false });
      expect(look(building(kind, { state: { powered: true, shed: false } })), kind).toMatchObject({ powered: true, shed: false });
      expect(look(building(kind, { state: { powered: false, shed: true } })), kind).toMatchObject({ powered: false, shed: true });
      expect(facilityVisualState(look(building(kind, { state: { powered: false, shed: true } }))), kind).toBe('off');
      expect(facilityVisualState(look(building(kind, { state: { tier: 1 } }))), kind).toBe('running');
    }
  });

  it('powered / shed: every other role (producers, batteries, unpowered furniture) is powered and never shed, whatever its slots', () => {
    for (const kind of NON_CONSUMERS.filter((k) => !LOCKER_KINDS.includes(k))) {
      expect(look(building(kind, { state: { powered: false, shed: true } })), kind).toMatchObject({ powered: true, shed: false });
      expect(look(building(kind)), kind).toMatchObject({ powered: true, shed: false });
    }
  });

  it('broken: the broken slot of any kind (default false)', () => {
    for (const kind of BUILDING_KIND_IDS) {
      expect(look(building(kind, { state: { broken: true } })).broken, kind).toBe(true);
      expect(look(building(kind, { state: { broken: false } })).broken, kind).toBe(false);
      expect(look(building(kind)).broken, kind).toBe(false);
    }
  });

  it('overdrive: a fuel generator with its overdrive toggle on, or heat at / above its spec heatWarnRatio (PWR-14 warning)', () => {
    for (const kind of GENERATORS) {
      const spec = must(cfg.power.fuelGenerators[kind]);
      expect(look(building(kind, { state: { overdrive: true, heat: 0 } })).overdrive, kind).toBe(true);
      expect(look(building(kind, { state: { overdrive: false, heat: spec.heatWarnRatio } })).overdrive, kind).toBe(true);
      expect(look(building(kind, { state: { overdrive: false, heat: 1 } })).overdrive, kind).toBe(true);
      expect(look(building(kind, { state: { overdrive: false, heat: spec.heatWarnRatio - 0.01 } })).overdrive, kind).toBe(false);
      expect(look(building(kind)).overdrive, `${kind} defaults`).toBe(false);
    }
  });

  it('overdrive: never for any other role, whatever its slots', () => {
    for (const kind of NON_GENERATORS) {
      expect(look(building(kind, { state: { overdrive: true, heat: 1 } })).overdrive, kind).toBe(false);
    }
  });

  it('fillRatio: fuel generator = fuel / fuelCapacity, battery = stored / capacity, clamped to [0, 1]; missing slot = 0', () => {
    for (const kind of GENERATORS) {
      const cap = must(cfg.power.fuelGenerators[kind]).fuelCapacity;
      expect(look(building(kind, { state: { fuel: cap / 2 } })).fillRatio, kind).toBeCloseTo(0.5, 12);
      expect(look(building(kind, { state: { fuel: cap } })).fillRatio, kind).toBe(1);
      expect(look(building(kind, { state: { fuel: cap * 2 } })).fillRatio, kind).toBe(1);
      expect(look(building(kind, { state: { fuel: -5 } })).fillRatio, kind).toBe(0);
      expect(look(building(kind)).fillRatio, `${kind} default`).toBe(0);
      // A generator ignores the battery slot.
      expect(look(building(kind, { state: { fuel: cap / 4, stored: 999 } })).fillRatio, kind).toBeCloseTo(0.25, 12);
    }
    for (const kind of BATTERIES) {
      const cap = must(cfg.power.batteries[kind]).capacity;
      expect(look(building(kind, { state: { stored: cap / 4 } })).fillRatio, kind).toBeCloseTo(0.25, 12);
      expect(look(building(kind, { state: { stored: cap * 3 } })).fillRatio, kind).toBe(1);
      expect(look(building(kind, { state: { stored: -1 } })).fillRatio, kind).toBe(0);
      expect(look(building(kind)).fillRatio, `${kind} default`).toBe(0);
      // A battery ignores the fuel slot.
      expect(look(building(kind, { state: { stored: cap / 2, fuel: 999 } })).fillRatio, kind).toBeCloseTo(0.5, 12);
    }
  });

  it('fillRatio: null for every other role, even with fuel / stored slots', () => {
    for (const kind of NO_FILL) {
      expect(look(building(kind, { state: { fuel: 10, stored: 10 } })).fillRatio, kind).toBeNull();
    }
  });

  it('working: a cook job (buildingId) or a research job (benchId) on THIS building in its work stage', () => {
    const b = building('electricStove', { id: 7 });
    expect(look(b, withJobs({ [C1]: cookJob(7, 'work') })).working).toBe(true);
    expect(look(b, withJobs({ [C2]: researchJob(7, 'work') })).working).toBe(true);
    // Another colonist working elsewhere does not change it.
    expect(look(b, withJobs({ [C1]: cookJob(8, 'work'), [C2]: cookJob(7, 'work') })).working).toBe(true);
  });

  it('working: false for travel / fetch stages, for jobs on another building, for other job kinds and with no job', () => {
    const b = building('researchBench', { id: 7 });
    expect(look(b, withJobs({ [C1]: cookJob(7, 'fetch') })).working).toBe(false);
    expect(look(b, withJobs({ [C1]: cookJob(7, 'toStove') })).working).toBe(false);
    expect(look(b, withJobs({ [C1]: researchJob(7, 'travel') })).working).toBe(false);
    expect(look(b, withJobs({ [C1]: researchJob(8, 'work'), [C2]: cookJob(9, 'work') })).working).toBe(false);
    expect(look(b, withJobs({ [C1]: repairJob(7) })).working).toBe(false);
    expect(look(b, { ...W0, jobById: {} }).working).toBe(false);
  });

  it('is pure: frozen inputs are not mutated and the same inputs give an equal look', () => {
    const world = withJobs({ [C1]: cookJob(7, 'work') });
    const b = building('woodGenerator', { state: { fuel: 12, overdrive: true, heat: 0.5, broken: false } });
    const deepFreeze = <T>(v: T): T => {
      if (v !== null && typeof v === 'object' && !Object.isFrozen(v)) {
        Object.freeze(v);
        for (const child of Object.values(v as object)) deepFreeze(child);
      }
      return v;
    };
    const before = JSON.stringify(b);
    deepFreeze(b);
    deepFreeze(world.jobById);
    const first = look(b, world);
    expect(look(b, world)).toEqual(first);
    expect(JSON.stringify(b)).toBe(before);
  });
});

describe('PR-2.5B-1 facilityVisualState: ART_PIPELINE v4.0 §3.5 four signals by priority', () => {
  const RUNNING: FacilityLook = {
    rotation: 0,
    enabled: true,
    powered: true,
    shed: false,
    broken: false,
    overdrive: false,
    fillRatio: null,
    working: false,
  };
  const state = (over: Partial<FacilityLook>) => facilityVisualState({ ...RUNNING, ...over });

  it('the four states, in priority order', () => {
    expect(FACILITY_VISUAL_STATES).toEqual(['running', 'off', 'overdrive', 'broken']);
  });

  it('running: switched on, powered, not shed, not broken, no overdrive — rotation / fill / working never change the state', () => {
    expect(state({})).toBe('running');
    expect(state({ working: true, fillRatio: 0, rotation: 3 })).toBe('running');
  });

  it('off: switched off, unpowered or shed', () => {
    expect(state({ enabled: false })).toBe('off');
    expect(state({ powered: false })).toBe('off');
    expect(state({ shed: true })).toBe('off');
    expect(state({ shed: true, powered: false, working: true })).toBe('off');
  });

  it('overdrive: below off and broken', () => {
    expect(state({ overdrive: true })).toBe('overdrive');
    expect(state({ overdrive: true, enabled: false })).toBe('off');
    expect(state({ overdrive: true, powered: false })).toBe('off');
    expect(state({ overdrive: true, broken: true })).toBe('broken');
  });

  it('broken: above everything', () => {
    expect(state({ broken: true })).toBe('broken');
    expect(state({ broken: true, enabled: false, powered: false, shed: true, overdrive: true })).toBe('broken');
  });

  it('end to end from building slots: shed consumer = off, broken battery = broken, overdriven generator = overdrive', () => {
    const consumer = must(CONSUMERS[0]);
    const battery = must(BATTERIES[0]);
    const generator = must(GENERATORS[0]);
    expect(facilityVisualState(look(building(consumer, { state: { powered: false, shed: true } })))).toBe('off');
    expect(facilityVisualState(look(building(consumer, { state: { powered: true } })))).toBe('running');
    expect(facilityVisualState(look(building(battery, { state: { broken: true, stored: 10 } })))).toBe('broken');
    expect(facilityVisualState(look(building(generator, { state: { overdrive: true, fuel: 5 } })))).toBe('overdrive');
    expect(facilityVisualState(look(building(generator, { enabled: false, state: { overdrive: true } })))).toBe('off');
  });
});

// ---------------------------------------------------------------------------
// PR-2.5B-2 (B-05 v3.4) colonist appearance and look
// ---------------------------------------------------------------------------

const art = VIEW_CONFIG.art;

function profileOf(bucketId: OccupationBucketId): ColonistProfile {
  return { bucketId, occupationKey: must(cfg.ai.generation.buckets[bucketId].occupationKeys[0]), age: 30, flawTraitId: null };
}
const bucketFor = (role: ColonistRoleId): OccupationBucketId =>
  must(OCCUPATION_BUCKET_IDS.find((b) => ROLE_BY_OCCUPATION_BUCKET[b] === role));
const ids = (n: number): ColonistId[] => Array.from({ length: n }, (_, i) => `c${i + 1}`);

/** A world for colonistAppearances only (it reads seed / colonistIds / profileById). */
function squad(seed: number, colonists: readonly ColonistId[], profile: (id: ColonistId, i: number) => ColonistProfile | null): WorldState {
  return { ...W0, seed, colonistIds: colonists, profileById: Object.fromEntries(colonists.map((id, i) => [id, profile(id, i)])) };
}
const cycling = (_id: ColonistId, i: number): ColonistProfile => profileOf(OCCUPATION_BUCKET_IDS[i % OCCUPATION_BUCKET_IDS.length] as OccupationBucketId);
const appearanceOf = (world: WorldState, id: ColonistId): ColonistAppearance => must(colonistAppearances(world)[id]);
const pairIn = (list: readonly UnitTone[], base: string, shade: string): boolean => list.some((t) => t.base === base && t.shade === shade);

describe('PR-2.5B-2 B-05 design tables (master DB v4.0 Block 2 / 3, fixed values)', () => {
  it('BODY_TYPES: the five DB proportion rows, the Simple LOD radii and the allowed outfits / headgear', () => {
    const ratios = (id: (typeof BODY_TYPE_IDS)[number]) => {
      const { outfits: _o, headgear: _h, ...rest } = BODY_TYPES[id];
      return rest;
    };
    expect(BODY_TYPE_IDS).toEqual(['bulky', 'standard', 'tall', 'slim', 'petite']);
    expect(ratios('bulky')).toEqual({ headR: 0.21, headY: -0.25, bodyW: 0.52, bodyH: 0.34, bodyTop: -0.085, armW: 0.132, armH: 0.2, legW: 0.165, legH: 0.195, legGap: 0.045, shadowRx: 0.36, simpleR: 0.5 });
    expect(ratios('standard')).toEqual({ headR: 0.215, headY: -0.215, bodyW: 0.4, bodyH: 0.3, bodyTop: -0.05, armW: 0.105, armH: 0.185, legW: 0.135, legH: 0.19, legGap: 0.04, shadowRx: 0.29, simpleR: 0.44 });
    expect(ratios('tall')).toEqual({ headR: 0.198, headY: -0.285, bodyW: 0.37, bodyH: 0.33, bodyTop: -0.115, armW: 0.095, armH: 0.21, legW: 0.122, legH: 0.23, legGap: 0.038, shadowRx: 0.27, simpleR: 0.44 });
    expect(ratios('slim')).toEqual({ headR: 0.208, headY: -0.215, bodyW: 0.3, bodyH: 0.29, bodyTop: -0.045, armW: 0.08, armH: 0.175, legW: 0.105, legH: 0.195, legGap: 0.036, shadowRx: 0.23, simpleR: 0.37 });
    expect(ratios('petite')).toEqual({ headR: 0.212, headY: -0.155, bodyW: 0.34, bodyH: 0.25, bodyTop: 0.01, armW: 0.088, armH: 0.155, legW: 0.115, legH: 0.155, legGap: 0.034, shadowRx: 0.24, simpleR: 0.37 });
    expect(BODY_TYPES.bulky.outfits).toEqual(['overalls', 'vest', 'workshirt']);
    expect(BODY_TYPES.standard.outfits).toEqual(['crewneck', 'henley', 'pocket']);
    expect(BODY_TYPES.tall.outfits).toEqual(['henley', 'vest', 'workshirt', 'cardigan']);
    expect(BODY_TYPES.slim.outfits).toEqual(['cardigan', 'collar', 'apron']);
    expect(BODY_TYPES.petite.outfits).toEqual(['crewneck', 'apron', 'cardigan', 'overalls']);
    expect(BODY_TYPES.bulky.headgear).toEqual(['beanie', 'cap', 'bandana', 'buzz', 'hardhat']);
    expect(BODY_TYPES.standard.headgear).toEqual(['goggles', 'beanie', 'ponytail', 'cap', 'short', 'headset']);
    expect(BODY_TYPES.tall.headgear).toEqual(['cap', 'goggles', 'headset', 'short', 'ponytail', 'hardhat']);
    expect(BODY_TYPES.slim.headgear).toEqual(['bob', 'bun', 'glasses', 'ponytail', 'goggles', 'headset']);
    expect(BODY_TYPES.petite.headgear).toEqual(['bob', 'bun', 'beanie', 'ponytail', 'bandana']);
  });

  it('ROLE_RULES: the four DB job groups; the bucket mapping covers all 8 buckets (prodigy = none)', () => {
    expect(ROLE_RULES).toEqual({
      brawn: { bodyTypes: ['bulky', 'standard', 'tall'], outfits: ['overalls', 'vest', 'workshirt', 'crewneck'], tools: ['hammer', 'pickaxe', 'wrench'] },
      scout: { bodyTypes: ['tall', 'standard', 'slim', 'petite'], outfits: ['henley', 'pocket', 'vest', 'cardigan'], tools: ['wrench', 'hammer'] },
      brain: { bodyTypes: ['standard', 'slim', 'tall', 'petite'], outfits: ['cardigan', 'collar', 'henley', 'pocket'], tools: ['wrench'] },
      farm: { bodyTypes: ['bulky', 'standard', 'slim', 'petite'], outfits: ['apron', 'overalls', 'crewneck', 'collar'], tools: ['watercan'] },
    });
    expect(Object.keys(ROLE_BY_OCCUPATION_BUCKET).sort()).toEqual([...OCCUPATION_BUCKET_IDS].sort());
    expect(ROLE_BY_OCCUPATION_BUCKET.prodigy).toBeNull();
    for (const role of COLONIST_ROLE_IDS) expect(OCCUPATION_BUCKET_IDS.some((b) => ROLE_BY_OCCUPATION_BUCKET[b] === role), role).toBe(true);
  });

  it('every id is reachable and every role x allowed body type has at least one outfit', () => {
    expect(new Set(BODY_TYPE_IDS.flatMap((b) => BODY_TYPES[b].outfits))).toEqual(new Set(OUTFIT_IDS));
    expect(new Set(BODY_TYPE_IDS.flatMap((b) => BODY_TYPES[b].headgear))).toEqual(new Set(HEADGEAR_IDS));
    expect(new Set(COLONIST_ROLE_IDS.flatMap((r) => ROLE_RULES[r].tools))).toEqual(new Set(COLONIST_TOOL_IDS));
    for (const role of COLONIST_ROLE_IDS) {
      for (const body of ROLE_RULES[role].bodyTypes) {
        expect(ROLE_RULES[role].outfits.filter((o) => BODY_TYPES[body].outfits.includes(o)).length, `${role}/${body}`).toBeGreaterThan(0);
      }
    }
  });

  it('blink range and the art thresholds (DB 생동감 연출 / 유닛 공통)', () => {
    expect(art.blinkPeriodMs).toEqual({ min: 3200, max: 5599 });
    expect(art.blinkDurationMs).toBe(125);
    expect(art.footDustMinTilePx).toBe(20);
    expect(art.toolMinTilePx).toBe(18);
    expect([art.unitOutlineMinPx, art.unitOutlineMaxPx]).toEqual([1.5, 2]);
    expect(art.underUnitFacilityKinds).toEqual(['bed', 'medicalBed']);
  });
});

describe('PR-2.5B-2 colonistAppearances: deterministic composite outfit (Save v9 unchanged)', () => {
  it('one appearance per colonist in colonistIds, nothing else', () => {
    const world = squad(7, ids(5), cycling);
    expect(Object.keys(colonistAppearances(world)).sort()).toEqual(ids(5).sort());
    expect(Object.keys(colonistAppearances(W0)).sort()).toEqual([...W0.colonistIds].sort());
  });

  it('determinism: same seed + id + profile -> equal appearance, whatever the tick / positions / jobs / needs / rng / mood', () => {
    const before = colonistAppearances(W0);
    const p1 = must(W0.positionById[C1]);
    const moved: WorldState = {
      ...W0,
      tick: W0.tick + 12345,
      positionById: { ...W0.positionById, [C1]: { x: p1.x + 3, y: p1.y - 2 } },
      jobById: { ...W0.jobById, [C1]: cookJob(7, 'work') },
      needsById: { ...W0.needsById, [C1]: { ...must(W0.needsById[C1]), hunger: 3, rest: 4 } },
      moodById: { ...W0.moodById, [C1]: { ...must(W0.moodById[C1]), mood: 5 } },
      lifeById: { ...W0.lifeById, [C2]: 'incapacitated' },
      rng: { ...W0.rng },
    };
    expect(colonistAppearances(moved)).toEqual(before);
    expect(colonistAppearances(W0)).toEqual(before);
  });

  it('is pure: a frozen world is not mutated', () => {
    const world = squad(99, ids(4), cycling);
    Object.freeze(world.colonistIds);
    Object.freeze(world.profileById);
    const snapshot = JSON.stringify([world.seed, world.colonistIds, world.profileById]);
    const first = colonistAppearances(world);
    expect(colonistAppearances(world)).toEqual(first);
    expect(JSON.stringify([world.seed, world.colonistIds, world.profileById])).toBe(snapshot);
  });

  for (const role of COLONIST_ROLE_IDS) {
    it(`ROLE_RULES ${role}: every pick within the rules, and across seeds every allowed option shows up`, () => {
      const rule = ROLE_RULES[role];
      const seen = { body: new Set<string>(), outfit: new Set<string>(), headgear: new Set<string>(), tool: new Set<string>() };
      for (let seed = 1; seed <= 400; seed++) {
        const a = appearanceOf(squad(seed, ['c1'], () => profileOf(bucketFor(role))), 'c1');
        expect(a.role).toBe(role);
        expect(rule.bodyTypes, `seed ${seed}`).toContain(a.bodyType);
        expect(rule.outfits.filter((o) => BODY_TYPES[a.bodyType].outfits.includes(o)), `seed ${seed}`).toContain(a.outfit);
        expect(BODY_TYPES[a.bodyType].headgear, `seed ${seed}`).toContain(a.headgear);
        expect(rule.tools, `seed ${seed}`).toContain(a.tool);
        seen.body.add(a.bodyType);
        seen.outfit.add(a.outfit);
        seen.headgear.add(a.headgear);
        seen.tool.add(a.tool);
      }
      expect(seen.body).toEqual(new Set(rule.bodyTypes));
      expect(seen.outfit).toEqual(new Set(rule.bodyTypes.flatMap((b) => rule.outfits.filter((o) => BODY_TYPES[b].outfits.includes(o)))));
      expect(seen.headgear).toEqual(new Set(rule.bodyTypes.flatMap((b) => BODY_TYPES[b].headgear)));
      expect(seen.tool).toEqual(new Set(rule.tools));
    });
  }

  it('prodigy and profile-less (old save) colonists: role null, drawn from the full pools; every accessory / trait / colour shows up', () => {
    const seen = {
      body: new Set<string>(),
      outfit: new Set<string>(),
      headgear: new Set<string>(),
      tool: new Set<string>(),
      accessory: new Set<string | null>(),
      trait: new Set<string | null>(),
      shirt: new Set<string>(),
      pants: new Set<string>(),
      skin: new Set<string>(),
      hair: new Set<string>(),
      hat: new Set<string>(),
    };
    for (let seed = 1; seed <= 600; seed++) {
      for (const profile of [null, profileOf('prodigy')]) {
        const a = appearanceOf(squad(seed, ['c1'], () => profile), 'c1');
        expect(a.role).toBeNull();
        expect(BODY_TYPES[a.bodyType].outfits).toContain(a.outfit);
        expect(BODY_TYPES[a.bodyType].headgear).toContain(a.headgear);
        expect(pairIn(SHIRT_PALETTES, a.shirtColour, a.shirtShade), 'shirt pair').toBe(true);
        expect(pairIn(PANTS_PALETTES, a.pantsColour, a.pantsShade), 'pants pair').toBe(true);
        expect(pairIn(SKIN_PALETTES, a.skinColour, a.skinShade), 'skin pair').toBe(true);
        expect(pairIn(HAIR_PALETTES, a.hairColour, a.hairShade), 'hair pair').toBe(true);
        expect(pairIn(HAT_PALETTES, a.hatColour, a.hatShade), 'hat pair').toBe(true);
        seen.body.add(a.bodyType);
        seen.outfit.add(a.outfit);
        seen.headgear.add(a.headgear);
        seen.tool.add(a.tool);
        seen.accessory.add(a.accessory);
        seen.trait.add(a.trait);
        seen.shirt.add(a.shirtColour);
        seen.pants.add(a.pantsColour);
        seen.skin.add(a.skinColour);
        seen.hair.add(a.hairColour);
        seen.hat.add(a.hatColour);
      }
    }
    expect(seen.body).toEqual(new Set(BODY_TYPE_IDS));
    expect(seen.outfit).toEqual(new Set(OUTFIT_IDS));
    expect(seen.headgear).toEqual(new Set(HEADGEAR_IDS));
    expect(seen.tool).toEqual(new Set(COLONIST_TOOL_IDS));
    expect(seen.accessory).toEqual(new Set([null, ...COLONIST_ACCESSORY_IDS]));
    expect(seen.trait).toEqual(new Set([null, ...COLONIST_TRAIT_IDS]));
    expect(seen.shirt).toEqual(new Set(SHIRT_PALETTES.map((t) => t.base)));
    expect(seen.pants).toEqual(new Set(PANTS_PALETTES.map((t) => t.base)));
    expect(seen.skin).toEqual(new Set(SKIN_PALETTES.map((t) => t.base)));
    expect(seen.hair).toEqual(new Set(HAIR_PALETTES.map((t) => t.base)));
    expect(seen.hat).toEqual(new Set(HAT_PALETTES.map((t) => t.base)));
  });

  it('blink: an integer period in [blinkPeriodMs.min, max] and an integer offset in [0, period), varying between colonists', () => {
    const periods = new Set<number>();
    const offsets = new Set<number>();
    for (let seed = 1; seed <= 200; seed++) {
      for (const a of Object.values(colonistAppearances(squad(seed, ids(3), cycling)))) {
        expect(Number.isInteger(a.blinkPeriodMs)).toBe(true);
        expect(Number.isInteger(a.blinkOffsetMs)).toBe(true);
        expect(a.blinkPeriodMs).toBeGreaterThanOrEqual(art.blinkPeriodMs.min);
        expect(a.blinkPeriodMs).toBeLessThanOrEqual(art.blinkPeriodMs.max);
        expect(a.blinkOffsetMs).toBeGreaterThanOrEqual(0);
        expect(a.blinkOffsetMs).toBeLessThan(a.blinkPeriodMs);
        periods.add(a.blinkPeriodMs);
        offsets.add(a.blinkOffsetMs);
      }
    }
    expect(periods.size).toBeGreaterThan(100);
    expect(offsets.size).toBeGreaterThan(100);
  });
});

describe('PR-2.5B-2 colonistAppearances: 16 free shirt colours, unique within the squad', () => {
  it('a squad of up to 16 never shares a shirt colour (many seeds, mixed job groups)', () => {
    for (let seed = 1; seed <= 60; seed++) {
      for (const n of [2, 3, 8, 16]) {
        const shirts = Object.values(colonistAppearances(squad(seed, ids(n), cycling))).map((a) => a.shirtColour);
        expect(new Set(shirts).size, `seed ${seed} n ${n}`).toBe(n);
      }
    }
  });

  it('17+ colonists: the first 16 use all 16 colours; later ones repeat', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const world = squad(seed, ids(20), cycling);
      const all = colonistAppearances(world);
      const first16 = ids(16).map((id) => must(all[id]).shirtColour);
      expect(new Set(first16), `seed ${seed}`).toEqual(new Set(SHIRT_PALETTES.map((t) => t.base)));
    }
  });

  it('a colonist added at the end of colonistIds never changes an earlier shirt; other fields never depend on the squad', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const full = colonistAppearances(squad(seed, ids(12), cycling));
      for (let k = 1; k < 12; k++) {
        const prefix = colonistAppearances(squad(seed, ids(k), cycling));
        for (const id of ids(k)) expect(prefix[id], `seed ${seed} k ${k} ${id}`).toEqual(full[id]);
      }
      // Alone, a colonist keeps every non-shirt field.
      const { shirtColour: _a, shirtShade: _b, ...rest } = must(full.c7);
      const { shirtColour: _c, shirtShade: _d, ...alone } = appearanceOf(squad(seed, ['c7'], () => cycling('c7', 6)), 'c7');
      expect(alone).toEqual(rest);
    }
  });

  it('colour and job are separate: changing job groups never changes a shirt; a lone colonist can wear all 16 colours', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const a = colonistAppearances(squad(seed, ids(6), cycling));
      const b = colonistAppearances(squad(seed, ids(6), () => profileOf('cookPlant')));
      for (const id of ids(6)) expect(must(b[id]).shirtColour, `seed ${seed} ${id}`).toBe(must(a[id]).shirtColour);
    }
    const lone = new Set<string>();
    for (let seed = 1; seed <= 400; seed++) lone.add(appearanceOf(squad(seed, ['c1'], () => profileOf('constCraft')), 'c1').shirtColour);
    expect(lone).toEqual(new Set(SHIRT_PALETTES.map((t) => t.base)));
  });
});

describe('PR-2.5B-2 colonistLooks: facing, onSoil, thermal, mood emote, tool', () => {
  const lookOf = (world: WorldState, id: ColonistId = C1, selected: ColonistId | null = null): ColonistLook =>
    must(colonistLooks(world, selected, cfg).find((l) => l.id === id));
  const tileCentre = (tile: number): { x: number; y: number } => ({ x: (tile % W0.map.width) + 0.5, y: Math.floor(tile / W0.map.width) + 0.5 });
  const placed = (tile: number, world: WorldState = W0): WorldState => ({
    ...world,
    positionById: { ...world.positionById, [C1]: tileCentre(tile) },
    movementById: { ...world.movementById, [C1]: { path: [] } },
  });
  const HOME = getColonistTile(W0, C1);
  const harvest: Job = { kind: 'harvest', reservedKey: 'designation:1', target: 1, stage: 'work' };

  it('fixture sanity: at tick 0 C1 has no active mood factor and the base mood', () => {
    expect(getColonistMoodFactors(W0, C1, cfg)).toEqual([]);
    expect(must(W0.moodById[C1]).mood).toBe(cfg.mood.baseMood);
    expect(MOOD_EMOTES).toEqual(['calm', 'happy', 'tired', 'alert']);
  });

  it('keeps the week-1 fields and carries appearance = colonistAppearances(world)[id]', () => {
    const world: WorldState = {
      ...W0,
      carryById: { ...W0.carryById, [C2]: { itemKind: 'steel', amount: 3, freshness: null } },
      lifeById: { ...W0.lifeById, [C2]: 'incapacitated' },
    };
    const looks = colonistLooks(world, C2, cfg);
    const appearances = colonistAppearances(world);
    expect(looks.map((l) => l.id)).toEqual(world.colonistIds);
    expect(looks[1]).toMatchObject({ id: C2, index: 1, activity: 'idle', carrying: 'steel', life: 'incapacitated', selected: true });
    for (const l of looks) expect(l.appearance, l.id).toEqual(appearances[l.id]);
  });

  it('facing: the sign of the first path tile centre x that differs from the position; 1 without one', () => {
    const start = HOME;
    const base = placed(start);
    const withPath = (path: number[]): WorldState => ({ ...base, movementById: { ...base.movementById, [C1]: { path } } });
    const w = W0.map.width;
    expect(lookOf(withPath([start - 1, start - 2])).facing).toBe(-1);
    expect(lookOf(withPath([start + 1])).facing).toBe(1);
    expect(lookOf(withPath([start - w, start - 2 * w, start - 2 * w - 1])).facing).toBe(-1);
    expect(lookOf(withPath([start + w, start + 2 * w])).facing).toBe(1);
    expect(lookOf(withPath([])).facing).toBe(1);
    // Off-centre position: a path tile in the same column but left of x still counts by its centre.
    const offset: WorldState = { ...withPath([start]), positionById: { ...base.positionById, [C1]: { x: tileCentre(start).x + 0.3, y: tileCentre(start).y } } };
    expect(lookOf(offset).facing).toBe(-1);
  });

  it('onSoil: soil terrain without a completed floor', () => {
    const terrain = W0.map.terrain;
    const floor = W0.map.structures.floor;
    const soil = terrain.findIndex((t, i) => t === 'soil' && (floor[i] ?? null) === null);
    const rock = terrain.findIndex((t, i) => t === 'rockFloor' && (floor[i] ?? null) === null);
    expect(soil).toBeGreaterThanOrEqual(0);
    expect(rock).toBeGreaterThanOrEqual(0);
    expect(lookOf(placed(soil)).onSoil).toBe(true);
    expect(lookOf(placed(rock)).onSoil).toBe(false);
    const floored = [...floor];
    floored[soil] = 'floor';
    const withFloor: WorldState = { ...W0, map: { ...W0.map, structures: { ...W0.map.structures, floor: floored } } };
    expect(lookOf(placed(soil, withFloor)).onSoil).toBe(false);
  });

  it('thermal emote follows exposure and current weather', () => {
    const exposed = { ...W0, healthById: { ...W0.healthById, [C1]: {
      ...must(W0.healthById[C1]), climateExposure: cfg.temp.exposure.threshold,
    } } };
    for (const kind of ['heatwave', 'coldSnap'] as const) {
      const climate = { weather: { rain: null, anomaly: { kind, startTick: 0, endTick: 1 } } };
      expect(lookOf({ ...W0, climate }).thermal).toBe('comfort');
      expect(lookOf({ ...exposed, climate }).thermal).toBe(kind === 'heatwave' ? 'hot' : 'cold');
    }
  });

  it('mood emote: alert (critical band or an alert factor) > tired (a tired factor) > happy (above base mood) > calm', () => {
    const base = cfg.mood.baseMood;
    const critical = cfg.mood.critical.enterBelow - 1;
    const tune = (mood: number, needs: Partial<{ hunger: number; rest: number }> = {}, life: 'active' | 'incapacitated' = 'active'): WorldState => ({
      ...W0,
      moodById: { ...W0.moodById, [C1]: { ...must(W0.moodById[C1]), mood } },
      needsById: { ...W0.needsById, [C1]: { ...must(W0.needsById[C1]), ...needs } },
      lifeById: { ...W0.lifeById, [C1]: life },
    });
    const tiredRest = cfg.mood.factors.tired.restBelow - 5;
    expect(art.moodEmote.alertFactors).toContain('starving');
    expect(art.moodEmote.tiredFactors).toContain('tired');
    expect(getColonistMoodFactors(tune(base, { rest: tiredRest }), C1, cfg).map((f) => f.id)).toContain('tired');
    expect(getColonistMoodFactors(tune(base, { hunger: 0 }), C1, cfg).map((f) => f.id)).toContain('starving');

    expect(lookOf(tune(base)).moodEmote).toBe('calm');
    expect(lookOf(tune(base + 10)).moodEmote).toBe('happy');
    expect(lookOf(tune(base + 10, { rest: tiredRest })).moodEmote).toBe('tired');
    expect(lookOf(tune(base, { rest: tiredRest })).moodEmote).toBe('tired');
    expect(lookOf(tune(base, { hunger: 0 })).moodEmote).toBe('alert');
    expect(lookOf(tune(critical)).moodEmote).toBe('alert');
    expect(lookOf(tune(critical, { rest: tiredRest })).moodEmote).toBe('alert');
    expect(lookOf(tune(base + 20, { hunger: 0, rest: tiredRest })).moodEmote).toBe('alert');
    expect(lookOf(tune(critical, {}, 'incapacitated')).moodEmote).toBe('calm');
  });

  it("tool: appearance.tool only while active and 'working'", () => {
    const working: WorldState = { ...W0, jobById: { ...W0.jobById, [C1]: harvest } };
    const l = lookOf(working);
    expect(l.activity).toBe('working');
    expect(l.tool).toBe(l.appearance.tool);
    expect(lookOf(W0).tool).toBeNull();
    expect(lookOf({ ...working, lifeById: { ...working.lifeById, [C1]: 'incapacitated' } }).tool).toBeNull();
    const hauling: WorldState = {
      ...W0,
      jobById: { ...W0.jobById, [C1]: { kind: 'haul', reservedKey: null, itemId: 'i1', stage: 'toStorage', destination: { kind: 'storage' }, slotKey: null } },
    };
    expect(lookOf(hauling).tool).toBeNull();
  });

  it('is pure and deterministic: equal looks twice, inputs untouched', () => {
    const world: WorldState = { ...W0, jobById: { ...W0.jobById, [C1]: harvest } };
    const snapshot = JSON.stringify([world.positionById, world.jobById, world.moodById, world.needsById, world.climate]);
    const first = colonistLooks(world, C1, cfg);
    expect(colonistLooks(world, C1, cfg)).toEqual(first);
    expect(JSON.stringify([world.positionById, world.jobById, world.moodById, world.needsById, world.climate])).toBe(snapshot);
  });
});
