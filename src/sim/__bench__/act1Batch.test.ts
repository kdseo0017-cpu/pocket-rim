/**
 * 개편 R8 WRP-30~36 35-day act-1 batch simulator — short configurations only (WRP-35): the verdict / measurement helpers
 * on synthetic inputs, the WRP-31 policy, the WRP-32 relay scene, determinism and the WRP-36 boundary. The full
 * 10 seeds × 35 days run is the script (`npm run sim:act1`), recorded once in the PR body.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { ACT1_BENCH_CONFIG } from '../../data/act1BenchConfig';
import { RAID_PRESET_CONFIG } from '../../data/raidPresetConfig';
import { SIM_CONFIG } from '../../data/worldConfig';
import { FOOD_ITEM_IDS } from '../items/types';
import { createRaidPresetWorld } from '../world';
import type { SimEvent, WorldState } from '../world/types';
import {
  type Act1BatchResult,
  type Act1BenchConfig,
  type Act1Measurements,
  type Act1RelayResult,
  type Act1RunResult,
  buildRelayPreset,
  createAct1Policy,
  findPowerCycleBlocks,
  formatAct1BatchReport,
  hatchFoodCount,
  isStarvationDeadlock,
  judgeAct1Batch,
  runAct1Batch,
  runRelayScenario,
} from './act1Batch';
import { createBasePolicy } from './basePolicy';

const cfg = SIM_CONFIG;
const must = <T,>(v: T | null | undefined): T => {
  if (v === null || v === undefined) throw new Error('missing');
  return v;
};
/** Structural check of the data object against the bench contract (ARCH-01: src/data imports no bench module). */
const B: Act1BenchConfig = ACT1_BENCH_CONFIG;
const H = cfg.world.ticksPerGameHour;
const SEED = B.seeds[0] as number;

// ---------------------------------------------------------------------------
// Synthetic builders
// ---------------------------------------------------------------------------

function measurements(over: Partial<Act1Measurements> = {}): Act1Measurements {
  return {
    startTick: 0,
    finalTick: 0,
    colonistsStart: 3,
    colonistsEnd: 3,
    activeEnd: 3,
    defeats: 0,
    firstDefeatTick: null,
    incapacitations: 0,
    starvationDowns: 0,
    starvationDeadlocks: [],
    hvacFlips: 0,
    powerCycleBlocks: [],
    hvacsEnd: 0,
    enemiesEnd: 0,
    raidWarnings: 0,
    raids: 0,
    raidsEnded: 0,
    joined: 0,
    caravanVisits: 0,
    mustersIssued: 0,
    musterRejected: {},
    dismissesIssued: 0,
    relayWavesLaunched: 0,
    act1CompletedTick: null,
    ...over,
  };
}

function run(seed: number, over: Partial<Act1Measurements> = {}): Act1RunResult {
  const m = measurements(over);
  return { ...m, seed, days: 1, ticks: 0, defeated: m.defeats > 0, survived: m.activeEnd > 0 };
}

function relay(seed: number, completed: boolean, over: Partial<Act1Measurements> = {}): Act1RelayResult {
  return {
    seed,
    control: 'policy',
    assemblyError: null,
    horizonDays: 1,
    relayBuildingId: 1,
    onBatteryNet: true,
    activatedTick: 0,
    poweredAfterActivation: true,
    progressTicks: 0,
    completed,
    completedTick: completed ? 10 : null,
    waves: 0,
    defeated: false,
    measurements: measurements(over),
  };
}

/** A repel-control relay run (WRP-32 completion path) with `waves` relay waves launched. */
function path(seed: number, completed: boolean, waves: number, over: Partial<Act1Measurements> = {}): Act1RelayResult {
  return { ...relay(seed, completed, over), control: 'repel', waves };
}

const WAVES = cfg.storyteller.relay.waves.length;

function event(kind: 'raidWarning' | 'raidEnded', tick: number): SimEvent {
  if (kind === 'raidWarning') {
    return {
      id: 1,
      tick,
      kind,
      causeKey: 'combat',
      payload: { raidId: 2, source: 'detector', arrivalTick: tick + H, enemyCount: 6 },
    };
  }
  return { id: 2, tick, kind, causeKey: 'combat', payload: { raidId: 2, outcome: 'repelled' } } as SimEvent;
}

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

describe('WRP-30~33 act-1 bench config (pinned once here)', () => {
  it('[F] 35 days; [T] relay horizon 6 days, cycleFlips 4; 10 distinct uint32 seeds', () => {
    expect(B.days).toBe(35);
    expect(B.relay.horizonDays).toBe(6);
    expect(B.cycleFlips).toBe(4);
    expect(B.seeds).toHaveLength(10);
    expect(new Set(B.seeds).size).toBe(10);
    for (const seed of B.seeds) expect(seed === seed >>> 0, String(seed)).toBe(true);
  });

  it('WRP-31 muster = combat power switch off + evacuate non-combatants; the policy is the sim:15d one', () => {
    expect(B.muster).toEqual({ combatPowerSwitch: false, evacuateNonCombatants: true });
    expect(B.policy.researchOrder.length).toBeGreaterThan(0);
  });

  it('WRP-32 relay = one latch building whose required research is the added node', () => {
    const kind = B.relay.building.kind;
    expect(cfg.build.buildings[kind].latchActivation).toBe(true);
    expect(cfg.build.buildings[kind].requiredResearch).toBe(B.relay.researchNode);
    const preset = buildRelayPreset(SEED, B);
    expect(preset.seed).toBe(SEED);
    expect(preset.research).toContain(B.relay.researchNode);
    expect(preset.base.buildings.filter((b) => b.kind === kind)).toHaveLength(1);
    // the source preset is untouched
    expect(RAID_PRESET_CONFIG.base.buildings.some((b) => b.kind === kind)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Measurement helpers
// ---------------------------------------------------------------------------

describe('WRP-33 starvation deadlock (hatch food > 0 when a colonist falls from starvation)', () => {
  it('hatchFoodCount sums only FOOD_ITEM_IDS units of the hatch storage', () => {
    const storage = { wood: 50, stone: 7, steel: 0, parts: 3, simpleMeal: 2, rice: 5, textile: 9 } as WorldState['storage'];
    expect(hatchFoodCount(storage)).toBe(7);
    const none = { wood: 1, stone: 1, steel: 1, parts: 1 } as WorldState['storage'];
    expect(hatchFoodCount(none)).toBe(0);
    const all = Object.fromEntries(FOOD_ITEM_IDS.map((id) => [id, 1])) as unknown as WorldState['storage'];
    expect(hatchFoodCount(all)).toBe(FOOD_ITEM_IDS.length);
  });

  it('deadlock only when starvation is among the causes and the hatch holds food', () => {
    expect(isStarvationDeadlock(['starvation'], 1)).toBe(true);
    expect(isStarvationDeadlock(['hpDepleted', 'starvation'], 3)).toBe(true);
    expect(isStarvationDeadlock(['starvation'], 0)).toBe(false);
    expect(isStarvationDeadlock(['hpDepleted'], 5)).toBe(false);
    expect(isStarvationDeadlock(['exhaustion'], 5)).toBe(false);
  });
});

describe('WRP-33 power cycle block (cycleFlips hvac flips inside one game hour)', () => {
  const N = B.cycleFlips;
  const flipsAt = (buildingId: number, ticks: readonly number[]) => ticks.map((tick) => ({ tick, buildingId }));

  it('N flips of one hvac within the hour = one block at the N-th flip', () => {
    const ticks = Array.from({ length: N }, (_, k) => 100 + k * 25);
    expect(findPowerCycleBlocks(flipsAt(7, ticks), H, N)).toEqual([{ tick: ticks[N - 1], buildingId: 7, flips: N }]);
  });

  it('N − 1 flips, or N flips spread beyond one hour, are no block', () => {
    expect(findPowerCycleBlocks(flipsAt(7, Array.from({ length: N - 1 }, (_, k) => k * 25)), H, N)).toEqual([]);
    const spread = Array.from({ length: N }, (_, k) => k * Math.ceil(H / (N - 1)));
    expect(findPowerCycleBlocks(flipsAt(7, spread), H, N)).toEqual([]);
  });

  it('the window is (latest − hour, latest]: a flip exactly one hour older drops out', () => {
    const step = H / (N - 1);
    const ticks = Array.from({ length: N }, (_, k) => Math.round(k * step));
    expect(ticks[N - 1]! - ticks[0]!).toBe(H);
    expect(findPowerCycleBlocks(flipsAt(3, ticks), H, N)).toEqual([]);
    const inside = [...ticks.slice(0, N - 1), H - 1];
    expect(findPowerCycleBlocks(flipsAt(3, inside), H, N)).toHaveLength(1);
  });

  it('flips of different hvacs never add up; 2N flips of one hvac in an hour = 2 blocks (window restarts)', () => {
    const mixed = Array.from({ length: 2 * (N - 1) }, (_, k) => ({ tick: k * 10, buildingId: k % 2 }));
    expect(findPowerCycleBlocks(mixed, H, N)).toEqual([]);
    const many = flipsAt(9, Array.from({ length: 2 * N }, (_, k) => k * 10));
    expect(findPowerCycleBlocks(many, H, N).map((b) => b.tick)).toEqual([(N - 1) * 10, (2 * N - 1) * 10]);
  });

  it('input order does not matter (processed by tick)', () => {
    const ticks = Array.from({ length: N }, (_, k) => 50 + k * 30);
    const reversed = flipsAt(4, [...ticks].reverse());
    expect(findPowerCycleBlocks(reversed, H, N)).toEqual(findPowerCycleBlocks(flipsAt(4, ticks), H, N));
  });
});

describe('WRP-34 verdict', () => {
  it('passes with no deadlock, no cycle block and EVERY repel-control run completed after every scheduled wave', () => {
    const v = judgeAct1Batch([run(1), run(2)], [relay(1, false), relay(2, false)], [path(1, true, WAVES), path(2, true, WAVES)], WAVES);
    expect(v).toEqual({
      passed: true,
      starvationDeadlocks: 0,
      powerCycleBlocks: 0,
      relayRuns: 2,
      relayCompletions: 0,
      relayPathRuns: 2,
      relayPathCompletions: 2,
      failedSeeds: [],
      relayFailedSeeds: [],
    });
  });

  it('R8 검수 B1: one incomplete repel-control seed fails the gate (no randomness left — a structural defect)', () => {
    const paths = [path(1, true, WAVES), path(2, false, 1), path(3, true, WAVES)];
    const v = judgeAct1Batch([run(1)], [], paths, WAVES);
    expect(v.relayPathCompletions).toBe(2);
    expect(v.passed).toBe(false);
  });

  it('a completion with fewer launched waves than scheduled is no completion path (R7 B1)', () => {
    expect(judgeAct1Batch([run(1)], [], [path(1, true, WAVES - 1)], WAVES).passed).toBe(false);
  });

  it('the policy-control relay result is reported, never judged (balance — OQ-336)', () => {
    const v = judgeAct1Batch([run(1)], [relay(1, false, { defeats: 1 })], [path(1, true, WAVES)], WAVES);
    expect(v.passed).toBe(true);
    expect(v.relayCompletions).toBe(0);
    expect(judgeAct1Batch([run(1)], [relay(1, true)], [path(1, false, WAVES)], WAVES).passed).toBe(false);
  });

  it('a deadlock or a cycle block in a 35-day run fails and names the seed', () => {
    const deadlock = run(5, { starvationDeadlocks: [{ tick: 9, colonistId: 'c1', hatchFood: 3 }] });
    const block = run(6, { powerCycleBlocks: [{ tick: 9, buildingId: 2, flips: B.cycleFlips }] });
    const v = judgeAct1Batch([run(1), deadlock, block], [], [path(1, true, WAVES)], WAVES);
    expect(v.passed).toBe(false);
    expect(v.starvationDeadlocks).toBe(1);
    expect(v.powerCycleBlocks).toBe(1);
    expect(v.failedSeeds).toEqual([5, 6]);
  });

  it('a deadlock or a cycle block in a relay run (either control) also fails (interpretation ⑤)', () => {
    const blocked = { powerCycleBlocks: [{ tick: 1, buildingId: 2, flips: B.cycleFlips }] };
    const v = judgeAct1Batch([run(1)], [relay(1, false, blocked)], [path(1, true, WAVES)], WAVES);
    expect(v.passed).toBe(false);
    expect(v.relayFailedSeeds).toEqual([1]);
    const w = judgeAct1Batch([run(1)], [], [path(2, true, WAVES, blocked)], WAVES);
    expect(w.passed).toBe(false);
    expect(w.relayFailedSeeds).toEqual([2]);
  });

  it('fails when no repel run completes, when there is no run or no repel run, and when a repel preset did not assemble', () => {
    expect(judgeAct1Batch([run(1)], [], [path(1, false, WAVES)], WAVES).passed).toBe(false);
    expect(judgeAct1Batch([], [], [path(1, true, WAVES)], WAVES).passed).toBe(false);
    expect(judgeAct1Batch([run(1)], [], [], WAVES).passed).toBe(false);
    // an unassembled seed silently shrinking the 10-seed batch is a failure, not a skip (R8 검수 B1)
    const broken: Act1RelayResult = { ...path(3, false, 0), assemblyError: 'blockedTile', measurements: null };
    const v = judgeAct1Batch([run(1)], [], [broken, path(4, true, WAVES)], WAVES);
    expect(v.relayPathRuns).toBe(1);
    expect(v.passed).toBe(false);
  });

  it('balance numbers (defeat, survival) are reported, never judged (OQ-336)', () => {
    const lost = run(1, { defeats: 3, firstDefeatTick: 100, activeEnd: 0 });
    expect(judgeAct1Batch([lost], [], [path(1, true, WAVES)], WAVES).passed).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// WRP-31 policy
// ---------------------------------------------------------------------------

describe('WRP-31 policy: base policy hourly + muster on a raid warning, dismiss after the raid end', () => {
  const policy = createAct1Policy(B.policy, B.muster);
  const preset = createRaidPresetWorld(cfg, RAID_PRESET_CONFIG);
  /** A tick inside the hour (the base policy is silent). */
  const offHour: WorldState = { ...preset, tick: preset.tick + 1 };
  const active = (w: WorldState): WorldState => ({ ...w, battleFormation: { ...w.battleFormation, active: true } });
  const MUSTER = { type: 'musterBattleFormation', combatPowerSwitch: false, evacuateNonCombatants: true } as const;

  it('no event, off the hour → no Command', () => {
    expect(offHour.tick % H).not.toBe(0);
    expect(policy(offHour, [], cfg)).toEqual([]);
  });

  it('a raidWarning in the previous step → muster (switch off, evacuate) while the formation is inactive', () => {
    expect(policy(offHour, [event('raidWarning', offHour.tick - 1)], cfg)).toEqual([MUSTER]);
  });

  it('개편 R7: a 24h sign / radar warning does not muster (only the detector alert does)', () => {
    for (const source of ['sign', 'radar'] as const) {
      const early = { ...event('raidWarning', 7), payload: { raidId: 2, source, arrivalTick: 7 + 24 * H, enemyCount: 6 } } as SimEvent;
      expect(policy(offHour, [early], cfg)).toEqual([]);
    }
  });

  it('already mustered → a further warning issues nothing', () => {
    expect(policy(active(offHour), [event('raidWarning', offHour.tick - 1)], cfg)).toEqual([]);
  });

  it('a raidEnded while mustered → dismiss; while not mustered → nothing', () => {
    expect(policy(active(offHour), [event('raidEnded', offHour.tick - 1)], cfg)).toEqual([{ type: 'dismissBattleFormation' }]);
    expect(policy(offHour, [event('raidEnded', offHour.tick - 1)], cfg)).toEqual([]);
  });

  it('a raid ending in the same step as the next warning keeps the formation', () => {
    const both = [event('raidEnded', offHour.tick - 1), event('raidWarning', offHour.tick - 1)];
    expect(policy(active(offHour), both, cfg)).toEqual([]);
    expect(policy(offHour, both, cfg)).toEqual([MUSTER]);
  });

  it('on the hour the WLD-121 base policy output follows the muster, unchanged', () => {
    expect(preset.tick % H).toBe(0);
    const base = createBasePolicy(B.policy)(preset, cfg);
    expect(policy(preset, [], cfg)).toEqual(base);
    expect(policy(preset, [event('raidWarning', preset.tick - 1)], cfg)).toEqual([MUSTER, ...base]);
  });
});

// ---------------------------------------------------------------------------
// Short batch: determinism, relay scene, report
// ---------------------------------------------------------------------------

describe('WRP-30 / 32 / 35 short batch (1 seed × 1 day + relay 1 day)', () => {
  const options = { seeds: [SEED], days: 1, relayHorizonDays: 1 } as const;
  let a: Act1BatchResult;
  let b: Act1BatchResult;
  let clockCalls = 0;
  beforeAll(() => {
    a = runAct1Batch(options, cfg, B);
    b = runAct1Batch(options, cfg, B, () => {
      clockCalls += 1;
      return clockCalls * 1000;
    });
  }, 120_000);

  it('determinism: the same input gives the same result; the injected clock is read exactly twice', () => {
    expect(a.elapsedMs).toBe(0);
    expect(clockCalls).toBe(2);
    expect(b.elapsedMs).toBe(1000);
    expect({ ...b, elapsedMs: 0 }).toEqual(a);
  });

  it('a 35-day-style run covers days × 24 h × ticksPerGameHour ticks from createWorld', () => {
    const r = a.runs[0]!;
    const ticks = options.days * cfg.world.hoursPerGameDay * H;
    expect(r.seed).toBe(SEED);
    expect(r.ticks).toBe(ticks);
    expect(r.startTick).toBe(0);
    expect(r.finalTick).toBe(ticks);
    expect(r.colonistsStart).toBe(cfg.world.colonistCount);
    expect(r.colonistsEnd).toBe(r.colonistsStart + r.joined);
    expect(r.survived).toBe(r.activeEnd > 0);
    expect(r.defeated).toBe(r.defeats > 0);
    expect(r.starvationDeadlocks.length).toBeLessThanOrEqual(r.starvationDowns);
  });

  it('WRP-32: the relay is on the battery net, activated on the first step and powered by that power step', () => {
    const relayRun = a.relays[0]!;
    expect(relayRun.assemblyError).toBeNull();
    const start = createRaidPresetWorld(cfg, buildRelayPreset(SEED, B));
    // the preset tick is a 25-tick realtime power step, so the first step evaluates the relay's power
    const { ticksPerStep, offsets } = cfg.world.realtime;
    expect(start.tick % ticksPerStep).toBe(offsets.power);
    expect(relayRun.relayBuildingId).not.toBeNull();
    expect(start.map.buildingsById[relayRun.relayBuildingId!]?.kind).toBe(B.relay.building.kind);
    expect(relayRun.onBatteryNet).toBe(true);
    expect(relayRun.activatedTick).toBe(start.tick);
    expect(relayRun.poweredAfterActivation).toBe(true);
    expect(relayRun.progressTicks).toBeGreaterThan(0);
    expect(relayRun.measurements?.finalTick).toBe(start.tick + options.relayHorizonDays * cfg.world.hoursPerGameDay * H);
  });

  it('WRP-31 in the relay scene: the preset warning musters (accepted — the preset has a locker), a raid end dismisses', () => {
    const m = a.relays[0]!.measurements!;
    expect(m.raidWarnings).toBeGreaterThan(0);
    expect(m.mustersIssued).toBeGreaterThan(0);
    expect(m.musterRejected).toEqual({});
    if (m.raidsEnded > 0) expect(m.dismissesIssued).toBeGreaterThan(0);
    expect(m.dismissesIssued).toBeLessThanOrEqual(m.raidsEnded);
  });

  it('the report has one line per run / relay and the verdict line, ASCII only (ARCH-17)', () => {
    const text = formatAct1BatchReport(a, cfg);
    expect(/^[\x20-\x7e\n]*$/.test(text)).toBe(true);
    expect(text).toMatch(new RegExp(`^${a.verdict.passed ? 'PASS' : 'FAIL'} runs=1 `, 'm'));
    // one 35-day line, one policy relay line, one repel relay line
    expect(text.split('\n').filter((line) => line.startsWith(String(SEED)))).toHaveLength(3);
  });

  it('WRP-32 repel control: the same relay scene with every raider repelled on sight (no defeat)', () => {
    const p = a.relayPaths[0]!;
    expect(p.control).toBe('repel');
    expect(p.assemblyError).toBeNull();
    expect(p.defeated).toBe(false);
    expect(p.measurements?.enemiesEnd).toBe(0);
  });
});

describe('WRP-32 / 34 completion path (repel control, 3 days ⊃ 60 h)', () => {
  it('waves 1·2·3 launch and act 1 completes after 60 powered hours, only after the last scheduled wave', () => {
    const p = runRelayScenario(SEED, 3, cfg, B, 'repel');
    expect(p.assemblyError).toBeNull();
    expect(p.completed).toBe(true);
    expect(p.waves).toBeGreaterThanOrEqual(WAVES);
    const target = cfg.storyteller.relay.progressHours * H;
    expect(p.progressTicks).toBe(target);
    expect(must(p.completedTick) - must(p.activatedTick)).toBeGreaterThanOrEqual(target);
    expect(p.defeated).toBe(false);
    expect(judgeAct1Batch([run(1)], [], [p], WAVES).relayPathCompletions).toBe(1);
  }, 120_000);
});

// ---------------------------------------------------------------------------
// WRP-36 boundary
// ---------------------------------------------------------------------------

const GAME_SOURCES = import.meta.glob(
  ['../../**/*.ts', '../../**/*.tsx', '!../../**/*.test.ts', '!../../**/*.test.tsx', '!../../sim/__bench__/**', '!../../data/**'],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;

describe('WRP-36 game code never imports the bench', () => {
  it('no src file outside src/sim/__bench__ and src/data imports a __bench__ module', () => {
    const paths = Object.keys(GAME_SOURCES);
    expect(paths.length).toBeGreaterThan(50);
    const offenders = Object.entries(GAME_SOURCES)
      .filter(([, text]) => /(?:from|import)\s*['"][^'"]*__bench__[^'"]*['"]/.test(text))
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });
});
