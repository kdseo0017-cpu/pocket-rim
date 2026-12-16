/**
 * PR-W3-2A layer-2 combat arena bench (docs/BALANCE_BENCH.md §4-1 BNC-20~24).
 *
 * Arena builder over the createWorld start map + composeWaveKinds, the KPI aggregate and the markdown report. Pure and
 * deterministic: the clock only enters through the injected `now` (ARCH-01 / ARCH-14).
 */
import { buildCombatGrid, runCombatArena, summarizeCombatArenaRun } from '../combat';
import type {
  ArenaPulseOrder,
  BaseSupportKind,
  CombatArenaSummary,
  DefenderPreset,
  EnemyKindId,
  TargetPolicy,
  WaveMember,
} from '../combat/types';
import { completeBlueprint, computeRooms, generateMap, isTilePassable, placeBuildingBlueprint, toIndex, toTilePos } from '../map';
import type { MapState, StructureKind, TileIndex } from '../map';
import { createRngStreams } from '../rng';
import { composeWaveKinds } from '../storyteller';
import { getGaitTilesPerTick } from '../world/speeds';
import type { SimConfig } from '../world/types';
import type {
  CombatBenchArena,
  CombatBenchConfig,
  CombatBenchOptions,
  CombatBenchResult,
  CombatBenchRunRecord,
  CombatBenchVariant,
  CombatKpi,
  CombatKpiId,
  CombatKpiVerdict,
  TileOffset,
} from './types';
import { COMBAT_BENCH_VARIANTS, COMBAT_KPI_IDS } from './types';

// ---------------------------------------------------------------------------
// BNC-20 arena
// ---------------------------------------------------------------------------

const COMMANDER_VARIANTS: readonly CombatBenchVariant[] = ['commanderKill', 'commanderIgnore'];
const ENERGY_VARIANTS: readonly CombatBenchVariant[] = ['energyLow', 'energyMid', 'energyHigh'];

function offsetTile(map: MapState, ref: TileIndex, o: TileOffset): TileIndex {
  const p = toTilePos(map.width, ref);
  return toIndex(map.width, p.x + o.dx, p.y + o.dy);
}

function startingEnergyOf(variant: CombatBenchVariant, bench: CombatBenchConfig): number {
  switch (variant) {
    case 'energyLow':
      return bench.arena.energy.low;
    case 'energyMid':
      return bench.arena.energy.mid;
    case 'energyHigh':
    case 'pulseWeakOnly':
    case 'pulseStrongOnly':
      return bench.arena.energy.high;
    default:
      return 0;
  }
}

function targetPolicyOf(variant: CombatBenchVariant): TargetPolicy {
  if (variant === 'commanderKill') return 'prioritizeCommander';
  if (variant === 'commanderIgnore') return 'ignoreCommander';
  return 'nearest';
}

/** Shortest 4-neighbour step count from any source tile to the target over the passable grid (null = unreachable). */
function bfsSteps(
  passable: ArrayLike<number | boolean>,
  width: number,
  height: number,
  sources: readonly TileIndex[],
  target: TileIndex,
): number | null {
  const dist = new Map<TileIndex, number>();
  let frontier: TileIndex[] = [];
  for (const s of sources) {
    if (!dist.has(s)) {
      dist.set(s, 0);
      frontier.push(s);
    }
  }
  let steps = 0;
  while (frontier.length > 0) {
    if (dist.has(target)) return dist.get(target) ?? null;
    steps++;
    const next: TileIndex[] = [];
    for (const t of frontier) {
      const p = toTilePos(width, t);
      for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]] as const) {
        const x = p.x + dx;
        const y = p.y + dy;
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const n = toIndex(width, x, y);
        if (dist.has(n) || !passable[n]) continue;
        dist.set(n, steps);
        next.push(n);
      }
    }
    frontier = next;
  }
  return dist.get(target) ?? null;
}

function buildPulsePlan(
  variant: CombatBenchVariant,
  firstTick: number,
  center: TileIndex,
  config: SimConfig,
  bench: CombatBenchConfig,
): readonly ArenaPulseOrder[] {
  const weakCd = Math.max(1, config.combat.support.pulses.weakPulse.cooldownTicks);
  const strongCd = Math.max(1, config.combat.support.pulses.strongPulse.cooldownTicks);
  const plan: ArenaPulseOrder[] = [];
  const series = (kind: BaseSupportKind, cooldown: number, from: number): void => {
    for (let t = from; t < bench.maxTicks; t += cooldown) plan.push({ tick: t, kind, center });
  };
  if (ENERGY_VARIANTS.includes(variant)) {
    if (firstTick < bench.maxTicks) plan.push({ tick: firstTick, kind: 'strongPulse', center });
    series('weakPulse', weakCd, firstTick + weakCd);
  } else if (variant === 'pulseWeakOnly') {
    series('weakPulse', weakCd, firstTick);
  } else if (variant === 'pulseStrongOnly') {
    series('strongPulse', strongCd, firstTick);
  }
  return plan;
}

/**
 * The map of createWorld(seed, config) without the colonists / nav / power grid: the same mapGen stream, the same
 * computeRooms pass and clean dirty flags (WLD-20 assembleStartWorld — spawning colonists never touches the map).
 */
function startMap(seed: number, config: SimConfig): MapState {
  const generated = generateMap(createRngStreams(seed).mapGen, config.map).map;
  return { ...generated, ...computeRooms(generated, config.map, config.build), dirtyFlags: { nav: false, room: false, power: false,hvac:false,safeZone:false } };
}

export function buildCombatBenchArena(
  seed: number,
  variant: CombatBenchVariant,
  config: SimConfig,
  bench: CombatBenchConfig,
): CombatBenchArena {
  const fresh = startMap(seed, config);
  const a = bench.arena;
  const hatchPos = toTilePos(fresh.width, fresh.hatchIndex);
  const mouth = toIndex(fresh.width, hatchPos.x + a.anchorFromHatch.dx, hatchPos.y + a.anchorFromHatch.dy);
  const formation = a.formationOffsets.slice(0, a.defenders).map((o) => offsetTile(fresh, mouth, o));
  const cheeseTiles = a.cheeseLayout.map((o) => offsetTile(fresh, mouth, o));
  const standardTiles = a.standardLayout.map((o) => offsetTile(fresh, mouth, o));

  // Fixed arena: natural objects of the formation / layout tiles are cleared in every variant.
  const objects = [...fresh.objects];
  for (const t of [...formation, ...cheeseTiles, ...standardTiles]) objects[t] = null;
  let map: MapState = { ...fresh, objects };

  // Batteries (completed) near the hatch.
  const hatch = toTilePos(fresh.width, fresh.hatchIndex);
  for (const o of a.batteryOffsets) {
    const placed = placeBuildingBlueprint(map, 'battery', { x: hatch.x + o.dx, y: hatch.y + o.dy }, 0, config.map, config.build);
    map = placed.map;
    if (placed.placed !== null) map = completeBlueprint(map, placed.placed, config.build);
  }

  // cheese / standard structures written as completed building-layer structures.
  const layoutTiles = variant === 'cheese' ? cheeseTiles : variant === 'standard' ? standardTiles : [];
  if (layoutTiles.length > 0) {
    const kind: StructureKind = 'barricade';
    const building = [...map.structures.building];
    for (const t of layoutTiles) building[t] = kind;
    map = { ...map, structures: { ...map.structures, building } };
  }

  const grid = buildCombatGrid(map, config.map, config.build, config.combat);

  const L = a.defenderLoadout;
  const loadout: DefenderPreset[] = formation.map((tile, k) => ({
    id: `d${k + 1}`,
    tile,
    weapon: L.weapon,
    ammo: L.ammo,
    armor: L.armor,
    shootingLevel: L.shootingLevel,
    smokeCharges: L.smokeCharges,
  }));

  const mouthRow = hatchPos.y + a.anchorFromHatch.dy;
  const entrance: TileIndex[] = [];
  for (let y = Math.max(0, mouthRow - a.entranceHalfHeight); y <= Math.min(fresh.height - 1, mouthRow + a.entranceHalfHeight); y++) {
    const t = toIndex(fresh.width, fresh.width - 1, y);
    if (isTilePassable(map, t, config.map, config.build)) entrance.push(t);
  }
  const kinds: EnemyKindId[] = [...composeWaveKinds(a.waveBudget, config.combat, config.storyteller)];
  if (COMMANDER_VARIANTS.includes(variant) && kinds.length > 0) {
    const support = kinds.findIndex((k) => config.combat.enemies[k].line === 'support');
    kinds[support >= 0 ? support : kinds.length - 1] = config.storyteller.composition.commander.kind;
  }
  const wave: WaveMember[] = kinds.map((kind, k) => ({
    id: `e${k + 1}`,
    kind,
    tile: entrance[k % entrance.length] as TileIndex,
  }));

  const goalTiles = [
    { x: hatch.x, y: hatch.y - 1 },
    { x: hatch.x - 1, y: hatch.y },
    { x: hatch.x + 1, y: hatch.y },
    { x: hatch.x, y: hatch.y + 1 },
  ]
    .map((p) => toIndex(fresh.width, p.x, p.y))
    .filter((i) => isTilePassable(fresh, i, config.map, config.build))
    .sort((x, y) => x - y);

  const tilesPerTick = getGaitTilesPerTick('run', config.movement);
  const steps = bfsSteps(grid.passable, map.width, map.height, entrance, mouth);
  const firstTick = steps === null ? 0 : Math.ceil(steps / tilesPerTick);

  return {
    setup: {
      seed,
      raidId: 1,
      map,
      grid,
      startingEnergy: startingEnergyOf(variant, bench),
      loadout,
      wave,
    },
    options: {
      maxTicks: bench.maxTicks,
      targetPolicy: targetPolicyOf(variant),
      prdEnabled: true,
      autoSmokeEnabled: true,
      pulsePlan: buildPulsePlan(variant, firstTick, mouth, config, bench),
      goalTiles,
      exitTiles: entrance,
      tilesPerTick,
      ticksPerGameHour: config.world.ticksPerGameHour,
    },
  };
}

// ---------------------------------------------------------------------------
// BNC-21 KPIs
// ---------------------------------------------------------------------------

/** Mean over the seeds of the variant's runs, skipping null values; null when there is nothing to average. */
function meanOf(
  runs: readonly CombatBenchRunRecord[],
  variant: CombatBenchVariant,
  pick: (s: CombatArenaSummary) => number | null,
): number | null {
  let sum = 0;
  let n = 0;
  for (const r of runs) {
    if (r.variant !== variant) continue;
    const v = pick(r.summary);
    if (v === null) continue;
    sum += v;
    n++;
  }
  return n === 0 ? null : sum / n;
}

/** (a − b) / b; null when an input is null or b is 0. */
function relDelta(a: number | null, b: number | null): number | null {
  if (a === null || b === null || b === 0) return null;
  return (a - b) / b;
}

function kpi(id: CombatKpiId, verdict: CombatKpiVerdict, values: Record<string, number | null>): CombatKpi {
  return { id, verdict, values };
}

export function computeCombatKpis(runs: readonly CombatBenchRunRecord[], bench: CombatBenchConfig): readonly CombatKpi[] {
  const damage = (s: CombatArenaSummary): number => s.allyDamageTaken;
  const downed = (s: CombatArenaSummary): number => s.alliesDowned;
  const engagement = (s: CombatArenaSummary): number => s.engagementTicks;
  const has = (v: CombatBenchVariant): boolean => runs.some((r) => r.variant === v);

  // 1. tempo
  const engagementTicks = meanOf(runs, 'baseline', engagement);
  const meanTtkTicks = meanOf(runs, 'baseline', (s) => s.meanTtkTicks);
  let tempoVerdict: CombatKpiVerdict;
  const base = bench.kpi.tempoBaseline;
  if (base === null) {
    tempoVerdict = 'unset';
  } else if (engagementTicks === null || meanTtkTicks === null || base.engagementTicks === 0 || base.meanTtkTicks === 0) {
    tempoVerdict = 'invalid';
  } else {
    const tol = bench.kpi.tempoTolerance;
    const ok =
      Math.abs(engagementTicks / base.engagementTicks - 1) <= tol && Math.abs(meanTtkTicks / base.meanTtkTicks - 1) <= tol;
    tempoVerdict = ok ? 'pass' : 'fail';
  }

  // 2. commander delta
  const allyDamageDelta = relDelta(meanOf(runs, 'commanderKill', damage), meanOf(runs, 'commanderIgnore', damage));
  const engagementDelta = relDelta(meanOf(runs, 'commanderKill', engagement), meanOf(runs, 'commanderIgnore', engagement));
  const band = bench.kpi.commanderDelta;
  const commanderVerdict: CombatKpiVerdict =
    allyDamageDelta === null ? 'invalid' : allyDamageDelta >= band.min && allyDamageDelta <= band.max ? 'pass' : 'fail';

  // 3. energy delta
  const energyValues = {
    lowAllyDamage: meanOf(runs, 'energyLow', damage),
    midAllyDamage: meanOf(runs, 'energyMid', damage),
    highAllyDamage: meanOf(runs, 'energyHigh', damage),
    lowAlliesDowned: meanOf(runs, 'energyLow', downed),
    midAlliesDowned: meanOf(runs, 'energyMid', downed),
    highAlliesDowned: meanOf(runs, 'energyHigh', downed),
  };
  const energyVerdict: CombatKpiVerdict = ENERGY_VARIANTS.every(has) ? 'taste' : 'invalid';

  // 4. pulse balance
  const weakEfficiency = meanOf(runs, 'pulseWeakOnly', (s) => s.pulseEfficiency.weakPulse);
  const strongEfficiency = meanOf(runs, 'pulseStrongOnly', (s) => s.pulseEfficiency.strongPulse);
  const ratio = relRatio(weakEfficiency, strongEfficiency);

  // 5. anti-cheese
  const standardAllyDamage = meanOf(runs, 'standard', damage);
  const cheeseAllyDamage = meanOf(runs, 'cheese', damage);
  const cheeseDelta = antiCheeseDelta(standardAllyDamage, cheeseAllyDamage);

  return [
    kpi('tempo', tempoVerdict, { engagementTicks, meanTtkTicks }),
    kpi('commanderDelta', commanderVerdict, { allyDamageDelta, engagementDelta }),
    kpi('energyDelta', energyVerdict, energyValues),
    kpi('pulseBalance', ratio === null ? 'invalid' : 'taste', { weakEfficiency, strongEfficiency, ratio }),
    kpi('antiCheeseDelta', cheeseDelta === null ? 'invalid' : cheeseDelta <= 0 ? 'pass' : 'fail', {
      standardAllyDamage,
      cheeseAllyDamage,
      delta: cheeseDelta,
    }),
  ].sort((x, y) => COMBAT_KPI_IDS.indexOf(x.id) - COMBAT_KPI_IDS.indexOf(y.id));
}

/** a / b; null when an input is null or b is 0. */
function relRatio(a: number | null, b: number | null): number | null {
  if (a === null || b === null || b === 0) return null;
  return a / b;
}

/** (standard − cheese) / standard; null when an input is null or standard is 0. */
function antiCheeseDelta(standard: number | null, cheese: number | null): number | null {
  if (standard === null || cheese === null || standard === 0) return null;
  return (standard - cheese) / standard;
}

// ---------------------------------------------------------------------------
// BNC-23 runner / report
// ---------------------------------------------------------------------------

export function runCombatBench(
  options: CombatBenchOptions,
  config: SimConfig,
  bench: CombatBenchConfig,
  now: () => number,
): CombatBenchResult {
  const start = now();
  const seeds = options.seeds ?? bench.seeds;
  const variants = options.variants ?? COMBAT_BENCH_VARIANTS;
  const deps = { config: config.combat, powerConfig: config.power, buildConfig: config.build, healthConfig: config.health };
  const runs: CombatBenchRunRecord[] = [];
  for (const seed of seeds) {
    for (const variant of variants) {
      const arena = buildCombatBenchArena(seed, variant, config, bench);
      const summary = summarizeCombatArenaRun(runCombatArena(arena.setup, arena.options, deps), config.combat);
      runs.push({ seed, variant, summary });
    }
  }
  const kpis = computeCombatKpis(runs, bench);
  return { runs, kpis, elapsedMs: now() - start };
}

const cell = (v: number | null): string => (v === null ? 'n/a' : String(v));

export function formatCombatBenchReport(result: CombatBenchResult): string {
  const lines: string[] = [];
  lines.push('| kpi | verdict | values |');
  lines.push('|---|---|---|');
  for (const k of result.kpis) {
    const values = Object.keys(k.values)
      .map((key) => `${key}=${cell(k.values[key] ?? null)}`)
      .join(' ');
    lines.push(`| ${k.id} | ${k.verdict} | ${values} |`);
  }
  lines.push('');
  lines.push('| variant | runs | ticks | engagementTicks | allyDamageTaken | alliesDowned | enemiesKilled | enemiesExited |');
  lines.push('|---|---|---|---|---|---|---|---|');
  for (const variant of COMBAT_BENCH_VARIANTS) {
    const count = result.runs.filter((r) => r.variant === variant).length;
    const m = (pick: (s: CombatArenaSummary) => number | null): string => cell(meanOf(result.runs, variant, pick));
    lines.push(
      `| ${variant} | ${count} | ${m((s) => s.ticks)} | ${m((s) => s.engagementTicks)} | ${m((s) => s.allyDamageTaken)} | ${m((s) => s.alliesDowned)} | ${m((s) => s.enemiesKilled)} | ${m((s) => s.enemiesExited)} |`,
    );
  }
  return `${lines.join('\n')}\n`;
}
