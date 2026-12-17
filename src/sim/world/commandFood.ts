/**
 * Overhaul R3 commands (docs/spec/foodLogistics.md): MAP-111 `setFieldCrop`, PWR-60 `setTileModuleEnabled`, FOOD-56
 * `setMealTarget`. Each command is atomic (any bad tile rejects the whole batch); an unchanged result keeps the world.
 * Logic reads `StructureSpec.fieldSite` / `crop` / `tilePower` only (ARCH-18).
 */

import { isValidMealTarget } from '../food';
import { RECIPE_IDS } from '../food/types';
import type { StructureKind, TilePos } from '../map/types';
import { STRUCTURE_KINDS } from '../map/types';
import { reject } from './commandUtils';
import { cancelJob } from './jobPrimitives';
import type { SimCommand, SimConfig, SimEventDraft, WorldState } from './types';

function tileIndices(world: WorldState, tiles: readonly TilePos[]): number[] | null {
  const { width, height } = world.map;
  const out: number[] = [];
  for (const { x, y } of tiles) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= width || y >= height) return null;
    out.push(y * width + x);
  }
  return out;
}

/** MAP-111 tab switch: structure key only (0 ticks, no flags); another crop deletes the progress and its jobs. */
export function applyFieldCropCommand(
  world: WorldState,
  command: Extract<SimCommand, { type: 'setFieldCrop' }>,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  const structures = config.build.structures;
  const target: StructureKind | undefined = STRUCTURE_KINDS.find(
    (kind) => structures[kind].fieldSite === true && structures[kind].crop === command.crop,
  );
  if (target === undefined) {
    reject(world, command.type, 'invalidCrop', events);
    return world;
  }
  const tiles = tileIndices(world, command.tiles);
  if (tiles === null) {
    reject(world, command.type, 'outOfBounds', events);
    return world;
  }
  const building = world.map.structures.building;
  if (tiles.some((t) => { const k = building[t] ?? null; return k === null || structures[k].fieldSite !== true; })) {
    reject(world, command.type, 'notField', events);
    return world;
  }
  const changed = tiles.filter((t) => building[t] !== target);
  if (changed.length === 0) return world;

  const nextBuilding = [...building];
  const cropsByTile = { ...world.cropsByTile };
  const switched = new Set<number>();
  for (const t of changed) {
    nextBuilding[t] = target;
    const crop = cropsByTile[String(t)];
    if (crop !== undefined && crop.crop !== command.crop) delete cropsByTile[String(t)];
    switched.add(t);
  }
  let result: WorldState = {
    ...world,
    cropsByTile,
    map: { ...world.map, structures: { ...world.map.structures, building: nextBuilding } },
  };
  for (const id of result.colonistIds) {
    const job = result.jobById[id] ?? null;
    if (job !== null && (job.kind === 'sow' || job.kind === 'harvestCrop') && switched.has(job.target)) {
      result = cancelJob(result, id);
    }
  }
  return result;
}

/** PWR-60 manual ON / OFF of `tilePower.manualToggle` tiles. Returns the world (dispatch is the caller's). */
export function applyTileModuleCommand(
  world: WorldState,
  command: Extract<SimCommand, { type: 'setTileModuleEnabled' }>,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  const tiles = tileIndices(world, command.tiles);
  if (tiles === null) {
    reject(world, command.type, 'outOfBounds', events);
    return world;
  }
  const building = world.map.structures.building;
  if (tiles.some((t) => { const k = building[t] ?? null; return k === null || config.build.structures[k].tilePower?.manualToggle !== true; })) {
    reject(world, command.type, 'notToggleable', events);
    return world;
  }
  const current = world.map.disabledTileModules;
  const changed = tiles.filter((t) => (current[String(t)] === true) === command.enabled);
  if (changed.length === 0) return world;
  const disabledTileModules: Record<string, true> = { ...current };
  for (const t of changed) {
    if (command.enabled) delete disabledTileModules[String(t)];
    else disabledTileModules[String(t)] = true;
  }
  return { ...world, map: { ...world.map, disabledTileModules } };
}

/** FOOD-56 one row of the colony-wide meal target. */
export function applyMealTargetCommand(
  world: WorldState,
  command: Extract<SimCommand, { type: 'setMealTarget' }>,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  if (!RECIPE_IDS.includes(command.meal)) {
    reject(world, command.type, 'invalidMeal', events);
    return world;
  }
  if (!isValidMealTarget(command.target, config.food)) {
    reject(world, command.type, 'invalidTarget', events);
    return world;
  }
  if (world.mealTargets[command.meal] === command.target) return world;
  return { ...world, mealTargets: { ...world.mealTargets, [command.meal]: command.target } };
}
