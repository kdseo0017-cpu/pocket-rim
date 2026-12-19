/**
 * 개편 R8 WRP-30~36 35-day act-1 batch simulator (docs/spec/act1Wrap.md §4, ARCH-14 · BALANCE_BENCH layer 2).
 *
 * Pure headless runner: the wall clock only enters through the optional injected `now` of `runAct1Batch` (called exactly
 * twice — ARCH-01), and every tick / hour / day count comes from `config.world` or the injected `Act1BenchConfig`
 * (values: src/data/act1BenchConfig.ts). Game code never imports this module (WRP-36).
 *
 * - WRP-31 policy: the sim:15d base policy (WLD-121) at hour boundaries + muster on a detector `raidWarning` (the
 *   30~60 s alert) / dismiss on a `raidEnded` seen in the previous step's events (raids ON — config unchanged).
 * - WRP-32 relay scenario: the WLD-140 raid preset + one completed old-world relay on the base battery net, `[가동]` on
 *   the first step, run `relayHorizonDays` days, twice per seed: policy control (reported) and repel control (gate).
 * - WRP-33 measurements, WRP-34 verdict (starvation deadlock 0 · power cycle block 0 · EVERY repel-control relay run
 *   assembled and completed after all scheduled waves — a structural invariant, like the two 0-count gates).
 *
 * Interpretations (not in the spec text — listed for the PR body):
 * ① "그 틱에 소집": a warning is an event of the step that simulated tick t, so the muster Command goes into the very next
 *    `stepWorld` call (applied at the start of tick t + 1, the earliest a Command can act). The policy musters only while
 *    the formation is inactive (ORD-33 re-muster is a no-op anyway) and dismisses only while it is active and no new
 *    warning came in the same step (a raid that ends as the next one is announced keeps the formation).
 * ② A rejected muster (e.g. `noCombatLocker` — the base policy never builds a combat locker) is counted, not retried
 *    differently: the policy is WLD-121 + muster / dismiss only (WRP-31 해석 ③ "정책 범위 밖").
 * ③ Starvation deadlock: a `colonistIncapacitated` whose causes contain 'starvation' while the hatch storage (after that
 *    step) holds > 0 of any FOOD_ITEM_IDS item (the WRP-02 food sum).
 * ④ Power cycle block: from the `powerShed` / `powerRestored` events (emitted by the 25-tick realtime power step) of
 *    buildings whose kind has `dynamicLoad: 'hvac'`. A block = `cycleFlips` flips of one hvac inside a sliding window of
 *    `ticksPerGameHour` ticks (flip ticks t with t > latest − ticksPerGameHour); the building's window restarts after a
 *    block so one long oscillation is counted once per window.
 * ⑤ The relay scenario runs twice per batch seed (the preset's seed replaced by it; policy + repel control); a seed whose
 *    map cannot hold the preset layout is reported with its RaidPresetError, and an unassembled repel run fails the gate. The WRP-34 0-count gates
 *    (deadlock · cycle block) read the 35-day runs AND the relay runs — the base policy never builds an hvac, so only the
 *    relay scene (preset hvac on a battery + solar net with the ⚡100 relay) can exercise the hvac shed / restore path.
 * ⑥ Survival on the last day = at least one active colonist at the end (colonists never die — WLD-177).
 */

import { FOOD_ITEM_IDS } from '../items/types';
import type { BuildingId, BuildingKindId } from '../map/types';
import { readPowerSlots } from '../power';
import type { ResearchNodeId } from '../research/types';
import { createRaidPresetWorld, createWorld, getGameTime, stepWorld } from '../world';
import { relayProgressTarget } from '../world/relay';
import type {
  ColonistId,
  PresetBuildingSpec,
  RaidPresetConfig,
  SimCommand,
  SimConfig,
  SimEvent,
  WorldState,
} from '../world/types';
import { createBasePolicy } from './basePolicy';
import type { BasePolicyConfig } from './types';

// ---------------------------------------------------------------------------
// Contracts
// ---------------------------------------------------------------------------

/** WRP-31 muster options (the `musterBattleFormation` Command fields). */
export interface Act1MusterOptions {
  readonly combatPowerSwitch: boolean;
  readonly evacuateNonCombatants: boolean;
}

/** WRP-30~33 bench settings (values: src/data/act1BenchConfig.ts ACT1_BENCH_CONFIG). */
export interface Act1BenchConfig {
  /** Deterministic seeds (uint32). */
  readonly seeds: readonly number[];
  /** [F 35] game days per seed. */
  readonly days: number;
  /** WLD-121 base policy knobs (the sim:15d policy). */
  readonly policy: BasePolicyConfig;
  readonly muster: Act1MusterOptions;
  /** [T 4] flips of one hvac within one game hour that count as a power cycle block. */
  readonly cycleFlips: number;
  readonly relay: {
    /** [T 6] game days the relay scenario runs after `[가동]`. */
    readonly horizonDays: number;
    /** WLD-140 preset the scenario starts from (its seed is replaced by the run seed). */
    readonly preset: RaidPresetConfig;
    /** The relay building added to the preset's completed buildings. */
    readonly building: PresetBuildingSpec;
    /** Research node added to the preset's completed list (the relay's requiredResearch). */
    readonly researchNode: ResearchNodeId;
  };
}

/** WRP-31 policy: the world before the step + the events of the previous step (empty before the first step). */
export type Act1Policy = (world: WorldState, lastEvents: readonly SimEvent[], config: SimConfig) => readonly SimCommand[];

/** WRP-33 one starvation deadlock (interpretation ③). */
export interface Act1StarvationDeadlock {
  readonly tick: number;
  readonly colonistId: ColonistId;
  /** FOOD_ITEM_IDS units in the hatch storage after that step (> 0). */
  readonly hatchFood: number;
}

/** One hvac shed / restore flip (from the power events). */
export interface HvacFlip {
  readonly tick: number;
  readonly buildingId: BuildingId;
}

/** WRP-33 one power cycle block (interpretation ④). */
export interface PowerCycleBlock {
  /** Tick of the flip that reached `cycleFlips`. */
  readonly tick: number;
  readonly buildingId: BuildingId;
  /** Flips inside the window (= cycleFlips). */
  readonly flips: number;
}

/** The WRP-33 counters shared by the 35-day runs and the relay scenario. */
export interface Act1Measurements {
  readonly startTick: number;
  readonly finalTick: number;
  readonly colonistsStart: number;
  readonly colonistsEnd: number;
  /** Active colonists at the end. */
  readonly activeEnd: number;
  /** `colonyDefeated` events (all colonists incapacitated). */
  readonly defeats: number;
  readonly firstDefeatTick: number | null;
  readonly incapacitations: number;
  /** `colonistIncapacitated` with cause 'starvation'. */
  readonly starvationDowns: number;
  readonly starvationDeadlocks: readonly Act1StarvationDeadlock[];
  readonly hvacFlips: number;
  readonly powerCycleBlocks: readonly PowerCycleBlock[];
  /** Completed hvac buildings at the end (0 = the shed / restore path was never exercised). */
  readonly hvacsEnd: number;
  /** Enemies on the map at the end (a raid still running). */
  readonly enemiesEnd: number;
  readonly raidWarnings: number;
  /** `raidStarted` events. */
  readonly raids: number;
  readonly raidsEnded: number;
  /** `colonistJoined` events. */
  readonly joined: number;
  /** `caravanArrived` events. */
  readonly caravanVisits: number;
  readonly mustersIssued: number;
  /** `commandRejected` of musterBattleFormation, by reason. */
  readonly musterRejected: Readonly<Record<string, number>>;
  readonly dismissesIssued: number;
  /** Raids launched from a plan whose relayWave was set. */
  readonly relayWavesLaunched: number;
  readonly act1CompletedTick: number | null;
}

/** WRP-33 one 35-day seed. */
export interface Act1RunResult extends Act1Measurements {
  readonly seed: number;
  readonly days: number;
  readonly ticks: number;
  readonly defeated: boolean;
  /** Interpretation ⑥. */
  readonly survived: boolean;
}

/**
 * WRP-32 relay scenario control: 'policy' = the WRP-31 minimal defence fights (balance — reported only);
 * 'repel' = every raider is repelled the tick it appears (bench-only state edit), so the run checks the completion
 * path alone (waves 12/36/60 h launch, 60 h powered progress, completion after wave 3 — DAG ③-2 "완료 가능").
 */
export type RelayControl = 'policy' | 'repel';

/** WRP-32 / 33 the relay scenario of one seed. */
export interface Act1RelayResult {
  readonly seed: number;
  readonly control: RelayControl;
  /** null when the preset assembled; else the RaidPresetError message (no run). */
  readonly assemblyError: string | null;
  readonly horizonDays: number;
  readonly relayBuildingId: BuildingId | null;
  /** The relay anchor is on the same power net as a battery of the preset (PWR-01). */
  readonly onBatteryNet: boolean;
  /** world.relay.activatedTick after the first step. */
  readonly activatedTick: number | null;
  /** The relay's `powered` slot after the first step (a 25-tick power step ran with the relay switched on). */
  readonly poweredAfterActivation: boolean;
  readonly progressTicks: number;
  readonly completed: boolean;
  readonly completedTick: number | null;
  readonly waves: number;
  readonly defeated: boolean;
  readonly measurements: Act1Measurements | null;
}

export interface Act1BatchOptions {
  /** Default bench.seeds. */
  readonly seeds?: readonly number[];
  /** Default bench.days. */
  readonly days?: number;
  /** Default bench.relay.horizonDays. */
  readonly relayHorizonDays?: number;
  /** Default: the run seeds. */
  readonly relaySeeds?: readonly number[];
}

/** WRP-34 verdict. */
export interface Act1Verdict {
  readonly passed: boolean;
  readonly starvationDeadlocks: number;
  readonly powerCycleBlocks: number;
  /** Policy-control relay runs / completions (WRP-32 — balance, reported only). */
  readonly relayRuns: number;
  readonly relayCompletions: number;
  /** Repel-control relay runs / completions with every scheduled wave launched (WRP-34 completion-path gate). */
  readonly relayPathRuns: number;
  readonly relayPathCompletions: number;
  /** 35-day seeds with a deadlock or a cycle block. */
  readonly failedSeeds: readonly number[];
  /** Relay seeds with a deadlock or a cycle block. */
  readonly relayFailedSeeds: readonly number[];
}

export interface Act1BatchResult {
  readonly runs: readonly Act1RunResult[];
  readonly relays: readonly Act1RelayResult[];
  /** WRP-32 the repel-control relay runs (completion path). */
  readonly relayPaths: readonly Act1RelayResult[];
  readonly verdict: Act1Verdict;
  /** Wall clock (0 without `now`) — the only non-deterministic value, excluded from result comparisons. */
  readonly elapsedMs: number;
}

// ---------------------------------------------------------------------------
// Pure measurement helpers
// ---------------------------------------------------------------------------

/** WRP-02 food sum: FOOD_ITEM_IDS units in the hatch storage. */
export function hatchFoodCount(storage: WorldState['storage']): number {
  const byKind = storage as Readonly<Record<string, number | undefined>>;
  let total = 0;
  for (const id of FOOD_ITEM_IDS) total += byKind[id] ?? 0;
  return total;
}

/** Interpretation ③: starvation is among the causes and the hatch holds food. */
export function isStarvationDeadlock(causes: readonly string[], hatchFood: number): boolean {
  return causes.includes('starvation') && hatchFood > 0;
}

/** Interpretation ④: power cycle blocks of hvac flips (any order in; processed by tick, then input order). */
export function findPowerCycleBlocks(
  flips: readonly HvacFlip[],
  ticksPerGameHour: number,
  cycleFlips: number,
): PowerCycleBlock[] {
  const ordered = flips.map((flip, index) => ({ flip, index })).sort((a, b) => a.flip.tick - b.flip.tick || a.index - b.index);
  const windows = new Map<BuildingId, number[]>();
  const blocks: PowerCycleBlock[] = [];
  for (const { flip } of ordered) {
    const recent = (windows.get(flip.buildingId) ?? []).filter((t) => t > flip.tick - ticksPerGameHour);
    recent.push(flip.tick);
    if (recent.length >= cycleFlips) {
      blocks.push({ tick: flip.tick, buildingId: flip.buildingId, flips: recent.length });
      windows.set(flip.buildingId, []);
    } else {
      windows.set(flip.buildingId, recent);
    }
  }
  return blocks;
}

/**
 * WRP-34: deadlock 0 · cycle block 0 over the 35-day runs and the relay runs (interpretation ⑤), the relay completes in
 * at least one seed. Numeric balance (survival etc.) is reported only (OQ-336).
 */
/**
 * WRP-34 verdict: no starvation deadlock and no power cycle block in any run (35-day + both relay controls), and EVERY
 * repel-control relay run assembled and completed with `requiredWaves` (= storyteller.relay.waves.length) relay waves
 * launched — with combat removed nothing random is left, so one incomplete seed is a structural defect (R8 review B1).
 * The policy-control completions are reported only (balance — OQ-336).
 */
export function judgeAct1Batch(
  runs: readonly Act1RunResult[],
  relays: readonly Act1RelayResult[],
  relayPaths: readonly Act1RelayResult[],
  requiredWaves: number,
): Act1Verdict {
  let starvationDeadlocks = 0;
  let powerCycleBlocks = 0;
  const failedSeeds: number[] = [];
  const relayFailedSeeds: number[] = [];
  for (const run of runs) {
    starvationDeadlocks += run.starvationDeadlocks.length;
    powerCycleBlocks += run.powerCycleBlocks.length;
    if (run.starvationDeadlocks.length > 0 || run.powerCycleBlocks.length > 0) failedSeeds.push(run.seed);
  }
  for (const relay of [...relays, ...relayPaths]) {
    const m = relay.measurements;
    if (m === null) continue;
    starvationDeadlocks += m.starvationDeadlocks.length;
    powerCycleBlocks += m.powerCycleBlocks.length;
    if ((m.starvationDeadlocks.length > 0 || m.powerCycleBlocks.length > 0) && !relayFailedSeeds.includes(relay.seed)) {
      relayFailedSeeds.push(relay.seed);
    }
  }
  const relayRuns = relays.filter((relay) => relay.assemblyError === null).length;
  const relayCompletions = relays.filter((relay) => relay.completed).length;
  const relayPathRuns = relayPaths.filter((relay) => relay.assemblyError === null).length;
  const relayPathCompletions = relayPaths.filter((relay) => relay.completed && relay.waves >= requiredWaves).length;
  return {
    passed:
      runs.length > 0 &&
      starvationDeadlocks === 0 &&
      powerCycleBlocks === 0 &&
      relayPaths.length > 0 &&
      relayPathRuns === relayPaths.length &&
      relayPathCompletions === relayPathRuns,
    starvationDeadlocks,
    powerCycleBlocks,
    relayRuns,
    relayCompletions,
    relayPathRuns,
    relayPathCompletions,
    failedSeeds,
    relayFailedSeeds,
  };
}

// ---------------------------------------------------------------------------
// WRP-31 policy
// ---------------------------------------------------------------------------

/**
 * WRP-31: WLD-121 base policy hourly + muster on the detector warning (the 30~60 s alert — 개편 R7 24h sign / radar
 * warnings are for preparation; mustering a day early exhausts the formation) / dismiss on a raid end.
 */
export function createAct1Policy(policyConfig: BasePolicyConfig, muster: Act1MusterOptions): Act1Policy {
  const base = createBasePolicy(policyConfig);
  const musterCommand: SimCommand = {
    type: 'musterBattleFormation',
    combatPowerSwitch: muster.combatPowerSwitch,
    evacuateNonCombatants: muster.evacuateNonCombatants,
  };
  return (world, lastEvents, config) => {
    let warned = false;
    let ended = false;
    for (const event of lastEvents) {
      if (event.kind === 'raidWarning' && event.payload.source === 'detector') warned = true;
      else if (event.kind === 'raidEnded') ended = true;
    }
    const commands: SimCommand[] = [];
    if (warned && !world.battleFormation.active) commands.push(musterCommand);
    else if (ended && !warned && world.battleFormation.active) commands.push({ type: 'dismissBattleFormation' });
    if (world.tick % config.world.ticksPerGameHour === 0) commands.push(...base(world, config));
    return commands;
  };
}

// ---------------------------------------------------------------------------
// Shared run loop
// ---------------------------------------------------------------------------

const NO_EVENTS: readonly SimEvent[] = [];

function isHvacKind(kind: BuildingKindId, config: SimConfig): boolean {
  return config.build.buildings[kind].dynamicLoad === 'hvac';
}

interface LoopOutcome {
  readonly world: WorldState;
  readonly measurements: Act1Measurements;
}

/**
 * WRP-32 'repel' control: every raider on the map is at 0 HP after this step (bench-only state edit, never game code —
 * WRP-36), so the world removes them as killed on the next step and the raid ends by the normal rules.
 */
export function repelRaiders(world: WorldState): WorldState {
  if (!world.combat.enemies.some((enemy) => enemy.health.hp > 0)) return world;
  const enemies = world.combat.enemies.map((enemy) => (enemy.health.hp > 0 ? { ...enemy, health: { ...enemy.health, hp: 0 } } : enemy));
  return { ...world, combat: { ...world.combat, enemies } };
}

/** Steps `ticks` times from `start` (unpaused) with the policy; `firstCommands` go before the first step's policy output. */
function runLoop(
  start: WorldState,
  ticks: number,
  config: SimConfig,
  bench: Act1BenchConfig,
  policy: Act1Policy,
  firstCommands: readonly SimCommand[],
  afterFirstStep: (world: WorldState) => void,
  control: RelayControl = 'policy',
): LoopOutcome {
  let world: WorldState = { ...start, paused: false };
  let lastEvents: readonly SimEvent[] = NO_EVENTS;
  const deadlocks: Act1StarvationDeadlock[] = [];
  const flips: HvacFlip[] = [];
  const musterRejected: Record<string, number> = {};
  const relayWaveRaidIds = new Set<number>();
  let defeats = 0;
  let firstDefeatTick: number | null = null;
  let incapacitations = 0;
  let starvationDowns = 0;
  let raidWarnings = 0;
  let raids = 0;
  let raidsEnded = 0;
  let joined = 0;
  let caravanVisits = 0;
  let mustersIssued = 0;
  let dismissesIssued = 0;
  let relayWavesLaunched = 0;
  let act1CompletedTick: number | null = null;

  for (let step = 0; step < ticks; step++) {
    const plan = world.storyteller.plannedRaid;
    if (plan !== null && plan.relayWave !== null) relayWaveRaidIds.add(plan.raidId);

    const policyCommands = policy(world, lastEvents, config);
    const commands = step === 0 && firstCommands.length > 0 ? [...firstCommands, ...policyCommands] : policyCommands;
    for (const command of commands) {
      if (command.type === 'musterBattleFormation') mustersIssued += 1;
      else if (command.type === 'dismissBattleFormation') dismissesIssued += 1;
    }

    const stepped = stepWorld(world, commands, config);
    world = control === 'repel' ? repelRaiders(stepped.world) : stepped.world;
    if (step === 0) afterFirstStep(world);

    for (const event of stepped.events) {
      switch (event.kind) {
        case 'colonistIncapacitated': {
          incapacitations += 1;
          if (event.payload.causes.includes('starvation')) {
            starvationDowns += 1;
            const hatchFood = hatchFoodCount(world.storage);
            if (isStarvationDeadlock(event.payload.causes, hatchFood)) {
              deadlocks.push({ tick: event.tick, colonistId: event.payload.colonistId, hatchFood });
            }
          }
          break;
        }
        case 'colonyDefeated':
          defeats += 1;
          if (firstDefeatTick === null) firstDefeatTick = event.tick;
          break;
        case 'powerShed':
        case 'powerRestored':
          if (isHvacKind(event.payload.building, config)) flips.push({ tick: event.tick, buildingId: event.payload.buildingId });
          break;
        case 'raidWarning':
          raidWarnings += 1;
          break;
        case 'raidStarted':
          raids += 1;
          if (relayWaveRaidIds.has(event.payload.raidId)) relayWavesLaunched += 1;
          break;
        case 'raidEnded':
          raidsEnded += 1;
          break;
        case 'colonistJoined':
          joined += 1;
          break;
        case 'caravanArrived':
          caravanVisits += 1;
          break;
        case 'act1Completed':
          if (act1CompletedTick === null) act1CompletedTick = event.tick;
          break;
        case 'commandRejected':
          if (event.payload.command === 'musterBattleFormation') {
            musterRejected[event.payload.reason] = (musterRejected[event.payload.reason] ?? 0) + 1;
          }
          break;
        default:
          break;
      }
    }
    lastEvents = stepped.events;
  }

  const activeEnd = world.colonistIds.filter((id) => world.lifeById[id] === 'active').length;
  const hvacsEnd = Object.values(world.map.buildingsById).filter((b) => isHvacKind(b.kind, config)).length;
  return {
    world,
    measurements: {
      startTick: start.tick,
      finalTick: world.tick,
      colonistsStart: start.colonistIds.length,
      colonistsEnd: world.colonistIds.length,
      activeEnd,
      defeats,
      firstDefeatTick,
      incapacitations,
      starvationDowns,
      starvationDeadlocks: deadlocks,
      hvacFlips: flips.length,
      powerCycleBlocks: findPowerCycleBlocks(flips, config.world.ticksPerGameHour, bench.cycleFlips),
      hvacsEnd,
      enemiesEnd: world.combat.enemies.length,
      raidWarnings,
      raids,
      raidsEnded,
      joined,
      caravanVisits,
      mustersIssued,
      musterRejected,
      dismissesIssued,
      relayWavesLaunched,
      act1CompletedTick,
    },
  };
}

function ticksOfDays(days: number, config: SimConfig): number {
  return days * config.world.hoursPerGameDay * config.world.ticksPerGameHour;
}

const NO_COMMANDS: readonly SimCommand[] = [];
const IGNORE_WORLD = (): void => undefined;

// ---------------------------------------------------------------------------
// WRP-30 / 33 one 35-day seed
// ---------------------------------------------------------------------------

/** WRP-30: createWorld(seed) unpaused, `days` days with the WRP-31 policy; raids as configured (ON in SIM_CONFIG). */
export function runAct1Seed(seed: number, days: number, config: SimConfig, bench: Act1BenchConfig): Act1RunResult {
  const ticks = ticksOfDays(days, config);
  const policy = createAct1Policy(bench.policy, bench.muster);
  const { measurements } = runLoop(createWorld(seed, config), ticks, config, bench, policy, NO_COMMANDS, IGNORE_WORLD);
  return {
    ...measurements,
    seed,
    days,
    ticks,
    defeated: measurements.defeats > 0,
    survived: measurements.activeEnd > 0,
  };
}

// ---------------------------------------------------------------------------
// WRP-32 relay scenario
// ---------------------------------------------------------------------------

/** WRP-32 scene: the raid preset of `seed` with the relay building and its research node added. */
export function buildRelayPreset(seed: number, bench: Act1BenchConfig): RaidPresetConfig {
  const { preset, building, researchNode } = bench.relay;
  return {
    ...preset,
    seed,
    research: preset.research.includes(researchNode) ? preset.research : [...preset.research, researchNode],
    base: { ...preset.base, buildings: [...preset.base.buildings, building] },
  };
}

function findRelay(world: WorldState, kind: BuildingKindId): BuildingId | null {
  for (const building of Object.values(world.map.buildingsById)) if (building.kind === kind) return building.id;
  return null;
}

function isOnBatteryNet(world: WorldState, relayId: BuildingId, config: SimConfig): boolean {
  const relay = world.map.buildingsById[relayId];
  if (relay === undefined) return false;
  const net = world.powerGrid.netByTile[relay.anchorTile] ?? -1;
  if (net < 0) return false;
  return Object.values(world.map.buildingsById).some(
    (b) => config.power.batteries[b.kind] !== undefined && (world.powerGrid.netByTile[b.anchorTile] ?? -1) === net,
  );
}

/** WRP-32: assemble, `[가동]` on the first step, run `horizonDays` days with the WRP-31 policy. */
export function runRelayScenario(
  seed: number,
  horizonDays: number,
  config: SimConfig,
  bench: Act1BenchConfig,
  control: RelayControl = 'policy',
): Act1RelayResult {
  let start: WorldState;
  try {
    start = createRaidPresetWorld(config, buildRelayPreset(seed, bench));
  } catch (error) {
    return {
      seed,
      control,
      assemblyError: error instanceof Error ? error.message : String(error),
      horizonDays,
      relayBuildingId: null,
      onBatteryNet: false,
      activatedTick: null,
      poweredAfterActivation: false,
      progressTicks: 0,
      completed: false,
      completedTick: null,
      waves: 0,
      defeated: false,
      measurements: null,
    };
  }

  const relayId = findRelay(start, bench.relay.building.kind);
  const onBatteryNet = relayId !== null && isOnBatteryNet(start, relayId, config);
  const policy = createAct1Policy(bench.policy, bench.muster);
  const activate: readonly SimCommand[] = relayId === null ? NO_COMMANDS : [{ type: 'activateRelay', buildingId: relayId }];
  let activatedTick: number | null = null;
  let poweredAfterActivation = false;
  const { world, measurements } = runLoop(start, ticksOfDays(horizonDays, config), config, bench, policy, activate, (first) => {
    activatedTick = first.relay.activatedTick;
    const relay = relayId === null ? undefined : first.map.buildingsById[relayId];
    poweredAfterActivation = relay !== undefined && relay.enabled && readPowerSlots(relay, config.power).powered;
  }, control);

  return {
    seed,
    control,
    assemblyError: null,
    horizonDays,
    relayBuildingId: relayId,
    onBatteryNet,
    activatedTick,
    poweredAfterActivation,
    progressTicks: world.relay.progressTicks,
    completed: world.relay.completedTick !== null,
    completedTick: world.relay.completedTick,
    waves: measurements.relayWavesLaunched,
    defeated: measurements.defeats > 0,
    measurements,
  };
}

// ---------------------------------------------------------------------------
// WRP-30 batch entry
// ---------------------------------------------------------------------------

/** WRP-30: seeds × days (35-day runs), then the relay scenario per relay seed, then the WRP-34 verdict. */
export function runAct1Batch(
  options: Act1BatchOptions,
  config: SimConfig,
  bench: Act1BenchConfig,
  now?: () => number,
): Act1BatchResult {
  const seeds = options.seeds ?? bench.seeds;
  const days = options.days ?? bench.days;
  const horizonDays = options.relayHorizonDays ?? bench.relay.horizonDays;
  const relaySeeds = options.relaySeeds ?? seeds;

  const startedAt = now === undefined ? 0 : now();
  const runs = seeds.map((seed) => runAct1Seed(seed, days, config, bench));
  const relays = relaySeeds.map((seed) => runRelayScenario(seed, horizonDays, config, bench, 'policy'));
  const relayPaths = relaySeeds.map((seed) => runRelayScenario(seed, horizonDays, config, bench, 'repel'));
  const finishedAt = now === undefined ? 0 : now();

  return {
    runs,
    relays,
    relayPaths,
    verdict: judgeAct1Batch(runs, relays, relayPaths, config.storyteller.relay.waves.length),
    elapsedMs: finishedAt - startedAt,
  };
}

// ---------------------------------------------------------------------------
// Report (ASCII only — ARCH-17)
// ---------------------------------------------------------------------------

function formatTick(tick: number | null, config: SimConfig): string {
  if (tick === null) return '-';
  const time = getGameTime(tick, config.world);
  return `d${time.day}h${String(time.hour).padStart(2, '0')}`;
}

function formatRejects(rejected: Readonly<Record<string, number>>): string {
  const keys = Object.keys(rejected).sort();
  return keys.length === 0 ? '0' : keys.map((key) => `${key}:${rejected[key]}`).join(',');
}

const RUN_HEADER =
  'seed        survived  defeat     downs  starve  deadlock  hvac  flips  cycleBlk  raids(end)  enemiesEnd  colonists(+join)  caravans  muster(ok/rej)';

function formatRunLine(run: Act1RunResult, config: SimConfig): string {
  const rejected = Object.values(run.musterRejected).reduce((sum, n) => sum + n, 0);
  return [
    String(run.seed).padEnd(11),
    (run.survived ? 'yes' : 'no').padEnd(9),
    formatTick(run.firstDefeatTick, config).padEnd(10),
    String(run.incapacitations).padEnd(6),
    String(run.starvationDowns).padEnd(7),
    String(run.starvationDeadlocks.length).padEnd(9),
    String(run.hvacsEnd).padEnd(5),
    String(run.hvacFlips).padEnd(6),
    String(run.powerCycleBlocks.length).padEnd(9),
    `${run.raids}(${run.raidsEnded})`.padEnd(11),
    String(run.enemiesEnd).padEnd(11),
    `${run.colonistsEnd}(+${run.joined})`.padEnd(17),
    String(run.caravanVisits).padEnd(9),
    `${run.mustersIssued - rejected}/${rejected} ${formatRejects(run.musterRejected)}`,
  ].join(' ');
}

const RELAY_HEADER =
  'relay seed  net  powered  progress  completed  completedAt  hours  waves  raids(end)  enemiesEnd  defeat     downs  starve  deadlock  flips  cycleBlk';

function formatRelayLine(relay: Act1RelayResult, config: SimConfig): string {
  if (relay.assemblyError !== null || relay.measurements === null) {
    return `${String(relay.seed).padEnd(11)} preset not assembled: ${relay.assemblyError ?? 'unknown'}`;
  }
  const m = relay.measurements;
  const hours =
    relay.completedTick === null || relay.activatedTick === null
      ? '-'
      : ((relay.completedTick - relay.activatedTick) / config.world.ticksPerGameHour).toFixed(1);
  return [
    String(relay.seed).padEnd(11),
    (relay.onBatteryNet ? 'yes' : 'no').padEnd(4),
    (relay.poweredAfterActivation ? 'yes' : 'no').padEnd(8),
    `${Math.floor((relay.progressTicks * 100) / relayProgressTarget(config))}%`.padEnd(9),
    (relay.completed ? 'yes' : 'no').padEnd(10),
    formatTick(relay.completedTick, config).padEnd(12),
    hours.padEnd(6),
    String(relay.waves).padEnd(6),
    `${m.raids}(${m.raidsEnded})`.padEnd(11),
    String(m.enemiesEnd).padEnd(11),
    formatTick(m.firstDefeatTick, config).padEnd(10),
    String(m.incapacitations).padEnd(6),
    String(m.starvationDowns).padEnd(7),
    String(m.starvationDeadlocks.length).padEnd(9),
    String(m.hvacFlips).padEnd(6),
    String(m.powerCycleBlocks.length),
  ].join(' ');
}

/** WRP-33 / 34: the per-seed table, the relay table, deadlock / block details, then the PASS / FAIL line. */
export function formatAct1BatchReport(result: Act1BatchResult, config: SimConfig): string {
  const lines: string[] = [RUN_HEADER];
  for (const run of result.runs) lines.push(formatRunLine(run, config));
  lines.push('', `${RELAY_HEADER}   [policy control - balance, reported only]`);
  for (const relay of result.relays) lines.push(formatRelayLine(relay, config));
  lines.push('', `${RELAY_HEADER}   [repel control - completion path, WRP-34 gate]`);
  for (const relay of result.relayPaths) lines.push(formatRelayLine(relay, config));

  const details: string[] = [];
  for (const run of result.runs) {
    for (const d of run.starvationDeadlocks) {
      details.push(`deadlock seed=${run.seed} ${formatTick(d.tick, config)} tick=${d.tick} ${d.colonistId} hatchFood=${d.hatchFood}`);
    }
    for (const b of run.powerCycleBlocks) {
      details.push(`cycleBlock seed=${run.seed} ${formatTick(b.tick, config)} tick=${b.tick} building=${b.buildingId} flips=${b.flips}`);
    }
  }
  for (const relay of [...result.relays, ...result.relayPaths]) {
    for (const d of relay.measurements?.starvationDeadlocks ?? []) {
      details.push(`deadlock relaySeed=${relay.seed} ${formatTick(d.tick, config)} tick=${d.tick} ${d.colonistId} hatchFood=${d.hatchFood}`);
    }
    for (const b of relay.measurements?.powerCycleBlocks ?? []) {
      details.push(`cycleBlock relaySeed=${relay.seed} ${formatTick(b.tick, config)} tick=${b.tick} building=${b.buildingId} flips=${b.flips}`);
    }
  }
  if (details.length > 0) lines.push('', ...details);

  const v = result.verdict;
  lines.push(
    '',
    `${v.passed ? 'PASS' : 'FAIL'} runs=${result.runs.length} deadlocks=${v.starvationDeadlocks} cycleBlocks=${v.powerCycleBlocks} ` +
      `relay=${v.relayCompletions}/${v.relayRuns} completed (policy, reported) ` +
      `relayPath=${v.relayPathCompletions}/${v.relayPathRuns} completed (repel, gate) failed=[${v.failedSeeds.join(', ')}] ` +
      `relayFailed=[${v.relayFailedSeeds.join(', ')}]`,
  );
  return `${lines.join('\n')}\n`;
}

/** Script entry (`npm run sim:act1`): runs the batch and returns the printable report + the WRP-34 pass flag. */
export function runAct1BatchReport(
  options: Act1BatchOptions,
  config: SimConfig,
  bench: Act1BenchConfig,
  now: () => number,
): { readonly text: string; readonly passed: boolean; readonly result: Act1BatchResult } {
  const result = runAct1Batch(options, config, bench, now);
  return { text: formatAct1BatchReport(result, config), passed: result.verdict.passed, result };
}
