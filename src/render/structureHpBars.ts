/**
 * PR-R S1 (map.md MAP-70, combat.md CMB-45 · CMB-47): a small HP bar over every damaged structure / building — the
 * entries of `map.structureHp` (sparse: only damaged features, 0 < hp < maxHp — a full-HP feature has no entry and no
 * bar). One bar per feature: a 1x1 structure gets it over its tile, a multi-tile building over its footprint's top row.
 *
 * Read-only (ARCH-01). renderer.ts calls it once in the overlay pass after the roofs and smoke, so the same call shows
 * the bars in the Canvas 2D renderer and on the GL overlay canvas (the overlay registry keeps this pass — 2D·gl 공통).
 * No text (ARCH-15). Colours reuse existing PALETTE tokens; the 3-colour thresholds are the combat HUD's
 * `ViewConfig.combatHud.hpBar` (green ≥ yellowBelow > yellow ≥ redBelow > red). The damage-stage art is a later
 * graphics PR.
 */

import { getBuildingAt, getBuildingFootprint, getStructureHealthAt, toTilePos } from '../sim/map';
import type { BuildConfig, MapState, TileIndex } from '../sim/map/types';
import type { DrawEnv, TileBounds } from './types';
import { PALETTE } from './visuals/palette';

/** Presentation sizes (tiles) and the pixel floors that keep a bar readable when zoomed out. */
const BAR_W_TILES = 0.72;
const BAR_H_TILES = 0.09;
const BAR_TOP_TILES = 0.1;
const MIN_W_PX = 14;
const MIN_H_PX = 3;
const RIM_PX = 1;

export interface HpBarThresholds {
  readonly yellowBelow: number;
  readonly redBelow: number;
}

interface FeatureBox {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
}

function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}

/** The bar colour for an HP ratio (same three bands as the combat HUD bar). */
export function structureHpBarColour(ratio: number, thresholds: HpBarThresholds): string {
  if (ratio >= thresholds.yellowBelow) return PALETTE.facBatteryOk;
  if (ratio >= thresholds.redBelow) return PALETTE.facBoltYellow;
  return PALETTE.facBroken;
}

function featureBox(map: MapState, tile: TileIndex, build: BuildConfig): FeatureBox {
  const at = toTilePos(map.width, tile);
  const building = map.structures.building[tile] === null ? getBuildingAt(map, tile) : null;
  if (building === null) return { minX: at.x, minY: at.y, maxX: at.x };
  const footprint = getBuildingFootprint(map, building.kind, at, building.rotation, build) ?? [tile];
  let minX = at.x;
  let minY = at.y;
  let maxX = at.x;
  for (const t of footprint) {
    const p = toTilePos(map.width, t);
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
  }
  return { minX, minY, maxX };
}

/** Draws the HP bar of every damaged feature whose top row lies inside `bounds` (key order — deterministic). */
export function drawStructureHpBars(
  env: DrawEnv,
  map: MapState,
  bounds: TileBounds | null,
  build: BuildConfig,
  thresholds: HpBarThresholds,
): void {
  if (bounds === null) return;
  const keys = Object.keys(map.structureHp).sort((a, b) => Number(a) - Number(b));
  if (keys.length === 0) return;
  const ctx = env.ctx;
  const w = Math.round(Math.max(MIN_W_PX, env.projection.lengthToScreen(BAR_W_TILES)));
  const h = Math.round(Math.max(MIN_H_PX, env.projection.lengthToScreen(BAR_H_TILES)));
  for (const key of keys) {
    const tile = Number(key);
    const health = getStructureHealthAt(map, tile, build);
    if (health === null || health.key !== key || health.hp >= health.maxHp) continue;
    const box = featureBox(map, tile, build);
    if (box.maxX < bounds.minX || box.minX > bounds.maxX || box.minY < bounds.minY || box.minY > bounds.maxY) continue;
    const ratio = clamp01(health.hp / health.maxHp);
    const top = env.projection.tileToScreen((box.minX + box.maxX + 1) / 2, box.minY + BAR_TOP_TILES);
    const x = Math.round(top.sx - w / 2);
    const y = Math.round(top.sy);
    ctx.fillStyle = PALETTE.enemyHpBack;
    ctx.fillRect(x - RIM_PX, y - RIM_PX, w + RIM_PX * 2, h + RIM_PX * 2);
    ctx.fillStyle = structureHpBarColour(ratio, thresholds);
    ctx.fillRect(x, y, Math.max(1, Math.round(w * ratio)), h);
  }
}
