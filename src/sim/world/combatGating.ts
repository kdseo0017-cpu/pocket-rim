/**
 * PR-W3-2A combat gating of the colonist job machinery (leaf module — no import from the job / combat-step modules,
 * so jobCandidates / actions / medicine can share it without cycles). SSOT: docs/spec/world.md §4-14.
 *
 * - WLD-134 drafted colonists are off work assignment and needs pre-emption.
 * - WLD-138 / CMB-44 a tile hit inside the repair lock blocks build / repair candidates and their progress.
 * - MAP-57 / OQ-317 combat debris is never worked while a raid is active (designation kept, worked after the raid).
 * - PR-R WLD-151 structure repair: no progress while a raid is active or while a tile of the feature is repair-locked.
 * - WLD-137 / ORD-48 evacuation: non-drafted colonists keep their activity inside a non-empty safe zone.
 */

import { isRepairLockedByCombat } from '../combat';
import { getBlueprintFootprint, getBuildingFootprint, toIndex, toTilePos } from '../map';
import type { BlueprintKey, BuildingId, DesignationKey, TileIndex } from '../map/types';
import { getStructureFeature } from './structureFeature';
import type { ColonistId, Job, SimConfig, WorldState } from './types';

/** WLD-134 a colonist on duty (individual draft or muster). */
export function isDrafted(world: WorldState, colonistId: ColonistId): boolean {
  return world.battleFormation.drafted.includes(colonistId);
}

/** WLD-138 the tile is inside the combat repair lock (CMB-44). */
export function isTileRepairLocked(world: WorldState, tile: TileIndex, config: SimConfig): boolean {
  const last = world.combat.lastHitTickByTile[String(tile)];
  return isRepairLockedByCombat(last ?? null, world.tick, config.combat);
}

function anyLocked(world: WorldState, tiles: readonly TileIndex[] | null, config: SimConfig): boolean {
  return tiles !== null && tiles.some((tile) => isTileRepairLocked(world, tile, config));
}

/** WLD-138 a blueprint whose footprint holds a repair-locked tile. */
export function isBlueprintRepairLocked(world: WorldState, blueprintKey: string, config: SimConfig): boolean {
  const blueprint = world.map.blueprints[blueprintKey];
  if (blueprint === undefined) return false;
  return anyLocked(world, getBlueprintFootprint(world.map, blueprint, config.build), config);
}

/** WLD-138 a building whose footprint holds a repair-locked tile. */
export function isBuildingRepairLocked(world: WorldState, buildingId: BuildingId, config: SimConfig): boolean {
  const building = world.map.buildingsById[buildingId];
  if (building === undefined) return false;
  const footprint = getBuildingFootprint(
    world.map,
    building.kind,
    toTilePos(world.map.width, building.anchorTile),
    building.rotation,
    config.build,
  );
  return anyLocked(world, footprint, config);
}

/** PR-R WLD-151 / CMB-44 a damaged feature (structureHp key) with any of its tiles inside the repair lock. */
export function isStructureRepairLocked(world: WorldState, key: DesignationKey, config: SimConfig): boolean {
  const feature = getStructureFeature(world.map, key, config.build);
  return feature !== null && anyLocked(world, feature.tiles, config);
}

/** MAP-57 / OQ-317 combat debris on the tile while a raid is active (its deconstruct designation waits). */
export function isDebrisFrozen(world: WorldState, tile: TileIndex): boolean {
  return world.combat.raid !== null && world.map.objects[tile] === 'debris';
}

/**
 * Overhaul R3 MAP-112 (DAG hint 2): a blueprint whose footprint still holds debris while a raid is active — no deliver /
 * build candidate, and running deliver / build jobs make no progress (WLD-138 way).
 */
export function isBlueprintDebrisFrozen(world: WorldState, blueprintKey: BlueprintKey, config: SimConfig): boolean {
  if (world.combat.raid === null) return false;
  const blueprint = world.map.blueprints[blueprintKey];
  if (blueprint === undefined) return false;
  return getBlueprintFootprint(world.map, blueprint, config.build).some((tile) => isDebrisFrozen(world, tile));
}

/** WLD-138 / OQ-317 stage-4 gate: a gated job keeps its stage and reservation but makes no work progress. */
export function isWorkBlockedByCombat(world: WorldState, job: Job, config: SimConfig): boolean {
  switch (job.kind) {
    case 'harvest':
      return isDebrisFrozen(world, job.target);
    case 'build':
      return isBlueprintRepairLocked(world, job.blueprintKey, config) || isBlueprintDebrisFrozen(world, job.blueprintKey, config);
    case 'deliver':
      return isBlueprintDebrisFrozen(world, job.blueprintKey, config);
    case 'repair':
      return isBuildingRepairLocked(world, job.buildingId, config);
    // PR-R WLD-151: no structure repair during a raid (OQ-336 C) nor inside the CMB-44 lock — job and stage kept.
    case 'repairStructure':
      return world.combat.raid !== null || isStructureRepairLocked(world, job.key, config);
    default:
      return false;
  }
}

/**
 * WLD-137 / ORD-48 the safe zone of an active evacuation as tile indices, or null when there is no restriction
 * (order off, or an empty zone).
 */
export function getEvacuationZone(world: WorldState): ReadonlySet<TileIndex> | null {
  const shelter = world.shelter;
  if (!shelter.active || shelter.safeZone.length === 0) return null;
  const zone = new Set<TileIndex>();
  for (const pos of shelter.safeZone) {
    if (pos.x < 0 || pos.y < 0 || pos.x >= world.map.width || pos.y >= world.map.height) continue;
    zone.add(toIndex(world.map.width, pos.x, pos.y));
  }
  return zone.size === 0 ? null : zone;
}

/** ORD-48 / OQ-314 drafted colonists are exempt from the evacuation restriction. */
export function isEvacuating(world: WorldState, colonistId: ColonistId): boolean {
  return getEvacuationZone(world) !== null && !isDrafted(world, colonistId);
}
