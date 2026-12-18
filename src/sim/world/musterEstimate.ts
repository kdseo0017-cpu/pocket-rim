/**
 * PR-W3-3B UX-08 [전투 준비 시트] muster estimate (read-only query, pure). SSOT: types/api.ts CombatWorldApi.
 */
import { classifyFortEdge, getTileSpeed, toIndex } from '../map';
import type { TileIndex } from '../map/types';
import { musterBattleFormation } from '../orders';
import { findPathToAny } from '../pathfinding';
import { lockerAccessTiles } from './combatMoves';
import { musterCandidates } from './commandCombat';
import { tileOf } from './jobPrimitives';
import { getGaitTilesPerTick } from './speeds';
import type { SimConfig, WorldState } from './types';

function pathTicks(world: WorldState, config: SimConfig, start: TileIndex, path: readonly TileIndex[]): number {
  let ticks = 0;
  let previous = start;
  const { climbTicks, descendTicks } = config.movement.fortification;
  // WLD-141 (PR-GAIT): muster legs are `move` jobs, which always run.
  for (const tile of path) {
    ticks += 1 / (getGaitTilesPerTick('run', config.movement) * getTileSpeed(world.map, tile, config.movement));
    // PR-S S2 (WLD-141 1B interpretation): the WLD-154 edge waits on the route (climbing onto a rampart, descending).
    const edge = classifyFortEdge(world.map, previous, tile, config.build);
    if (edge === 'climb') ticks += climbTicks;
    else if (edge === 'descend') ticks += descendTicks;
    previous = tile;
  }
  return ticks;
}

/**
 * TODO(R5 stage 2, WLD-209): null without a completed locker; the lever estimate when the effective switch is on.
 * 1B: only the signature changed (`combatPowerSwitch` is not read yet).
 */
export function estimateMusterTicks(world: WorldState, config: SimConfig, _combatPowerSwitch: boolean): number | null {
  if (world.battleFormation.active) return null;
  const plan = musterBattleFormation(world.battleFormation, musterCandidates(world, config));
  const lockers = plan.deployment.some((d) => d.needsGearSwap) ? lockerAccessTiles(world, config) : [];
  let slowest: number | null = null;
  for (const deployed of plan.deployment) {
    const from = tileOf(world, deployed.colonistId);
    if (from < 0) continue;
    const slot = toIndex(world.map.width, deployed.tile.x, deployed.tile.y);
    let start = from;
    let ticks = 0;
    if (deployed.needsGearSwap) {
      const toLocker = lockers.includes(from) ? [] : findPathToAny(world.nav, from, lockers);
      if (lockers.includes(from) || toLocker.length > 0) {
        ticks += pathTicks(world, config, from, toLocker) + config.combatWorld.gearSwapTicks;
        start = toLocker[toLocker.length - 1] ?? from;
      }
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
