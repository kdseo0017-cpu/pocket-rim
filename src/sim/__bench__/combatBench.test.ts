/**
 * PR-W3-2A layer-2 combat arena bench (docs/BALANCE_BENCH.md §4-1 BNC-20~24).
 * Oracles: the combat / storyteller / map domain APIs and COMBAT_BENCH_CONFIG / SIM_CONFIG — never the bench code.
 */
import { describe, expect, it } from 'vitest';
import { BENCH_CONFIG } from '../../data/benchConfig';
import { W2_LONG_FIGHT_ENEMY_HEALTH } from '../../data/combatConfig';
import { COMBAT_BENCH_CONFIG } from '../../data/combatBenchConfig';
import { SIM_CONFIG } from '../../data/worldConfig';
import { buildCombatGrid, runCombatArena, summarizeCombatArenaRun } from '../combat';
import type { CombatArenaSummary, EnemyKindId } from '../combat/types';
import { isTilePassable, placeBuildingBlueprint, toIndex, toTilePos } from '../map';
import type { MapState, TileIndex } from '../map';
import { composeWaveKinds } from '../storyteller';
import { createWorld } from '../world';
import * as benchModule from './combatBench';
import type {
  CombatBenchApi,
  CombatBenchConfig,
  CombatBenchResult,
  CombatBenchRunRecord,
  CombatBenchVariant,
  CombatKpi,
  CombatKpiId,
  TileOffset,
} from './types';
import { COMBAT_BENCH_VARIANTS, COMBAT_KPI_IDS } from './types';

const bench = benchModule as unknown as CombatBenchApi;
const cfg = SIM_CONFIG;
const CB = COMBAT_BENCH_CONFIG;
const SEED = CB.seeds[0] as number;
const deps = { config: cfg.combat, powerConfig: cfg.power, buildConfig: cfg.build, healthConfig: cfg.health };

const plain = (a: ArrayLike<number | boolean>): number[] => Array.from(a, (v) => Number(v));
const passable = (map: MapState, i: TileIndex): boolean => isTilePassable(map, i, cfg.map, cfg.build);
/** Overhaul R0: the arena anchor = hatch + arena.anchorFromHatch (the old canyon mouth stand-in). */
const anchorOf = (map: MapState): { x: number; y: number } => {
  const h = toTilePos(map.width, map.hatchIndex);
  return { x: h.x + CB.arena.anchorFromHatch.dx, y: h.y + CB.arena.anchorFromHatch.dy };
};
const mouthTileOf = (map: MapState, o: TileOffset): TileIndex => {
  const m = anchorOf(map);
  return toIndex(map.width, m.x + o.dx, m.y + o.dy);
};
/** Passable east-edge tiles within entranceHalfHeight rows of the anchor row (ascending). */
const entranceOf = (map: MapState): TileIndex[] => {
  const row = anchorOf(map).y;
  const out: TileIndex[] = [];
  for (let y = Math.max(0, row - CB.arena.entranceHalfHeight); y <= Math.min(map.height - 1, row + CB.arena.entranceHalfHeight); y++) {
    const t = toIndex(map.width, map.width - 1, y);
    if (passable(map, t)) out.push(t);
  }
  return out;
};
const hatchGoals = (map: MapState): TileIndex[] => {
  const h = toTilePos(map.width, map.hatchIndex);
  return [
    { x: h.x, y: h.y - 1 },
    { x: h.x - 1, y: h.y },
    { x: h.x + 1, y: h.y },
    { x: h.x, y: h.y + 1 },
  ]
    .map((p) => toIndex(map.width, p.x, p.y))
    .filter((i) => passable(map, i))
    .sort((a, b) => a - b);
};
/** BNC-20 1B: natural objects of the formation / cheese / standard tiles cleared (the fixed arena on every seed). */
const clearedMap = (map: MapState): MapState => {
  const objects = [...map.objects];
  for (const o of [...CB.arena.formationOffsets.slice(0, CB.arena.defenders), ...CB.arena.cheeseLayout, ...CB.arena.standardLayout]) {
    objects[mouthTileOf(map, o)] = null;
  }
  return { ...map, objects };
};
/** BNC-20 forced STY-42 swap: the first support-line kind (else the last) becomes the commander. */
const withCommander = (kinds: readonly EnemyKindId[]): EnemyKindId[] => {
  const out = [...kinds];
  const k = out.findIndex((kind) => cfg.combat.enemies[kind].line === 'support');
  out[k >= 0 ? k : out.length - 1] = cfg.storyteller.composition.commander.kind;
  return out;
};

// ---------------------------------------------------------------------------
// Config spec (pinned once here) — GREEN in 1B
// ---------------------------------------------------------------------------

describe('BNC-20 combat bench config spec (pinned once here)', () => {
  it('[F] tempo tolerance ±15%, commander Δ band −25% ~ −10%; [T] 1B candidates', () => {
    expect(CB.kpi.tempoTolerance).toBe(0.15);
    expect(CB.kpi.commanderDelta).toEqual({ min: -0.25, max: -0.1 });
    expect(CB.seeds).toEqual(BENCH_CONFIG.seeds);
    expect(new Set(CB.seeds).size).toBe(CB.seeds.length);
    expect(CB.maxTicks).toBe(3000);
    expect(CB.arena.batteryOffsets).toEqual([{ dx: -4, dy: -3 }, { dx: -4, dy: 3 }]);
    expect(CB.arena.defenders).toBe(4);
    expect(CB.arena.waveBudget).toBe(600);
    expect(CB.arena.energy).toEqual({ low: 600, mid: 1400, high: 2200 });
    // PR-W3-3B OQ-334 1st tuning: the researched week-3 kit (carbine + light armour / helmet = the WLD-140 outfit).
    expect(CB.arena.defenderLoadout).toEqual({
      weapon: 'carbine',
      ammo: 'standard',
      armor: ['lightArmor', 'lightHelmet'],
      shootingLevel: 5,
      smokeCharges: 1,
    });
    // 개편 R1 (OQ-336 re-pin): single-HP health + simple-sum armour → 2367/7 · 1017/7 (R0 2051/7 · 1141/7).
    // 가속 W2 시험 (2026-12-13): the tempo reference re-pinned after the temporary long-fight enemy health ×3.5
    // (7-seed baseline means; PR-GAIT M1 was 1697/7 · 796/21, PR-W3-3B 1917/7 · 296/7, PR-W3-2A 1280/7 · 460/7).
    expect(CB.kpi.tempoBaseline).toEqual({ engagementTicks: 2367 / 7, meanTtkTicks: 1017 / 7 });
    expect(CB.kpi.pulseBalanceTarget).toBeNull();
  });

  it('arena tiles on every bench seed: formation / layout tiles passable once cleared, no overlap; battery spots free', () => {
    expect(CB.arena.formationOffsets.length).toBeGreaterThanOrEqual(CB.arena.defenders);
    for (const seed of CB.seeds) {
      const map = createWorld(seed, cfg).map;
      expect(entranceOf(map).length, `seed ${seed}`).toBeGreaterThan(0);
      const formation = CB.arena.formationOffsets.slice(0, CB.arena.defenders).map((o) => mouthTileOf(map, o));
      const cheese = CB.arena.cheeseLayout.map((o) => mouthTileOf(map, o));
      const standard = CB.arena.standardLayout.map((o) => mouthTileOf(map, o));
      const cleared = clearedMap(map);
      for (const t of [...formation, ...cheese, ...standard]) {
        expect(passable(cleared, t), `seed ${seed} tile ${t}`).toBe(true);
        expect(map.structures.building[t], `seed ${seed} tile ${t}`).toBeNull();
      }
      expect(new Set(formation).size).toBe(formation.length);
      for (const t of [...cheese, ...standard]) expect(formation).not.toContain(t);
      for (const t of cheese) expect(standard).not.toContain(t);
      for (const o of CB.arena.batteryOffsets) {
        // Off the 3x3 squares of the hatch neighbours (Chebyshev >= 3 from the hatch) and placeable on the fresh map.
        expect(Math.max(Math.abs(o.dx), Math.abs(o.dy))).toBeGreaterThanOrEqual(3);
        const h = toTilePos(map.width, map.hatchIndex);
        const r = placeBuildingBlueprint(map, 'battery', { x: h.x + o.dx, y: h.y + o.dy }, 0, cfg.map, cfg.build);
        expect(r.placed, `seed ${seed} battery ${o.dx},${o.dy}`).not.toBeNull();
      }
    }
  });
});

// ---------------------------------------------------------------------------
// BNC-20 buildCombatBenchArena
// ---------------------------------------------------------------------------

describe('BNC-20 buildCombatBenchArena', () => {
  const arena = (variant: CombatBenchVariant, seed = SEED) => bench.buildCombatBenchArena(seed, variant, cfg, CB);

  it('baseline: fresh seed map + batteries, formation defenders, greedy wave on the entrance, grid / options from config', () => {
    const fresh = createWorld(SEED, cfg).map;
    const { setup, options } = arena('baseline');
    expect(setup.seed).toBe(SEED);
    expect(setup.raidId).toBe(1);
    expect(setup.map.terrain).toEqual(fresh.terrain);
    expect(setup.map.objects).toEqual(clearedMap(fresh).objects);
    const h = toTilePos(fresh.width, fresh.hatchIndex);
    const batteries = Object.values(setup.map.buildingsById).filter((b) => b.kind === 'battery');
    expect(batteries.map((b) => b.anchorTile).sort((a, b) => a - b)).toEqual(
      CB.arena.batteryOffsets.map((o) => toIndex(fresh.width, h.x + o.dx, h.y + o.dy)).sort((a, b) => a - b),
    );
    const grid = buildCombatGrid(setup.map, cfg.map, cfg.build, cfg.combat);
    expect(plain(setup.grid.passable)).toEqual(plain(grid.passable));
    expect(plain(setup.grid.blocksSight)).toEqual(plain(grid.blocksSight));
    expect(plain(setup.grid.cover)).toEqual(plain(grid.cover));
    expect(plain(setup.grid.enemyBreakMaxHp)).toEqual(plain(grid.enemyBreakMaxHp));

    const L = CB.arena.defenderLoadout;
    expect(setup.loadout.map((d) => d.tile)).toEqual(CB.arena.formationOffsets.slice(0, CB.arena.defenders).map((o) => mouthTileOf(fresh, o)));
    for (const d of setup.loadout) {
      expect(d).toMatchObject({ weapon: L.weapon, ammo: L.ammo, armor: L.armor, shootingLevel: L.shootingLevel, smokeCharges: L.smokeCharges });
    }
    const kinds = composeWaveKinds(CB.arena.waveBudget, cfg.combat, cfg.storyteller);
    expect(kinds.length).toBeGreaterThan(0);
    const entrance = entranceOf(fresh);
    expect(setup.wave.map((m) => m.kind)).toEqual(kinds);
    expect(setup.wave.map((m) => m.tile)).toEqual(kinds.map((_, k) => entrance[k % entrance.length]));
    const ids = [...setup.loadout.map((d) => d.id), ...setup.wave.map((m) => m.id)];
    expect(new Set(ids).size).toBe(ids.length);

    expect(options).toMatchObject({
      maxTicks: CB.maxTicks,
      targetPolicy: 'nearest',
      prdEnabled: true,
      autoSmokeEnabled: true,
      pulsePlan: [],
      // PR-GAIT (BNC-20, CMB-37 / OQ-335 decision 2): arena enemies move like world enemies — always at the run gait
      tilesPerTick: cfg.movement.baseTilesPerTick * cfg.movement.gaitMultiplier.run,
      ticksPerGameHour: cfg.world.ticksPerGameHour,
    });
    expect([...options.goalTiles]).toEqual(hatchGoals(fresh));
    // PR-R: entranceTiles 🗑 (the CMB-40 width test is gone) — the entrance is the exit set only.
    expect('entranceTiles' in options).toBe(false);
    expect([...options.exitTiles]).toEqual(entrance);
  });

  it('commanderKill / commanderIgnore: the same arena with the forced commander swap, only the target policy differs', () => {
    const base = arena('baseline');
    const kill = arena('commanderKill');
    const ignore = arena('commanderIgnore');
    expect(kill.setup.wave.map((m) => m.kind)).toEqual(withCommander(base.setup.wave.map((m) => m.kind)));
    expect(kill.setup.wave.filter((m) => m.kind === cfg.storyteller.composition.commander.kind)).toHaveLength(1);
    expect(ignore.setup).toEqual(kill.setup);
    expect(kill.options.targetPolicy).toBe('prioritizeCommander');
    expect(ignore.options.targetPolicy).toBe('ignoreCommander');
    expect({ ...ignore.options, targetPolicy: 'x' }).toEqual({ ...kill.options, targetPolicy: 'x' });
    expect(kill.options.pulsePlan).toEqual([]);
  });

  it('energy variants: starting 🔋 low / mid / high, one shared plan (strong first, then weak), cooldown-spaced', () => {
    const lo = arena('energyLow');
    const mid = arena('energyMid');
    const hi = arena('energyHigh');
    expect([lo, mid, hi].map((a) => a.setup.startingEnergy)).toEqual([CB.arena.energy.low, CB.arena.energy.mid, CB.arena.energy.high]);
    expect({ ...mid.setup, startingEnergy: 0 }).toEqual({ ...lo.setup, startingEnergy: 0 });
    expect({ ...hi.setup, startingEnergy: 0 }).toEqual({ ...lo.setup, startingEnergy: 0 });
    expect(mid.options).toEqual(lo.options);
    expect(hi.options).toEqual(lo.options);
    const plan = lo.options.pulsePlan;
    expect(plan.length).toBeGreaterThan(1);
    expect(plan[0]?.kind).toBe('strongPulse');
    expect(plan.slice(1).every((o) => o.kind === 'weakPulse')).toBe(true);
    expect(plan.slice(1).length).toBeGreaterThan(0);
    for (let k = 1; k < plan.length; k++) expect(must(plan[k]).tick).toBeGreaterThanOrEqual(must(plan[k - 1]).tick);
    const weak = plan.filter((o) => o.kind === 'weakPulse');
    for (let k = 1; k < weak.length; k++) {
      expect(must(weak[k]).tick - must(weak[k - 1]).tick).toBeGreaterThanOrEqual(cfg.combat.support.pulses.weakPulse.cooldownTicks);
    }
    expect(lo.setup.wave).toEqual(arena('baseline').setup.wave);
  });

  it('pulseWeakOnly / pulseStrongOnly: high energy, one pulse kind only, cooldown-spaced', () => {
    for (const [variant, kind] of [['pulseWeakOnly', 'weakPulse'], ['pulseStrongOnly', 'strongPulse']] as const) {
      const a = arena(variant);
      expect(a.setup.startingEnergy, variant).toBe(CB.arena.energy.high);
      const plan = a.options.pulsePlan;
      expect(plan.length, variant).toBeGreaterThan(0);
      expect(plan.every((o) => o.kind === kind), variant).toBe(true);
      for (let k = 1; k < plan.length; k++) {
        expect(must(plan[k]).tick - must(plan[k - 1]).tick, variant).toBeGreaterThanOrEqual(cfg.combat.support.pulses[kind].cooldownTicks);
      }
      expect(a.setup.wave).toEqual(arena('baseline').setup.wave);
    }
  });

  it('cheese / standard layouts: barricade maze / barricade row (overhaul R0 MAP-92: sandbags deleted, enemy-breakable CMB-46); the rest unchanged', () => {
    const base = arena('baseline');
    const cheese = arena('cheese');
    const standard = arena('standard');
    const fresh = createWorld(SEED, cfg).map;
    for (const o of CB.arena.cheeseLayout) expect(cheese.setup.map.structures.building[mouthTileOf(fresh, o)]).toBe('barricade');
    for (const o of CB.arena.standardLayout) expect(standard.setup.map.structures.building[mouthTileOf(fresh, o)]).toBe('barricade');
    for (const o of [...CB.arena.cheeseLayout, ...CB.arena.standardLayout]) expect(base.setup.map.structures.building[mouthTileOf(fresh, o)]).toBeNull();
    expect(cheese.setup.wave).toEqual(base.setup.wave);
    expect(standard.setup.loadout).toEqual(base.setup.loadout);
    expect(cheese.options).toEqual(base.options);
    expect(standard.options).toEqual(base.options);
    // PR-R (CMB-40 🗑): no width test — the barricades are breakable for enemies (their maxHp, CMB-05 / 46).
    for (const o of [...CB.arena.cheeseLayout, ...CB.arena.standardLayout]) {
      const t = mouthTileOf(fresh, o);
      const grid = (CB.arena.cheeseLayout.includes(o) ? cheese : standard).setup.grid;
      expect([Number(grid.passable[t]), grid.enemyBreakMaxHp[t]]).toEqual([0, cfg.build.structures.barricade.maxHp]);
    }
  });

  it('every bench seed builds every variant (deterministic: the same call twice is equal)', () => {
    for (const seed of CB.seeds) {
      for (const variant of COMBAT_BENCH_VARIANTS) {
        const a = arena(variant, seed);
        expect(a.setup.wave.length, `${seed} ${variant}`).toBeGreaterThan(0);
        expect(a.setup.loadout, `${seed} ${variant}`).toHaveLength(CB.arena.defenders);
      }
    }
    expect(arena('energyMid', CB.seeds[1] as number)).toEqual(arena('energyMid', CB.seeds[1] as number));
  });
});

// ---------------------------------------------------------------------------
// BNC-21 computeCombatKpis (synthetic summaries)
// ---------------------------------------------------------------------------

function must<T>(v: T | undefined): T {
  if (v === undefined) throw new Error('unexpected undefined');
  return v;
}

const SUMMARY: CombatArenaSummary = {
  outcome: 'repelled',
  ticks: 1000,
  engagementTicks: 600,
  meanTtkTicks: 80,
  allyDamageTaken: 100,
  alliesDowned: 1,
  enemiesKilled: 5,
  enemiesExited: 0,
  energySpent: 0,
  pulseEfficiency: { weakPulse: null, strongPulse: null },
  structuresDestroyed: 0,
};

const rec = (seed: number, variant: CombatBenchVariant, patch: Partial<CombatArenaSummary> = {}): CombatBenchRunRecord => ({
  seed,
  variant,
  summary: { ...SUMMARY, ...patch },
});

/** Two seeds of every variant; the named variants get their per-seed patches. */
function runsWith(patches: Partial<Record<CombatBenchVariant, readonly [Partial<CombatArenaSummary>, Partial<CombatArenaSummary>]>>): CombatBenchRunRecord[] {
  const out: CombatBenchRunRecord[] = [];
  for (const seed of [11, 22]) {
    for (const v of COMBAT_BENCH_VARIANTS) out.push(rec(seed, v, patches[v]?.[seed === 11 ? 0 : 1] ?? {}));
  }
  return out;
}

const kpiOf = (kpis: readonly CombatKpi[], id: CombatKpiId): CombatKpi => must(kpis.find((k) => k.id === id));

describe('BNC-21 computeCombatKpis', () => {
  /** PR-W3-2A stage 4: the shipped config now records a tempo baseline — 'unset' cases use this copy. */
  const NO_BASELINE: CombatBenchConfig = { ...CB, kpi: { ...CB.kpi, tempoBaseline: null } };

  it('five KPIs in COMBAT_KPI_IDS order; input not mutated; tempo unset without a baseline (null TTK seeds skipped)', () => {
    const runs = runsWith({ baseline: [{ engagementTicks: 500, meanTtkTicks: 90 }, { engagementTicks: 700, meanTtkTicks: null }] });
    const before = JSON.stringify(runs);
    const kpis = bench.computeCombatKpis(runs, NO_BASELINE);
    expect(JSON.stringify(runs)).toBe(before);
    expect(kpis.map((k) => k.id)).toEqual(COMBAT_KPI_IDS);
    const tempo = kpiOf(kpis, 'tempo');
    expect(tempo.verdict).toBe('unset');
    expect(tempo.values).toEqual({ engagementTicks: 600, meanTtkTicks: 90 });
  });

  it('tempo with a recorded baseline: pass within ±15% on both, fail outside', () => {
    const runs = runsWith({ baseline: [{ engagementTicks: 600, meanTtkTicks: 80 }, { engagementTicks: 600, meanTtkTicks: 80 }] });
    const near: CombatBenchConfig = { ...CB, kpi: { ...CB.kpi, tempoBaseline: { engagementTicks: 560, meanTtkTicks: 75 } } };
    const far: CombatBenchConfig = { ...CB, kpi: { ...CB.kpi, tempoBaseline: { engagementTicks: 400, meanTtkTicks: 50 } } };
    expect(kpiOf(bench.computeCombatKpis(runs, near), 'tempo').verdict).toBe('pass');
    expect(kpiOf(bench.computeCombatKpis(runs, far), 'tempo').verdict).toBe('fail');
  });

  it('commander Δ = (kill − ignore) / ignore on seed means: pass inside [−0.25, −0.10], fail outside, invalid at ignore 0', () => {
    const pass = runsWith({
      commanderKill: [{ allyDamageTaken: 70, engagementTicks: 450 }, { allyDamageTaken: 90, engagementTicks: 550 }],
      commanderIgnore: [{ allyDamageTaken: 100, engagementTicks: 600 }, { allyDamageTaken: 100, engagementTicks: 600 }],
    });
    const k = kpiOf(bench.computeCombatKpis(pass, CB), 'commanderDelta');
    expect(k.verdict).toBe('pass');
    expect(k.values.allyDamageDelta).toBeCloseTo(-0.2, 12);
    expect(k.values.engagementDelta).toBeCloseTo((500 - 600) / 600, 12);
    const fail = runsWith({ commanderKill: [{ allyDamageTaken: 100 }, { allyDamageTaken: 100 }] });
    expect(kpiOf(bench.computeCombatKpis(fail, CB), 'commanderDelta').verdict).toBe('fail');
    const tooGood = runsWith({ commanderKill: [{ allyDamageTaken: 50 }, { allyDamageTaken: 50 }] });
    expect(kpiOf(bench.computeCombatKpis(tooGood, CB), 'commanderDelta').verdict).toBe('fail');
    const zero = runsWith({ commanderIgnore: [{ allyDamageTaken: 0 }, { allyDamageTaken: 0 }] });
    const z = kpiOf(bench.computeCombatKpis(zero, CB), 'commanderDelta');
    expect(z.verdict).toBe('invalid');
    expect(z.values.allyDamageDelta).toBeNull();
  });

  it('🔋 Δ: per-level means of ally damage / downed, verdict taste', () => {
    const runs = runsWith({
      energyLow: [{ allyDamageTaken: 120, alliesDowned: 2 }, { allyDamageTaken: 140, alliesDowned: 1 }],
      energyMid: [{ allyDamageTaken: 100 }, { allyDamageTaken: 100 }],
      energyHigh: [{ allyDamageTaken: 60, alliesDowned: 0 }, { allyDamageTaken: 80, alliesDowned: 0 }],
    });
    const k = kpiOf(bench.computeCombatKpis(runs, CB), 'energyDelta');
    expect(k.verdict).toBe('taste');
    expect(k.values).toEqual({
      lowAllyDamage: 130,
      midAllyDamage: 100,
      highAllyDamage: 70,
      lowAlliesDowned: 1.5,
      midAlliesDowned: 1,
      highAlliesDowned: 0,
    });
  });

  it('pulse balance: weak efficiency (weak-only runs) ÷ strong efficiency (strong-only runs), taste; invalid without strong data', () => {
    const runs = runsWith({
      pulseWeakOnly: [{ pulseEfficiency: { weakPulse: 3, strongPulse: null } }, { pulseEfficiency: { weakPulse: 5, strongPulse: null } }],
      pulseStrongOnly: [{ pulseEfficiency: { weakPulse: null, strongPulse: 2 } }, { pulseEfficiency: { weakPulse: null, strongPulse: 2 } }],
    });
    const k = kpiOf(bench.computeCombatKpis(runs, CB), 'pulseBalance');
    expect(k.verdict).toBe('taste');
    expect(k.values).toEqual({ weakEfficiency: 4, strongEfficiency: 2, ratio: 2 });
    const none = runsWith({ pulseWeakOnly: [{ pulseEfficiency: { weakPulse: 3, strongPulse: null } }, { pulseEfficiency: { weakPulse: 5, strongPulse: null } }] });
    const n = kpiOf(bench.computeCombatKpis(none, CB), 'pulseBalance');
    expect(n.verdict).toBe('invalid');
    expect(n.values.ratio).toBeNull();
  });

  it('anti-cheese Δ = (standard − cheese) / standard: pass when ≤ 0, fail when the cheese pays off, invalid at standard 0', () => {
    const fair = runsWith({ cheese: [{ allyDamageTaken: 120 }, { allyDamageTaken: 120 }], standard: [{ allyDamageTaken: 100 }, { allyDamageTaken: 100 }] });
    const k = kpiOf(bench.computeCombatKpis(fair, CB), 'antiCheeseDelta');
    expect(k.verdict).toBe('pass');
    expect(k.values).toEqual({ standardAllyDamage: 100, cheeseAllyDamage: 120, delta: -0.2 });
    const cheap = runsWith({ cheese: [{ allyDamageTaken: 60 }, { allyDamageTaken: 60 }], standard: [{ allyDamageTaken: 100 }, { allyDamageTaken: 100 }] });
    expect(kpiOf(bench.computeCombatKpis(cheap, CB), 'antiCheeseDelta').verdict).toBe('fail');
    const zero = runsWith({ standard: [{ allyDamageTaken: 0 }, { allyDamageTaken: 0 }] });
    expect(kpiOf(bench.computeCombatKpis(zero, CB), 'antiCheeseDelta').verdict).toBe('invalid');
  });

  it('a KPI whose variants have no run is invalid (baseline-only runs: tempo still computed)', () => {
    const kpis = bench.computeCombatKpis([rec(11, 'baseline')], NO_BASELINE);
    expect(kpis.map((k) => k.id)).toEqual(COMBAT_KPI_IDS);
    expect(kpiOf(kpis, 'tempo').verdict).toBe('unset');
    for (const id of ['commanderDelta', 'pulseBalance', 'antiCheeseDelta'] as const) expect(kpiOf(kpis, id).verdict, id).toBe('invalid');
  });
});

// ---------------------------------------------------------------------------
// BNC-23 runCombatBench / formatCombatBenchReport
// ---------------------------------------------------------------------------

describe('BNC-23 runCombatBench', () => {
  /** A short bench (the arena itself is covered by arenaRun.test.ts). */
  const SHORT: CombatBenchConfig = { ...CB, maxTicks: 300 };
  const opts = { seeds: [SEED], variants: ['baseline', 'cheese'] as const };

  it('now() exactly twice; runs seed-major = runCombatArena + summarizeCombatArenaRun of each arena; kpis = computeCombatKpis', () => {
    const clock = [1000, 1250];
    let calls = 0;
    const now = (): number => {
      const t = clock[calls] ?? Number.NaN;
      calls++;
      return t;
    };
    const result = bench.runCombatBench(opts, cfg, SHORT, now);
    expect(calls).toBe(2);
    expect(result.elapsedMs).toBe(250);
    expect(result.runs.map((r) => [r.seed, r.variant])).toEqual([
      [SEED, 'baseline'],
      [SEED, 'cheese'],
    ]);
    for (const r of result.runs) {
      const a = bench.buildCombatBenchArena(r.seed, r.variant, cfg, SHORT);
      expect(r.summary).toEqual(summarizeCombatArenaRun(runCombatArena(a.setup, a.options, deps), cfg.combat));
      expect(r.summary.ticks).toBeLessThanOrEqual(SHORT.maxTicks);
    }
    expect(result.kpis).toEqual(bench.computeCombatKpis(result.runs, SHORT));
  });

  it('runs = seeds × variants in the options order (all ten variants of one seed, 1-tick arenas)', () => {
    const r = bench.runCombatBench({ seeds: [SEED], variants: COMBAT_BENCH_VARIANTS }, cfg, { ...CB, maxTicks: 1 }, () => 0);
    expect(r.runs.map((x) => x.variant)).toEqual(COMBAT_BENCH_VARIANTS);
  });
});

describe('PR-GAIT BNC-20 arena enemy speed = base × run (OQ-335 decision 2, required item 3)', () => {
  /**
   * Pre-PR-GAIT baseline tempo — a measured regression constant, not a tunable. Overhaul R0 re-measured it on the new
   * 120×90 open map (OQ-336 re-pin): 2322/7 · 399/7 (was 1917/7 · 296/7 on the canyon map, main f26bd69).
   * Overhaul R1 re-measured it under single-HP health + simple-sum armour (OQ-336 re-pin): 1647/7 · 1171/21.
   */
  const PRE_GAIT_TEMPO = { engagementTicks: 1647 / 7, meanTtkTicks: 1171 / 21 };
  const tempoOf = (config: typeof cfg): Readonly<Record<string, number | null>> => {
    const r = bench.runCombatBench({ variants: ['baseline'] }, config, CB, () => 0);
    return must(r.kpis.find((k) => k.id === 'tempo')).values;
  };

  it('every variant of every bench seed uses tilesPerTick = baseTilesPerTick × gaitMultiplier.run', () => {
    for (const seed of CB.seeds) {
      for (const variant of COMBAT_BENCH_VARIANTS) {
        expect(bench.buildCombatBenchArena(seed, variant, cfg, CB).options.tilesPerTick).toBe(
          cfg.movement.baseTilesPerTick * cfg.movement.gaitMultiplier.run,
        );
      }
    }
  });

  it('neutral multipliers (all 1.0) reproduce the pre-PR baseline tempo exactly (BALANCE_BENCH neutral regression)', () => {
    // 가속 W2 시험 (2026-12-13): the temporary long-fight enemy-health multiplier is divided back out too, so this
    // stays the pre-gait reference run.
    const enemies = Object.fromEntries(
      Object.entries(cfg.combat.enemies).map(([k, e]) => [k, { ...e, healthScale: e.healthScale / W2_LONG_FIGHT_ENEMY_HEALTH }]),
    ) as typeof cfg.combat.enemies;
    const neutral = {
      ...cfg,
      combat: { ...cfg.combat, enemies },
      movement: { ...cfg.movement, gaitMultiplier: { stroll: 1, walk: 1, run: 1 } },
    };
    expect(bench.buildCombatBenchArena(SEED, 'baseline', neutral, CB).options.tilesPerTick).toBe(cfg.movement.baseTilesPerTick);
    const tempo = tempoOf(neutral);
    expect(must(tempo.engagementTicks)).toBeCloseTo(PRE_GAIT_TEMPO.engagementTicks, 9);
    expect(must(tempo.meanTtkTicks)).toBeCloseTo(PRE_GAIT_TEMPO.meanTtkTicks, 9);
  });

  it('the shipped kpi.tempoBaseline is the current baseline measurement (re-pinned whenever the gait table changes, M1)', () => {
    const tempo = tempoOf(cfg);
    const pinned = CB.kpi.tempoBaseline;
    expect(pinned).not.toBeNull();
    if (pinned === null) return;
    expect(must(tempo.engagementTicks)).toBeCloseTo(pinned.engagementTicks, 9);
    expect(must(tempo.meanTtkTicks)).toBeCloseTo(pinned.meanTtkTicks, 9);
  });
});

describe('BNC-23 formatCombatBenchReport', () => {
  it('markdown KPI table + per-variant table: every KPI id with its verdict, every variant; ASCII only', () => {
    const runs = runsWith({});
    const kpis: CombatKpi[] = COMBAT_KPI_IDS.map((id, k) => ({
      id,
      verdict: (['unset', 'pass', 'taste', 'invalid', 'fail'] as const)[k] as CombatKpi['verdict'],
      values: { x: k },
    }));
    const result: CombatBenchResult = { runs, kpis, elapsedMs: 1234 };
    const text = bench.formatCombatBenchReport(result);
    expect(text.length).toBeGreaterThan(0);
    expect(/^[\x20-\x7e\n]*$/.test(text)).toBe(true);
    const lines = text.split('\n');
    for (const k of kpis) expect(lines.some((l) => l.startsWith('|') && l.includes(k.id) && l.includes(k.verdict)), k.id).toBe(true);
    for (const v of COMBAT_BENCH_VARIANTS) expect(lines.some((l) => l.startsWith('|') && l.includes(v)), v).toBe(true);
    // The wall clock never enters the report (deterministic text for equal runs / kpis).
    expect(bench.formatCombatBenchReport({ ...result, elapsedMs: 99 })).toBe(text);
  });
});
