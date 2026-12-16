/**
 * CMB-13 / CMB-17 ① base hit chance, shot blocker and nominal hit chance p (PR-W3-1).
 *
 * Pure functions: the three-band accuracy curve, the range/line-of-sight gate and the multiplicative modifiers all
 * read from the injected `CombatConfig` (`docs/spec/combat.md`).
 */

import { getSmokeAccuracyMultiplier, hasLineOfSight, tileDistance } from './sight';
import type { CombatConfig, CombatGrid, HitChanceInput, ShotBlocker, TileIndex, WeaponId } from './types';

/** CMB-13 ① three-band piecewise-linear base(d): no range check and no clamp here. */
export function getBaseHitChance(weapon: WeaponId, distance: number, config: CombatConfig): number {
  const spec = config.weapons[weapon];
  const anchors = spec.accuracy;
  const rangeTiles = spec.rangeTiles;
  const pointBlankMax = config.pointBlankMaxTiles;

  // A weapon that cannot reach past point blank is always fired as a point-blank strike.
  if (rangeTiles <= pointBlankMax) return anchors.pointBlank;
  if (distance <= pointBlankMax) return anchors.pointBlank;

  if (distance < anchors.nearTiles) {
    const t = (distance - pointBlankMax) / (anchors.nearTiles - pointBlankMax);
    return anchors.pointBlank + (anchors.near - anchors.pointBlank) * t;
  }

  const t = (distance - anchors.nearTiles) / (rangeTiles - anchors.nearTiles);
  return anchors.near + (anchors.far - anchors.near) * t;
}

/** CMB-17 ① 'outOfRange' first (distance > rangeTiles), then 'noLineOfSight', else null. */
export function getShotBlocker(
  grid: CombatGrid,
  shooter: TileIndex,
  target: TileIndex,
  weapon: WeaponId,
  config: CombatConfig,
): ShotBlocker | null {
  const distance = tileDistance(grid.width, shooter, target);
  if (distance > config.weapons[weapon].rangeTiles) return 'outOfRange';
  if (!hasLineOfSight(grid, shooter, target)) return 'noLineOfSight';
  return null;
}

/** CMB-13 nominal hit chance p: 0 when blocked, else (base + skill − injury) × platform × smoke × disruption, clamped. */
export function computeHitChance(input: HitChanceInput, config: CombatConfig): number {
  const { shooter, targetTile, grid, smokeAreas, tick } = input;

  if (getShotBlocker(grid, shooter.tile, targetTile, shooter.weapon, config) !== null) return 0;

  const spec = config.weapons[shooter.weapon];
  const distance = tileDistance(grid.width, shooter.tile, targetTile);
  const base = getBaseHitChance(shooter.weapon, distance, config);

  const skill = spec.usesShootingSkill
    ? (shooter.shootingLevel - config.accuracy.skillBaselineLevel) * config.accuracy.skillAccuracyPerLevel
    : 0;
  const injury = shooter.injuryAccuracyPenalty;
  const platform = 1 + Number(grid.standAccuracyBonus[shooter.tile] ?? 0);
  const smoke = getSmokeAccuracyMultiplier(grid.width, shooter.tile, targetTile, smokeAreas, tick, config);
  const disruption = shooter.disrupted ? 1 - config.support.disruption.accuracyPenalty : 1;

  const p = (base + skill - injury) * platform * smoke * disruption;
  return Math.min(1, Math.max(0, p));
}
