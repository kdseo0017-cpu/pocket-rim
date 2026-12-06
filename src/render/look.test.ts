/**
 * PR-2.5B-1 (ART_PIPELINE v4.0 §3.5 · §4 단계 1, master DB B-01~B-03): `facilityLook` read-only state snapshot and
 * the four-signal `facilityVisualState`. Roles come from the registries (getPowerRole, ARCH-18), never from kind ids;
 * every threshold / capacity is read from the configs.
 */

import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../data/worldConfig';
import { BUILDING_KIND_IDS, ROTATIONS } from '../sim/map/types';
import type { BuildingId, BuildingInstance, BuildingKindId, BuildingStateValue } from '../sim/map/types';
import { getPowerRole } from '../sim/power';
import type { PowerRole } from '../sim/power/types';
import { createWorld } from '../sim/world';
import type { Job, WorldState } from '../sim/world/types';
import { facilityLook, facilityVisualState } from './look';
import type { FacilityLook } from './types';
import { FACILITY_VISUAL_STATES } from './types';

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
const CONSUMERS = kindsWithRole('consumer');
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
  billId: 1,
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
    expect(BUILDING_KIND_IDS).toHaveLength(12);
  });

  it('rotation and enabled are copied from the instance for all 12 kinds', () => {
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

  it('powered / shed: every other role (producers, batteries, unpowered furniture) is powered and never shed, whatever its slots', () => {
    for (const kind of NON_CONSUMERS) {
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
