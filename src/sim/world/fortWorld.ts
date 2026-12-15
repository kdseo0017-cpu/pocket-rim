/**
 * PR-S S2 ramparts in the world (docs/spec/world.md §4-18 WLD-156; map.md MAP-71 / MAP-79).
 *
 * - WLD-156 the rampart tile under a colonist is destroyed → the colonist stays in place (no damage, job kept); only an
 *   edge wait touching the broken tile is dropped (revamp spec Q8-1, 2026-12-14 correction).
 * - WLD-71 / WLD-51 the building-layer (upgrade) blueprints cancelled by a destruction: delivered material dropped on
 *   the tile, the holder's job cancelled.
 *
 * The edge waits (WLD-154) live in the path follower (actionMove.ts), the no-fire rule (WLD-155) in the shot phase.
 */

import { initialFreshness } from "../items";
import { blueprintKey, isBuildingKind, RESOURCE_IDS } from "../map";
import type { Blueprint, DestroyedStructure } from "../map/types";
import { cancelJob, dropItem } from "./jobPrimitives";
import type { SimConfig, WorldState } from "./types";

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

/**
 * WLD-156 (revamp spec Q8-1, 2026-12-14 correction) after a MAP-71 destruction of a rampart tile: colonists standing on
 * it stay where they are (now debris ground) — no damage, no stun, job, position and path untouched. The only change is
 * that an edge wait (WLD-154) whose `from` or `to` is the broken tile is dropped (that edge is ground ↔ ground now); the
 * path follower then carries on (and re-plans through its usual rule if the path no longer fits).
 */
export function clearEdgeWaitsOnBrokenRampart(
  world: WorldState,
  destroyed: DestroyedStructure,
  config: SimConfig,
): WorldState {
  if (
    isBuildingKind(destroyed.kind) ||
    config.build.structures[destroyed.kind].fortification !== "rampart"
  )
    return world;
  const tile = destroyed.tiles[0];
  if (tile === undefined) return world;
  const touched = world.colonistIds.filter((id) => {
    const wait = world.movementById[id]?.edgeWait;
    return wait !== undefined && (wait.from === tile || wait.to === tile);
  });
  if (touched.length === 0) return world;
  const movementById = { ...world.movementById };
  for (const id of touched) {
    const movement = world.movementById[id];
    if (movement !== undefined) movementById[id] = { path: movement.path };
  }
  return { ...world, movementById };
}
