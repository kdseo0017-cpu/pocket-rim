/**
 * CMB-01 / 10 / 11 / 14 distance, line of sight, effective cover and smoke (PR-W3-1).
 *
 * Pure functions over the combat grid snapshot: no input is mutated, no randomness, every threshold comes from the
 * injected `CombatConfig` (`docs/spec/combat.md`).
 */

import type { CombatConfig, CombatGrid, SmokeArea, TileIndex } from './types';

/** CMB-01 Euclidean distance between the centres of two row-major tiles (grid width `width`). */
export function tileDistance(width: number, a: TileIndex, b: TileIndex): number {
  const ax = a % width;
  const ay = Math.floor(a / width);
  const bx = b % width;
  const by = Math.floor(b / width);
  const dx = bx - ax;
  const dy = by - ay;
  return Math.sqrt(dx * dx + dy * dy);
}

/** CMB-10 all-octant integer Bresenham line S → T, both ends included, in walking order. */
export function traceSightLine(width: number, from: TileIndex, to: TileIndex): readonly TileIndex[] {
  const x0 = from % width;
  const y0 = Math.floor(from / width);
  const x1 = to % width;
  const y1 = Math.floor(to / width);

  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;

  let x = x0;
  let y = y0;
  let err = dx + dy;
  const line: TileIndex[] = [];

  for (;;) {
    line.push(y * width + x);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }

  return line;
}

/** CMB-10 sight is open unless a tile strictly between the ends blocks it (ends and adjacency excluded). */
export function hasLineOfSight(grid: CombatGrid, from: TileIndex, to: TileIndex): boolean {
  const line = traceSightLine(grid.width, from, to);
  for (let i = 1; i < line.length - 1; i++) {
    const tile = line[i];
    if (tile !== undefined && Boolean(grid.blocksSight[tile])) return false;
  }
  return true;
}

/**
 * CMB-11 directional effective cover: 0 at point blank, else max(front cover, stand cover) — non-stacking.
 * The front tile is the traceSightLine tile right before the target, ignored when it is the shooter's own tile.
 */
export function getEffectiveCover(
  grid: CombatGrid,
  shooter: TileIndex,
  target: TileIndex,
  config: CombatConfig,
): number {
  if (tileDistance(grid.width, shooter, target) <= config.pointBlankMaxTiles) return 0;

  const line = traceSightLine(grid.width, shooter, target);
  const front = line.length >= 2 ? line[line.length - 2] : undefined;
  const frontCover = front !== undefined && front !== shooter ? Number(grid.cover[front] ?? 0) : 0;
  const standCover = Number(grid.standCover[target] ?? 0);

  return Math.max(frontCover, standCover);
}

/** CMB-14 true when some unexpired smoke area covers the tile (tick < expiresAtTick, distance <= radius). */
export function isTileInSmoke(width: number, tile: TileIndex, areas: readonly SmokeArea[], tick: number): boolean {
  for (const area of areas) {
    if (tick < area.expiresAtTick && tileDistance(width, area.center, tile) <= area.radius) return true;
  }
  return false;
}

/** CMB-14 shooter in smoke → 1 − fromSmoke; else target in smoke → 1 − intoSmoke; else 1. */
export function getSmokeAccuracyMultiplier(
  width: number,
  shooter: TileIndex,
  target: TileIndex,
  areas: readonly SmokeArea[],
  tick: number,
  config: CombatConfig,
): number {
  if (isTileInSmoke(width, shooter, areas, tick)) return 1 - config.smoke.fromSmokeAccuracyPenalty;
  if (isTileInSmoke(width, target, areas, tick)) return 1 - config.smoke.intoSmokeAccuracyPenalty;
  return 1;
}
