/**
 * W2-4 research world queries (RES-21~23): the pure research domain never sees the map / world, so the world derives
 * the bench conditions here. Pure reads (ARCH-03): inputs are never mutated.
 */

import { getStoveHygiene } from '../food';
import type { BuildingId } from '../map/types';
import { getTileFoodClimate } from './needsWorld';
import type { ResearchBenchConditions, SimConfig, WorldState } from './types';

/**
 * RES-21~23 conditions of one research bench, judged at its anchor tile. null when the building does not exist or
 * its kind is not a research.benchKinds kind.
 */
export function getResearchBenchConditions(
  world: WorldState,
  benchId: BuildingId,
  config: SimConfig,
): ResearchBenchConditions | null {
  const building = world.map.buildingsById[benchId];
  if (building === undefined) return null;
  if (!config.research.benchKinds.includes(building.kind)) return null;

  const anchor = building.anchorTile;
  const dirty = getStoveHygiene(world.map, building, config.food, config.build) === 'dirty';
  const tempC = getTileFoodClimate(world, anchor, config).tempC;
  const temperatureOutOfRange = tempC < config.temp.comfort.min || tempC > config.temp.comfort.max;

  return { dirty, temperatureOutOfRange };
}
