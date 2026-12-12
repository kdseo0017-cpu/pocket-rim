/**
 * PR-W3-3B UX-08 [전투 준비 시트] muster estimate (read-only query, pure). SSOT: types/api.ts CombatWorldApi.
 */
import { getTileSpeed, toIndex } from '../map';
import type { TileIndex } from '../map/types';
import { musterBattleFormation } from '../orders';
import { findPathToAny } from '../pathfinding';
import { lockerAccessTiles } from './combatMoves';
import { hasCombatLocker, musterCandidates } from './commandCombat';
import { tileOf } from './jobPrimitives';
import { getGaitTilesPerTick } from './speeds';
import type { SimConfig, WorldState } from './types';

function pathTicks(world: WorldState, config: SimConfig, path: readonly TileIndex[]): number {
  let ticks = 0;
  // WLD-141 (PR-GAIT): muster legs are `move` jobs, which always run.
  for (const tile of path) {
    ticks += 1 / (getGaitTilesPerTick('run', config.movement) * getTileSpeed(world.map, tile, config.movement));
  }
  return ticks;
}

export function estimateMusterTicks(world: WorldState, config: SimConfig, skipGearSwap: boolean): number | null {
  if (world.battleFormation.active) return null;
  const plan = musterBattleFormation(
    world.battleFormation,
    musterCandidates(world, config),
    { hasCombatLocker: hasCombatLocker(world, config) },
    { skipGearSwap },
  );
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
        ticks += pathTicks(world, config, toLocker) + config.combatWorld.gearSwapTicks;
        start = toLocker[toLocker.length - 1] ?? from;
      }
    }
    if (start !== slot) {
      const toSlot = findPathToAny(world.nav, start, [slot]);
      if (toSlot.length === 0) continue;
      ticks += pathTicks(world, config, toSlot);
    }
    const rounded = Math.ceil(ticks);
    slowest = slowest === null ? rounded : Math.max(slowest, rounded);
  }
  return slowest;
}
