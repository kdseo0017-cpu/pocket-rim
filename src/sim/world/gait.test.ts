/**
 * PR-GAIT (OQ-335, director 2026-12-12) situational gait modes — 쉬는 걸음 `stroll` · 보통 걸음 `walk` · 뛰기 `run`.
 * SSOT: docs/spec/world.md WLD-30 (gait multiplier) · WLD-142 (getGaitMode), STY-21 / UX-14 (raid warning judgement —
 * isRaidWarningIssued, the single sim-side helper the HUD also uses, ARCH-01), docs/spec/OPEN_QUESTIONS.md OQ-335.
 *
 * The confirmed gait table values are pinned ONLY in the config spec block below; every other expectation derives from
 * `cfg.movement` (so a 1.25 / 1.3 run choice never breaks these tests). Oracles = config + other domains (health,
 * tile speeds), never the implementation under test.
 *
 * Director principles (속터짐 방지): ① shown gait = actual speed ② waited-for / life moves run ③ slow gait only for
 * rest trips, peacetime work never slowed ④ no leisurely gait during a raid ⑤ hunger / fatigue critical → normal gait
 * ⑥ re-derived every tick, situation changes show at once, no flicker ⑦ injuries slow the same gait.
 */
import { describe, expect, it } from 'vitest';
import { MOVEMENT_CONFIG } from '../../data/movementConfig';
import { createHealthState } from '../health';
import type { HealthState } from '../health/types';
import { GAIT_MODES, getTileSpeed } from '../map';
import type { GaitMode, MovementConfig } from '../map/types';
import type { PlannedRaid } from '../storyteller/types';
import * as worldModule from './index';
import { getGaitMode, getGaitTilesPerTick, getTravelCharacter, isRaidWarningIssued, stepWorld } from './index';
import { TRAVEL_CHARACTERS } from './types';
import type {
  ColonistId,
  GaitWorldApi,
  Job,
  JobKind,
  SimCommand,
  SimConfig,
  SimEvent,
  TravelCharacter,
  WorldEnemy,
  WorldState,
} from './types';
import { at, centerOf, cfg, idxOf, must, W0, withNeeds, withActivity, withoutRaids, withoutWork } from './testHelpers';

// ---------------------------------------------------------------------------
// Fixtures (state writers only — no implementation logic)
// ---------------------------------------------------------------------------

const C1: ColonistId = must(W0.colonistIds[0]);
const PEACE: WorldState = withoutRaids(W0);

/** Rain never slows anyone in the integration tests below (the WLD-30 rain rule is tested in world.test.ts). */
const C: SimConfig = cfg;
const NEUTRAL_MOVEMENT: MovementConfig = { ...cfg.movement, gaitMultiplier: { stroll: 1, walk: 1, run: 1 } };
const NEUTRAL: SimConfig = { ...C, movement: NEUTRAL_MOVEMENT };

/** Expected tiles per tick of `mode` on a tile of speed 1 for a healthy, well-fed colonist (config oracle). */
const speedOf = (mode: GaitMode, config: SimConfig = C): number =>
  config.movement.baseTilesPerTick * config.movement.gaitMultiplier[mode];

function withJob(w: WorldState, job: Job | null, id: ColonistId = C1): WorldState {
  return { ...w, jobById: { ...w.jobById, [id]: job } };
}

function withHealth(w: WorldState, health: HealthState, id: ColonistId = C1): WorldState {
  return { ...w, healthById: { ...w.healthById, [id]: health } };
}

function withPlannedRaid(w: WorldState, patch: Partial<PlannedRaid>): WorldState {
  const raid: PlannedRaid = {
    raidId: w.storyteller.raidsLaunched + 1,
    arrivalTick: w.tick + 5000,
    detectorWarningTick: w.tick + 4000,
    radarWarningTick: w.tick + 3000,
    enemyKinds: ['raiderShooter'],
    budget: null,
    directions: ['north'],
    relayWave: null,
    ...patch,
  };
  return { ...w, storyteller: { ...w.storyteller, nextRaidTick: null, plannedRaid: raid } };
}

function withLoggedWarning(w: WorldState, raidId: number): WorldState {
  const event: SimEvent = {
    id: w.nextEventSeq,
    tick: w.tick,
    kind: 'raidWarning',
    causeKey: 'combat',
    payload: { raidId, source: 'radar', arrivalTick: w.tick + 1000, enemyCount: 1 },
  };
  return { ...w, eventLog: [...w.eventLog, event], nextEventSeq: w.nextEventSeq + 1 };
}

function enemyAt(id: string, raidId: number, tile: number, health: HealthState): WorldEnemy {
  return {
    id,
    kind: 'raiderShooter',
    raidId,
    tile,
    health,
    aiState: 'approach',
    pressure: { noTargetTicks: 0 },
    advancePath: [],
    moveProgress: 0,
    nextShotTick: 0,
    disruptedUntilTick: 0,
  };
}

/** An active raid (already launched, no planned raid) with the given enemies. */
function withActiveRaid(w: WorldState, raidId: number, enemies: readonly WorldEnemy[]): WorldState {
  return {
    ...w,
    storyteller: { ...w.storyteller, raidsLaunched: raidId, nextRaidTick: null, plannedRaid: null },
    combat: {
      ...w.combat,
      raid: {
        raidId,
        startedAtTick: w.tick,
        morale: { raidId, initialPower: 100, commanderKillIds: [], retreatTriggered: false },
        mopUpTriggered: false,
      },
      enemies,
      nextEnemySeq: enemies.length + 1,
    },
  };
}

/** Overhaul R1 HLT-49: an enemy at hp 0 is dead. */
const deadHealth = (): HealthState => ({ ...createHealthState(cfg.health), hp: 0 });
/** Overhaul R1: a colonist at 25% hp with a broken leg (HLT-51 move penalty), not bleeding. */
const legHurt = (): HealthState => ({ ...createHealthState(cfg.health), hp: cfg.health.maxHp / 4, severeInjury: 'leg' });

/** Overhaul R0 WLD-169: the first passable east-edge tile on the hatch row (an open map spawn tile). */
const entranceTile = (w: WorldState): number => {
  const y = Math.floor(w.map.hatchIndex / w.map.width);
  return y * w.map.width + (w.map.width - 1);
};

// One job sample per kind and stage. `Record<JobKind, …>` makes a new job kind fail the type check here as well.
const T = idxOf(at(3, 0));
const SAMPLES: Readonly<Record<JobKind, readonly (readonly [Job, TravelCharacter])[]>> = {
  feed: [[{ kind: 'feed', reservedKey: 'patient:c2', patientId: 'c2', source: { kind: 'storage' }, itemKind: 'fineMeal', stage: 'fetch', progress: 0 }, 'urgent']],
  move: [[{ kind: 'move', reservedKey: null, goal: T }, 'urgent']],
  rescue: [
    [{ kind: 'rescue', reservedKey: 'patient:c2', patientId: 'c2', bedId: 1, stage: 'toPatient' }, 'urgent'],
    [{ kind: 'rescue', reservedKey: 'patient:c2', patientId: 'c2', bedId: 1, stage: 'toBed' }, 'urgent'],
  ],
  tend: [
    [{ kind: 'tend', reservedKey: 'patient:c2', patientId: 'c2', stage: 'travel', workDone: 0 }, 'urgent'],
    [{ kind: 'tend', reservedKey: 'patient:c2', patientId: 'c2', stage: 'work', workDone: 0 }, 'work'],
  ],
  eat: [
    [eatJob('travel'), 'leisure'],
    [eatJob('eat'), 'work'],
  ],
  sleep: [
    [{ kind: 'sleep', reservedKey: 'bed:1', bedId: 1, target: T, stage: 'travel' }, 'leisure'],
    [{ kind: 'sleep', reservedKey: 'bed:1', bedId: 1, target: T, stage: 'sleep' }, 'work'],
  ],
  harvest: [
    [{ kind: 'harvest', reservedKey: `harvest:${T}`, target: T, stage: 'travel' }, 'work'],
    [{ kind: 'harvest', reservedKey: `harvest:${T}`, target: T, stage: 'work' }, 'work'],
  ],
  build: [[{ kind: 'build', reservedKey: 'build:b', blueprintKey: 'b', target: T, stage: 'travel' }, 'work']],
  deliver: [
    [deliverJob('toStorage'), 'work'],
    [deliverJob('toSite'), 'work'],
  ],
  haul: [
    [haulJob('toItem'), 'work'],
    [haulJob('toStorage'), 'work'],
  ],
  // R3 WLD-191 / FOOD-51: work trips.
  unload: [
    [{ kind: 'unload', reservedKey: `slot:${T}`, itemKind: 'rice', amount: 1, tile: T, stage: 'toStorage' }, 'work'],
    [{ kind: 'unload', reservedKey: `slot:${T}`, itemKind: 'rice', amount: 1, tile: T, stage: 'toSlot' }, 'work'],
  ],
  sow: [
    [{ kind: 'sow', reservedKey: `crop:${T}`, target: T, crop: 'rice', stage: 'travel', workDone: 0 }, 'work'],
    [{ kind: 'sow', reservedKey: `crop:${T}`, target: T, crop: 'rice', stage: 'work', workDone: 0 }, 'work'],
  ],
  harvestCrop: [
    [{ kind: 'harvestCrop', reservedKey: `crop:${T}`, target: T, stage: 'travel', workDone: 0 }, 'work'],
  ],
  refuel: [
    [
      { kind: 'refuel', reservedKey: 'refuel:1', buildingId: 1, amount: 1, source: { kind: 'storage' }, stage: 'toStorage' },
      'work',
    ],
    [{ kind: 'refuel', reservedKey: 'refuel:1', buildingId: 1, amount: 1, source: { kind: 'storage' }, stage: 'toSite' }, 'work'],
  ],
  repair: [[{ kind: 'repair', reservedKey: 'repair:1', buildingId: 1, stage: 'travel', workDone: 0 }, 'work']],
  // PR-R WLD-151 / WLD-142: structure repair walks like any work trip.
  repairStructure: [[{ kind: 'repairStructure', reservedKey: `structureRepair:${T}`, key: String(T), stage: 'travel' }, 'work']],
  cook: [
    [cookJob('fetch'), 'work'],
    [cookJob('toStove'), 'work'],
    [cookJob('work'), 'work'],
  ],
  research: [[{ kind: 'research', reservedKey: 'bench:1', benchId: 1, stage: 'travel', sessionTicks: 0 }, 'work']],
  // 개편 R5 WLD-202 / 203: the lever run and the gear-swap run are urgent (run ×1.3); WLD-205 / 206 return and craft
  // trips walk; non-travel stages (lever work, swap wait / swap) are 'work' like every other job.
  operateLever: [
    [{ kind: 'operateLever', reservedKey: 'lever:1', panelId: 1, stage: 'travel', workDone: 0 }, 'urgent'],
    [{ kind: 'operateLever', reservedKey: 'lever:1', panelId: 1, stage: 'work', workDone: 0 }, 'work'],
  ],
  gearSwap: [
    [{ kind: 'gearSwap', reservedKey: null, lockerId: 1, stage: 'travel', workDone: 0 }, 'urgent'],
    [{ kind: 'gearSwap', reservedKey: null, lockerId: 1, stage: 'wait', workDone: 0 }, 'work'],
    [{ kind: 'gearSwap', reservedKey: null, lockerId: 1, stage: 'swap', workDone: 0 }, 'work'],
  ],
  gearReturn: [
    [{ kind: 'gearReturn', reservedKey: null, lockerId: 1, stage: 'travel', workDone: 0 }, 'work'],
    [{ kind: 'gearReturn', reservedKey: null, lockerId: 1, stage: 'work', workDone: 0 }, 'work'],
  ],
  lockerCraft: [
    [{ kind: 'lockerCraft', reservedKey: 'craftSlot:1:0', lockerId: 1, slot: 0, stage: 'travel' }, 'work'],
    [{ kind: 'lockerCraft', reservedKey: 'craftSlot:1:1', lockerId: 1, slot: 1, stage: 'work' }, 'work'],
  ],
};

function eatJob(stage: 'travel' | 'eat'): Job {
  return {
    kind: 'eat',
    reservedKey: null,
    source: { kind: 'storage' },
    itemKind: 'preservedMeal',
    stage,
    progress: 0,
    unitsEaten: 0,
    resumeSleep: false,
  };
}

function deliverJob(stage: 'toStorage' | 'toSite'): Job {
  return {
    kind: 'deliver',
    reservedKey: 'build:b',
    blueprintKey: 'b',
    target: T,
    resource: 'wood',
    amount: 1,
    source: { kind: 'storage' },
    stage,
  };
}

function haulJob(stage: 'toItem' | 'toStorage'): Job {
  return { kind: 'haul', reservedKey: 'item:i1', itemId: 'i1', destination: { kind: 'storage' }, slotKey: null, stage };
}

function cookJob(stage: 'fetch' | 'toStove' | 'work'): Job {
  return {
    kind: 'cook',
    reservedKey: 'stove:1',
    buildingId: 1,
   
    recipe: 'simpleMeal',
    ingredients: [{ source: { kind: 'storage' }, itemKind: 'rice', amount: 1, freshness: null }],
    fetched: 0,
    stage,
    workDone: 0,
  };
}

const ALL_SAMPLES: readonly (readonly [Job, TravelCharacter])[] = Object.values(SAMPLES).flat();
const LEISURE: readonly Job[] = [eatJob('travel'), SAMPLES.sleep[0]![0]];

/** WLD-142 ② rows 2 / 4 / 5 (no raid, no stroll-forbidding condition). */
const PEACE_GAIT: Readonly<Record<TravelCharacter, GaitMode>> = { urgent: 'run', leisure: 'stroll', work: 'walk' };
/** WLD-142 ② rows 2 / 3 / 5 (a stroll-forbidding condition holds). */
const FORBIDDEN_GAIT: Readonly<Record<TravelCharacter, GaitMode>> = { urgent: 'run', leisure: 'walk', work: 'walk' };

function expectGaits(w: WorldState, table: Readonly<Record<TravelCharacter, GaitMode>>, config: SimConfig = cfg): void {
  for (const [job, character] of ALL_SAMPLES) {
    expect(getGaitMode(withJob(w, job), C1, config), `${job.kind} ${'stage' in job ? job.stage : ''}`).toBe(
      table[character],
    );
  }
  // no job at all = 'work' (WLD-142 ① last row)
  expect(getGaitMode(withJob(w, null), C1, config)).toBe(table.work);
}

// ---------------------------------------------------------------------------
// Integration helpers (stepWorld drives the colonists; the expectations come from config)
// ---------------------------------------------------------------------------

/** A hunger that starts an AI-20 normal meal at the default ration but is not critical (between the two lines). */
const MEAL_HUNGER = (cfg.ai.preempt.warningHungerBelow + cfg.needs.policies[cfg.needs.defaultPolicy].startAtOrBelow) / 2;

/**
 * C1 placed on `at(6, 0)` with `hunger` (an AI-20 normal meal at the default ration when <= startAtOrBelow) and the
 * shelter storage meal of the start world; nobody works; everybody else is fed and rested (they stay put).
 */
function mealWalker(base: WorldState, hunger: number): WorldState {
  let w = withoutWork(base, base.colonistIds);
  w = withNeeds(w, { hunger: 100, rest: 100 });
  w = withNeeds(w, { hunger, rest: 80 }, [C1]);
  return { ...w, positionById: { ...w.positionById, [C1]: centerOf(at(6, 0)) } };
}

interface Tick {
  readonly world: WorldState;
  /** |Δx| of C1 during the tick (every route below runs along the hatch row). */
  readonly dx: number;
  readonly events: readonly SimEvent[];
}

function tickOf(w: WorldState, config: SimConfig, commands: readonly SimCommand[] = []): Tick {
  const before = must(w.positionById[C1]);
  const r = stepWorld(w, commands, config);
  const after = must(r.world.positionById[C1]);
  expect(after.y).toBe(before.y);
  return { world: r.world, dx: Math.abs(after.x - before.x), events: r.events };
}

describe('PR-GAIT module surface', () => {
  it('implements the GaitWorldApi contract; three gait modes, three travel characters', () => {
    const api: GaitWorldApi = worldModule;
    expect(typeof api.getGaitMode).toBe('function');
    expect(typeof api.getTravelCharacter).toBe('function');
    expect(typeof api.isRaidWarningIssued).toBe('function');
    expect(typeof api.getGaitTilesPerTick).toBe('function');
    expect(GAIT_MODES).toEqual(['stroll', 'walk', 'run']);
    expect(TRAVEL_CHARACTERS).toEqual(['urgent', 'leisure', 'work']);
  });

  it('the start route along the hatch row has tile speed 1 (precondition of the displacement tests)', () => {
    for (let dx = 1; dx <= 6; dx++) expect(getTileSpeed(W0.map, idxOf(at(dx, 0)), cfg.movement)).toBe(1);
  });
});

describe('WLD-30 gait multiplier config spec (OQ-335 decision 1 — the only place these values are pinned)', () => {
  it('stroll [T 0.8] · walk [F 1.0] · run [T 1.3] in movementConfig, used by SIM_CONFIG', () => {
    expect(MOVEMENT_CONFIG.gaitMultiplier).toEqual({ stroll: 0.8, walk: 1.0, run: 1.3 });
    expect(Object.keys(MOVEMENT_CONFIG.gaitMultiplier).sort()).toEqual([...GAIT_MODES].sort());
    expect(cfg.movement).toBe(MOVEMENT_CONFIG);
  });

  it('walk keeps the pre-PR speed exactly; stroll < walk < run', () => {
    const g = cfg.movement.gaitMultiplier;
    expect(g.walk).toBe(1);
    expect(g.stroll).toBeLessThan(g.walk);
    expect(g.run).toBeGreaterThan(g.walk);
  });
});

describe('WLD-30 getGaitTilesPerTick (the shared base × gait helper)', () => {
  it('= baseTilesPerTick × gaitMultiplier[mode] for every mode', () => {
    for (const mode of GAIT_MODES) {
      expect(getGaitTilesPerTick(mode, cfg.movement)).toBe(cfg.movement.baseTilesPerTick * cfg.movement.gaitMultiplier[mode]);
    }
    expect(getGaitTilesPerTick('walk', cfg.movement)).toBe(cfg.movement.baseTilesPerTick);
  });

  it('neutral multipliers (all 1.0) give the pre-PR base speed for every mode', () => {
    for (const mode of GAIT_MODES) expect(getGaitTilesPerTick(mode, NEUTRAL_MOVEMENT)).toBe(cfg.movement.baseTilesPerTick);
  });
});

describe('WLD-142 ① travel character', () => {
  it('null → work; move / rescue / tend travel → urgent; eat travel / sleep travel → leisure (overhaul R0: no toTable stage); the rest → work', () => {
    expect(getTravelCharacter(null)).toBe('work');
    for (const [job, character] of ALL_SAMPLES) {
      expect(getTravelCharacter(job), `${job.kind} ${'stage' in job ? job.stage : ''}`).toBe(character);
    }
  });

  it('every job kind has at least one sample (the classification covers the whole Job union)', () => {
    for (const kind of Object.keys(SAMPLES) as JobKind[]) expect(SAMPLES[kind].length).toBeGreaterThan(0);
  });
});

describe('WLD-142 ② situational gait (first matching row wins)', () => {
  it('peace: urgent → run, leisure → stroll, work / no job / non-travel stage → walk (principles ② ③)', () => {
    expectGaits(PEACE, PEACE_GAIT);
  });

  it('row 1 — raid in progress (combat.raid !== null): everyone runs, whatever the job (principle ④, decision 4)', () => {
    const raid = withActiveRaid(PEACE, 1, [enemyAt('e1', 1, entranceTile(PEACE), createHealthState(cfg.health))]);
    expectGaits(raid, { urgent: 'run', leisure: 'run', work: 'run' });
    // also with every stroll-forbidding condition off and on
    expectGaits(withNeeds(raid, { hunger: 100, rest: 100 }, [C1]), { urgent: 'run', leisure: 'run', work: 'run' });
    expectGaits(withActivity(raid, 'convalesce', [C1]), { urgent: 'run', leisure: 'run', work: 'run' });
  });

  it('raid warning by the detector tick (always issued): rest trips walk, work walks, muster / draft / evacuation / medic run', () => {
    const warned = withPlannedRaid(PEACE, { detectorWarningTick: PEACE.tick, arrivalTick: PEACE.tick + 400 });
    expectGaits(warned, FORBIDDEN_GAIT);
    // interpretation 4 (director 2026-12-12): while the warning is on screen, eat / sleep trips are walk too
    for (const job of LEISURE) expect(getGaitMode(withJob(warned, job), C1, cfg)).toBe('walk');
  });

  it('a planned raid before its warning (tick < detector tick, nothing logged) is peace — the HUD shows no warning yet', () => {
    const planned = withPlannedRaid(PEACE, { detectorWarningTick: PEACE.tick + 1, radarWarningTick: PEACE.tick + 1 });
    expectGaits(planned, PEACE_GAIT);
  });

  it('raid warning by a logged radar warning (STY-21) before the detector tick; a warning of another raid does not count', () => {
    const planned = withPlannedRaid(PEACE, { detectorWarningTick: PEACE.tick + 4000 });
    const raidId = must(planned.storyteller.plannedRaid).raidId;
    expectGaits(withLoggedWarning(planned, raidId), FORBIDDEN_GAIT);
    expectGaits(withLoggedWarning(planned, raidId + 7), PEACE_GAIT);
  });

  it('무리 근무 중에는 산책하지 않는다', () => {
    expectGaits(withActivity(PEACE, 'overwork', [C1]), FORBIDDEN_GAIT);
  });

  it('hunger critical = hunger < ai.preempt.warningHungerBelow (boundary stays stroll); both eat and sleep trips walk', () => {
    const line = cfg.ai.preempt.warningHungerBelow;
    expectGaits(withNeeds(PEACE, { hunger: line }, [C1]), PEACE_GAIT);
    expectGaits(withNeeds(PEACE, { hunger: line - 0.001 }, [C1]), FORBIDDEN_GAIT);
    expectGaits(withNeeds(PEACE, { hunger: 0 }, [C1]), FORBIDDEN_GAIT);
  });

  it('fatigue critical = rest === 0 (any rest above 0 stays stroll); both eat and sleep trips walk', () => {
    expectGaits(withNeeds(PEACE, { rest: 0 }, [C1]), FORBIDDEN_GAIT);
    expectGaits(withNeeds(PEACE, { rest: 0.001 }, [C1]), PEACE_GAIT);
    // another colonist's needs do not matter
    expectGaits(withNeeds(PEACE, { hunger: 0, rest: 0 }, W0.colonistIds.filter((id) => id !== C1)), PEACE_GAIT);
  });

  it('principle ⑦: injuries never change the gait (pain, a broken leg, even incapacitation) — only the speed (WLD-30)', () => {
    const hurt = legHurt();
    expect(cfg.health.severeInjury.effect.leg.moveSpeed).toBeGreaterThan(0);
    expectGaits(withHealth(PEACE, hurt), PEACE_GAIT);
    const downed: HealthState = { ...createHealthState(cfg.health), hp: 0 };
    expectGaits(withHealth(PEACE, downed), PEACE_GAIT);
  });

  it('interpretation 9: a shelter-in-place order alone (no warning, no raid) keeps rest trips at stroll', () => {
    const sheltered: WorldState = { ...PEACE, shelter: { ...PEACE.shelter, active: true } };
    expectGaits(sheltered, PEACE_GAIT);
  });

  it('missing tables: an unknown colonist has no job (walk / run in a raid); a colonist without needs keeps stroll', () => {
    expect(getGaitMode(PEACE, 'c99', cfg)).toBe('walk');
    const raid = withActiveRaid(PEACE, 1, []);
    expect(getGaitMode(raid, 'c99', cfg)).toBe('run');
    const needsById = { ...PEACE.needsById };
    delete needsById[C1];
    expectGaits({ ...PEACE, needsById }, PEACE_GAIT);
  });

  it('only the three modes; pure (inputs untouched) and deterministic', () => {
    const w = withLoggedWarning(withPlannedRaid(withJob(PEACE, eatJob('travel')), {}), 99);
    const snapshot = JSON.stringify({
      jobById: w.jobById,
      needsById: w.needsById,
      healthById: w.healthById,
      storyteller: w.storyteller,
      combat: w.combat,
      eventLog: w.eventLog,
      activityPolicyById: w.activityPolicyById,
      tick: w.tick,
    });
    const first = getGaitMode(w, C1, cfg);
    for (let i = 0; i < 3; i++) expect(getGaitMode(w, C1, cfg)).toBe(first);
    expect(GAIT_MODES).toContain(first);
    expect(
      JSON.stringify({
        jobById: w.jobById,
        needsById: w.needsById,
        healthById: w.healthById,
        storyteller: w.storyteller,
        combat: w.combat,
        eventLog: w.eventLog,
        activityPolicyById: w.activityPolicyById,
        tick: w.tick,
      }),
    ).toBe(snapshot);
  });
});

describe('STY-21 / UX-14 isRaidWarningIssued (보강 1 — the single sim-side warning judgement)', () => {
  it('detector tick reached for the planned raid (boundary inclusive); not before', () => {
    const planned = withPlannedRaid(PEACE, { detectorWarningTick: PEACE.tick + 10 });
    const raidId = must(planned.storyteller.plannedRaid).raidId;
    expect(isRaidWarningIssued({ ...planned, tick: PEACE.tick + 9 }, raidId)).toBe(false);
    expect(isRaidWarningIssued({ ...planned, tick: PEACE.tick + 10 }, raidId)).toBe(true);
    expect(isRaidWarningIssued({ ...planned, tick: PEACE.tick + 11 }, raidId)).toBe(true);
    // the detector tick of the planned raid says nothing about another raid id
    expect(isRaidWarningIssued({ ...planned, tick: PEACE.tick + 10 }, raidId + 1)).toBe(false);
  });

  it('a logged raidWarning of that raid id counts (radar, before the detector tick), whatever the planned raid', () => {
    const planned = withPlannedRaid(PEACE, { detectorWarningTick: PEACE.tick + 4000 });
    const raidId = must(planned.storyteller.plannedRaid).raidId;
    expect(isRaidWarningIssued(planned, raidId)).toBe(false);
    expect(isRaidWarningIssued(withLoggedWarning(planned, raidId), raidId)).toBe(true);
    expect(isRaidWarningIssued(withLoggedWarning(planned, raidId + 1), raidId)).toBe(false);
    expect(isRaidWarningIssued(withLoggedWarning(PEACE, 5), 5)).toBe(true);
    expect(isRaidWarningIssued(PEACE, 5)).toBe(false);
  });
});

describe('WLD-30 / WLD-142 stage-4 movement moves at the gait speed (principle ① shown = actual)', () => {
  it('peace meal trip: getGaitMode says stroll and the colonist covers base × stroll per tick', () => {
    let w = mealWalker(PEACE, MEAL_HUNGER);
    for (let k = 0; k < 4; k++) {
      const t = tickOf(w, C);
      expect(t.world.jobById[C1]).toMatchObject({ kind: 'eat', stage: 'travel' });
      expect(getGaitMode(t.world, C1, C)).toBe('stroll');
      expect(t.dx).toBeCloseTo(speedOf('stroll'), 12);
      w = t.world;
    }
  });

  it('move order: run speed from the first tick (a waited-for move)', () => {
    let w = withoutWork(PEACE, PEACE.colonistIds);
    const first = tickOf(w, C, [{ type: 'moveColonist', colonistId: C1, ...at(6, 0) }]);
    expect(first.world.jobById[C1]?.kind).toBe('move');
    expect(getGaitMode(first.world, C1, C)).toBe('run');
    expect(first.dx).toBeCloseTo(speedOf('run'), 12);
    w = first.world;
    for (let k = 0; k < 3; k++) {
      const t = tickOf(w, C);
      expect(t.dx).toBeCloseTo(speedOf('run'), 12);
      w = t.world;
    }
  });

  it('raid warning on screen: the same meal trip walks', () => {
    const warned = withPlannedRaid(PEACE, { detectorWarningTick: PEACE.tick, arrivalTick: PEACE.tick + 4000 });
    let w = mealWalker(warned, MEAL_HUNGER);
    for (let k = 0; k < 3; k++) {
      const t = tickOf(w, C);
      expect(t.world.jobById[C1]).toMatchObject({ kind: 'eat', stage: 'travel' });
      expect(t.dx).toBeCloseTo(speedOf('walk'), 12);
      w = t.world;
    }
  });

  it('principle ⑦: a hurt colonist still runs a move order, slowed by the severe-injury move penalty only (WLD-174)', () => {
    const hurt = legHurt();
    const penalty = cfg.health.severeInjury.effect.leg.moveSpeed;
    expect(penalty).toBeGreaterThan(0);
    const w = withHealth(withoutWork(PEACE, PEACE.colonistIds), hurt);
    const t = tickOf(w, C, [{ type: 'moveColonist', colonistId: C1, ...at(6, 0) }]);
    expect(getGaitMode(t.world, C1, C)).toBe('run');
    expect(t.world.lifeById[C1]).toBe('active');
    expect(t.dx).toBeCloseTo(speedOf('run') * (1 - penalty), 12);
  });

  it('principle ⑥: hunger crossing the warning line mid-trip switches stroll → walk once and never back', () => {
    // hunger exactly on the line: tick 0 (stage 4 before the stage-4-end needs decay) strolls; hunger only falls while
    // walking (NDS-02), so from tick 1 on it is below the line and the trip walks to the end of the window.
    let w = mealWalker(PEACE, cfg.ai.preempt.warningHungerBelow);
    const after: GaitMode[] = [];
    for (let k = 0; k < 10; k++) {
      const t = tickOf(w, C);
      expect(t.world.jobById[C1]).toMatchObject({ kind: 'eat', stage: 'travel' });
      expect(t.dx, `tick ${k}`).toBeCloseTo(speedOf(k === 0 ? 'stroll' : 'walk'), 12);
      after.push(getGaitMode(t.world, C1, C));
      w = t.world;
    }
    expect(after.every((m) => m === 'walk')).toBe(true);
    expect(must(w.needsById[C1]).hunger).toBeLessThan(cfg.ai.preempt.warningHungerBelow);
  });

  it('보강 3 ⓐ: warning → raid start — no peacetime gap: the arrival tick still walks, the next tick runs', () => {
    const lead = 3;
    const warned = withPlannedRaid(PEACE, {
      detectorWarningTick: PEACE.tick,
      radarWarningTick: PEACE.tick,
      arrivalTick: PEACE.tick + lead,
    });
    let w = mealWalker(warned, MEAL_HUNGER);
    const used: GaitMode[] = [];
    for (let k = 0; k <= lead + 2; k++) {
      const t = tickOf(w, C);
      expect(t.world.jobById[C1]).toMatchObject({ kind: 'eat', stage: 'travel' });
      // the raid launches in stage 5 of the arrival tick (WLD-132 ⑤): stage 4 of that tick still sees the warning
      expect(t.world.combat.raid !== null).toBe(k >= lead);
      const expected: GaitMode = k <= lead ? 'walk' : 'run';
      expect(t.dx, `tick ${k}`).toBeCloseTo(speedOf(expected), 12);
      used.push(expected);
      w = t.world;
    }
    expect(used).not.toContain('stroll');
  });

  it('보강 3 ⓑ: raid end (last enemy gone → combat.raid = null) steps down on the very next movement tick', () => {
    const base = mealWalker(PEACE, MEAL_HUNGER);
    // the ended raid's old warning stays in the log: it must not keep the trip at walk
    const raid = withLoggedWarning(withActiveRaid(base, 1, [enemyAt('e1', 1, entranceTile(base), deadHealth())]), 1);
    const end = tickOf(raid, C);
    expect(eventsKinds(end.events)).toContain('raidEnded');
    expect(end.world.combat.raid).toBeNull();
    expect(end.dx).toBeCloseTo(speedOf('run'), 12);
    expect(getGaitMode(end.world, C1, C)).toBe('stroll');
    const next = tickOf(end.world, C);
    expect(next.world.jobById[C1]).toMatchObject({ kind: 'eat', stage: 'travel' });
    expect(next.dx).toBeCloseTo(speedOf('stroll'), 12);
  });

  it('neutral multipliers (all 1.0): every trip moves at the pre-PR base speed (BALANCE_BENCH neutral regression)', () => {
    const meal = tickOf(mealWalker(PEACE, MEAL_HUNGER), NEUTRAL);
    expect(meal.dx).toBe(NEUTRAL.movement.baseTilesPerTick);
    const order = tickOf(withoutWork(PEACE, PEACE.colonistIds), NEUTRAL, [{ type: 'moveColonist', colonistId: C1, ...at(6, 0) }]);
    expect(order.dx).toBe(NEUTRAL.movement.baseTilesPerTick);
  });
});

function eventsKinds(events: readonly SimEvent[]): string[] {
  return events.map((e) => e.kind);
}
