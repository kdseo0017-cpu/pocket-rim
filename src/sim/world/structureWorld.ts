/**
 * PR-R structure HP in the world (WLD-150 ~ 152). SSOT: docs/spec/world.md §4-17.
 *
 * - WLD-150 same-tick ghost cleanup of a destroyed (or demolished) feature: every job aimed at it is cancelled
 *   (WLD-51) and a destroyed building's bills go.
 * - WLD-151 structure repair work: HP restored per work tick, no material, the job ends at full HP.
 * - WLD-152 roof collapse in the dirty recompute (before the caches are rebuilt): unsupported roofs vanish
 *   (roofCollapsed), unsupported roof blueprints are cancelled (WLD-71 refund + WLD-51 holder cancel).
 */

import { getCapacities } from '../health';
import { initialFreshness } from '../items';
import { blueprintKey, collapseUnsupportedRoofs, isBuildingKind, repairStructureAt, RESOURCE_IDS } from '../map';
import type { BuildingId, DesignationKey, TileIndex } from '../map/types';
import { cancelJob, dropItem, releaseReservation, setJob, withMap } from './jobPrimitives';
import { getColonistNeedsEffects } from './needsWorld';
import { trainSkill } from './skillsWorld';
import { getWorkSpeedWithModifiers } from './speeds';
import { getStructureFeature } from './structureFeature';
import type { ColonistId, Job, SimConfig, SimEventDraft, WorldState } from './types';

/** A feature that just left the map (MAP-71 destruction or MAP-26 demolition). */
export interface RemovedFeature {
  /** The structureHp key of the feature (structure tile / building anchor tile); null = a feature without HP. */
  readonly key: DesignationKey | null;
  /** The building's id, or null for a building-layer structure. */
  readonly buildingId: BuildingId | null;
  /** Every tile it occupied. */
  readonly tiles: readonly TileIndex[];
}

/** WLD-150 / WLD-47 a job whose target is the removed feature (its building, its repair key or a designation on it). */
function isAimedAt(job: Job, feature: RemovedFeature): boolean {
  const id = feature.buildingId;
  if (id !== null) {
    if ((job.kind === 'repair' || job.kind === 'refuel' || job.kind === 'cook') && job.buildingId === id) return true;
    if (job.kind === 'sleep' && job.bedId === id) return true;
    if (job.kind === 'research' && job.benchId === id) return true;
  }
  if (job.kind === 'repairStructure' && feature.key !== null && job.key === feature.key) return true;
  return job.kind === 'harvest' && feature.tiles.includes(job.target);
}

/**
 * WLD-150 same-tick ghost cleanup: cancel (WLD-51) every colonist job aimed at the removed feature — building jobs
 * (repair · refuel · cook · sleep · research), its structure repair, a designation job on one of its tiles (MAP-71
 * deletes those designations) — and drop a removed building's bills.
 */
export function cleanupRemovedFeature(world: WorldState, feature: RemovedFeature): WorldState {
  let result = world;
  for (const colonistId of world.colonistIds) {
    const job = result.jobById[colonistId] ?? null;
    if (job !== null && isAimedAt(job, feature)) result = cancelJob(result, colonistId);
  }
  if (feature.buildingId !== null) {
    const billKey = String(feature.buildingId);
    if (result.billsByBuildingId[billKey] !== undefined) {
      const billsByBuildingId = { ...result.billsByBuildingId };
      delete billsByBuildingId[billKey];
      result = { ...result, billsByBuildingId };
    }
  }
  return result;
}

/**
 * WLD-152: in the WLD-70 dirty recompute, when the nav or room flag is on and before the caches are rebuilt, remove
 * the unsupported roofs (MAP-73 — room flag on when any completed roof went) and cancel the unsupported roof
 * blueprints (WLD-71 refund of `delivered` + WLD-51 cancel of the holder). roofCollapsed { tiles } (labor) when at
 * least one completed roof went.
 */
export function collapseRoofsInRecompute(
  world: WorldState,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  const flags = world.map.dirtyFlags;
  if (!flags.nav && !flags.room) return world;
  const collapse = collapseUnsupportedRoofs(world.map, config.map, config.build);
  if (collapse.map === world.map) return world;

  let result = withMap(world, collapse.map);
  for (const blueprint of collapse.cancelledRoofBlueprints) {
    for (const resource of RESOURCE_IDS) {
      const amount = blueprint.delivered[resource] ?? 0;
      if (amount > 0) {
        result = dropItem(result, resource, amount, blueprint.tile, initialFreshness(resource, config.item));
      }
    }
    const layer = isBuildingKind(blueprint.kind) ? 'building' : config.build.structures[blueprint.kind].layer;
    const holder = result.reservations['blueprint:' + blueprintKey(layer, blueprint.tile)];
    if (holder !== undefined) result = cancelJob(result, holder);
  }
  if (collapse.collapsedTiles.length > 0) {
    events.push({ tick, kind: 'roofCollapsed', causeKey: 'labor', payload: { tiles: collapse.collapsedTiles } });
  }
  return result;
}

/**
 * WLD-151 one work tick of a structure repair: HP += work speed (WLD-46, construction skill) × maxHp ÷ the feature's
 * build workTicks × structureRepair.speedRatio (repairStructureAt, MAP-70); construction XP like build / repair
 * (AI-33); no material. Full HP (entry gone) ends the job and releases `structureRepair:<key>`. A vanished target or
 * an undamaged one cancels / ends the job.
 */
export function structureRepairWork(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'repairStructure' }>,
  config: SimConfig,
): WorldState {
  const feature = getStructureFeature(world.map, job.key, config.build);
  const health = world.healthById[colonistId];
  const skills = world.skillsById[colonistId];
  if (feature === null || health === undefined || skills === undefined) return cancelJob(world, colonistId);
  if (world.map.structureHp[job.key] === undefined) {
    return setJob(releaseReservation(world, job.reservedKey), colonistId, null);
  }

  const speed = getWorkSpeedWithModifiers(
    skills[config.work.construction.skill],
    getCapacities(health, config.health),
    getColonistNeedsEffects(world, colonistId, config)?.workSpeedPct ?? 0,
    config.work,
  );
  const amount = (speed * feature.maxHp * config.build.structureRepair.speedRatio) / feature.workTicks;
  const trained = trainSkill(world, colonistId, config.work.construction.skill, config);
  const result = withMap(trained, repairStructureAt(trained.map, job.key, amount, config.build));
  if (result.map.structureHp[job.key] !== undefined) return result;
  return setJob(releaseReservation(result, job.reservedKey), colonistId, null);
}
