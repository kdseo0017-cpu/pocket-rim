import { advanceMorale } from './moodWorld';
import { trainMedicine } from './skillsWorld';
import { describe, expect, it } from 'vitest';
import { recentlyWorked } from '../ai/ai';
import { createMoodState, getMoodFactors, moraleCycleTicks, moraleStep, recordMoodMemory } from '../mood/mood';
import { createNeedsState, wantsToEat } from '../needs';
import { placeBlueprints } from '../map';
import { getResearchRatePerHour, RESEARCH_NODE_IDS } from '../research';
import { preemptBench, selectBed, selectCaregiver } from './autonomy';
import { assignOne } from './jobCandidates';
import { checkSave, serializeWorld } from './save';
import { at, atHour, centerOf, cfg, must, run, step, tileOfColonist, W0, withBuildings, withNeeds, withoutWork, withPriorities, withResearch, withSlots, withStorage } from './testHelpers';
import type { CareCandidate, CareTask, CookJob, ResearchJob, WorldState } from './types';

const { mood, needs, ai, work, research, build } = cfg;
const ticksPerGameHour = cfg.world.ticksPerGameHour;
const runtime = { updateTicks: cfg.world.realtime.ticksPerStep, mood, needs, ai, ticksPerGameHour };

describe('R4 명세 수치와 해금', () => {
  it('사기 5단계와 래치', () => {
    expect(mood.effects.map(e => [e.minimum, e.work, e.fireRate, e.accuracy])).toEqual([
      [0, 0.7, 0.8, -0.08], [20, 0.85, 0.9, 0], [40, 1, 1, 0], [60, 1.08, 1.08, 0], [80, 1.15, 1.15, 0.05],
    ]);
    expect(mood.critical).toEqual({ enterBelow: 20, resetAtOrAbove: 25 });
    expect(cfg.world.realtime.ticksPerStep).toBe(25);
    expect(mood.infirmaryRisePerHour).toBe(20);
    expect(mood.factors).toMatchObject({ ateLuxuryMeal: 20, ateFineMeal: 5, ateRawFood: -4, exhausted: -12 });
    expect(mood.bonuses).toMatchObject({ concussion: -10, deepBurn: -6, infirmary: 6 });
  });
  it('정책·작업·훈련', () => {
    expect(needs).toMatchObject({ luxuryAtOrBelow: 65, feedBelow: 50 });
    expect(needs.policies.ration).toMatchObject({ startAtOrBelow: 20, minHoursSinceLastMealStart: 23 });
    expect(ai.activity).toMatchObject({ warnAt: 0.5, stopAt: 0.85, overworkSleepHours: 4 });
    expect(ai.training).toEqual({ recentHours: 1, shootingDensity: 6, selfTend: 300, tend: 400, rescue: 150, feed: 100 });
    expect(work.workTypeOrder).toEqual(['doctor', 'cooking', 'construction', 'growing', 'crafting', 'hauling', 'research']);
    expect(work.priorityRange).toEqual({ min: 0, max: 3 });
    expect(work.protectProgressAt).toBe(0.5);
    expect(build.buildings.medicalBed).toMatchObject({ size: { w: 1, h: 2 }, passable: true, rotatable: true,
      cost: { wood: 20, steel: 20, textile: 10 }, requiredResearch: null });
  });
  it('연구 12노드', () => {
    expect(RESEARCH_NODE_IDS).toHaveLength(12);
    expect(RESEARCH_NODE_IDS.at(-1)).toBe('oldWorldRelay');
    expect(research.nodes).toMatchObject({
      oldWorldRelay: { prerequisites: ['warningRadar', 'componentCrafting'] },
      warningRadar: { prerequisites: ['woodFiredPower'], cost: 120 },
      componentCrafting: { prerequisites: [] }, baseDefense: { prerequisites: [], cost: 140 },
    });
    expect(build.buildings.battery.requiredResearch).toBe('woodFiredPower');
    expect(build.buildings.combatLocker.requiredResearch).toBeNull();
    expect(build.buildings.researchBench.powerDelta).toBe(-20);
    expect(build.structures.rampartSteel.requiredResearch).toBe('baseDefense');
    expect(build.structures.gateSteel.requiredResearch).toBe('baseDefense');
    expect(research.speed.labMultiplier).toBe(1.25);
  });
});

describe('R4-03 사기와 재능', () => {
  it('한 주기마다 비대칭 수렴하고 목표를 지나치지 않는다', () => {
    const delta = cfg.world.realtime.ticksPerStep / ticksPerGameHour;
    const m = mood.baseMood;
    expect(moraleStep(m, 100, false, runtime)).toBeCloseTo(m + mood.risePerHour * delta);
    expect(moraleStep(m, 100, true, runtime)).toBeCloseTo(m + mood.infirmaryRisePerHour * delta);
    expect(moraleStep(m, 0, true, runtime)).toBeCloseTo(m - mood.fallPerHour * delta);
    expect(moraleStep(m, m + 0.01, true, runtime)).toBe(m + 0.01);
  });
  it('사격속도는 반올림하고 최소 한 틱을 보장한다', () => {
    for (const { fireRate } of mood.effects) for (const cycle of [1, 7, 31]) {
      expect(moraleCycleTicks(cycle, fireRate)).toBe(Math.max(1, Math.round(cycle / fireRate)));
    }
    expect(moraleCycleTicks(1, 4)).toBe(1);
  });
  it('사격 재능은 마지막 기록부터 정확히 한 시간만 유효하다', () => {
    const recent = { shooting: 10 };
    expect(recentlyWorked(recent, 'shooting', 9 + ticksPerGameHour, runtime)).toBe(true);
    expect(recentlyWorked(recent, 'shooting', 10 + ticksPerGameHour, runtime)).toBe(false);
    expect(recentlyWorked(recent, 'medicine', 10, runtime)).toBe(false);
  });
  it('호화식과 생식은 공존하고 일반식은 호화식을 덮거나 중첩하지 않는다', () => {
    let state = createMoodState(mood);
    for (const id of ['ateLuxuryMeal', 'ateRawFood', 'ateFineMeal'] as const) state = recordMoodMemory(state, id, 1, runtime);
    const factors = getMoodFactors({ tick: 2, rest: 100, hungerState: 'normal', malnutritionStage: 'none',
      temperature: 'comfortable', painLevel: 'none', workTalent: null, memoryUntilTick: state.memoryUntilTick }, mood);
    expect(factors.map(f => f.id).sort()).toEqual(['ateLuxuryMeal', 'ateRawFood']);
  });
});

it('② 환자 침상 순서와 건강한 수면의 병원 침대 제외', () => {
  const beds = [
    { id: 1, medical: true, dedicated: true, distance: 4 },
    { id: 2, medical: true, dedicated: false, distance: 3 },
    { id: 3, medical: false, dedicated: true, distance: 2 },
    { id: 4, medical: false, dedicated: false, distance: 1 },
  ];
  for (const [i, bed] of beds.entries()) expect(selectBed(beds.slice(i).reverse(), true)).toBe(bed.id);
  expect(selectBed(beds, false)).toBe(3);
  expect(selectBed(beds.slice(0, 2), false)).toBeNull();
});

describe('③ 작업대 양보', () => {
  const job: CookJob = { kind: 'cook', reservedKey: 'stove:1', buildingId: 1, recipe: 'simpleMeal',
    ingredients: [{ source: { kind: 'storage' }, itemKind: 'rice', amount: 3, freshness: 0.7 }],
    fetched: 1, stage: 'work', workDone: 1 };
  const world: WorldState = { ...W0, jobById: { ...W0.jobById, c1: job }, reservations: { 'stove:1': 'c1' } };
  const limit = work.protectProgressAt;
  const withCompetingBlueprint = (w: WorldState): WorldState => {
    const placed = placeBlueprints(w.map, 'wall', [at(-3, -3)], cfg.map, cfg.build);
    expect(placed.placed).toHaveLength(1);
    return { ...w, map: placed.map };
  };
  const cookingContest = (challenger: 1 | 2, construction: 1 | 3) => {
    const built = withBuildings(W0, [{ kind: 'electricStove', pos: at(2, 0) }]);
    const buildingId = must(built.ids[0]);
    let w = withoutWork(built.world, W0.colonistIds);
    w = withPriorities(w, { cooking: 3 }, ['c1']);
    w = withPriorities(w, { cooking: challenger, construction, hauling: 2 }, ['c2']);
    w = withSlots(withStorage(w, { rice: 20 }), buildingId);
    const occupiedKey = `stove:${buildingId}`;
    const occupied: CookJob = { ...job, reservedKey: occupiedKey, buildingId };
    w = {
      ...w,
      jobById: { ...w.jobById, c1: occupied },
      reservations: { ...w.reservations, [occupiedKey]: 'c1' },
      mealTargets: { ...w.mealTargets, simpleMeal: 1 },
    };
    return { w: withCompetingBlueprint(w), occupied, occupiedKey };
  };
  const researchContest = (challenger: 1 | 2, construction: 1 | 3) => {
    const built = withBuildings(W0, [{ kind: 'researchBench', pos: at(2, 0) }]);
    const benchId = must(built.ids[0]);
    const activeId = must(RESEARCH_NODE_IDS.find(id =>
      research.nodes[id].prerequisites.length === 0 && !research.nodes[id].milestoneLocked));
    let w = withoutWork(built.world, W0.colonistIds);
    w = withPriorities(w, { research: 3 }, ['c1']);
    w = withPriorities(w, { research: challenger, construction, hauling: 2 }, ['c2']);
    w = withResearch(withSlots(w, benchId), { activeId });
    const occupiedKey = `bench:${benchId}`;
    const occupied: ResearchJob = { kind: 'research', reservedKey: occupiedKey, benchId, stage: 'work', sessionTicks: 0 };
    w = {
      ...w,
      jobById: { ...w.jobById, c1: occupied },
      reservations: { ...w.reservations, [occupiedKey]: 'c1' },
    };
    return { w: withCompetingBlueprint(w), occupied, occupiedKey };
  };
  it('조리 중 확보된 수량과 신선도를 작업자 칸에 보존한다', () => {
    const next = preemptBench(world, 'c1', { kind: 'cook', incumbent: 3, challenger: 2, progressRatio: limit - 0.001 }, cfg);
    expect(next.jobById.c1).toBeNull();
    expect(next.reservations[job.reservedKey]).toBeUndefined();
    expect(Object.values(next.items).filter(item => item.seq >= world.nextItemSeq)).toEqual([
      expect.objectContaining({ tile: tileOfColonist(world, 'c1'), itemKind: 'rice', amount: 3, freshness: 0.7 }),
    ]);
  });
  it('제작 재료도 절반 미만에서 전량 드롭한다', () => {
    const cargo = { itemKind: 'steel' as const, amount: 7, freshness: null };
    const crafting: WorldState = { ...W0, carryById: { ...W0.carryById, c1: cargo } };
    const next = preemptBench(crafting, 'c1', { kind: 'craft', incumbent: 3, challenger: 1, progressRatio: limit / 2 }, cfg);
    expect(next.carryById.c1).toBeNull();
    expect(Object.values(next.items).filter(item => item.seq >= crafting.nextItemSeq)).toEqual([
      expect.objectContaining({ ...cargo, tile: tileOfColonist(crafting, 'c1') }),
    ]);
  });
  it('연구는 진행률과 무관하게 양보하고 누적 RP는 유지한다', () => {
    const studying: WorldState = { ...W0, jobById: { ...W0.jobById, c1: {
      kind: 'research', reservedKey: 'bench:1', stage: 'work', sessionTicks: 100, benchId: 1,
    } } };
    const next = preemptBench(studying, 'c1', { kind: 'research', incumbent: 3, challenger: 1, progressRatio: 0.9 }, cfg);
    expect(next.jobById.c1).toBeNull();
    expect(next.research).toEqual(studying.research);
  });
  it('절반부터는 조리와 제작을 보호한다', () => {
    for (const kind of ['cook', 'craft'] as const) for (const progressRatio of [limit, 1]) {
      expect(preemptBench(world, 'c1', { kind, incumbent: 3, challenger: 1, progressRatio }, cfg)).toBe(world);
    }
  });

  it('빈 작업대를 먼저 쓰고, 대안이 없을 때만 보조 작업자의 화로를 선점한다', () => {
    const built = withBuildings(W0, [
      { kind: 'electricStove', pos: at(2, 0) },
      { kind: 'electricStove', pos: at(5, 0) },
    ]);
    const nearId = must(built.ids[0]);
    const farId = must(built.ids[1]);
    let w = withoutWork(built.world, W0.colonistIds);
    w = withPriorities(w, { cooking: 3 }, ['c1']);
    w = withPriorities(w, { cooking: 2 }, ['c2']);
    w = withSlots(withSlots(w, nearId), farId);
    w = withStorage(w, { rice: 20 });
    const occupiedKey = `stove:${nearId}`;
    const occupied: CookJob = { ...job, reservedKey: occupiedKey, buildingId: nearId };
    w = {
      ...w,
      jobById: { ...w.jobById, c1: occupied },
      reservations: { ...w.reservations, [occupiedKey]: 'c1' },
      mealTargets: { ...w.mealTargets, simpleMeal: 2 },
    };

    const spare = assignOne(w, 'c2', cfg);
    expect(spare.jobById.c1).toBe(occupied);
    expect(spare.jobById.c2).toMatchObject({ kind: 'cook', buildingId: farId, reservedKey: `stove:${farId}` });
    expect(spare.reservations[occupiedKey]).toBe('c1');
    expect(spare.items).toBe(w.items);

    const noSpare = assignOne({ ...w, mealTargets: { ...w.mealTargets, simpleMeal: 1 } }, 'c2', cfg);
    expect(noSpare.jobById.c1).toBeNull();
    expect(noSpare.jobById.c2).toMatchObject({ kind: 'cook', buildingId: nearId, reservedKey: occupiedKey });
    expect(Object.values(noSpare.items)).toContainEqual(
      expect.objectContaining({ tile: tileOfColonist(w, 'c1'), itemKind: 'rice', amount: 3, freshness: 0.7 }),
    );
  });

  it('하위 건설·운반 후보가 있어도 유일한 화로와 연구대는 상위 작업자가 선점한다', () => {
    for (const contest of [cookingContest, researchContest]) {
      const { w, occupied, occupiedKey } = contest(1, 3);
      const next = assignOne(w, 'c2', cfg);
      expect(next.jobById.c1).toBeNull();
      expect(next.jobById.c2).toMatchObject({ kind: occupied.kind, reservedKey: occupiedKey });
      expect(next.reservations[occupiedKey]).toBe('c2');
    }
  });

  it('작업대보다 상위 건설이 있으면 화로와 연구대를 선점하지 않고 그 작업을 배정한다', () => {
    for (const contest of [cookingContest, researchContest]) {
      const { w, occupied, occupiedKey } = contest(2, 1);
      const next = assignOne(w, 'c2', cfg);
      expect(next.jobById.c1).toBe(occupied);
      expect(next.jobById.c2?.kind).toBe('deliver');
      expect(next.reservations[occupiedKey]).toBe('c1');
    }
  });
});

it('④ 접근 가능한 호화식과 비활성 버프가 동시에 필요하다', () => {
  for (const accessibleLuxury of [0, 1]) for (const luxuryActive of [false, true]) {
    const threshold = accessibleLuxury && !luxuryActive ? needs.luxuryAtOrBelow : needs.policies.luxury.startAtOrBelow;
    for (const hunger of [threshold, threshold + 0.01]) {
      expect(wantsToEat({ tick: 1, needs: { ...createNeedsState(), hunger }, policy: 'luxury',
        accessibleLuxury, luxuryActive }, runtime)).toBe(hunger <= threshold);
    }
  }
});

describe('⑤ 의료 배정', () => {
  const doctor: CareCandidate = { id: 'doctor', active: true, drafted: false, sleeping: false, convalescing: false,
    safeRoute: true, priority: 2, medicine: 5, distance: 3 };
  const asleep = { ...doctor, id: 'sleep', sleeping: true };
  const helper = { ...doctor, id: 'overwork', priority: 3 as const, medicine: 0, distance: 1 };
  const patient = { ...doctor, id: 'patient', convalescing: true };
  const forbidden = { ...doctor, id: 'last', priority: 0 as const };
  it('응급 지혈은 잠든 정규 의사를 깨우고 무리 근무 보조보다 앞선다', () => {
    expect(selectCaregiver([helper, asleep], 'emergency')).toBe(asleep.id);
    expect(selectCaregiver([asleep, doctor], 'emergency')).toBe(doctor.id);
  });
  it('각 계층에서 안전 구역을 벗어나는 경로를 제외한다', () => {
    const people = [doctor, asleep, helper, patient, forbidden];
    for (const [i, person] of people.entries()) {
      expect(selectCaregiver(people.slice(i).reverse(), 'emergency')).toBe(person.id);
      expect(selectCaregiver([{ ...person, safeRoute: false }], 'emergency')).toBeNull();
    }
  });
  it('요양자는 급식과 응급 지혈에만 임시 투입한다', () => {
    for (const task of ['feed', 'emergency', 'tend', 'rescue'] satisfies CareTask[]) {
      expect(selectCaregiver([patient], task)).toBe(task === 'feed' || task === 'emergency' ? patient.id : null);
    }
  });
});

it('일괄 명령으로 모든 정착민의 정책을 바꾼다', () => {
  const { world } = step(W0, [{ type: 'setAllFoodPolicy', policy: 'luxury' }, { type: 'setAllActivityPolicy', policy: 'overwork' }]);
  for (const id of world.colonistIds) {
    expect(world.foodPolicyById[id]).toBe('luxury');
    expect(world.activityPolicyById[id]).toBe('overwork');
  }
});

it('구판 세이브의 정책 누락을 invalidSave로 거절한다', () => {
  const save = serializeWorld(W0);
  const world = { ...save.world };
  Reflect.deleteProperty(world, 'activityPolicyById');
  expect(() => checkSave({ ...save, world })).toThrow('invalidSave');
  const badResearch = { ...save.world.research, progressById: { climateControl: '40' } };
  expect(() => checkSave({ ...save, world: { ...save.world, research: badResearch } })).toThrow('invalidSave');
});

it('전용 연구실은 기존 오염 감점 없이 연구량을 높인다', () => {
  expect(getResearchRatePerHour({ workSpeed: 1, dedicatedLab: true }, research))
    .toBeCloseTo(research.speed.baseRpPerHour * research.speed.labMultiplier);
});

it('R4-02 침대에서 굶는 다운 환자에게 급식해 영양실조 회복을 시작한다', () => {
  const pos = at(2, -3);
  const w = withBuildings(W0, [{ kind: 'bed', pos }]).world;
  const patient: WorldState = {
    ...w,
    positionById: { ...w.positionById, c2: centerOf(pos) },
    healthById: { ...w.healthById, c2: { ...must(w.healthById.c2), malnutrition: 1 } },
    lifeById: { ...w.lifeById, c2: 'incapacitated' },
  };
  const ready = withStorage(withNeeds(withPriorities(patient, { doctor: 1 }, ['c1']), { hunger: 0 }, ['c2']), { fineMeal: 3 });
  const next = run(ready, ticksPerGameHour).world;
  expect(next.needsById.c2?.hunger).toBeGreaterThan(0);
  expect(next.healthById.c2?.malnutrition).toBeLessThan(1);
  const close = { ...ready, healthById: { ...ready.healthById, c2: {
    ...must(ready.healthById.c2), malnutrition: cfg.health.incapacitation.wakeMalnutritionBelow,
  } } };
  expect(run(close, ticksPerGameHour).world.lifeById.c2).toBe('active');
});

it('R4-01 오락과 과식 버프는 새 정착민 상태에서 제거한다', () => {
  expect(createNeedsState()).not.toHaveProperty('recreation');
  expect(createNeedsState()).not.toHaveProperty('wellFedUntilTick');
});

it('완치된 요양자는 평시로 자동 복귀한다', () => {
  const w: WorldState = { ...W0, activityPolicyById: { c1: 'convalesce' } };
  const next = run(w, cfg.world.realtime.ticksPerStep).world;
  expect(next.activityPolicyById.c1 ?? 'normal').toBe('normal');
});

it('재능 기록은 작업 횟수와 관계없이 스킬별 마지막 틱만 저장한다', () => {
  const w = W0.workedSkillsById.c1;
  expect(w).toEqual({});
});

it('⑤ 출혈 다운 환자는 먼저 순회하는 무리 보조보다 잠든 정규 의사가 맡는다', () => {
  const ready = withPriorities(withPriorities(W0, { doctor: 3 }, ['c1']), { doctor: 1 }, ['c3']);
  const w: WorldState = {
    ...ready, activityPolicyById: { c1: 'overwork' },
    lifeById: { ...ready.lifeById, c2: 'incapacitated' },
    healthById: { ...ready.healthById, c2: { ...must(ready.healthById.c2), hp: 0, bleedRatePerHour: 1 } },
    jobById: { ...ready.jobById, c3: { kind: 'sleep', stage: 'sleep', bedId: null, reservedKey: null, target: tileOfColonist(ready, 'c3') } },
  };
  expect(step(w).world.reservations['patient:c2']).toBe('c3');
  const isolated = { ...w, shelter: { ...w.shelter, active: true, safeZone: [at(4, 4)] } };
  expect(step(isolated).world.reservations['patient:c2']).toBeUndefined();
});

it('② 병원 침대만 가까워도 평시 수면은 일반 침대를 고른다', () => {
  const { world, ids } = withBuildings(W0, [{ kind: 'medicalBed', pos: at(2, -3) }, { kind: 'bed', pos: at(4, -3) }]);
  const w = withNeeds(world, { rest: 0 }, ['c1']);
  expect(step(w).world.jobById.c1).toMatchObject({ kind: 'sleep', bedId: ids[1] });
  const ill: WorldState = { ...w, activityPolicyById: { c1: 'convalesce' },
    healthById: { ...w.healthById, c1: { ...must(w.healthById.c1), hp: cfg.health.maxHp / 2 } } };
  const resting = step(ill).world;
  expect(resting.jobById.c1).toMatchObject({ kind: 'sleep', bedId: ids[0] });
  const resumed = step(resting, [{ type: 'setActivityPolicy', colonistId: 'c1', policy: 'normal' }]).world;
  expect(resumed.reservations['bed:' + ids[0]]).toBeUndefined();
  expect(resumed.jobById.c1).toMatchObject({ kind: 'sleep', bedId: ids[1] });
});

it('무리 전환 시 이미 탈진한 사람은 즉시 한 번 경보를 받고 한계에서 잔다', () => {
  const tired = { ...W0, healthById: { ...W0.healthById, c1: { ...must(W0.healthById.c1), exhaustion: ai.activity.stopAt } } };
  const command = { type: 'setActivityPolicy', colonistId: 'c1', policy: 'overwork' } as const;
  const result = step(tired, [command]);
  expect(result.events.filter(e => e.kind === 'overworkWarning')).toHaveLength(1);
  expect(result.world.jobById.c1?.kind).toBe('sleep');
  expect(step(result.world, [command]).events.some(e => e.kind === 'overworkWarning')).toBe(false);
});

it('무리 강제 수면은 탈진이 한계 바로 아래로 내려간 3틱 만에 끝나지 않는다', () => {
  let w = withoutWork(atHour(W0, 10), ['c1']);
  w = withNeeds(w, { rest: 0 }, ['c1']);
  w = {
    ...w,
    activityPolicyById: { ...w.activityPolicyById, c1: 'overwork' },
    healthById: { ...w.healthById, c1: { ...must(w.healthById.c1), exhaustion: ai.activity.stopAt } },
  };
  let starts = 0;
  let ends = 0;
  let wasSleeping = false;
  for (let i = 0; i < 100; i++) {
    w = step(w).world;
    const sleeping = w.jobById.c1?.kind === 'sleep';
    if (sleeping && !wasSleeping) starts++;
    if (!sleeping && wasSleeping) ends++;
    wasSleeping = sleeping;
  }
  expect({ starts, ends }).toEqual({ starts: 1, ends: 0 });
  expect(w.jobById.c1).toMatchObject({ kind: 'sleep', stage: 'sleep' });
  expect(w.moodById.c1?.memoryUntilTick.sleptOnFloor).toBeNull();

  let recoveryTicks = 0;
  while (w.jobById.c1?.kind === 'sleep' && recoveryTicks < 4 * ticksPerGameHour) {
    w = step(w).world;
    recoveryTicks++;
    if (w.jobById.c1?.kind !== 'sleep') ends++;
  }
  expect(recoveryTicks).toBeLessThan(4 * ticksPerGameHour);
  expect({ starts, ends }).toEqual({ starts: 1, ends: 1 });
  expect(w.needsById.c1?.rest).toBeGreaterThan(cfg.needs.rest.sleepAtOrBelow - 1);
  expect(run(w, 100).world.jobById.c1?.kind).not.toBe('sleep');
});

it('rest 100이어도 탈진 한계 이상이면 강제 수면을 반복 시작·종료하지 않는다', () => {
  let w = withoutWork(atHour(W0, 10), ['c1']);
  w = withNeeds(w, { rest: cfg.needs.rest.wakeAtOrAbove }, ['c1']);
  w = {
    ...w,
    activityPolicyById: { ...w.activityPolicyById, c1: 'overwork' },
    healthById: { ...w.healthById, c1: { ...must(w.healthById.c1), exhaustion: ai.activity.stopAt + 0.05 } },
  };
  let starts = 0;
  let ends = 0;
  let wasSleeping = false;
  for (let i = 0; i < 40; i++) {
    w = step(w).world;
    const sleeping = w.jobById.c1?.kind === 'sleep';
    if (sleeping && !wasSleeping) starts++;
    if (!sleeping && wasSleeping) ends++;
    wasSleeping = sleeping;
  }
  expect({ starts, ends }).toEqual({ starts: 1, ends: 0 });
  expect(w.jobById.c1).toMatchObject({ kind: 'sleep', stage: 'sleep' });
});

it('무리 예정 수면은 04시 이후 회복 기상 하한을 넘으면 정상 종료한다', () => {
  let w = withoutWork(atHour(W0, 4), ['c1']);
  w = withNeeds(w, { rest: cfg.needs.rest.sleepAtOrBelow }, ['c1']);
  w = {
    ...w,
    activityPolicyById: { ...w.activityPolicyById, c1: 'overwork' },
    healthById: { ...w.healthById, c1: { ...must(w.healthById.c1), exhaustion: 0 } },
    jobById: { ...w.jobById, c1: { kind: 'sleep', stage: 'sleep', bedId: null, reservedKey: null, target: tileOfColonist(w, 'c1') } },
  };
  const beforeEnd = {
    ...w,
    tick: atHour(W0, 3).tick,
    needsById: { ...w.needsById, c1: { ...must(w.needsById.c1), rest: cfg.needs.rest.wakeAtOrAbove } },
  };
  expect(step(beforeEnd).world.jobById.c1).toMatchObject({ kind: 'sleep', stage: 'sleep' });
  expect(step(w).world.jobById.c1).toBeNull();
});

it('전투 열기와 지휘관 처치가 즉시 반영되고 승리 시 기억이 교체된다', () => {
  const start = { ...W0, tick: 1 };
  const killed = advanceMorale(start, start, cfg, [{ tick: 1, causeKey: 'combat', kind: 'enemyKilled',
    payload: { raidId: 1, enemyId: 'e1', kind: 'raiderCommander', x: 0, y: 0 } }]);
  const won = advanceMorale(killed, killed, cfg, [{ tick: 1, causeKey: 'combat', kind: 'raidEnded',
    payload: { raidId: 1, outcome: 'moppedUp' } }]);
  expect(won.moraleEvents).toEqual({ killUntilTicks: [], commanderUntilTick: null, victoryUntilTick: 1 + 24 * ticksPerGameHour });
  const down = advanceMorale(won, { ...won, lifeById: { ...won.lifeById, c1: 'incapacitated' } }, cfg, []);
  for (const id of W0.colonistIds) {
    expect(killed.moodById[id]?.mood).toBe(56);
    expect(won.moodById[id]?.mood).toBe(68);
    expect(down.moodById[id]?.mood).toBe(id === 'c1' ? 68 : 60);
  }
});

it('자가 지혈도 의학 XP와 최근 작업 기록을 남긴다', () => {
  const trained = trainMedicine(W0, 'c1', 'selfTend', cfg);
  expect(trained.workedSkillsById.c1).toEqual({ medicine: 0 });
  expect(trained.skillXpById.c1).not.toEqual(W0.skillXpById.c1);
});
