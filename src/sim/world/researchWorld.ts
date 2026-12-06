/**
 * W2-4 research world queries (RES-21~23): the pure research domain never sees the map / world, so the world derives
 * the bench conditions here. Pure reads (ARCH-03): inputs are never mutated.
 */

import { getStoveHygiene } from '../food';
import { toTilePos } from '../map';
import type { BuildingId, TileIndex } from '../map/types';
import { readPowerSlots } from '../power';
import { getGameTime } from './calendar';
import { getTileFoodClimate } from './needsWorld';
import type { ResearchBenchConditions, SimConfig, WorldState } from './types';

/** RES-22: is `tile` in an indoor room (MAP-40 rooms[roomIdByTile].indoor)? */
function isIndoorTile(world: WorldState, tile: TileIndex): boolean {
  const roomId = world.map.roomIdByTile[tile] ?? -1;
  if (roomId < 0) return false;
  return world.map.rooms.find((room) => room.id === roomId)?.indoor === true;
}

/** RES-22: Euclidean distance from `tile` to the source's anchor tile, boundary inclusive. */
function withinLightRadius(world: WorldState, tile: TileIndex, anchorTile: TileIndex, config: SimConfig): boolean {
  const width = world.map.width;
  const tilePos = toTilePos(width, tile);
  const anchorPos = toTilePos(width, anchorTile);
  const dx = tilePos.x - anchorPos.x;
  const dy = tilePos.y - anchorPos.y;
  const radius = config.research.light.radius;
  return dx * dx + dy * dy <= radius * radius;
}

/** RES-22 (director W2-4 1B): same-space Euclidean lighting, daylight outdoors only. */
export function isTileLit(world: WorldState, tile: TileIndex, config: SimConfig): boolean {
  const indoor = isIndoorTile(world, tile);
  const tileRoomId = world.map.roomIdByTile[tile] ?? -1;

  const hour = getGameTime(world.tick, config.world).hour;
  const solar = config.power.solarPanels.solarPanel;
  const daytime = solar !== undefined && solar.sunriseHour <= hour && hour < solar.sunsetHour;

  if (!indoor && daytime) return true;

  for (const building of Object.values(world.map.buildingsById)) {
    if (!config.research.light.sourceKinds.includes(building.kind)) continue;
    if (!building.enabled) continue;
    const slots = readPowerSlots(building, config.power);
    if (!slots.powered || slots.broken) continue;
    if (!withinLightRadius(world, tile, building.anchorTile, config)) continue;

    if (indoor) {
      if ((world.map.roomIdByTile[building.anchorTile] ?? -1) === tileRoomId) return true;
    } else if (!isIndoorTile(world, building.anchorTile)) {
      return true;
    }
  }

  return false;
}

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
  const dark = !isTileLit(world, anchor, config);
  const tempC = getTileFoodClimate(world, anchor, config).tempC;
  const temperatureOutOfRange = tempC < config.temp.comfort.min || tempC > config.temp.comfort.max;

  return { dirty, dark, temperatureOutOfRange };
}
