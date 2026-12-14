/**
 * PR-S S2 ramparts in the world (docs/spec/world.md §4-18 WLD-156; map.md MAP-71 / MAP-79).
 *
 * - WLD-156 the rampart tile under a colonist is destroyed → the colonist steps down to the inner ground (no damage).
 * - WLD-71 / WLD-51 the building-layer (upgrade) blueprints cancelled by a destruction: delivered material dropped on
 *   the tile, the holder's job cancelled.
 *
 * The edge waits (WLD-154) live in the path follower (actionMove.ts), the no-fire rule (WLD-155) in the shot phase.
 */

import { initialFreshness } from "../items";
import {
  blueprintKey,
  classifyFortEdge,
  isBuildingKind,
  isTilePassable,
  RESOURCE_IDS,
} from "../map";
import type { Blueprint, DestroyedStructure, TileIndex } from "../map/types";
import { CARDINAL_BIT } from "../map/types";
import {
  cancelJob,
  centerOfTile,
  dropItem,
  neighboursOf,
  tileOf,
} from "./jobPrimitives";
import type { ColonistId, SimConfig, WorldState } from "./types";

/**
 * WLD-71 / WLD-51 for blueprints a map change cancelled (MAP-71 destruction, MAP-73 roof collapse): the delivered
 * material is dropped on the blueprint tile and the colonist holding `blueprint:<key>` loses the job.
 */
export function refundCancelledBlueprints(
  world: WorldState,
  blueprints: readonly Blueprint[],
  config: SimConfig,
): WorldState {
  let result = world;
  for (const blueprint of blueprints) {
    for (const resource of RESOURCE_IDS) {
      const amount = blueprint.delivered[resource] ?? 0;
      if (amount > 0)
        result = dropItem(
          result,
          resource,
          amount,
          blueprint.tile,
          initialFreshness(resource, config.item),
        );
    }
    const layer = isBuildingKind(blueprint.kind)
      ? "building"
      : config.build.structures[blueprint.kind].layer;
    const holder =
      result.reservations["blueprint:" + blueprintKey(layer, blueprint.tile)];
    if (holder !== undefined) result = cancelJob(result, holder);
  }
  return result;
}

/** The CARDINAL_BIT of the side of `from` that `to` (a 4-neighbour) lies on. */
function sideBit(width: number, from: TileIndex, to: TileIndex): number {
  if (to === from - width) return CARDINAL_BIT.north;
  if (to === from + 1) return CARDINAL_BIT.east;
  if (to === from + width) return CARDINAL_BIT.south;
  return CARDINAL_BIT.west;
}

/**
 * WLD-156 the inner ground for a colonist on the broken rampart tile `start`: breadth first in PTH-01 neighbour order.
 * From the start it never expands through the old outward faces (`facing`); elsewhere it expands only over a 'level' /
 * 'climb' edge (MAP-79) into a passable (MAP-30) tile, never into a gate. The first tile taken out that is not the
 * start, passable and no fortification is the target; null when there is none.
 */
function findInnerGround(
  world: WorldState,
  start: TileIndex,
  facing: number,
  config: SimConfig,
): TileIndex | null {
  const { map } = world;
  const roleOf = (tile: TileIndex): string | undefined => {
    const kind = map.structures.building[tile] ?? null;
    return kind === null
      ? undefined
      : config.build.structures[kind].fortification;
  };
  const seen = new Set<TileIndex>([start]);
  const queue: TileIndex[] = [start];
  for (let head = 0; head < queue.length; head++) {
    const tile = queue[head] as TileIndex;
    if (tile !== start && roleOf(tile) === undefined) return tile;
    for (const next of neighboursOf(map.width, map.height, tile)) {
      if (seen.has(next)) continue;
      if (tile === start && (facing & sideBit(map.width, start, next)) !== 0)
        continue;
      if (roleOf(next) === "gate") continue;
      const edge = classifyFortEdge(map, tile, next, config.build);
      if (edge !== "level" && edge !== "climb") continue;
      if (!isTilePassable(map, next, config.map, config.build)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return null;
}

/**
 * WLD-156 after a MAP-71 destruction: when the destroyed feature was a rampart, every colonist standing on its tile is
 * moved to the inner ground like a WLD-33 push (job cancelled — reservations released, carried stack dropped — then
 * the tile centre, no path, no edge wait). No target → the colonist stays on the debris. No damage either way.
 */
export function stepDownFromBrokenRampart(
  world: WorldState,
  destroyed: DestroyedStructure,
  config: SimConfig,
): WorldState {
  if (
    isBuildingKind(destroyed.kind) ||
    config.build.structures[destroyed.kind].fortification !== "rampart"
  )
    return world;
  const start = destroyed.tiles[0];
  if (start === undefined) return world;
  const standing: ColonistId[] = world.colonistIds.filter(
    (id) => world.positionById[id] !== undefined && tileOf(world, id) === start,
  );
  if (standing.length === 0) return world;
  const target = findInnerGround(world, start, 0 /* 1B compile stub: MAP-71 facing removed — WLD-156 rewrite in stage 2 */, config);
  if (target === null) return world;

  let result = world;
  for (const id of standing) {
    result = cancelJob(result, id);
    result = {
      ...result,
      positionById: {
        ...result.positionById,
        [id]: centerOfTile(result.map.width, target),
      },
      movementById: { ...result.movementById, [id]: { path: [] } },
    };
  }
  return result;
}
