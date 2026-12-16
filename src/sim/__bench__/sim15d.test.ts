/**
 * ARCH-14 W2 15-day survival bench — contract + smoke (docs/spec/world.md WLD-120~122).
 * `npm test` runs only BENCH_CONFIG.smokeDays; the full 7 seeds x 15 days run is `npm run sim:15d` (phase 2).
 */
import { describe, expect, it } from 'vitest';
import { BENCH_CONFIG } from '../../data/benchConfig';
import { SIM_CONFIG } from '../../data/worldConfig';
import { getPowerSummary } from '../power';
import { RESEARCH_NODE_IDS } from '../research/types';
import { createWorld, getGameTime, serializeWorld, stepWorld } from '../world';
import type { ColonistId, SimCommand, SimCommandType, WorldState } from '../world/types';
import * as powerBenchModule from './powerBench';
import * as benchModule from './sim15d';
import type { PowerBenchApi, PowerHourSample, Sim15dApi, Sim15dPolicy, Sim15dResult, Sim15dRun } from './types';

/** W2-5 phase-1 contract: ./sim15d.ts is a placeholder until phase 2. */
const bench = benchModule as unknown as Sim15dApi;
/** PR-W3-0.5 phase-1 contract: ./powerBench.ts is a placeholder until phase 2. */
const powerBench = powerBenchModule as unknown as PowerBenchApi;
const cfg = SIM_CONFIG;
const B = BENCH_CONFIG;
const tph = cfg.world.ticksPerGameHour;
const hpd = cfg.world.hoursPerGameDay;
const ticksOf = (days: number): number => days * hpd * tph;
const SMOKE_SEED = B.seeds[0] as number;
const OTHER_SEED = B.seeds[1] as number;
const DAYS = B.smokeDays;

const noop: Sim15dPolicy = () => [];

/** Overhaul R1 WLD-172: a physical hit far past the HP floor (maxHp − minHp, ×10) — the colonist is down, never dead. */
const DOWNING_AMOUNT = (cfg.health.maxHp - cfg.health.minHp) * 10;

/**
 * Downs the first colonist at hour 2 (a test policy may use debug commands; the base policy never does).
 * Overhaul R1 (WLD-177): colonists never die — the old killAtHour2 (head two-hit → torsoDestroyed) is an
 * incapacitation with cause hpDepleted.
 */
const downAtHour2: Sim15dPolicy = (world) => {
  if (world.tick !== 2 * tph) return [];
  const c1 = world.colonistIds[0] as ColonistId;
  return [{ type: 'debugDamageColonist', colonistId: c1, amount: DOWNING_AMOUNT, damageKind: 'physical' }];
};

/** Overhaul R1 (WLD-171 / 177): downs every colonist at hour 2 — a colony defeat; the headless run goes on. */
const downAllAtHour2: Sim15dPolicy = (world) =>
  world.tick !== 2 * tph
    ? []
    : world.colonistIds.map((colonistId) => ({ type: 'debugDamageColonist', colonistId, amount: DOWNING_AMOUNT, damageKind: 'physical' }) as const);

function expectResultMatchesWorld(result: Sim15dResult, world: WorldState): void {
  expect(result.finalTick).toBe(world.tick);
  expect(world.paused).toBe(false);
  // Overhaul R1 WLD-177: active = colonists whose lifeById is active; nobody leaves colonistIds (no death).
  expect(world.colonistIds).toHaveLength(result.colonists);
  const active = world.colonistIds.filter((id) => world.lifeById[id] === 'active');
  expect(result.active).toBe(active.length);
  expect(result.zeroIncapacitations).toBe(result.incapacitations.length === 0);
  // Food days denominator and the mood average / min cover every colonist (incapacitated ones too).
  const living = world.colonistIds;
  expect(result.researchCompleted).toBe(world.research.completed.length);
  expect(result.saveBytes).toBe(JSON.stringify(serializeWorld(world)).length);
  expect(result.power).toEqual(getPowerSummary(world.map, world.tick, tph, cfg.power, cfg.build));
  // P1a-01 food indicator sum and days (same formula).
  const nutritionTable = cfg.needs.nutrition as Readonly<Record<string, number>>;
  let nutrition = 0;
  for (const kind of Object.keys(nutritionTable)) {
    const per = nutritionTable[kind] ?? 0;
    let amount = (world.storage as Readonly<Record<string, number | undefined>>)[kind] ?? 0;
    for (const item of Object.values(world.items)) if (item.itemKind === kind) amount += item.amount;
    nutrition += per * amount;
  }
  expect(result.foodNutrition).toBeCloseTo(nutrition, 9);
  const dailyNeed = living.length * hpd * (100 / cfg.needs.hunger.hoursToEmpty) * cfg.needs.hunger.tierMultiplier.light;
  expect(result.foodDays).toBe(living.length === 0 ? null : Math.floor(nutrition / dailyNeed));
  if (living.length === 0) {
    expect(result.mood).toBeNull();
  } else {
    const moods = living.map((id) => (world.moodById[id] as { mood: number }).mood);
    expect(result.mood?.average).toBeCloseTo(moods.reduce((a, b) => a + b, 0) / moods.length, 9);
    expect(result.mood?.min).toBe(Math.min(...moods));
  }
}

describe('WLD-122 bench config spec (pinned once here)', () => {
  it('[F] 7 distinct uint32 seeds x 15 days = 135,000 ticks, Save v9 budget 200,000 B; smoke shorter than the bench', () => {
    expect(B.seeds).toHaveLength(7);
    expect(new Set(B.seeds).size).toBe(7);
    for (const seed of B.seeds) expect(Number.isInteger(seed) && seed >= 0 && seed === seed >>> 0, String(seed)).toBe(true);
    expect(B.days).toBe(15);
    expect(ticksOf(B.days)).toBe(135_000);
    expect(B.saveBudgetBytes).toBe(200_000);
    expect(Number.isInteger(B.smokeDays) && B.smokeDays >= 1 && B.smokeDays < B.days).toBe(true);
  });

  it('[T] base policy knobs are usable: real, unlocked research nodes; positive sizes; a stove recipe', () => {
    const p = B.policy;
    expect(p.researchOrder.length).toBeGreaterThan(0);
    expect(new Set(p.researchOrder).size).toBe(p.researchOrder.length);
    for (const node of p.researchOrder) {
      expect(RESEARCH_NODE_IDS).toContain(node);
      expect(cfg.research.nodes[node].milestoneLocked, node).toBe(false);
    }
    for (const n of [p.room.width, p.room.height, ...Object.values(p.radius)]) {
      expect(Number.isInteger(n) && n >= 1).toBe(true);
    }
    expect(p.woodTarget).toBeGreaterThan(0);
    expect(p.stoneTarget).toBeGreaterThan(0);
    expect(p.steelTarget).toBeGreaterThan(0);
    const stoveRecipes = Object.values(cfg.food.stoves).flatMap((s) => s.recipes);
    expect(stoveRecipes).toContain(p.stoveBill.recipe);
    expect(p.stoveBill.target).toBeGreaterThanOrEqual(1);
  });
});

describe('WLD-120 / 177 the headless core keeps running after a colony defeat (stepWorld never pauses itself)', () => {
  it('a colonyDefeated step leaves the world unpaused and the next step advances the tick', () => {
    const w0: WorldState = { ...createWorld(SMOKE_SEED, cfg), paused: false };
    const downAll: SimCommand[] = w0.colonistIds.map((colonistId) => ({
      type: 'debugDamageColonist',
      colonistId,
      amount: DOWNING_AMOUNT,
      damageKind: 'physical',
    }));
    const r1 = stepWorld(w0, downAll, cfg);
    expect(r1.events.filter((e) => e.kind === 'colonyDefeated')).toHaveLength(1);
    expect(r1.world.colonistIds).toEqual(w0.colonistIds);
    expect(r1.world.paused).toBe(false);
    const r2 = stepWorld(r1.world, [], cfg);
    expect(r2.world.tick).toBe(r1.world.tick + 1);
    expect(r2.events.some((e) => e.kind === 'colonyDefeated')).toBe(false);
  });
});

describe('WLD-120 runSim15d (runner contract)', () => {
  it('R1 a no-op policy: every tick simulated, result fields match the final world', () => {
    const out = bench.runSim15d({ seed: SMOKE_SEED, days: DAYS, policy: noop }, cfg);
    const r = out.result;
    expect(r.seed).toBe(SMOKE_SEED);
    expect(r.days).toBe(DAYS);
    expect(r.ticks).toBe(ticksOf(DAYS));
    expect(r.finalTick).toBe(ticksOf(DAYS));
    expect(r.colonists).toBe(cfg.world.colonistCount);
    expect(r.incapacitations).toEqual([]);
    expect(r.commandsIssued).toBe(0);
    expect(r.commandsByType).toEqual({});
    expect(r.commandsRejected).toBe(0);
    expect(r.saveBytes).toBeLessThanOrEqual(B.saveBudgetBytes);
    expectResultMatchesWorld(r, out.world);
  });

  it('R2 the policy runs once per game hour, before the step of tick h x 375, with the world of that moment', () => {
    const calls: number[] = [];
    const spy: Sim15dPolicy = (world) => {
      calls.push(world.tick);
      return world.tick === tph ? [{ type: 'setActiveResearch', nodeId: 'electricCooking' }] : [];
    };
    const out = bench.runSim15d({ seed: SMOKE_SEED, days: DAYS, policy: spy }, cfg);
    expect(calls).toEqual(Array.from({ length: DAYS * hpd }, (_, h) => h * tph));
    expect(out.result.commandsIssued).toBe(1);
    expect(out.result.commandsByType).toEqual({ setActiveResearch: 1 });
    expect(out.world.research.activeId).toBe('electricCooking');
  });

  it('R3 incapacitations are recorded with their tick (commands reach the step of that hour) and the run continues to the end', () => {
    const out = bench.runSim15d({ seed: SMOKE_SEED, days: DAYS, policy: downAtHour2 }, cfg);
    const r = out.result;
    const c1 = out.world.colonistIds[0] as ColonistId;
    // Overhaul R1: only the first transition is pinned — doctors may tend him later and a wake has no event (WLD-170).
    expect(r.incapacitations[0]).toEqual({ tick: 2 * tph, colonistId: c1, causes: ['hpDepleted'] });
    expect(r.zeroIncapacitations).toBe(false);
    expect(r.finalTick).toBe(ticksOf(DAYS));
    expect(r.commandsByType).toEqual({ debugDamageColonist: 1 });
    expectResultMatchesWorld(r, out.world);
  });

  it('R3b WLD-177 a colony defeat (every colonist down at hour 2) does not stop the run', () => {
    const out = bench.runSim15d({ seed: SMOKE_SEED, days: DAYS, policy: downAllAtHour2 }, cfg);
    const r = out.result;
    expect(r.incapacitations.slice(0, cfg.world.colonistCount)).toEqual(
      out.world.colonistIds.map((colonistId) => ({ tick: 2 * tph, colonistId, causes: ['hpDepleted'] })),
    );
    expect(r.zeroIncapacitations).toBe(false);
    expect(r.finalTick).toBe(ticksOf(DAYS));
    expectResultMatchesWorld(r, out.world);
  });

  it('R4 whole-command rejections are counted', () => {
    const bad: Sim15dPolicy = (world) => (world.tick === 0 ? [{ type: 'setSpeed', speed: 999 }] : []);
    const out = bench.runSim15d({ seed: SMOKE_SEED, days: DAYS, policy: bad }, cfg);
    expect(out.result.commandsRejected).toBe(1);
    expect(out.result.commandsIssued).toBe(1);
  });
});

describe('WLD-121 base W2 policy (smoke): deterministic, pure, standard commands only', () => {
  const policy = (): Sim15dPolicy => bench.createBasePolicy(B.policy);

  it('P1 same seed twice -> identical results; another seed -> another result', () => {
    const a = bench.runSim15d({ seed: SMOKE_SEED, days: DAYS, policy: policy() }, cfg);
    const b = bench.runSim15d({ seed: SMOKE_SEED, days: DAYS, policy: policy() }, cfg);
    expect(b.result).toEqual(a.result);
    expect(JSON.stringify(serializeWorld(b.world))).toBe(JSON.stringify(serializeWorld(a.world)));
    const c = bench.runSim15d({ seed: OTHER_SEED, days: DAYS, policy: policy() }, cfg);
    expect(c.result.seed).toBe(OTHER_SEED);
    expect(JSON.stringify(serializeWorld(c.world))).not.toBe(JSON.stringify(serializeWorld(a.world)));
    expectResultMatchesWorld(a.result, a.world);
    expect(a.result.incapacitations).toEqual([]);
    expect(a.result.saveBytes).toBeLessThanOrEqual(B.saveBudgetBytes);
  });

  it('P2 never a debug command or a whole-command rejection; day 1 starts research, the room, buildings and harvesting (no zone: overhaul R0)', () => {
    const r = bench.runSim15d({ seed: SMOKE_SEED, days: DAYS, policy: policy() }, cfg).result;
    const types = Object.keys(r.commandsByType) as SimCommandType[];
    expect(types.filter((t) => t.startsWith('debug'))).toEqual([]);
    expect(r.commandsRejected).toBe(0);
    for (const t of ['setActiveResearch', 'placeBlueprints', 'placeBuilding', 'designateHarvest'] as const) {
      expect(r.commandsByType[t] ?? 0, t).toBeGreaterThan(0);
    }
    expect(r.commandsIssued).toBe(Object.values(r.commandsByType).reduce((a, b) => a + (b ?? 0), 0));
  });

  it('P3 pure: the same world gives the same commands and is not mutated', () => {
    const p = policy();
    const world: WorldState = { ...createWorld(SMOKE_SEED, cfg), paused: false };
    const frozen = JSON.stringify(serializeWorld(world));
    const first = p(world, cfg);
    const second = p(world, cfg);
    expect(second).toEqual(first);
    expect(first.length).toBeGreaterThan(0);
    expect(JSON.stringify(serializeWorld(world))).toBe(frozen);
  });
});

describe('BNC-01 (PR-W3-0.5) hourly power samples of the 15-day bench (smoke) — red until phase 2', () => {
  it('one sample per game hour, right after the step of tick h x 375 (its power balance), day / hour from the calendar', () => {
    const out = bench.runSim15d({ seed: SMOKE_SEED, days: DAYS, policy: noop }, cfg);
    const samples = out.result.powerSamples;
    expect(samples).toHaveLength(DAYS * hpd);

    // The same run by hand: sample getPowerSummary after every step that simulated an hour-boundary tick.
    let world: WorldState = { ...createWorld(SMOKE_SEED, cfg), paused: false };
    const expected: PowerHourSample[] = [];
    for (let step = 0; step < ticksOf(DAYS); step++) {
      const t = world.tick;
      world = stepWorld(world, [], cfg).world;
      if (t % tph === 0) {
        const sum = getPowerSummary(world.map, t, tph, cfg.power, cfg.build);
        const time = getGameTime(t, cfg.world);
        expected.push({ day: time.day, hour: time.hour, stored: sum.stored, capacity: sum.capacity, shedCount: sum.shedCount });
      }
    }
    expect(samples).toEqual(expected);
    expect(samples[0]).toMatchObject({ day: 1, hour: cfg.world.startHour });
  });

  it('the CLI summary over the samples (BENCH_CONFIG.powerWindow, warmup 0) counts every hour and every night hour', () => {
    const samples = bench.runSim15d({ seed: SMOKE_SEED, days: DAYS, policy: noop }, cfg).result.powerSamples;
    expect(samples.length).toBeGreaterThan(0); // regression: an empty sample list must not pass this test vacuously
    const w = B.powerWindow;
    const isNight = (h: number): boolean => h >= w.nightStartHour || h < w.nightEndHour;
    const stats = powerBench.summarizePowerSamples(samples, w);
    expect(stats.samples).toBe(samples.length);
    expect(stats.nightHours).toBe(samples.filter((x) => isNight(x.hour)).length);
    expect(stats.nightOutageHours).toBe(samples.filter((x) => isNight(x.hour) && x.shedCount > 0).length);
  });
});

describe('WLD-120 / 122 timing, verdict, report', () => {
  it('T1 timeSim15d calls now() exactly twice and keeps the deterministic result', () => {
    const stamps = [1000, 1600];
    let calls = 0;
    const now = (): number => stamps[calls++] ?? Number.NaN;
    const run = bench.timeSim15d({ seed: SMOKE_SEED, days: DAYS, policy: noop }, cfg, now);
    expect(calls).toBe(2);
    expect(run.timing.totalMs).toBe(600);
    expect(run.timing.msPerTick).toBeCloseTo(600 / ticksOf(DAYS), 12);
    expect(run.result).toEqual(bench.runSim15d({ seed: SMOKE_SEED, days: DAYS, policy: noop }, cfg).result);
  });

  it('T2 summarize: passes only when every run has zero incapacitations and fits the save budget (WLD-177)', () => {
    const base = bench.runSim15d({ seed: SMOKE_SEED, days: DAYS, policy: noop }, cfg).result;
    const run = (seed: number, over: Partial<Sim15dResult> = {}, msPerTick = 0.1): Sim15dRun => ({
      result: { ...base, seed, ...over },
      timing: { totalMs: msPerTick * base.ticks, msPerTick },
    });
    const downed = [{ tick: 9, colonistId: 'c1', causes: ['starvation'] as const }];
    const ok = [run(1), run(2, {}, 0.3)];
    expect(bench.summarizeSim15d(ok, B)).toEqual({
      passed: true,
      failedSeeds: [],
      totalIncapacitations: 0,
      maxSaveBytes: base.saveBytes,
      worstMsPerTick: 0.3,
    });
    const bad = [
      run(1),
      run(2, { incapacitations: downed, zeroIncapacitations: false, active: base.active - 1 }),
      run(3, { saveBytes: B.saveBudgetBytes + 1 }),
    ];
    expect(bench.summarizeSim15d(bad, B)).toEqual({
      passed: false,
      failedSeeds: [2, 3],
      totalIncapacitations: 1,
      maxSaveBytes: B.saveBudgetBytes + 1,
      worstMsPerTick: 0.1,
    });
    expect(bench.summarizeSim15d([], B).passed).toBe(false);
  });

  it('T3 report: header, one line per run starting with its seed, last line PASS / FAIL; ASCII only', () => {
    const base = bench.runSim15d({ seed: SMOKE_SEED, days: DAYS, policy: noop }, cfg).result;
    const runs: Sim15dRun[] = [
      { result: { ...base, seed: 11 }, timing: { totalMs: 10, msPerTick: 10 / base.ticks } },
      { result: { ...base, seed: 22 }, timing: { totalMs: 20, msPerTick: 20 / base.ticks } },
    ];
    for (const summary of [bench.summarizeSim15d(runs, B), { ...bench.summarizeSim15d(runs, B), passed: false, failedSeeds: [22] }]) {
      const text = bench.formatSim15dReport(runs, summary);
      expect(/^[\x20-\x7e\n]*$/.test(text)).toBe(true);
      const lines = text.trimEnd().split('\n');
      expect(lines).toHaveLength(runs.length + 2);
      expect(lines[1]?.trimStart().startsWith('11')).toBe(true);
      expect(lines[2]?.trimStart().startsWith('22')).toBe(true);
      expect(lines[lines.length - 1]?.startsWith(summary.passed ? 'PASS' : 'FAIL')).toBe(true);
    }
  });
});

describe('BNC-04 (PR-W3-2A) layer 1 runs with raids off (two-layer split) — red until phase 2', () => {
  /** A copy whose first-raid window opens on day 1: with raids on, the first storyteller bucket schedules a raid. */
  const earlyRaid = {
    ...cfg,
    storyteller: { ...cfg.storyteller, firstRaid: { ...cfg.storyteller.firstRaid, fromDay: 1 } },
  };

  it('control: with raids on, stepWorld schedules the first raid at the first storyteller bucket of day 1 (STY-10)', () => {
    let world: WorldState = { ...createWorld(SMOKE_SEED, earlyRaid), paused: false };
    for (let t = 0; t <= cfg.world.hourlyOffsets.storyteller; t++) world = stepWorld(world, [], earlyRaid).world;
    expect(world.storyteller.nextRaidTick).not.toBeNull();
  });

  it('runSim15d overrides raids.enabled with false: no schedule / compose / launch, power samples still collected (STY-02 / 31)', () => {
    expect(earlyRaid.storyteller.raids.enabled).toBe(true);
    const out = bench.runSim15d({ seed: SMOKE_SEED, days: DAYS, policy: noop }, earlyRaid);
    const st = out.world.storyteller;
    expect(st.nextRaidTick).toBeNull();
    expect(st.plannedRaid).toBeNull();
    expect(st.raidsLaunched).toBe(0);
    expect(out.world.combat.raid).toBeNull();
    expect(out.world.combat.enemies).toEqual([]);
    expect(out.world.eventLog.some((e) => e.kind === 'raidWarning' || e.kind === 'raidStarted')).toBe(false);
    expect(st.supplySamples).toHaveLength(Math.min(DAYS * hpd, cfg.storyteller.budget.powerWindowHours));
    expect(out.result.zeroIncapacitations).toBe(true);
  });
});
