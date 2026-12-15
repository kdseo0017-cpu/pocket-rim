/**
 * PR-W3-2A storyteller (docs/spec/storyteller.md STY-01~50, §7 draw order). Every expected value is derived from
 * STORYTELLER_CONFIG / COMBAT_CONFIG / BUILD_CONFIG / WORLD_CONFIG and from explicit rng draws in the §7 order (the
 * draw-order oracle), except the [F]/[T] pins in the first describe.
 */
import { describe, expect, it } from 'vitest';
import { BUILD_CONFIG } from '../../data/buildConfig';
import { COMBAT_CONFIG } from '../../data/combatConfig';
import { STORYTELLER_CONFIG } from '../../data/storytellerConfig';
import { SIM_CONFIG } from '../../data/worldConfig';
import { blankRows, deepFreeze, makeMap, withBuilding, withStructures } from '../map/testHelpers';
import type { BuildingKindId, MapState, ResourceAmounts, StructureKind } from '../map/types';
import { createRng, nextChance, nextFloat, nextInt } from '../rng';
import type { RngState } from '../rng/types';
import {
  applyCommanderVariant,
  averageSupply,
  composeRaid,
  composeWaveKinds,
  computeBaseAssets,
  computeRaidBudget,
  createStorytellerState,
  getStorytellerDay,
  launchPlannedRaid,
  rollRaidWarnings,
  runStorytellerHour,
  scheduleNextRaid,
  appendSupplySample,
} from './index';
import { ENEMY_LINE_ORDER } from './types';
import type { PlannedRaid, StorytellerConfig, StorytellerDeps, StorytellerHourInput, StorytellerState } from './types';

const cfg = STORYTELLER_CONFIG;
const cal = SIM_CONFIG.world;
const deps: StorytellerDeps = { config: cfg, combatConfig: COMBAT_CONFIG, buildConfig: BUILD_CONFIG, calendar: cal };
const depsWith = (patch: Partial<StorytellerConfig>): StorytellerDeps => ({ ...deps, config: { ...cfg, ...patch } });
const DISABLED = depsWith({ raids: { enabled: false } });

const HOUR = cal.ticksPerGameHour;
const DAY = cal.ticksPerGameHour * cal.hoursPerGameDay;
/** Tick of `day` 00:00 (WLD-16: day 1 starts at startHour). */
const dayStart = (day: number): number => ((day - 1) * cal.hoursPerGameDay - cal.startHour) * HOUR;
const BUCKET = SIM_CONFIG.world.hourlyOffsets.storyteller;
/** First storyteller bucket at or after `tick`. */
const bucketAtOrAfter = (tick: number): number => tick + ((((BUCKET - tick) % HOUR) + HOUR) % HOUR);
const FIRST_END = dayStart(cfg.firstRaid.toDay + 1);
const LEAD = cfg.compose.leadHours * HOUR;

const EMPTY_MAP: MapState = makeMap(blankRows(12, 8));
const rngs = (n: number): RngState[] => Array.from({ length: n }, (_, i) => createRng(1000 + i * 7919));
const input = (tick: number, patch: Partial<StorytellerHourInput> = {}): StorytellerHourInput =>
  deepFreeze({ tick, supply: 0, colonists: 3, map: EMPTY_MAP, ...patch });
const state = (patch: Partial<StorytellerState> = {}): StorytellerState => deepFreeze({ ...createStorytellerState(), ...patch });
const floats = (rng: RngState, n: number): { values: number[]; rng: RngState } => {
  const values: number[] = [];
  let r = rng;
  for (let i = 0; i < n; i++) {
    const d = nextFloat(r);
    values.push(d.value);
    r = d.rng;
  }
  return { values, rng: r };
};
const uniform = (range: { min: number; max: number }, f: number): number => range.min + f * (range.max - range.min);
/** STY-20 oracle: radar h then detector s, both clamped to the compose tick. */
const warningsOracle = (arrival: number, composeTick: number, rng: RngState) => {
  const { values, rng: after } = floats(rng, 2);
  const h = uniform(cfg.warnings.radarLeadHours, values[0]!);
  const s = uniform(cfg.warnings.detectorLeadRealSeconds, values[1]!);
  return {
    radarWarningTick: Math.max(composeTick, arrival - Math.floor(h * HOUR)),
    detectorWarningTick: Math.max(composeTick, arrival - Math.floor(s * cal.ticksPerRealSecond1x)),
    rng: after,
  };
};
const unitCost = (kind: keyof typeof COMBAT_CONFIG.enemies): number =>
  COMBAT_CONFIG.enemies[kind].baseEhp * cfg.composition.unitCostPerEhp;
const assetValue = (cost: ResourceAmounts): number =>
  Object.entries(cost).reduce((sum, [r, n]) => sum + (n ?? 0) * cfg.budget.assetValuePerResource[r as keyof typeof cfg.budget.assetValuePerResource], 0);

// ---------------------------------------------------------------------------------------------------------------------

describe('STY §6 config spec (the only place these values are pinned)', () => {
  it('[F] / [T] values', () => {
    expect(cfg).toEqual({
      raids: { enabled: true },
      firstRaid: { fromDay: 2, toDay: 3, count: { min: 1, max: 2 }, kind: 'vagrantRaider' },
      trackB: { mtbDays: 6, minRestDays: 3 },
      compose: { leadHours: 8 },
      warnings: { detectorLeadRealSeconds: { min: 30, max: 60 }, radarLeadHours: { min: 6, max: 8 } },
      budget: {
        base: 150,
        perColonist: 40,
        perDay: 8,
        perAssetValue: 0.08,
        perAvgSupply: 3,
        variance: 0.12,
        powerWindowHours: 72,
        assetValuePerResource: { wood: 1, stone: 1, steel: 2, parts: 10, textile: 1 },
      },
      composition: {
        unitCostPerEhp: 1,
        lineShares: { shooter: 0.6, assault: 0.25, support: 0.15 },
        lineKinds: { shooter: 'raiderShooter', assault: 'raiderAssault', support: 'raiderSupport' },
        minUnits: 1,
        maxUnits: 12,
        commander: { minWaveSize: 3, waveChance: 0.5, kind: 'raiderCommander' },
      },
    });
  });

  it('config premises: compose lead >= radar max lead, shares sum to 1, line kinds belong to their line, commander kind is a commander', () => {
    expect(cfg.compose.leadHours).toBeGreaterThanOrEqual(cfg.warnings.radarLeadHours.max);
    expect(Object.values(cfg.composition.lineShares).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    for (const line of ENEMY_LINE_ORDER) expect(COMBAT_CONFIG.enemies[cfg.composition.lineKinds[line]].line).toBe(line);
    expect(COMBAT_CONFIG.enemies[cfg.composition.commander.kind].commander).toBe(true);
    expect(COMBAT_CONFIG.enemies[cfg.firstRaid.kind].commander).toBe(false);
    expect(ENEMY_LINE_ORDER).toEqual(['shooter', 'assault', 'support']);
    expect(SIM_CONFIG.storyteller).toBe(cfg);
  });
});

describe('STY-01 / 10~12 / 31 schedule', () => {
  it('STY-01 initial state', () => {
    expect(createStorytellerState()).toEqual({
      nextRaidTick: null,
      plannedRaid: null,
      raidsLaunched: 0,
      lastRaidEndedTick: null,
      supplySamples: [],
    });
  });

  it('calendar day (WLD-16): day 1 starts at tick 0 = startHour', () => {
    expect(getStorytellerDay(0, cal)).toBe(1);
    expect(getStorytellerDay(dayStart(2) - 1, cal)).toBe(1);
    expect(getStorytellerDay(dayStart(2), cal)).toBe(2);
    expect(getStorytellerDay(dayStart(4) - 1, cal)).toBe(3);
    expect(getStorytellerDay(dayStart(4), cal)).toBe(4);
  });

  it('STY-31 samples: append, keep the last powerWindowHours, mean (0 for none)', () => {
    expect(appendSupplySample([], 5, cfg)).toEqual([5]);
    const full = Array.from({ length: cfg.budget.powerWindowHours }, (_, i) => i);
    const next = appendSupplySample(deepFreeze(full), 99, cfg);
    expect(next).toHaveLength(cfg.budget.powerWindowHours);
    expect(next[0]).toBe(1);
    expect(next[next.length - 1]).toBe(99);
    expect(averageSupply([])).toBe(0);
    expect(averageSupply([2, 4, 9])).toBe(5);
  });

  it('STY-03 ① every bucket appends the supply sample, raids enabled or not', () => {
    const tick = bucketAtOrAfter(0);
    for (const d of [deps, DISABLED]) {
      expect(runStorytellerHour(state(), input(tick, { supply: 7 }), createRng(1), d).state.supplySamples).toEqual([7]);
    }
  });

  it('STY-10 day 1: no schedule and no rng draw', () => {
    const rng = createRng(42);
    for (let tick = bucketAtOrAfter(0); tick < dayStart(2); tick += HOUR) {
      const step = runStorytellerHour(state(), input(tick), rng, deps);
      expect(step.state.nextRaidTick, `tick ${tick}`).toBeNull();
      expect(step.state.plannedRaid).toBeNull();
      expect(step.rng).toEqual(rng);
    }
  });

  it('STY-10 first day-2 bucket: nextRaidTick = t + floor(f × (end(toDay) − t)) with one draw', () => {
    const t = bucketAtOrAfter(dayStart(cfg.firstRaid.fromDay));
    expect(t).toBe(dayStart(2) + BUCKET); // 2일차 00:48
    // a seed whose arrival is beyond the compose lead (so this bucket only schedules)
    const rng = rngs(200).find((r) => t + Math.floor(nextFloat(r).value * (FIRST_END - t)) - LEAD > t)!;
    const f = nextFloat(rng);
    const step = runStorytellerHour(state(), input(t), rng, deps);
    expect(step.state.nextRaidTick).toBe(t + Math.floor(f.value * (FIRST_END - t)));
    expect(step.state.plannedRaid).toBeNull();
    expect(step.rng).toEqual(f.rng);
  });

  it('STY-10 the first raid always lands in [day-2 first bucket, end of toDay)', () => {
    const t = bucketAtOrAfter(dayStart(cfg.firstRaid.fromDay));
    for (const rng of rngs(200)) {
      const s = runStorytellerHour(state(), input(t), rng, deps).state;
      const arrival = s.nextRaidTick ?? s.plannedRaid?.arrivalTick;
      expect(arrival).not.toBeUndefined();
      expect(arrival!).toBeGreaterThanOrEqual(t);
      expect(arrival!).toBeLessThan(FIRST_END);
    }
  });

  it('STY-10 old save past toDay (v10 → v11): the window is at least one game day ahead', () => {
    const t = bucketAtOrAfter(dayStart(7));
    const rng = createRng(7);
    const f = nextFloat(rng).value;
    const s = runStorytellerHour(state(), input(t), rng, deps).state;
    const arrival = s.nextRaidTick ?? s.plannedRaid?.arrivalTick;
    expect(arrival).toBe(t + Math.floor(f * DAY));
  });

  it('STY-02 disabled: no schedule, no compose, no draw (samples still kept)', () => {
    const t = bucketAtOrAfter(dayStart(2));
    const rng = createRng(3);
    const step = runStorytellerHour(state(), input(t), rng, DISABLED);
    expect(step.state.nextRaidTick).toBeNull();
    expect(step.rng).toEqual(rng);
    const scheduled = state({ nextRaidTick: t + 10 });
    const s2 = runStorytellerHour(scheduled, input(t), rng, DISABLED);
    expect(s2.state.plannedRaid).toBeNull();
    expect(s2.state.nextRaidTick).toBe(t + 10);
    expect(s2.rng).toEqual(rng);
  });

  it('STY-10 is the first raid only: after a launch, a null nextRaidTick is not re-scheduled by the bucket', () => {
    const t = bucketAtOrAfter(dayStart(4));
    const rng = createRng(9);
    const step = runStorytellerHour(state({ raidsLaunched: 1 }), input(t), rng, deps);
    expect(step.state.nextRaidTick).toBeNull();
    expect(step.rng).toEqual(rng);
  });

  it('STY-12 compose only once tick >= nextRaidTick − leadHours × ticksPerGameHour', () => {
    const t = bucketAtOrAfter(dayStart(12));
    const rng = createRng(11);
    const early = runStorytellerHour(state({ nextRaidTick: t + LEAD + 1, raidsLaunched: 1 }), input(t), rng, deps);
    expect(early.state.plannedRaid).toBeNull();
    expect(early.state.nextRaidTick).toBe(t + LEAD + 1);
    expect(early.rng).toEqual(rng);
    const due = runStorytellerHour(state({ nextRaidTick: t + LEAD, raidsLaunched: 1 }), input(t), rng, deps);
    expect(due.state.nextRaidTick).toBeNull();
    expect(due.state.plannedRaid?.arrivalTick).toBe(t + LEAD);
    expect(due.state.plannedRaid?.raidId).toBe(2);
  });

  it('§4-3 the same bucket can schedule the first raid and compose it', () => {
    const t = bucketAtOrAfter(dayStart(2));
    const rng = rngs(400).find((r) => Math.floor(nextFloat(r).value * (FIRST_END - t)) <= LEAD)!;
    expect(rng).toBeDefined();
    const s = runStorytellerHour(state(), input(t), rng, deps).state;
    expect(s.nextRaidTick).toBeNull();
    expect(s.plannedRaid?.arrivalTick).toBe(t + Math.floor(nextFloat(rng).value * (FIRST_END - t)));
  });

  it('STY-11 next interval: days = minRest + f × 2 × (mtb − minRest), one draw at the end tick', () => {
    const end = 123_457;
    const rng = createRng(5);
    const f = nextFloat(rng);
    const { mtbDays, minRestDays } = cfg.trackB;
    const step = scheduleNextRaid(state({ raidsLaunched: 1 }), end, rng, deps);
    expect(step.state.nextRaidTick).toBe(end + Math.floor((minRestDays + f.value * 2 * (mtbDays - minRestDays)) * DAY));
    expect(step.state.lastRaidEndedTick).toBe(end);
    expect(step.rng).toEqual(f.rng);
    for (const r of rngs(100)) {
      const next = scheduleNextRaid(state({ raidsLaunched: 1 }), end, r, deps).state.nextRaidTick!;
      expect(next).toBeGreaterThanOrEqual(end + minRestDays * DAY);
      expect(next).toBeLessThan(end + (2 * mtbDays - minRestDays) * DAY);
    }
  });

  it('STY-11 disabled: unchanged, no draw', () => {
    const rng = createRng(5);
    const s = state({ raidsLaunched: 1 });
    expect(scheduleNextRaid(s, 1000, rng, DISABLED)).toEqual({ state: s, rng });
  });
});

describe('STY-20 warnings', () => {
  it('radar h ∈ [6, 8) game hours then detector s ∈ [30, 60) real seconds, two draws in that order', () => {
    const arrival = 200_000;
    const composeTick = arrival - LEAD;
    for (const rng of rngs(50)) {
      const got = rollRaidWarnings(arrival, composeTick, rng, deps);
      const want = warningsOracle(arrival, composeTick, rng);
      expect(got).toEqual(want);
      expect(arrival - got.radarWarningTick).toBeGreaterThan(cfg.warnings.radarLeadHours.min * HOUR - 1);
      expect(arrival - got.radarWarningTick).toBeLessThanOrEqual(cfg.warnings.radarLeadHours.max * HOUR);
      expect(arrival - got.detectorWarningTick).toBeGreaterThan(cfg.warnings.detectorLeadRealSeconds.min * cal.ticksPerRealSecond1x - 1);
      expect(arrival - got.detectorWarningTick).toBeLessThanOrEqual(cfg.warnings.detectorLeadRealSeconds.max * cal.ticksPerRealSecond1x);
    }
  });

  it('warnings never precede the compose tick', () => {
    const arrival = 50_000;
    const composeTick = arrival - 100;
    const got = rollRaidWarnings(arrival, composeTick, createRng(8), deps);
    expect(got.radarWarningTick).toBe(composeTick);
    expect(got.detectorWarningTick).toBe(composeTick);
  });
});

describe('STY-30~32 assets and budget', () => {
  it('STY-30 empty map → 0; roofs (no cost) → 0; only completed things count', () => {
    expect(computeBaseAssets(EMPTY_MAP, BUILD_CONFIG, cfg)).toBe(0);
    expect(computeBaseAssets(withStructures(EMPTY_MAP, [['roof', 1, 1], ['roof', 2, 1]]), BUILD_CONFIG, cfg)).toBe(0);
  });

  it('STY-30 structures and buildings: Σ cost[r] × assetValuePerResource[r]', () => {
    const structures: [StructureKind, number, number][] = [
      ['wall', 1, 1],
      ['wall', 2, 1],
      ['door', 3, 1],
      ['floor', 1, 3],
      ['wire', 2, 3],
    ];
    const kinds: BuildingKindId[] = ['battery'];
    let map = withStructures(EMPTY_MAP, structures);
    map = withBuilding(map, 'battery', 6, 4);
    const expected =
      structures.reduce((sum, [kind]) => sum + assetValue(BUILD_CONFIG.structures[kind].cost), 0) +
      kinds.reduce((sum, kind) => sum + assetValue(BUILD_CONFIG.buildings[kind].cost), 0);
    expect(expected).toBeGreaterThan(0);
    expect(computeBaseAssets(map, BUILD_CONFIG, cfg)).toBeCloseTo(expected, 9);
  });

  it('STY-30 defence structures (defense: true) are excluded', () => {
    const defence = (Object.keys(BUILD_CONFIG.structures) as StructureKind[]).filter((k) => BUILD_CONFIG.structures[k].defense === true);
    expect(defence).toEqual(['sandbag', 'barricade', 'rampartWood', 'rampartStone', 'rampartSteel', 'gateWood', 'gateStone', 'gateSteel']);
    const map = withStructures(EMPTY_MAP, defence.map((k, i) => [k, i + 1, 2] as [StructureKind, number, number]));
    expect(computeBaseAssets(map, BUILD_CONFIG, cfg)).toBe(0);
    const withWall = withStructures(map, [['wall', 8, 2]]);
    expect(computeBaseAssets(withWall, BUILD_CONFIG, cfg)).toBeCloseTo(assetValue(BUILD_CONFIG.structures.wall.cost), 9);
  });

  it('STY-32 budget formula × (1 + variance)', () => {
    const b = cfg.budget;
    const inp = { colonists: 5, day: 12, assets: 640, avgSupply: 11 };
    const raw = b.base + 5 * b.perColonist + 12 * b.perDay + 640 * b.perAssetValue + 11 * b.perAvgSupply;
    expect(computeRaidBudget(inp, 0, cfg)).toBeCloseTo(raw, 9);
    expect(computeRaidBudget(inp, 0.1, cfg)).toBeCloseTo(raw * 1.1, 9);
    expect(computeRaidBudget(inp, -b.variance, cfg)).toBeCloseTo(raw * (1 - b.variance), 9);
  });
});

describe('STY-40~42 composition', () => {
  /** STY-41 oracle: largest deficit share × k − count, ties in ENEMY_LINE_ORDER; stop on budget / maxUnits; >= minUnits. */
  const greedyOracle = (budget: number, c: StorytellerConfig): string[] => {
    const counts = { shooter: 0, assault: 0, support: 0 };
    const out: string[] = [];
    let left = budget;
    const pick = (): (typeof ENEMY_LINE_ORDER)[number] => {
      const k = out.length + 1;
      let best = ENEMY_LINE_ORDER[0]!;
      for (const line of ENEMY_LINE_ORDER) {
        if (c.composition.lineShares[line] * k - counts[line] > c.composition.lineShares[best] * k - counts[best]) best = line;
      }
      return best;
    };
    while (out.length < c.composition.maxUnits) {
      const line = pick();
      const kind = c.composition.lineKinds[line];
      const cost = COMBAT_CONFIG.enemies[kind].baseEhp * c.composition.unitCostPerEhp;
      if (left < cost) break;
      left -= cost;
      counts[line] += 1;
      out.push(kind);
    }
    while (out.length < c.composition.minUnits) {
      const line = pick();
      counts[line] += 1;
      out.push(c.composition.lineKinds[line]);
    }
    return out;
  };

  it('budget below one unit (or <= 0) → minUnits members, shooter line first', () => {
    for (const budget of [-50, 0, unitCost('raiderShooter') - 1]) {
      expect(composeWaveKinds(budget, COMBAT_CONFIG, cfg)).toEqual([cfg.composition.lineKinds.shooter]);
    }
  });

  it('largest-deficit greedy follows the line shares (oracle over many budgets)', () => {
    const step = unitCost('raiderShooter');
    for (let units = 1; units <= cfg.composition.maxUnits + 3; units++) {
      for (const extra of [0, step / 2]) {
        const budget = units * step + extra;
        expect(composeWaveKinds(budget, COMBAT_CONFIG, cfg), `budget ${budget}`).toEqual(greedyOracle(budget, cfg));
      }
    }
    expect(composeWaveKinds(1e9, COMBAT_CONFIG, cfg)).toHaveLength(cfg.composition.maxUnits);
  });

  it('ties go shooter → assault → support', () => {
    const third = 1 / 3;
    const even: StorytellerConfig = {
      ...cfg,
      composition: { ...cfg.composition, lineShares: { shooter: third, assault: third, support: third } },
    };
    const kinds = composeWaveKinds(unitCost('raiderShooter') * 3, COMBAT_CONFIG, even);
    expect(kinds).toEqual([even.composition.lineKinds.shooter, even.composition.lineKinds.assault, even.composition.lineKinds.support]);
  });

  it('STY-42 waves below minWaveSize: no draw, unchanged', () => {
    const kinds = deepFreeze(['raiderShooter', 'raiderSupport'] as const);
    const rng = createRng(4);
    expect(applyCommanderVariant(kinds, rng, COMBAT_CONFIG, cfg)).toEqual({ kinds, rng });
  });

  it('STY-42 one nextChance(waveChance): success swaps the first support member, else the last member', () => {
    const wave = deepFreeze(['raiderShooter', 'raiderAssault', 'raiderSupport', 'raiderShooter', 'raiderSupport'] as const);
    const noSupport = deepFreeze(['raiderShooter', 'raiderAssault', 'raiderShooter'] as const);
    let hits = 0;
    for (const rng of rngs(200)) {
      const roll = nextChance(rng, cfg.composition.commander.waveChance);
      const got = applyCommanderVariant(wave, rng, COMBAT_CONFIG, cfg);
      expect(got.rng).toEqual(roll.rng);
      if (roll.value) {
        hits += 1;
        expect(got.kinds).toEqual(['raiderShooter', 'raiderAssault', cfg.composition.commander.kind, 'raiderShooter', 'raiderSupport']);
        expect(applyCommanderVariant(noSupport, rng, COMBAT_CONFIG, cfg).kinds).toEqual([
          'raiderShooter',
          'raiderAssault',
          cfg.composition.commander.kind,
        ]);
      } else {
        expect(got.kinds).toEqual(wave);
      }
    }
    expect(hits).toBeGreaterThan(0);
    expect(hits).toBeLessThan(200);
  });

  it('STY-40 first raid: vagrants × nextInt(count), then radar h, then detector s; budget null', () => {
    const t = 30_000;
    const arrival = t + 2000;
    const s = state({ nextRaidTick: arrival, supplySamples: [4, 4] });
    for (const rng of rngs(30)) {
      const n = nextInt(rng, cfg.firstRaid.count.min, cfg.firstRaid.count.max);
      const w = warningsOracle(arrival, t, n.rng);
      const step = composeRaid(s, input(t), rng, deps);
      const want: PlannedRaid = {
        raidId: 1,
        arrivalTick: arrival,
        detectorWarningTick: w.detectorWarningTick,
        radarWarningTick: w.radarWarningTick,
        enemyKinds: Array.from({ length: n.value }, () => cfg.firstRaid.kind),
        budget: null,
      };
      expect(step.state).toEqual({ ...s, nextRaidTick: null, plannedRaid: want });
      expect(step.rng).toEqual(w.rng);
    }
  });

  it('STY-41/42/20 later raids: variance v → greedy → commander roll (>= minWaveSize) → radar → detector', () => {
    const t = bucketAtOrAfter(dayStart(15));
    const arrival = t + LEAD;
    const map = withStructures(EMPTY_MAP, [['wall', 1, 1], ['wall', 2, 1], ['door', 3, 1]]);
    const samples = [10, 20, 30];
    const s = state({ nextRaidTick: arrival, raidsLaunched: 2, supplySamples: samples });
    const inp = input(t, { colonists: 6, map });
    for (const rng of rngs(30)) {
      const v = nextFloat(rng);
      const variance = -cfg.budget.variance + v.value * 2 * cfg.budget.variance;
      const budget = computeRaidBudget(
        { colonists: 6, day: getStorytellerDay(t, cal), assets: computeBaseAssets(map, BUILD_CONFIG, cfg), avgSupply: averageSupply(samples) },
        variance,
        cfg,
      );
      const greedy = composeWaveKinds(budget, COMBAT_CONFIG, cfg);
      const commander = applyCommanderVariant(greedy, v.rng, COMBAT_CONFIG, cfg);
      const w = warningsOracle(arrival, t, commander.rng);
      const step = composeRaid(s, inp, rng, deps);
      expect(step.state.plannedRaid).toEqual({
        raidId: 3,
        arrivalTick: arrival,
        detectorWarningTick: w.detectorWarningTick,
        radarWarningTick: w.radarWarningTick,
        enemyKinds: commander.kinds,
        budget,
      });
      expect(step.state.nextRaidTick).toBeNull();
      expect(step.rng).toEqual(w.rng);
    }
  });
});

describe('STY-50 launch', () => {
  const plan: PlannedRaid = {
    raidId: 2,
    arrivalTick: 5000,
    detectorWarningTick: 4600,
    radarWarningTick: 2400,
    enemyKinds: ['raiderShooter', 'raiderAssault'],
    budget: 210,
  };
  const planned = state({ plannedRaid: plan, raidsLaunched: 1 });

  it('before the arrival tick or with no plan: unchanged, no raid', () => {
    expect(launchPlannedRaid(planned, 4999, false)).toEqual({ state: planned, raid: null });
    const none = state();
    expect(launchPlannedRaid(none, 5000, false)).toEqual({ state: none, raid: null });
  });

  it('at the arrival tick: plannedRaid → raid, raidsLaunched + 1', () => {
    expect(launchPlannedRaid(planned, 5000, false)).toEqual({
      state: { ...planned, plannedRaid: null, raidsLaunched: 2 },
      raid: plan,
    });
  });

  it('a raid still in progress defers the arrival to the next tick (no re-warning)', () => {
    const deferred = launchPlannedRaid(planned, 5000, true);
    expect(deferred.raid).toBeNull();
    expect(deferred.state).toEqual({ ...planned, plannedRaid: { ...plan, arrivalTick: 5001 } });
    const later = launchPlannedRaid(deferred.state, 5001, false);
    expect(later.raid).toEqual({ ...plan, arrivalTick: 5001 });
  });
});
