/**
 * ARCH-14 W2 15-day survival bench (docs/spec/world.md WLD-120~122).
 *
 * Pure headless runner: the clock only enters through the injected `now` of `timeSim15d` (ARCH-01), and every tick /
 * hour / day count comes from `config.world` (never a balance literal). `createBasePolicy` (WLD-121) lives in a
 * separate file; this module only drives `stepWorld`.
 */

import { getPowerSummary } from '../power';
import { createWorld, getGameTime, serializeWorld, stepWorld } from '../world';
import type { ColonistId, SimCommand, SimCommandType, SimConfig, WorldState } from '../world/types';
import type {
  PowerHourSample,
  Sim15dBenchConfig,
  Sim15dIncapacitation,
  Sim15dOptions,
  Sim15dResult,
  Sim15dRun,
  Sim15dRunOutput,
  Sim15dSummary,
  Sim15dTiming,
} from './types';
export { createBasePolicy } from './basePolicy';

/** Shared empty command list (the policy runs only at hour boundaries); never mutated. */
const NO_COMMANDS: readonly SimCommand[] = [];

interface SimulationOutcome {
  readonly result: Sim15dResult;
  readonly world: WorldState;
  readonly timing: Sim15dTiming;
}

/**
 * The single hot loop shared by `runSim15d` / `timeSim15d`. `now` is null when no timing is requested; when given it is
 * called exactly twice (right before the first step, right after the last one).
 */
function simulate(options: Sim15dOptions, receivedConfig: SimConfig, now: (() => number) | null): SimulationOutcome {
  // BNC-04: layer 1 runs with raids off (STY-02 — no reservation / composition / start); the input config is not mutated.
  const config: SimConfig = {
    ...receivedConfig,
    storyteller: { ...receivedConfig.storyteller, raids: { ...receivedConfig.storyteller.raids, enabled: false } },
  };
  const { seed, days, policy } = options;
  const { ticksPerGameHour, hoursPerGameDay } = config.world;
  const ticks = days * hoursPerGameDay * ticksPerGameHour;

  const created = createWorld(seed, config);
  const colonists = created.colonistIds.length;
  let world: WorldState = { ...created, paused: false };

  const incapacitations: Sim15dIncapacitation[] = [];
  const powerSamples: PowerHourSample[] = [];
  let commandsIssued = 0;
  const commandsByType: Partial<Record<SimCommandType, number>> = {};
  let commandsRejected = 0;

  const startedAt = now === null ? 0 : now();

  for (let step = 0; step < ticks; step++) {
    const t = world.tick;
    const commands = world.tick % ticksPerGameHour === 0 ? policy(world, config) : NO_COMMANDS;
    if (commands.length > 0) {
      for (const command of commands) {
        commandsIssued += 1;
        commandsByType[command.type] = (commandsByType[command.type] ?? 0) + 1;
      }
    }

    const stepped = stepWorld(world, commands, config);
    world = stepped.world;

    // BNC-01: one sample per game hour, taken right after the step that simulated tick t.
    if (t % ticksPerGameHour === 0) {
      const time = getGameTime(t, config.world);
      const summary = getPowerSummary(world.map, t, ticksPerGameHour, config.power, config.build, world);
      powerSamples.push({
        day: time.day,
        hour: time.hour,
        stored: summary.stored,
        capacity: summary.capacity,
        shedCount: summary.shedCount,
      });
    }

    for (const event of stepped.events) {
      if (event.kind === 'colonistIncapacitated') {
        incapacitations.push({ tick: event.tick, colonistId: event.payload.colonistId, causes: event.payload.causes });
      } else if (event.kind === 'commandRejected' || event.kind === 'buildingRejected') {
        commandsRejected += 1;
      }
    }
  }

  const finishedAt = now === null ? 0 : now();
  const totalMs = finishedAt - startedAt;

  // WLD-177 (overhaul R1): nobody dies — food days and mood cover every colonist; `active` counts lifeById active.
  const livingIds: readonly ColonistId[] = world.colonistIds;
  const alive = livingIds.length;
  const active = world.colonistIds.filter((id) => world.lifeById[id] === 'active').length;

  const nutritionTable = config.needs.nutrition as Readonly<Record<string, number>>;
  const storageByKind = world.storage as Readonly<Record<string, number | undefined>>;
  let foodNutrition = 0;
  for (const kind of Object.keys(nutritionTable)) {
    const per = nutritionTable[kind] ?? 0;
    let amount = storageByKind[kind] ?? 0;
    for (const item of Object.values(world.items)) {
      if (item.itemKind === kind) amount += item.amount;
    }
    foodNutrition += per * amount;
  }

  const dailyNeed =
    alive *
    hoursPerGameDay *
    (100 / config.needs.hunger.hoursToEmpty) *
    config.needs.hunger.tierMultiplier.light;
  const foodDays = alive === 0 ? null : Math.floor(foodNutrition / dailyNeed);

  let mood: Sim15dResult['mood'] = null;
  if (alive > 0) {
    let sum = 0;
    let min = Number.POSITIVE_INFINITY;
    for (const colonistId of livingIds) {
      const value = world.moodById[colonistId]?.mood ?? 0;
      sum += value;
      if (value < min) min = value;
    }
    mood = { average: sum / alive, min };
  }

  const result: Sim15dResult = {
    seed,
    days,
    ticks,
    finalTick: world.tick,
    colonists,
    active,
    incapacitations,
    zeroIncapacitations: incapacitations.length === 0,
    foodNutrition,
    foodDays,
    power: getPowerSummary(world.map, world.tick, ticksPerGameHour, config.power, config.build, world),
    powerSamples,
    mood,
    researchCompleted: world.research.completed.length,
    saveBytes: JSON.stringify(serializeWorld(world)).length,
    commandsIssued,
    commandsByType,
    commandsRejected,
  };

  return { result, world, timing: { totalMs, msPerTick: totalMs / ticks } };
}

/** WLD-120: createWorld(seed) unpaused, then days x hoursPerGameDay x ticksPerGameHour steps (policy hourly). */
export function runSim15d(options: Sim15dOptions, config: SimConfig): Sim15dRunOutput {
  const { result, world } = simulate(options, config, null);
  return { result, world };
}

/** WLD-120: the same run plus timing; `now` is called exactly twice (createWorld and the save size excluded). */
export function timeSim15d(
  options: Sim15dOptions,
  config: SimConfig,
  now: () => number,
): Sim15dRun {
  const { result, timing } = simulate(options, config, now);
  return { result, timing };
}

/** WLD-122: pass only when every run has zero incapacitations (WLD-177) and fits the save budget. */
export function summarizeSim15d(
  runs: readonly Sim15dRun[],
  bench: Sim15dBenchConfig,
): Sim15dSummary {
  const failedSeeds: number[] = [];
  let totalIncapacitations = 0;
  let maxSaveBytes = 0;
  let worstMsPerTick = 0;

  for (const run of runs) {
    const { result, timing } = run;
    if (!result.zeroIncapacitations || result.saveBytes > bench.saveBudgetBytes) failedSeeds.push(result.seed);
    totalIncapacitations += result.incapacitations.length;
    if (result.saveBytes > maxSaveBytes) maxSaveBytes = result.saveBytes;
    if (timing.msPerTick > worstMsPerTick) worstMsPerTick = timing.msPerTick;
  }

  return {
    passed: runs.length > 0 && failedSeeds.length === 0,
    failedSeeds,
    totalIncapacitations,
    maxSaveBytes,
    worstMsPerTick,
  };
}

const REPORT_HEADER =
  'seed        active    downs    foodDays  power(sup/dem/shed)  mood(avg/min)  research  saveBytes  ms/tick  cmds  rejected';

function formatRunLine(run: Sim15dRun): string {
  const { result, timing } = run;
  const downText =
    result.incapacitations.length === 0
      ? '0'
      : `${result.incapacitations.length}(${result.incapacitations.flatMap((down) => down.causes).join('+')})`;
  const moodText =
    result.mood === null ? '-' : `${result.mood.average.toFixed(1)}/${result.mood.min.toFixed(1)}`;
  const powerText = `${result.power.supply}/${result.power.demand}/${result.power.shedCount}`;

  return [
    String(result.seed).padEnd(11),
    `${result.active}/${result.colonists}`.padEnd(9),
    downText.padEnd(8),
    (result.foodDays === null ? '-' : String(result.foodDays)).padEnd(9),
    powerText.padEnd(20),
    moodText.padEnd(14),
    String(result.researchCompleted).padEnd(9),
    String(result.saveBytes).padEnd(10),
    timing.msPerTick.toFixed(3).padEnd(8),
    String(result.commandsIssued).padEnd(5),
    String(result.commandsRejected),
  ].join(' ');
}

/** WLD-122: a plain-text developer table (ASCII only). Header, one line per run, then the PASS / FAIL verdict. */
export function formatSim15dReport(
  runs: readonly Sim15dRun[],
  summary: Sim15dSummary,
): string {
  const lines: string[] = [REPORT_HEADER];
  for (const run of runs) lines.push(formatRunLine(run));
  lines.push(
    `${summary.passed ? 'PASS' : 'FAIL'} runs=${runs.length} downs=${summary.totalIncapacitations} ` +
      `maxSave=${summary.maxSaveBytes} worst ms/tick=${summary.worstMsPerTick.toFixed(3)} ` +
      `failed=[${summary.failedSeeds.join(', ')}]`,
  );
  return `${lines.join('\n')}\n`;
}
