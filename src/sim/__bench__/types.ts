/**
 * ARCH-14 headless batch simulator — W2 "15-day survival" bench (docs/spec/world.md WLD-120~122).
 *
 * Pure and deterministic: the bench drives `stepWorld` with a scripted player (`Sim15dPolicy`) that only issues
 * standard SimCommands (never `debug*`). Wall-clock timing is injected (`now`), never read here (ARCH-01). The CLI
 * `npm run sim:15d` (scripts/sim-15d.mjs, phase 2) runs `BENCH_CONFIG.seeds` x `BENCH_CONFIG.days` and prints
 * `formatSim15dReport`; `npm test` only runs a short smoke (`BENCH_CONFIG.smokeDays`).
 */

import type { RecipeId } from '../food/types';
import type { DeathCause } from '../health/types';
import type { GrowingCropId } from '../map/types';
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
    /** Growing zone tiles. */
    readonly growing: number;
  };
  /** Keep designating trees while storage wood (+ wood on the ground) < woodTarget. */
  readonly woodTarget: number;
  /** Keep designating rocks while storage stone (+ stone on the ground) < stoneTarget. */
  readonly stoneTarget: number;
  /** Keep designating ruins while storage steel (+ steel on the ground) < steelTarget. */
  readonly steelTarget: number;
  /** Growing zone size (tiles). */
  readonly growingTiles: number;
  /**
   * Crop of the growing zone (W2-5 phase 2: injected instead of reading the UI's VIEW_CONFIG.zoneDefaults.growingCrop;
   * the initial value equals it).
   */
  readonly growingCrop: GrowingCropId;
  /** The electric stove bill (doUntilX). */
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
}

export interface Sim15dOptions {
  readonly seed: number;
  /** Whole game days (integer >= 1). */
  readonly days: number;
  readonly policy: Sim15dPolicy;
}

/** WLD-120 one colonistDied event of the run. */
export interface Sim15dDeath {
  readonly tick: number;
  readonly colonistId: ColonistId;
  readonly causes: readonly DeathCause[];
}

/** WLD-120 deterministic result of one run (no wall-clock value). */
export interface Sim15dResult {
  readonly seed: number;
  readonly days: number;
  /** days x hoursPerGameDay x ticksPerGameHour — every tick is simulated. */
  readonly ticks: number;
  /** world.tick at the end (=== ticks: stepWorld never pauses itself, not even on a death). */
  readonly finalTick: number;
  /** colonistIds.length of the created world. */
  readonly colonists: number;
  /** Colonists whose lifeById is not 'dead' at the end. */
  readonly alive: number;
  /** Every colonistDied event, in emission order. */
  readonly deaths: readonly Sim15dDeath[];
  /** deaths.length === 0. */
  readonly zeroDeaths: boolean;
  /** Σ needs.nutrition[kind] x (storage + ground stacks) — the P1a-01 food indicator sum. */
  readonly foodNutrition: number;
  /** floor(foodNutrition / (alive x hoursPerGameDay x 100 / hunger.hoursToEmpty x hunger.tierMultiplier.light)); null when alive = 0. */
  readonly foodDays: number | null;
  /** PWR-40 getPowerSummary(final map, final tick). */
  readonly power: PowerSummary;
  /** Mood (moodById[id].mood) of the colonists alive at the end: mean and minimum; null when alive = 0. */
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
  /** runs.length > 0 and every run has zeroDeaths and saveBytes <= saveBudgetBytes. */
  readonly passed: boolean;
  /** Seeds of the failing runs, in run order. */
  readonly failedSeeds: readonly number[];
  readonly totalDeaths: number;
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
