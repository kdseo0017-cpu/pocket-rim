/**
 * ARCH-14 headless batch simulator — W2 "15-day survival" bench (docs/spec/world.md WLD-120~122).
 *
 * Pure and deterministic: the bench drives `stepWorld` with a scripted player (`Sim15dPolicy`) that only issues
 * standard SimCommands (never `debug*`). Wall-clock timing is injected (`now`), never read here (ARCH-01). The CLI
 * `npm run sim:15d` (scripts/sim-15d.mjs, phase 2) runs `BENCH_CONFIG.seeds` x `BENCH_CONFIG.days` and prints
 * `formatSim15dReport`; `npm test` only runs a short smoke (`BENCH_CONFIG.smokeDays`).
 */

import type {
  AmmoKindId,
  ArmorId,
  CombatArenaRunOptions,
  CombatArenaSetup,
  CombatArenaSummary,
  WeaponId,
} from '../combat/types';
import type { RecipeId } from '../food/types';
import type { IncapacitationCause } from '../health/types';
import type { BuildingKindId } from '../map/types';
import type { PowerSummary } from '../power/types';
import type { ResearchNodeId } from '../research/types';
import type { ColonistId, SimCommand, SimCommandType, SimConfig, WorldState } from '../world/types';

/**
 * WLD-120 scripted player. Called at every game-hour boundary — before the step that simulates tick t where
 * t % ticksPerGameHour === 0 — with the world at that moment; the returned commands are handed to that step.
 * Pure: the same world gives the same commands; no state outside its arguments (it reads its progress from the world).
 */
export type Sim15dPolicy = (world: WorldState, config: SimConfig) => readonly SimCommand[];

/** WLD-121 [T] knobs of the base W2 policy (values in src/data/benchConfig.ts; Claude proposal, tuned in phase 2). */
export interface BasePolicyConfig {
  /** Research queue: the first node that is not completed and can be selected (RES-11 'available') becomes active. */
  readonly researchOrder: readonly ResearchNodeId[];
  /** Interior size (tiles) of the shelter room; walls go around it (one door), the interior is roofed (floor optional). */
  readonly room: { readonly width: number; readonly height: number };
  /** Manhattan distance limits from the hatch tile. */
  readonly radius: {
    /** Room site search (every footprint tile, walls included). */
    readonly site: number;
    /** Berry bushes designated for forage. */
    readonly forage: number;
    /** Trees designated for chop. */
    readonly chop: number;
    /** Rocks designated for mine (stone for walls / floors). */
    readonly mine: number;
    /** Ruins designated for deconstruct. */
    readonly ruins: number;
  };
  /** Keep designating trees while storage wood (+ wood on the ground) < woodTarget. */
  readonly woodTarget: number;
  /** Keep designating rocks while storage stone (+ stone on the ground) < stoneTarget. */
  readonly stoneTarget: number;
  /** Keep designating ruins while storage steel (+ steel on the ground) < steelTarget. */
  readonly steelTarget: number;
  /** The meal target set once the electric stove completes (R3 FOOD-55 setMealTarget; field name kept from the deleted bill). */
  readonly stoveBill: { readonly recipe: RecipeId; readonly target: number };
}

/** WLD-122 the bench settings (src/data/benchConfig.ts). */
export interface Sim15dBenchConfig {
  /** [F] 7 deterministic world seeds (uint32), distinct. */
  readonly seeds: readonly number[];
  /** [F 15] game days of the full bench (15 x 24 x 375 = 135,000 ticks). */
  readonly days: number;
  /** [T 1] game days of the `npm test` smoke (determinism / structure only). */
  readonly smokeDays: number;
  /** [F 200,000] Save v9 budget in bytes (WLD-81). */
  readonly saveBudgetBytes: number;
  readonly policy: BasePolicyConfig;
  /** BNC-02 (PR-W3-0.5) sample hours the `npm run sim:15d` CLI uses to summarize `Sim15dResult.powerSamples`. */
  readonly powerWindow: PowerSampleWindow;
}

export interface Sim15dOptions {
  readonly seed: number;
  /** Whole game days (integer >= 1). */
  readonly days: number;
  readonly policy: Sim15dPolicy;
}

/** WLD-177 (overhaul R1, was Sim15dDeath) one colonistIncapacitated event of the run. */
export interface Sim15dIncapacitation {
  readonly tick: number;
  readonly colonistId: ColonistId;
  readonly causes: readonly IncapacitationCause[];
}

/** WLD-120 deterministic result of one run (no wall-clock value). */
export interface Sim15dResult {
  readonly seed: number;
  readonly days: number;
  /** days x hoursPerGameDay x ticksPerGameHour — every tick is simulated. */
  readonly ticks: number;
  /** world.tick at the end (=== ticks: stepWorld never pauses itself, not even on a colony defeat — WLD-171). */
  readonly finalTick: number;
  /** colonistIds.length of the created world. */
  readonly colonists: number;
  /** WLD-177: colonists whose lifeById is 'active' at the end (was `alive`). */
  readonly active: number;
  /** WLD-177: every colonistIncapacitated event, in emission order (was `deaths`). */
  readonly incapacitations: readonly Sim15dIncapacitation[];
  /** incapacitations.length === 0 (was `zeroDeaths`). */
  readonly zeroIncapacitations: boolean;
  /** Σ needs.nutrition[kind] x (storage + ground stacks) — the P1a-01 food indicator sum. */
  readonly foodNutrition: number;
  /**
   * floor(foodNutrition / (colonists x hoursPerGameDay x 100 / hunger.hoursToEmpty x hunger.tierMultiplier.light));
   * null when colonists = 0 (overhaul R1: everyone eats — nobody is dead).
   */
  readonly foodDays: number | null;
  /** PWR-40 getPowerSummary(final map, final tick). */
  readonly power: PowerSummary;
  /**
   * BNC-01 (PR-W3-0.5) one sample per game hour, in order (days x hoursPerGameDay entries): taken right after the step
   * that simulated tick t with t % ticksPerGameHour === 0 (the `power` bucket balance of that hour, WLD-17 offset 0),
   * from getPowerSummary(map after that step, t). day / hour = getGameTime(t) (WLD-16).
   */
  readonly powerSamples: readonly PowerHourSample[];
  /** Mood (moodById[id].mood) of every colonist at the end: mean and minimum; null when colonists = 0. */
  readonly mood: { readonly average: number; readonly min: number } | null;
  /** research.completed.length at the end. */
  readonly researchCompleted: number;
  /** JSON.stringify(serializeWorld(final world)).length (ASCII -> bytes, WLD-81). */
  readonly saveBytes: number;
  /** Commands returned by the policy over the run. */
  readonly commandsIssued: number;
  /** The same, per command type (types never issued are absent). */
  readonly commandsByType: Readonly<Partial<Record<SimCommandType, number>>>;
  /** Whole-command rejections: commandRejected + buildingRejected events of the run. */
  readonly commandsRejected: number;
}

export interface Sim15dRunOutput {
  readonly result: Sim15dResult;
  /** The final world (tests cross-check the result against it). */
  readonly world: WorldState;
}

export interface Sim15dTiming {
  /** now() after the last step - now() before the first policy call (createWorld and the save size excluded). */
  readonly totalMs: number;
  /** totalMs / ticks. */
  readonly msPerTick: number;
}

export interface Sim15dRun {
  readonly result: Sim15dResult;
  readonly timing: Sim15dTiming;
}

/** WLD-122 verdict over the runs. */
export interface Sim15dSummary {
  /** runs.length > 0 and every run has zeroIncapacitations and saveBytes <= saveBudgetBytes (WLD-177). */
  readonly passed: boolean;
  /** Seeds of the failing runs, in run order. */
  readonly failedSeeds: readonly number[];
  /** Σ incapacitations.length (was totalDeaths). */
  readonly totalIncapacitations: number;
  readonly maxSaveBytes: number;
  readonly worstMsPerTick: number;
}

export interface Sim15dApi {
  /** WLD-121 the base W2 policy (pure, standard commands only). */
  createBasePolicy(policyConfig: BasePolicyConfig): Sim15dPolicy;
  /** WLD-120 createWorld(seed) unpaused, then days x 24 x 375 steps (policy at each hour boundary). */
  runSim15d(options: Sim15dOptions, config: SimConfig): Sim15dRunOutput;
  /** WLD-120 runSim15d + timing: `now` is called exactly twice (before the first policy call, after the last step). */
  timeSim15d(options: Sim15dOptions, config: SimConfig, now: () => number): Sim15dRun;
  /** WLD-122 pass / fail over the runs. */
  summarizeSim15d(runs: readonly Sim15dRun[], bench: Sim15dBenchConfig): Sim15dSummary;
  /**
   * WLD-122 plain-text table (developer CLI, ASCII only — ARCH-17 keeps Hangul in src/ui/i18n): one header line,
   * one line per run starting with its seed, then a last line starting with `PASS` or `FAIL`.
   */
  formatSim15dReport(runs: readonly Sim15dRun[], summary: Sim15dSummary): string;
}

// ---------------------------------------------------------------------------
// PR-W3-0.5 layer-1 power stress bench (docs/BALANCE_BENCH.md BNC-01~14). Pure and deterministic like the 15-day
// bench; every balance number comes from the injected SimConfig or the sweep config (src/data/benchConfig.ts).
// ---------------------------------------------------------------------------

/** BNC-01 one hourly power sample, right after the `power` bucket balance of that hour. */
export interface PowerHourSample {
  /** 1-based game day of the balanced hour. */
  readonly day: number;
  /** Calendar hour 0..23 of the balanced hour. */
  readonly hour: number;
  /** PowerSummary.stored after the balance (🔋 = ⚡·h, working batteries). */
  readonly stored: number;
  /** PowerSummary.capacity after the balance (🔋). */
  readonly capacity: number;
  /** PowerSummary.shedCount after the balance. */
  readonly shedCount: number;
}

/** BNC-02 which samples count and how they are grouped. */
export interface PowerSampleWindow {
  /** [F 5] dawn sample hour (05:00 — the night low before sunrise). */
  readonly dawnHour: number;
  /** [F 18] evening sample hour (18:00 — after the solar day). */
  readonly eveningHour: number;
  /** [T 18] night = hour >= nightStartHour or hour < nightEndHour (nightStartHour > nightEndHour). */
  readonly nightStartHour: number;
  /** [T 6] */
  readonly nightEndHour: number;
  /** Samples with day <= warmupDays are ignored (start transient). Integer >= 0. */
  readonly warmupDays: number;
}

/** BNC-03 min / mean / max of the stored 🔋 at one sample hour; count = samples taken. */
export interface StoredStat {
  readonly count: number;
  readonly min: number;
  readonly mean: number;
  readonly max: number;
}

/** BNC-03 distribution of one run's samples (only samples with day > warmupDays). */
export interface PowerDistributionStats {
  /** Samples counted. */
  readonly samples: number;
  /** Counted samples whose hour is a night hour (BNC-02). */
  readonly nightHours: number;
  /** Night samples with shedCount > 0 (an outage hour). */
  readonly nightOutageHours: number;
  /** nightOutageHours / nightHours; null when nightHours = 0. */
  readonly nightOutageRate: number | null;
  /** Stored at the dawnHour samples; null when there is none. */
  readonly dawn: StoredStat | null;
  /** Stored at the eveningHour samples; null when there is none. */
  readonly evening: StoredStat | null;
  /** Max stored over the counted samples (0 when none). */
  readonly peakStored: number;
  /** Max capacity over the counted samples (0 when none). */
  readonly peakCapacity: number;
}

/** BNC-10 one consumer load of the synthetic sweep net. */
export interface PowerSweepLoad {
  /** A consumer kind (buildConfig powerDelta < 0). */
  readonly kind: BuildingKindId;
  /** Buildings of this kind (integer >= 1). */
  readonly count: number;
  /**
   * Switched on for the balances whose calendar hour h is in [fromHour, toHour); fromHour > toHour wraps past midnight
   * (h >= fromHour or h < toHour); fromHour === toHour = all day. Off (enabled false) otherwise.
   */
  readonly fromHour: number;
  readonly toHour: number;
}

/** BNC-11 the swept axes (3 physics axes + battery count — BALANCE_BENCH guard rail ②, at most 4 axes). */
export interface PowerSweepAxes {
  /** BatterySpec.efficiency η values. */
  readonly efficiency: readonly number[];
  /** BatterySpec.selfDischargePerHour k values. */
  readonly selfDischargePerHour: readonly number[];
  /** Solar daytime peak ⚡ values (replace buildConfig.buildings[solarKind].powerDelta). */
  readonly solarPeak: readonly number[];
  /** [F 1, 2, 4] battery counts (integers >= 0). */
  readonly batteryCount: readonly number[];
}

/** BNC-11 one combination of the axes. */
export interface PowerSweepCell {
  readonly efficiency: number;
  readonly selfDischargePerHour: number;
  readonly solarPeak: number;
  readonly batteryCount: number;
}

/** BNC-12 raid-warning preparation: overdrive every generator and switch the 절전 kinds off for `hours` balances. */
export interface PowerPrepScenario {
  /** 1-based day of the warning. */
  readonly day: number;
  /** Calendar hour of the first prepared balance. */
  readonly startHour: number;
  /** [F 8] prepared balances (the warning lead time). */
  readonly hours: number;
  /** Load kinds switched off during the prepared hours (절전 — selected per sweep). */
  readonly shedKinds: readonly BuildingKindId[];
}

/** BNC-10 the synthetic layer-1 net and the sweep (values in src/data/benchConfig.ts POWER_SWEEP_CONFIG). */
export interface PowerSweepConfig {
  /** [T] balances = days x 24, balance i at calendar day floor(i / 24) + 1, hour i % 24, tick i x ticksPerGameHour. */
  readonly days: number;
  readonly sampling: PowerSampleWindow;
  /** Kinds used by the synthetic net (ARCH-18: data, never hard-coded in the runner). */
  readonly batteryKind: BuildingKindId;
  readonly solarKind: BuildingKindId;
  readonly generatorKind: BuildingKindId;
  /** [T] solar panels / fuel generators of the net (integers >= 0). */
  readonly solarPanels: number;
  readonly generators: number;
  readonly loads: readonly PowerSweepLoad[];
  readonly prep: PowerPrepScenario;
  readonly axes: PowerSweepAxes;
}

/** BNC-13 result of one cell. */
export interface PowerSweepCellResult {
  readonly cell: PowerSweepCell;
  /** batteryCount x the battery kind's capacity (🔋). */
  readonly capacity: number;
  /** summarizePowerSamples(baseline run samples, sweep.sampling). */
  readonly stats: PowerDistributionStats;
  /** Σ over the baseline balances of Σ over the batteries of stored-before-the-balance x k (🔋, BNC-13). */
  readonly selfDischargeLoss: number;
  /** Stored right after the last prepared balance: baseline run (no prep) vs prep run (🔋). */
  readonly prep: { readonly baselineStored: number; readonly preppedStored: number };
}

export interface PowerBenchApi {
  /** BNC-03 pure aggregation of one run's samples. */
  summarizePowerSamples(samples: readonly PowerHourSample[], sampling: PowerSampleWindow): PowerDistributionStats;
  /**
   * BNC-11 cartesian product of the axes, nested in this order (last axis fastest): efficiency → selfDischargePerHour
   * → solarPeak → batteryCount. Length = product of the axis lengths; values in their given order.
   */
  listPowerSweepCells(axes: PowerSweepAxes): readonly PowerSweepCell[];
  /** BNC-10/12/13 one cell (baseline run + prep run). Pure: config and sweep are never mutated. */
  runPowerSweepCell(cell: PowerSweepCell, sweep: PowerSweepConfig, config: SimConfig): PowerSweepCellResult;
  /** listPowerSweepCells(sweep.axes).map((cell) => runPowerSweepCell(cell, sweep, config)). */
  runPowerSweep(sweep: PowerSweepConfig, config: SimConfig): readonly PowerSweepCellResult[];
  /** BNC-14 ASCII table (ARCH-17): one header line, then one line per result in order. */
  formatPowerSweepReport(results: readonly PowerSweepCellResult[]): string;
}

// ---------------------------------------------------------------------------
// PR-W3-2A layer-2 combat arena bench (docs/BALANCE_BENCH.md §4-1 BNC-20~24). Pure and deterministic (the wall
// clock is injected — ARCH-14); every number comes from the SimConfig or CombatBenchConfig (src/data/combatBenchConfig.ts).
// ---------------------------------------------------------------------------

/** BNC-20 the ten arena variants (BALANCE_BENCH §4-1 table, this order). */
export type CombatBenchVariant =
  | 'baseline'
  | 'commanderKill'
  | 'commanderIgnore'
  | 'energyLow'
  | 'energyMid'
  | 'energyHigh'
  | 'pulseWeakOnly'
  | 'pulseStrongOnly'
  | 'cheese'
  | 'standard';
export const COMBAT_BENCH_VARIANTS: readonly CombatBenchVariant[] = [
  'baseline',
  'commanderKill',
  'commanderIgnore',
  'energyLow',
  'energyMid',
  'energyHigh',
  'pulseWeakOnly',
  'pulseStrongOnly',
  'cheese',
  'standard',
];

/** A tile offset (dx, dy) from a reference tile (the arena anchor tile, or the hatch for batteryOffsets). */
export interface TileOffset {
  readonly dx: number;
  readonly dy: number;
}

/** BNC-20 the bench settings. */
export interface CombatBenchConfig {
  /** [T 7] distinct uint32 seeds. */
  readonly seeds: readonly number[];
  /** [T 3000] ticks per arena run (5 real minutes at 1x) — 'timeout' after. */
  readonly maxTicks: number;
  readonly arena: {
    /**
     * [T 2 batteries] completed batteries at these offsets from the hatch (PWR-35 discharge source) — inside the
     * hatch clear radius and off the 3x3 squares of the hatch neighbours (the enemy goal tiles stay wide, CMB-40).
     */
    readonly batteryOffsets: readonly TileOffset[];
    /**
     * Overhaul R0 (no canyon): the arena anchor tile = hatch + this offset (the old canyon mouth stand-in, east of the
     * base). The wave enters from the passable east-edge tiles (x = W - 1) whose row is within entranceHalfHeight of
     * the anchor row (the old canyon corridor stand-in).
     */
    readonly anchorFromHatch: TileOffset;
    readonly entranceHalfHeight: number;
    /** [T 4] defenders, placed on formationOffsets[0..defenders). */
    readonly defenders: number;
    /**
     * Fixed formation tiles relative to the mouth tile (west front yard). The builder clears the natural object of
     * every formation / cheese / standard tile in every variant (the same arena on every seed — BNC-20 1B).
     */
    readonly formationOffsets: readonly TileOffset[];
    /** Defender gear (pistol · standard ammo · workwear · smoke 1 · shooting level). */
    readonly defenderLoadout: {
      readonly weapon: WeaponId;
      readonly ammo: AmmoKindId;
      readonly armor: readonly ArmorId[];
      readonly shootingLevel: number;
      readonly smokeCharges: number;
    };
    /** [T 600] eHP budget fed to composeWaveKinds (STY-41). */
    readonly waveBudget: number;
    /** [T] starting 🔋 per energy variant (bridge ① — replaced by the BNC-03 measurements). */
    readonly energy: { readonly low: number; readonly mid: number; readonly high: number };
    /** 'cheese' layout: barricade tiles (a 1-wide maze at the mouth). */
    readonly cheeseLayout: readonly TileOffset[];
    /** 'standard' layout: a barricade row in front of the formation (overhaul R0: sandbags deleted). */
    readonly standardLayout: readonly TileOffset[];
  };
  readonly kpi: {
    /** [T ?] first measured baseline (null = 'unset' until recorded). */
    readonly tempoBaseline: { readonly engagementTicks: number; readonly meanTtkTicks: number } | null;
    /** [F 0.15] |measured / baseline − 1| <= this → pass. */
    readonly tempoTolerance: number;
    /** [F −0.25 ~ −0.10] commander Δ pass band (inclusive). */
    readonly commanderDelta: { readonly min: number; readonly max: number };
    /** [T ?] weak / strong pulse efficiency ratio target (taste card reference; null = none). */
    readonly pulseBalanceTarget: number | null;
  };
}

/** BNC-20 one runnable arena (options.tilesPerTick = getGaitTilesPerTick('run', SimConfig.movement), PR-GAIT). */
export interface CombatBenchArena {
  readonly setup: CombatArenaSetup;
  readonly options: CombatArenaRunOptions;
}

export interface CombatBenchRunRecord {
  readonly seed: number;
  readonly variant: CombatBenchVariant;
  readonly summary: CombatArenaSummary;
}

/** BNC-21 verdicts. 'invalid' = a zero denominator. */
export type CombatKpiVerdict = 'pass' | 'fail' | 'taste' | 'unset' | 'invalid';

export type CombatKpiId = 'tempo' | 'commanderDelta' | 'energyDelta' | 'pulseBalance' | 'antiCheeseDelta';
export const COMBAT_KPI_IDS: readonly CombatKpiId[] = ['tempo', 'commanderDelta', 'energyDelta', 'pulseBalance', 'antiCheeseDelta'];

/**
 * BNC-21 one KPI. `values` keys (1B contract; each a mean over the seeds of the named variant's runs, null = not
 * computable — no run of a needed variant, or every value null):
 * - tempo: engagementTicks, meanTtkTicks ('baseline').
 * - commanderDelta: allyDamageDelta (verdict), engagementDelta — (kill − ignore) / ignore.
 * - energyDelta: lowAllyDamage, midAllyDamage, highAllyDamage, lowAlliesDowned, midAlliesDowned, highAlliesDowned.
 * - pulseBalance: weakEfficiency ('pulseWeakOnly' pulseEfficiency.weakPulse), strongEfficiency ('pulseStrongOnly'
 *   pulseEfficiency.strongPulse), ratio = weak / strong.
 * - antiCheeseDelta: standardAllyDamage, cheeseAllyDamage, delta = (standard − cheese) / standard (verdict).
 * A zero denominator or a null input of the verdict value → 'invalid' (the delta / ratio is then null).
 */
export interface CombatKpi {
  readonly id: CombatKpiId;
  readonly verdict: CombatKpiVerdict;
  /** Named measured values (null = not computable). */
  readonly values: Readonly<Record<string, number | null>>;
}

export interface CombatBenchOptions {
  /** Default bench.seeds. */
  readonly seeds?: readonly number[];
  /** Default COMBAT_BENCH_VARIANTS. */
  readonly variants?: readonly CombatBenchVariant[];
}

export interface CombatBenchResult {
  /** Seed-major: for each seed (options order) every variant (options order). */
  readonly runs: readonly CombatBenchRunRecord[];
  /** COMBAT_KPI_IDS order (computeCombatKpis(runs, bench)). */
  readonly kpis: readonly CombatKpi[];
  /** Wall-clock (the only non-deterministic value — excluded from result comparisons). */
  readonly elapsedMs: number;
}

export interface CombatBenchApi {
  /** BNC-20 the arena of one seed and variant. */
  buildCombatBenchArena(seed: number, variant: CombatBenchVariant, config: SimConfig, bench: CombatBenchConfig): CombatBenchArena;
  /** BNC-21 the five KPIs (variant means over seeds). Pure. */
  computeCombatKpis(runs: readonly CombatBenchRunRecord[], bench: CombatBenchConfig): readonly CombatKpi[];
  /** BNC-23 seeds × variants through runCombatArena + summarizeCombatArenaRun; `now` called exactly twice. */
  runCombatBench(options: CombatBenchOptions, config: SimConfig, bench: CombatBenchConfig, now: () => number): CombatBenchResult;
  /** BNC-23 markdown KPI table + per-variant summary table (ASCII keys only — ARCH-17). */
  formatCombatBenchReport(result: CombatBenchResult): string;
}
