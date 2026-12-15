/**
 * PR-R WLD-150 / WLD-151 the HP feature behind a `map.structureHp` key (MAP-70): its tiles, HP and build work.
 * SSOT: docs/spec/world.md §4-17, docs/spec/map.md §4-9.
 *
 * Leaf module (map imports only) shared by the job candidates, movement goals, combat gating and the structure
 * world helpers, so none of them import each other.
 */

import { getBuildingFootprint, getStructureHealthAt, getStructureTotalWork, toTilePos } from '../map';
import type { BuildConfig, DesignationKey, MapState, TileIndex } from '../map/types';

export interface StructureFeature {
  readonly key: DesignationKey;
  /** Current HP (structureHp entry, else maxHp). */
  readonly hp: number;
  readonly maxHp: number;
  /** The tiles the feature occupies: a structure = [its tile], a building = its footprint (ascending). */
  readonly tiles: readonly TileIndex[];
  /**
   * The feature's build work — the WLD-151 repair rate base. PR-S S2: a structure uses its cumulative work along the
   * upgrade chain (getStructureTotalWork, MAP-78 — own workTicks without a chain); a building its workTicks.
   */
  readonly workTicks: number;
}

/**
 * The MAP-70 HP feature whose structureHp key is `key` (a structure tile, or a building anchor tile), or null when
 * the key names no HP feature (a non-anchor building tile, a floor tile, an empty tile, a malformed key).
 */
export function getStructureFeature(map: MapState, key: DesignationKey, build: BuildConfig): StructureFeature | null {
  const tile = Number(key);
  if (!Number.isInteger(tile) || String(tile) !== key) return null;
  const health = getStructureHealthAt(map, tile, build);
  if (health === null || health.key !== key) return null;

  const structure = map.structures.building[tile] ?? null;
  if (structure !== null && build.structures[structure].maxHp !== undefined) {
    return { key, hp: health.hp, maxHp: health.maxHp, tiles: [tile], workTicks: getStructureTotalWork(structure, build) };
  }
  const building = map.buildingsById[map.buildingIdByTile[tile] ?? -1];
  if (building === undefined) return null;
  const footprint = getBuildingFootprint(
    map,
    building.kind,
    toTilePos(map.width, building.anchorTile),
    building.rotation,
    build,
  );
  if (footprint === null) return null;
  return {
    key,
    hp: health.hp,
    maxHp: health.maxHp,
    tiles: [...footprint].sort((a, b) => a - b),
    workTicks: build.buildings[building.kind].workTicks,
  };
}
