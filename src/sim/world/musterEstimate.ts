/**
 * PR-W3-3B UX-08 [전투 준비 시트] muster estimate (read-only query, pure). SSOT: types/api.ts CombatWorldApi,
 * 개편 R5 WLD-209.
 */
import { classifyFortEdge, getHubTier, getTileSpeed, toIndex } from '../map';
import type { BuildingInstance, TileIndex } from '../map/types';
import { musterBattleFormation } from '../orders';
import { findPathToAny } from '../pathfinding';
import { buildingAccessTiles, lockerAccessTiles } from './combatMoves';
import { musterCandidates } from './commandCombat';
import { isColonistAble, tileOf } from './jobPrimitives';
import { getGaitTilesPerTick } from './speeds';
import type { ColonistId, SimConfig, WorldState } from './types';

function pathTicks(world: WorldState, config: SimConfig, start: TileIndex, path: readonly TileIndex[]): number {
  let ticks = 0;
  let previous = start;
  const { climbTicks, descendTicks } = config.movement.fortification;
  for (const tile of path) {
    ticks += 1 / (getGaitTilesPerTick('run', config.movement) * getTileSpeed(world.map, tile, config.movement));
    const edge = classifyFortEdge(world.map, previous, tile, config.build);
    if (edge === 'climb') ticks += climbTicks;
    else if (edge === 'descend') ticks += descendTicks;
    previous = tile;
  }
  return ticks;
}

function hasLocker(world: WorldState, config: SimConfig): boolean {
  return Object.values(world.map.buildingsById).some((b) => config.combatWorld.lockerKinds.includes(b.kind));
}

function highestTier(world: WorldState, config: SimConfig): number {
  let highest = 0;
  for (const b of Object.values(world.map.buildingsById)) {
    if (!config.combatWorld.lockerKinds.includes(b.kind)) continue;
    const tier = getHubTier(b);
    if (tier > highest) highest = tier;
  }
  return highest;
}

function firstPanel(world: WorldState, config: SimConfig): BuildingInstance | undefined {
  return Object.values(world.map.buildingsById)
    .filter((b) => config.combatWorld.powerPanelKinds.includes(b.kind))
    .sort((a, b) => a.id - b.id)[0];
}

/** WLD-202 muster operator path (run) + leverTicks; null when nobody can reach the panel access tiles. */
function leverOperatorTicks(
  world: WorldState,
  config: SimConfig,
  access: readonly TileIndex[],
  drafted: ReadonlySet<ColonistId>,
): number | null {
  const reach = (id: ColonistId): { readonly len: number; readonly ticks: number } | null => {
    if (!isColonistAble(world, id, config)) return null;
    if ((world.lifeById[id] ?? 'active') !== 'active') return null;
    const from = tileOf(world, id);
    if (from < 0) return null;
    const path = access.includes(from) ? [] : findPathToAny(world.nav, from, access);
    if (!access.includes(from) && path.length === 0) return null;
    return {
      len: path.length,
      ticks: pathTicks(world, config, from, path) + config.combatWorld.leverTicks,
    };
  };
  const bestOf = (ids: readonly ColonistId[]): number | null => {
    let bestLen = Number.POSITIVE_INFINITY;
    let bestTicks: number | null = null;
    for (const id of ids) {
      const r = reach(id);
      if (r === null) continue;
      if (r.len < bestLen) {
        bestLen = r.len;
        bestTicks = r.ticks;
      }
    }
    return bestTicks;
  };
  const ableActive = world.colonistIds.filter((id) => reach(id) !== null);
  const nonCombatants = ableActive.filter(
    (id) => !drafted.has(id) && world.activityPolicyById[id] !== 'convalesce',
  );
  return bestOf(nonCombatants) ?? bestOf(ableActive);
}

/**
 * WLD-209: ticks until the slowest deployment of a muster stands on its slot. null when a muster is active, no
 * completed locker exists, or nothing would deploy and reach its slot.
 */
export function estimateMusterTicks(world: WorldState, config: SimConfig, combatPowerSwitch: boolean): number | null {
  if (world.battleFormation.active) return null;
  if (!hasLocker(world, config)) return null;
  const plan = musterBattleFormation(world.battleFormation, musterCandidates(world, config));
  if (plan.deployment.length === 0) return null;

  const effectiveSwitch = combatPowerSwitch || highestTier(world, config) >= 2;
  const panel = firstPanel(world, config);
  const wantsLever = effectiveSwitch && !world.combat.combatPowerMode && panel !== undefined;
  let leverNeeded = false;
  let leverTicks: number | null = null;
  if (wantsLever) {
    const access = buildingAccessTiles(world, panel, config);
    if (access.length > 0) {
      leverNeeded = true;
      leverTicks = leverOperatorTicks(world, config, access, new Set(plan.drafted));
    }
  }

  const lockers = lockerAccessTiles(world, config);
  let slowest: number | null = null;
  for (const deployed of plan.deployment) {
    const from = tileOf(world, deployed.colonistId);
    if (from < 0) continue;
    const slot = toIndex(world.map.width, deployed.tile.x, deployed.tile.y);
    let start = from;
    let ticks = 0;
    if (deployed.needsGearSwap) {
      if (lockers.length === 0) continue;
      const toLocker = lockers.includes(from) ? [] : findPathToAny(world.nav, from, lockers);
      if (!lockers.includes(from) && toLocker.length === 0) continue;
      if (leverNeeded && leverTicks === null) continue;
      const lockerTicks = pathTicks(world, config, from, toLocker);
      const swapStart = leverNeeded && leverTicks !== null ? Math.max(lockerTicks, leverTicks) : lockerTicks;
      ticks += swapStart + config.combatWorld.gearSwapTicks;
      start = toLocker[toLocker.length - 1] ?? from;
    }
    if (start !== slot) {
      const toSlot = findPathToAny(world.nav, start, [slot]);
      if (toSlot.length === 0) continue;
      ticks += pathTicks(world, config, start, toSlot);
    }
    const rounded = Math.ceil(ticks);
    slowest = slowest === null ? rounded : Math.max(slowest, rounded);
  }
  return slowest;
}
