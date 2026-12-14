/**
 * CMB-05 combat grid derived from the map (PR-W3-2A). SSOT: docs/spec/combat.md.
 *
 * Per tile the single occupying feature is picked (building-layer structure → completed building footprint → object)
 * and its row is read from `config.grid` (ARCH-18 — no feature-kind branches). Pure: the map is never mutated.
 * PR-R: `enemyBreakMaxHp` (max HP of an enemy-breakable feature, MAP-74 / MAP-70) replaces `breachable`.
 */

import { getBuildingFootprint, getStructureHealthAt, getTileTraversal, isTilePassable, toTilePos } from '../map';
import type { BuildConfig, MapConfig, MapState } from '../map/types';
import type { CombatConfig, CombatGrid, CombatTileTraits } from './types';

export function buildCombatGrid(
  map: MapState,
  mapConfig: MapConfig,
  buildConfig: BuildConfig,
  config: CombatConfig,
): CombatGrid {
  const size = map.width * map.height;
  const passable = new Uint8Array(size);
  const blocksSight = new Uint8Array(size);
  const cover = new Float64Array(size);
  const standCover = new Float64Array(size);
  const standAccuracyBonus = new Float64Array(size);
  // PR-R CMB-05 enemyBreakMaxHp: feature maxHp where the enemy traversal is 'breakable' (MAP-74), else 0.
  const enemyBreakMaxHp = new Float64Array(size);

  // Completed buildings: footprint (position + rotation, MAP-51) → building kind, id ascending.
  const buildingKindByTile = new Map<number, (typeof map.buildingsById)[number]['kind']>();
  const buildings = Object.values(map.buildingsById).sort((a, b) => a.id - b.id);
  for (const building of buildings) {
    const footprint = getBuildingFootprint(
      map,
      building.kind,
      toTilePos(map.width, building.anchorTile),
      building.rotation,
      buildConfig,
    );
    if (footprint === null) continue;
    for (const tile of footprint) {
      if (!buildingKindByTile.has(tile)) buildingKindByTile.set(tile, building.kind);
    }
  }

  for (let i = 0; i < size; i++) {
    passable[i] = isTilePassable(map, i, mapConfig, buildConfig) ? 1 : 0;
    if (getTileTraversal(map, i, 'enemy', mapConfig, buildConfig) === 'breakable') {
      enemyBreakMaxHp[i] = getStructureHealthAt(map, i, buildConfig)?.maxHp ?? 0;
    }

    let row: CombatTileTraits | undefined;
    const structure = map.structures.building[i] ?? null;
    const buildingKind = buildingKindByTile.get(i);
    const object = map.objects[i] ?? null;
    if (structure !== null) row = config.grid.structures[structure];
    else if (buildingKind !== undefined) row = config.grid.buildings[buildingKind];
    else if (object !== null) row = config.grid.objects[object];
    if (row === undefined) continue;

    blocksSight[i] = row.blocksSight ? 1 : 0;
    cover[i] = row.cover !== null ? config.cover[row.cover] : 0;
    if (row.standPlatform) {
      standCover[i] = config.cover.platform;
      standAccuracyBonus[i] = config.cover.platformAccuracyBonus;
    }
  }

  return { width: map.width, height: map.height, passable, blocksSight, cover, standCover, standAccuracyBonus, enemyBreakMaxHp };
}
