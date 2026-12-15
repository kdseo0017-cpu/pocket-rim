import { describe, expect, it } from 'vitest';
import { BUILD_CONFIG } from '../../data/buildConfig';
import { RESEARCH_CONFIG } from '../../data/researchConfig';
import { WORK_CONFIG } from '../../data/workConfig';
import { WORLD_CONFIG } from '../../data/worldConfig';
import { BUILDING_KIND_IDS, STRUCTURE_KINDS } from '../map/types';
import type { BuildingKindId } from '../map/types';
import * as researchModule from './index';
import {
  RESEARCH_GROUP_IDS,
  RESEARCH_NODE_IDS,
  RESEARCH_NODE_STATUSES,
  RESEARCH_SELECT_REJECT_REASONS,
  RESEARCH_UPCOMING_UNLOCK_KEYS,
} from './types';
import type { ResearchApi, ResearchNodeId, ResearchRateInput, ResearchState } from './types';

/** W2-4 1B: the implementation does not exist yet; ./index re-exports it in phase 2. */
const api = researchModule as unknown as ResearchApi;
const cfg = RESEARCH_CONFIG;
const tph = WORLD_CONFIG.ticksPerGameHour;

const RESEARCH_API_FUNCTIONS: readonly (keyof ResearchApi)[] = [
  'createResearchState',
  'isResearchNodeId',
  'getResearchNodeStatus',
  'getResearchProgress',
  'getResearchSelectRejection',
  'setActiveResearchNode',
  'completeResearchNode',
  'isBuildingUnlocked',
  'getResearchRatePerHour',
  'addResearchProgress',
];

const EMPTY: ResearchState = { completed: [], progressById: {}, activeId: null };
const state = (patch: Partial<ResearchState>): ResearchState => ({ ...EMPTY, ...patch });

/** Deep-freezes a research state so any in-place write throws (ARCH-03 immutability). */
function frozen(s: ResearchState): ResearchState {
  Object.freeze(s.completed);
  Object.freeze(s.progressById);
  return Object.freeze(s);
}

const NO_PENALTY: ResearchRateInput = { workSpeed: 1, dirty: false, dark: false, temperatureOutOfRange: false };

describe('RES config spec (fixed values live only here)', () => {
  it('[F] RES-01 the 12 nodes: order, group and cost (director W2-4)', () => {
    expect(RESEARCH_NODE_IDS).toEqual([
      'electricCooking',
      'woodFiredPower',
      'basicCrafting',
      'climateControl',
      'componentCrafting',
      'solarPower',
      'windPower',
      'baseDefense',
      'warningRadar',
      't2LightArms',
      't2BasicArmor',
      'medicineRefining',
    ]);
    expect(Object.keys(cfg.nodes).sort()).toEqual([...RESEARCH_NODE_IDS].sort());
    expect(RESEARCH_NODE_IDS.map((id) => cfg.nodes[id].cost)).toEqual([
      60, 70, 70, 80, 100, 150, 150, 140, 180, 180, 160, 180,
    ]);
    expect(RESEARCH_GROUP_IDS).toEqual(['intro', 'power', 'week3Prep']);
    expect(RESEARCH_NODE_IDS.map((id) => cfg.nodes[id].group)).toEqual([
      'intro',
      'intro',
      'intro',
      'intro',
      'intro',
      'power',
      'power',
      'week3Prep',
      'week3Prep',
      'week3Prep',
      'week3Prep',
      'week3Prep',
    ]);
    // RES-01 totals: 1,520 RP; the 11 nodes researchable in week 2 (wind locked) = 1,370 RP.
    const total = RESEARCH_NODE_IDS.reduce((sum, id) => sum + cfg.nodes[id].cost, 0);
    const open = RESEARCH_NODE_IDS.filter((id) => !cfg.nodes[id].milestoneLocked).reduce((sum, id) => sum + cfg.nodes[id].cost, 0);
    expect(total).toBe(1520);
    expect(open).toBe(1370);
  });

  it('[F] RES-02 prerequisites (GDD §3-6-2; t2BasicArmor = 해석 W2-4 1A) and RES-03 the wind milestone lock', () => {
    const prereqs = Object.fromEntries(RESEARCH_NODE_IDS.map((id) => [id, cfg.nodes[id].prerequisites]));
    expect(prereqs).toEqual({
      electricCooking: [],
      woodFiredPower: [],
      basicCrafting: [],
      climateControl: [],
      componentCrafting: ['basicCrafting'],
      solarPower: ['woodFiredPower'],
      windPower: ['woodFiredPower'],
      baseDefense: ['basicCrafting'],
      warningRadar: ['componentCrafting'],
      t2LightArms: ['componentCrafting'],
      t2BasicArmor: ['componentCrafting'],
      medicineRefining: ['componentCrafting'],
    });
    expect(RESEARCH_NODE_IDS.filter((id) => cfg.nodes[id].milestoneLocked)).toEqual(['windPower']);
  });

  it('[F] RES-05 display-only upcoming unlock keys and their week tag', () => {
    const upcoming = Object.fromEntries(
      RESEARCH_NODE_IDS.map((id) => [id, { keys: cfg.nodes[id].upcomingUnlockKeys, week: cfg.nodes[id].upcomingUnlockWeek }]),
    );
    expect(upcoming).toEqual({
      electricCooking: { keys: [], week: null },
      woodFiredPower: { keys: [], week: null },
      basicCrafting: {
        keys: ['basicWorkbench', 'combatLocker', 'workClothesT1', 'sidearmPistolT1', 'standardAmmo', 'tools', 'equipmentRepair'],
        week: 3,
      },
      climateControl: { keys: [], week: null },
      componentCrafting: { keys: ['partsMachining'], week: 3 },
      solarPower: { keys: [], week: null },
      windPower: { keys: ['windTurbine', 'sharedBatteryUnlock'], week: 4 },
      baseDefense: { keys: ['barbedWire', 'reinforcedBarricade'], week: 3 },
      warningRadar: { keys: ['warningRadar'], week: 3 },
      t2LightArms: { keys: ['standardCarbine', 'huntingRifle', 'thermalPack'], week: 3 },
      t2BasicArmor: { keys: ['lightBodyArmor', 'helmet'], week: 3 },
      medicineRefining: { keys: ['medicineRefinery', 'medicine', 'hemostaticPack', 'sterileTile'], week: 3 },
    });
  });

  it('[F] RES-20 speed, research bench / light kinds; [T] light radius 5 and session 2 h; RES-31 work assignment', () => {
    expect(cfg.speed).toEqual({ baseRpPerHour: 12.5, dirtyMultiplier: 0.85, darkMultiplier: 0.85, temperatureMultiplier: 0.9 });
    expect(cfg.benchKinds).toEqual(['researchBench']);
    expect(cfg.light.sourceKinds).toEqual(['lamp']);
    // [T 5 (3~8)] director W2-4 1B (RES-22: same space + Euclidean radius).
    expect(cfg.light.radius).toBe(5);
    // [T 2 (1~4)] Claude proposal (WLD-114).
    expect(cfg.job.sessionHours).toBe(2);
    expect(WORK_CONFIG.research).toEqual({ workType: 'research', skill: 'research' });
  });
});

describe('RES data invariants', () => {
  it('RES-01 the [T] ranges hold (light radius 3~8, session 1~4 h) and every cost is a positive integer', () => {
    expect(cfg.light.radius).toBeGreaterThanOrEqual(3);
    expect(cfg.light.radius).toBeLessThanOrEqual(8);
    expect(cfg.job.sessionHours).toBeGreaterThanOrEqual(1);
    expect(cfg.job.sessionHours).toBeLessThanOrEqual(4);
    for (const id of RESEARCH_NODE_IDS) {
      expect(Number.isInteger(cfg.nodes[id].cost), id).toBe(true);
      expect(cfg.nodes[id].cost, id).toBeGreaterThan(0);
    }
  });

  it('RES-02 the prerequisite graph is a DAG of known nodes (no self edge, no cycle)', () => {
    const visiting = new Set<ResearchNodeId>();
    const done = new Set<ResearchNodeId>();
    const cycles: string[] = [];
    const visit = (id: ResearchNodeId, path: readonly ResearchNodeId[]): void => {
      if (done.has(id)) return;
      if (visiting.has(id)) {
        cycles.push([...path, id].join(' -> '));
        return;
      }
      visiting.add(id);
      for (const pre of cfg.nodes[id].prerequisites) visit(pre, [...path, id]);
      visiting.delete(id);
      done.add(id);
    };
    for (const id of RESEARCH_NODE_IDS) {
      for (const pre of cfg.nodes[id].prerequisites) {
        expect(RESEARCH_NODE_IDS, `${id} <- ${pre}`).toContain(pre);
        expect(pre, id).not.toBe(id);
      }
      expect(new Set(cfg.nodes[id].prerequisites).size, id).toBe(cfg.nodes[id].prerequisites.length);
      visit(id, []);
    }
    expect(cycles).toEqual([]);
  });

  it('RES-04 buildConfig.requiredResearch is the single unlock source: every non-null id is a node; tier 0 = 5 kinds', () => {
    const unknown = BUILDING_KIND_IDS.filter((kind) => {
      const req = BUILD_CONFIG.buildings[kind].requiredResearch;
      return req !== null && !(RESEARCH_NODE_IDS as readonly string[]).includes(req);
    });
    expect(unknown).toEqual([]);
    expect(BUILDING_KIND_IDS.filter((k) => BUILD_CONFIG.buildings[k].requiredResearch === null)).toEqual([
      'powerPanel',
      'researchBench',
      'lamp',
      'bed',
      'table',
    ]);
    // Derived unlock lists (BUILDING_KIND_IDS order), director W2-4 0-tier / OQ-125 battery = solar.
    const unlocks = (node: ResearchNodeId): BuildingKindId[] =>
      BUILDING_KIND_IDS.filter((k) => BUILD_CONFIG.buildings[k].requiredResearch === node);
    expect(unlocks('woodFiredPower')).toEqual(['woodGenerator']);
    expect(unlocks('solarPower')).toEqual(['solarPanel', 'battery']);
    expect(unlocks('climateControl')).toEqual(['cooler', 'heater', 'vent']);
    expect(unlocks('electricCooking')).toEqual(['electricStove']);
    expect(unlocks('warningRadar')).toEqual(['alarmRadar']);
    // Structures: the week-2 five stay tier 0 with no requiredResearch field (GDD §3-6-2); PR-W3-2A MAP-56 adds the
    // defence structures — sandbag tier 0 (null), barricade / firing platform unlocked by baseDefense.
    const structureReq = Object.fromEntries(
      STRUCTURE_KINDS.map((k) => [k, 'requiredResearch' in BUILD_CONFIG.structures[k] ? BUILD_CONFIG.structures[k].requiredResearch : 'absent']),
    );
    expect(structureReq).toEqual({
      floor: 'absent',
      wall: 'absent',
      door: 'absent',
      roof: 'absent',
      wire: 'absent',
      sandbag: null,
      barricade: 'baseDefense',
      // PR-S S2 MAP-75: wood / stone ramparts and gates are buildable from the start (no research), the steel tier needs
      // baseDefense (2026-12-14 correction, revamp spec Q10 "baseDefense: T2 강철 방벽"); the firing platform is gone.
      rampartWood: null,
      rampartStone: null,
      rampartSteel: 'baseDefense',
      gateWood: null,
      gateStone: null,
      gateSteel: 'baseDefense',
    });
    // The research config never duplicates the building list (ARCH-18).
    for (const id of RESEARCH_NODE_IDS) expect(Object.keys(cfg.nodes[id]).sort()).toEqual(
      ['cost', 'group', 'milestoneLocked', 'prerequisites', 'upcomingUnlockKeys', 'upcomingUnlockWeek'],
    );
  });

  it('RES-22 the lamp stays a 1x1 floor lamp (buildConfig unchanged) and bench / light kinds are real buildings', () => {
    expect(BUILD_CONFIG.buildings.lamp.size).toEqual({ w: 1, h: 1 });
    expect(BUILD_CONFIG.buildings.lamp.wallEmbedded).toBe(false);
    for (const kind of [...cfg.benchKinds, ...cfg.light.sourceKinds]) expect(BUILDING_KIND_IDS).toContain(kind);
  });

  it('RES-05 every upcoming key is declared once and the week tag is null iff there is no key', () => {
    const used = RESEARCH_NODE_IDS.flatMap((id) => cfg.nodes[id].upcomingUnlockKeys);
    expect(new Set(used).size).toBe(used.length);
    expect([...used].sort()).toEqual([...RESEARCH_UPCOMING_UNLOCK_KEYS].sort());
    for (const id of RESEARCH_NODE_IDS) {
      const node = cfg.nodes[id];
      expect(node.upcomingUnlockWeek === null, id).toBe(node.upcomingUnlockKeys.length === 0);
    }
  });
});

describe('RES module surface', () => {
  it('implements the ResearchApi contract', () => {
    for (const name of RESEARCH_API_FUNCTIONS) {
      expect(typeof (researchModule as Record<string, unknown>)[name], name).toBe('function');
    }
    expect(RESEARCH_NODE_STATUSES).toEqual(['completed', 'active', 'available', 'prerequisitesMissing', 'lockedByMilestone']);
    expect(RESEARCH_SELECT_REJECT_REASONS).toEqual([
      'unknownResearch',
      'alreadyResearched',
      'lockedByMilestone',
      'prerequisitesMissing',
    ]);
  });
});

describe('RES-10/11 state and node status', () => {
  it('RES-10 createResearchState starts with nothing completed, no progress, no active node', () => {
    expect(api.createResearchState()).toEqual(EMPTY);
    expect(api.createResearchState()).not.toBe(api.createResearchState());
  });

  it('isResearchNodeId accepts exactly the 12 ids', () => {
    for (const id of RESEARCH_NODE_IDS) expect(api.isResearchNodeId(id), id).toBe(true);
    for (const bad of ['nope', '', 'ElectricCooking', null, undefined, 3, {}]) expect(api.isResearchNodeId(bad)).toBe(false);
  });

  it('RES-11 a fresh state: roots available, the rest prerequisitesMissing, wind lockedByMilestone', () => {
    const roots = RESEARCH_NODE_IDS.filter((id) => cfg.nodes[id].prerequisites.length === 0 && !cfg.nodes[id].milestoneLocked);
    expect(roots).toEqual(['electricCooking', 'woodFiredPower', 'basicCrafting', 'climateControl']);
    for (const id of RESEARCH_NODE_IDS) {
      const expected = cfg.nodes[id].milestoneLocked ? 'lockedByMilestone' : roots.includes(id) ? 'available' : 'prerequisitesMissing';
      expect(api.getResearchNodeStatus(EMPTY, id, cfg), id).toBe(expected);
    }
  });

  it('RES-11 first match: completed > active > lockedByMilestone > prerequisitesMissing > available', () => {
    const s = state({ completed: ['basicCrafting'], activeId: 'componentCrafting' });
    expect(api.getResearchNodeStatus(s, 'basicCrafting', cfg)).toBe('completed');
    expect(api.getResearchNodeStatus(s, 'componentCrafting', cfg)).toBe('active');
    expect(api.getResearchNodeStatus(s, 'baseDefense', cfg)).toBe('available');
    expect(api.getResearchNodeStatus(s, 'warningRadar', cfg)).toBe('prerequisitesMissing');
    // A locked node whose prerequisite is also missing reads lockedByMilestone (checked first).
    expect(api.getResearchNodeStatus(EMPTY, 'windPower', cfg)).toBe('lockedByMilestone');
    expect(api.getResearchNodeStatus(state({ completed: ['woodFiredPower'] }), 'windPower', cfg)).toBe('lockedByMilestone');
    // An (only save-crafted) active locked node reads active: active is checked before the lock.
    expect(api.getResearchNodeStatus(state({ activeId: 'windPower' }), 'windPower', cfg)).toBe('active');
    // Completed wins over active.
    expect(api.getResearchNodeStatus(state({ completed: ['climateControl'], activeId: 'climateControl' }), 'climateControl', cfg)).toBe(
      'completed',
    );
  });

  it('RES-11 displayed RP: progress entry (or 0), a completed node shows its cost', () => {
    const s = state({ completed: ['electricCooking'], progressById: { woodFiredPower: 12.5 } });
    expect(api.getResearchProgress(s, 'electricCooking', cfg)).toBe(cfg.nodes.electricCooking.cost);
    expect(api.getResearchProgress(s, 'woodFiredPower', cfg)).toBe(12.5);
    expect(api.getResearchProgress(s, 'climateControl', cfg)).toBe(0);
  });
});

describe('RES-12/13 selection validation and state updates', () => {
  it('RES-12 rejection order: unknownResearch -> alreadyResearched -> lockedByMilestone -> prerequisitesMissing', () => {
    expect(api.getResearchSelectRejection(EMPTY, 'nope', cfg)).toBe('unknownResearch');
    expect(api.getResearchSelectRejection(EMPTY, null, cfg)).toBe('unknownResearch');
    expect(api.getResearchSelectRejection(EMPTY, 7, cfg)).toBe('unknownResearch');
    expect(api.getResearchSelectRejection(state({ completed: ['electricCooking'] }), 'electricCooking', cfg)).toBe(
      'alreadyResearched',
    );
    // alreadyResearched is checked before the milestone lock (a save-crafted completed wind node).
    expect(api.getResearchSelectRejection(state({ completed: ['windPower'] }), 'windPower', cfg)).toBe('alreadyResearched');
    // lockedByMilestone before prerequisitesMissing (wind's prerequisite is missing too).
    expect(api.getResearchSelectRejection(EMPTY, 'windPower', cfg)).toBe('lockedByMilestone');
    expect(api.getResearchSelectRejection(state({ completed: ['woodFiredPower'] }), 'windPower', cfg)).toBe('lockedByMilestone');
    expect(api.getResearchSelectRejection(EMPTY, 'componentCrafting', cfg)).toBe('prerequisitesMissing');
    expect(api.getResearchSelectRejection(EMPTY, 'electricCooking', cfg)).toBeNull();
    expect(api.getResearchSelectRejection(state({ completed: ['basicCrafting'] }), 'componentCrafting', cfg)).toBeNull();
    // The active node itself is allowed (re-selecting it is a no-op upstream).
    expect(api.getResearchSelectRejection(state({ activeId: 'electricCooking' }), 'electricCooking', cfg)).toBeNull();
  });

  it('RES-12 setActiveResearchNode: select, switch (RP kept per node), clear; the same value returns the same object', () => {
    const start = frozen(state({ progressById: { electricCooking: 30 } }));
    const a = api.setActiveResearchNode(start, 'electricCooking');
    expect(a).toEqual({ completed: [], progressById: { electricCooking: 30 }, activeId: 'electricCooking' });
    expect(api.setActiveResearchNode(a, 'electricCooking')).toBe(a);
    const b = api.setActiveResearchNode(frozen(a), 'woodFiredPower');
    expect(b.activeId).toBe('woodFiredPower');
    expect(b.progressById).toEqual({ electricCooking: 30 });
    const cleared = api.setActiveResearchNode(frozen(b), null);
    expect(cleared).toEqual({ completed: [], progressById: { electricCooking: 30 }, activeId: null });
    expect(api.setActiveResearchNode(cleared, null)).toBe(cleared);
    expect(start.activeId).toBeNull();
  });

  it('RES-13/24 completeResearchNode: appended in completion order, its entry deleted, active cleared only if it was active', () => {
    const s = frozen(state({ completed: ['woodFiredPower'], progressById: { electricCooking: 40, climateControl: 5 }, activeId: 'electricCooking' }));
    const done = api.completeResearchNode(s, 'electricCooking');
    expect(done).toEqual({ completed: ['woodFiredPower', 'electricCooking'], progressById: { climateControl: 5 }, activeId: null });
    // Completing a non-active node keeps the active one.
    const other = api.completeResearchNode(s, 'basicCrafting');
    expect(other).toEqual({
      completed: ['woodFiredPower', 'basicCrafting'],
      progressById: { electricCooking: 40, climateControl: 5 },
      activeId: 'electricCooking',
    });
    expect(api.completeResearchNode(done, 'electricCooking')).toBe(done);
    expect(s.completed).toEqual(['woodFiredPower']);
  });
});

describe('RES-14 isBuildingUnlocked', () => {
  it('tier 0 (null) is always unlocked; a node id only once completed; an unknown id never', () => {
    expect(api.isBuildingUnlocked(EMPTY, null)).toBe(true);
    expect(api.isBuildingUnlocked(EMPTY, 'electricCooking')).toBe(false);
    expect(api.isBuildingUnlocked(state({ activeId: 'electricCooking', progressById: { electricCooking: 59 } }), 'electricCooking')).toBe(
      false,
    );
    expect(api.isBuildingUnlocked(state({ completed: ['electricCooking'] }), 'electricCooking')).toBe(true);
    expect(api.isBuildingUnlocked(state({ completed: ['electricCooking'] }), 'notANode')).toBe(false);
  });

  it('agrees with buildConfig for every building kind on a fresh and a full state', () => {
    const full = state({ completed: RESEARCH_NODE_IDS.filter((id) => !cfg.nodes[id].milestoneLocked) });
    for (const kind of BUILDING_KIND_IDS) {
      const req = BUILD_CONFIG.buildings[kind].requiredResearch;
      expect(api.isBuildingUnlocked(EMPTY, req), kind).toBe(req === null);
      expect(api.isBuildingUnlocked(full, req), kind).toBe(true);
    }
  });
});

describe('RES-20 rate formula', () => {
  const base = cfg.speed.baseRpPerHour;

  it('base × work speed, each multiplier alone and all three together (multiplicative)', () => {
    expect(api.getResearchRatePerHour(NO_PENALTY, cfg)).toBeCloseTo(base, 10);
    expect(api.getResearchRatePerHour({ ...NO_PENALTY, workSpeed: 1.8 }, cfg)).toBeCloseTo(base * 1.8, 10);
    expect(api.getResearchRatePerHour({ ...NO_PENALTY, dirty: true }, cfg)).toBeCloseTo(base * cfg.speed.dirtyMultiplier, 10);
    expect(api.getResearchRatePerHour({ ...NO_PENALTY, dark: true }, cfg)).toBeCloseTo(base * cfg.speed.darkMultiplier, 10);
    expect(api.getResearchRatePerHour({ ...NO_PENALTY, temperatureOutOfRange: true }, cfg)).toBeCloseTo(
      base * cfg.speed.temperatureMultiplier,
      10,
    );
    const worst = cfg.speed.dirtyMultiplier * cfg.speed.darkMultiplier * cfg.speed.temperatureMultiplier;
    expect(api.getResearchRatePerHour({ workSpeed: 0.6, dirty: true, dark: true, temperatureOutOfRange: true }, cfg)).toBeCloseTo(
      base * 0.6 * worst,
      10,
    );
  });

  it('level-5 speed with no penalty: RP/tick = base / tph, a node takes cost / base game hours', () => {
    const perTick = api.getResearchRatePerHour(NO_PENALTY, cfg) / tph;
    expect(perTick).toBeCloseTo(base / tph, 12);
    const hours = cfg.nodes.componentCrafting.cost / api.getResearchRatePerHour(NO_PENALTY, cfg);
    expect(hours).toBeCloseTo(cfg.nodes.componentCrafting.cost / base, 10);
  });
});

describe('RES-24 progress and completion', () => {
  const cost = cfg.nodes.electricCooking.cost;

  it('no active node or rp 0: the same state, nothing completed', () => {
    const idle = frozen(state({ progressById: { electricCooking: 10 } }));
    expect(api.addResearchProgress(idle, 5, cfg)).toEqual({ state: idle, completedNodeId: null });
    expect(api.addResearchProgress(idle, 5, cfg).state).toBe(idle);
    const active = frozen(state({ activeId: 'electricCooking' }));
    expect(api.addResearchProgress(active, 0, cfg).state).toBe(active);
  });

  it('accumulates on the active node only (sparse entry created on first progress)', () => {
    const s = frozen(state({ activeId: 'electricCooking', progressById: { woodFiredPower: 7 } }));
    const r = api.addResearchProgress(s, cost / 4, cfg);
    expect(r.completedNodeId).toBeNull();
    expect(r.state).toEqual({ completed: [], progressById: { woodFiredPower: 7, electricCooking: cost / 4 }, activeId: 'electricCooking' });
    const r2 = api.addResearchProgress(frozen(r.state), cost / 4, cfg);
    expect(r2.state.progressById.electricCooking).toBeCloseTo(cost / 2, 10);
  });

  it('reaching the cost completes: appended, entry deleted (overflow dropped), active cleared, node reported', () => {
    const s = frozen(state({ completed: ['basicCrafting'], activeId: 'electricCooking', progressById: { electricCooking: cost - 1 } }));
    const exact = api.addResearchProgress(s, 1, cfg);
    expect(exact).toEqual({
      state: { completed: ['basicCrafting', 'electricCooking'], progressById: {}, activeId: null },
      completedNodeId: 'electricCooking',
    });
    const over = api.addResearchProgress(s, 25, cfg);
    expect(over.state).toEqual(exact.state);
    expect(over.completedNodeId).toBe('electricCooking');
  });

  it('RES-12 A 50 RP -> switch to B -> back to A keeps the 50 RP', () => {
    let s = api.setActiveResearchNode(EMPTY, 'climateControl');
    s = api.addResearchProgress(s, 50, cfg).state;
    s = api.setActiveResearchNode(s, 'woodFiredPower');
    s = api.addResearchProgress(s, 10, cfg).state;
    s = api.setActiveResearchNode(s, 'climateControl');
    expect(api.getResearchProgress(s, 'climateControl', cfg)).toBe(50);
    expect(api.getResearchProgress(s, 'woodFiredPower', cfg)).toBe(10);
    s = api.addResearchProgress(s, cfg.nodes.climateControl.cost - 50, cfg).state;
    expect(s.completed).toEqual(['climateControl']);
    expect(s.progressById).toEqual({ woodFiredPower: 10 });
  });

  it('a negative or non-finite rp is a RangeError', () => {
    const s = state({ activeId: 'electricCooking' });
    expect(() => api.addResearchProgress(s, -1, cfg)).toThrow(RangeError);
    expect(() => api.addResearchProgress(s, Number.NaN, cfg)).toThrow(RangeError);
    expect(() => api.addResearchProgress(s, Number.POSITIVE_INFINITY, cfg)).toThrow(RangeError);
  });

  it('per-tick accumulation at level-5 speed completes a node within one tick of cost / base hours', () => {
    const perTick = api.getResearchRatePerHour(NO_PENALTY, cfg) / tph;
    const expectedTicks = (cost / cfg.speed.baseRpPerHour) * tph;
    let s = api.setActiveResearchNode(EMPTY, 'electricCooking');
    let ticks = 0;
    let completed: ResearchNodeId | null = null;
    while (completed === null && ticks < expectedTicks + 10) {
      const r = api.addResearchProgress(s, perTick, cfg);
      s = r.state;
      completed = r.completedNodeId;
      ticks++;
    }
    expect(completed).toBe('electricCooking');
    expect(Math.abs(ticks - expectedTicks)).toBeLessThanOrEqual(1);
  });
});
