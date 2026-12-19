/**
 * STY-20 warnings · STY-40~42 wave composition · STY-12 compose (PR-W3-2A). SSOT: docs/spec/storyteller.md.
 */

import type { CombatConfig, EnemyKindId } from '../combat/types';
import { nextChance, nextFloat, nextInt } from '../rng';
import type { RngState } from '../rng/types';
import { averageSupply, computeBaseAssets, computeRaidBudget, getStorytellerDay } from './budget';
import { ENEMY_LINE_ORDER, RAID_DIRECTIONS } from './types';
import type {
  PlannedRaid,
  RaidDirection,
  RaidWarningTicks,
  StorytellerConfig,
  StorytellerDeps,
  StorytellerHourInput,
  StorytellerState,
  StorytellerStep,
} from './types';

/** STY-41 largest-deficit greedy (no randomness). */
export function composeWaveKinds(
  budget: number,
  combatConfig: CombatConfig,
  config: StorytellerConfig,
  siegeShare = 0,
): readonly EnemyKindId[] {
  const comp = config.composition;
  const counts: Record<string, number> = {};
  for (const line of ENEMY_LINE_ORDER) counts[line] = 0;
  const kinds: EnemyKindId[] = [];

  const share = (line: (typeof ENEMY_LINE_ORDER)[number]): number =>
    line === 'siege' ? siegeShare : comp.lineShares[line] * (1 - siegeShare);
  const pickLine = (): (typeof ENEMY_LINE_ORDER)[number] => {
    const k = kinds.length + 1;
    let best = ENEMY_LINE_ORDER[0]!;
    for (const line of ENEMY_LINE_ORDER) {
      if (share(line) * k - counts[line]! > share(best) * k - counts[best]!) best = line;
    }
    return best;
  };
  const add = (line: (typeof ENEMY_LINE_ORDER)[number]): EnemyKindId => {
    const kind = comp.lineKinds[line];
    counts[line] = counts[line]! + 1;
    kinds.push(kind);
    return kind;
  };

  let left = budget;
  while (kinds.length < comp.maxUnits) {
    const line = pickLine();
    const cost = combatConfig.enemies[comp.lineKinds[line]].baseEhp * comp.unitCostPerEhp;
    if (left < cost) break;
    left -= cost;
    add(line);
  }
  while (kinds.length < comp.minUnits) add(pickLine());
  return kinds;
}

/** STY-42 commander roll. */
export function applyCommanderVariant(
  kinds: readonly EnemyKindId[],
  rng: RngState,
  combatConfig: CombatConfig,
  config: StorytellerConfig,
): { readonly kinds: readonly EnemyKindId[]; readonly rng: RngState } {
  const cmd = config.composition.commander;
  if (kinds.length < cmd.minWaveSize) return { kinds, rng };
  const roll = nextChance(rng, cmd.waveChance);
  if (!roll.value) return { kinds, rng: roll.rng };
  const supportIndex = kinds.findIndex((k) => combatConfig.enemies[k].line === 'support');
  const target = supportIndex >= 0 ? supportIndex : kinds.length - 1;
  return { kinds: kinds.map((k, i) => (i === target ? cmd.kind : k)), rng: roll.rng };
}

/** STY-20 / 개편 R7 STY-72·73: directions (primary → second) then the detector s; the sign tick has no draw. */
export function rollRaidWarnings(
  arrivalTick: number,
  composeTick: number,
  directionCount: 1 | 2,
  rng: RngState,
  deps: StorytellerDeps,
): RaidWarningTicks & { readonly directions: readonly RaidDirection[]; readonly rng: RngState } {
  const last = RAID_DIRECTIONS.length - 1;
  const primary = nextInt(rng, 0, last);
  const directions: RaidDirection[] = [RAID_DIRECTIONS[primary.value]!];
  let cursor = primary.rng;
  if (directionCount === 2) {
    const offset = nextInt(cursor, 0, last - 1);
    directions.push(RAID_DIRECTIONS[(primary.value + 1 + offset.value) % RAID_DIRECTIONS.length]!);
    cursor = offset.rng;
  }
  const ds = deps.config.warnings.detectorLeadRealSeconds;
  const sDraw = nextFloat(cursor);
  const s = ds.min + sDraw.value * (ds.max - ds.min);
  return {
    radarWarningTick: Math.max(composeTick, arrivalTick - deps.config.warnings.signLeadHours * deps.calendar.ticksPerGameHour),
    detectorWarningTick: Math.max(composeTick, arrivalTick - Math.floor(s * deps.calendar.ticksPerRealSecond1x)),
    directions,
    rng: sDraw.rng,
  };
}

/** STY-12 compose the scheduled raid. */
export function composeRaid(
  state: StorytellerState,
  input: StorytellerHourInput,
  rng: RngState,
  deps: StorytellerDeps,
): StorytellerStep {
  if (state.nextRaidTick === null) return { state, rng };
  const { config } = deps;
  const arrivalTick = state.nextRaidTick;
  let kinds: readonly EnemyKindId[];
  let budget: number | null;
  let cursor: RngState;

  if (state.raidsLaunched === 0) {
    const n = nextInt(rng, config.firstRaid.count.min, config.firstRaid.count.max);
    kinds = Array.from({ length: n.value }, () => config.firstRaid.kind);
    budget = null;
    cursor = n.rng;
  } else {
    const v = nextFloat(rng);
    const variance = -config.budget.variance + v.value * 2 * config.budget.variance;
    budget = computeRaidBudget(
      {
        colonists: input.colonists,
        day: getStorytellerDay(input.tick, deps.calendar),
        assets: computeBaseAssets(input.map, deps.buildConfig, config),
        avgSupply: averageSupply(state.supplySamples),
      },
      variance,
      config,
    );
    const greedy = composeWaveKinds(budget, deps.combatConfig, config);
    const commander = applyCommanderVariant(greedy, v.rng, deps.combatConfig, config);
    kinds = commander.kinds;
    cursor = commander.rng;
  }

  const warnings = rollRaidWarnings(arrivalTick, input.tick, 1, cursor, deps);
  const plannedRaid: PlannedRaid = {
    raidId: state.raidsLaunched + 1,
    arrivalTick,
    detectorWarningTick: warnings.detectorWarningTick,
    radarWarningTick: warnings.radarWarningTick,
    enemyKinds: kinds,
    budget,
    directions: warnings.directions,
    relayWave: null,
  };
  return { state: { ...state, nextRaidTick: null, plannedRaid }, rng: warnings.rng };
}
