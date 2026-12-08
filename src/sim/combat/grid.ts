/**
 * CMB-05 combat grid derived from the map (PR-W3-2A). SSOT: docs/spec/combat.md.
 *
 * PHASE-1 COMPILE STUB (PR-W3-2A 1B): returns an all-empty grid of the map size (every tile impassable, no sight
 * block, no cover). Implemented in stage 2 (worker).
 */

import type { BuildConfig, MapConfig, MapState } from '../map/types';
import type { CombatConfig, CombatGrid } from './types';

export function buildCombatGrid(
  map: MapState,
  _mapConfig: MapConfig,
  _buildConfig: BuildConfig,
  _config: CombatConfig,
): CombatGrid {
  const size = map.width * map.height;
  return {
    width: map.width,
    height: map.height,
    passable: new Uint8Array(size),
    blocksSight: new Uint8Array(size),
    cover: new Float32Array(size),
    standCover: new Float32Array(size),
    standAccuracyBonus: new Float32Array(size),
    breachable: new Uint8Array(size),
  };
}
