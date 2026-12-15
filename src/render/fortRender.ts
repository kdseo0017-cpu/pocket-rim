/**
 * PR-S S2 MAP-81 fortification render info (rampart · gate grey box until the S3 art; S3 connects the baked art to the
 * same values). Read-only: the map's `getFortTileInfo` + `gateOpen` (a colonist on the gate group — drawing only), the
 * TileDrawer flag packing shared by the 2D and GL renderers, and the screen rise of the rampart top.
 */

import type { ViewConfig } from '../data/viewConfig';
import { getFortTileInfo } from '../sim/map';
import type { BuildConfig, MapState, TileIndex } from '../sim/map/types';
import type { Vec2, WorldState } from '../sim/world/types';
import type { FortRenderInfo } from './types';

const SIDES: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/** TileDrawer `flags` bits of a fortification tile (render/types.ts TileDrawer). */
export const FORT_FLAGS = {
  repairLocked: 1,
  outwardShift: 1,
  outwardMask: 0b11110,
  gateOpen: 32,
} as const;

/** True when a colonist stands on the 4-connected group of gate tiles that holds `tile`. */
function isGateGroupOccupied(world: WorldState, tile: TileIndex, build: BuildConfig): boolean {
  const map = world.map;
  const occupied = new Set<TileIndex>();
  for (const id of world.colonistIds) {
    const pos = world.positionById[id];
    if (pos === undefined) continue;
    const x = Math.floor(pos.x);
    const y = Math.floor(pos.y);
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
    occupied.add(y * map.width + x);
  }
  if (occupied.size === 0) return false;
  const isGate = (i: TileIndex): boolean => {
    const kind = map.structures.building[i] ?? null;
    return kind !== null && build.structures[kind].fortification === 'gate';
  };
  const seen = new Set<TileIndex>([tile]);
  const queue: TileIndex[] = [tile];
  while (queue.length > 0) {
    const cur = queue.shift() as TileIndex;
    if (occupied.has(cur)) return true;
    const cx = cur % map.width;
    const cy = (cur - cx) / map.width;
    for (const [dx, dy] of SIDES) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
      const next = ny * map.width + nx;
      if (seen.has(next) || !isGate(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return false;
}

/**
 * MAP-81 render wrapper: FortTileInfo + gateOpen (gate tiles only; a rampart is never open). null = not a completed
 * fortification tile.
 */
export function getFortRenderInfo(
  world: WorldState,
  tile: TileIndex,
  config: { readonly build: BuildConfig },
): FortRenderInfo | null {
  const info = getFortTileInfo(world.map, tile, config.build);
  if (info === null) return null;
  const gateOpen = info.family === 'gate' && isGateGroupOccupied(world, tile, config.build);
  return { ...info, gateOpen };
}

/** TileDrawer flags of a fortification tile: bit 0 repair lock, bits 1-4 outward edges, bit 5 gate open. */
export function fortDrawFlags(info: FortRenderInfo, repairLocked: boolean): number {
  return (
    (repairLocked ? FORT_FLAGS.repairLocked : 0) |
    ((info.outward << FORT_FLAGS.outwardShift) & FORT_FLAGS.outwardMask) |
    (info.gateOpen ? FORT_FLAGS.gateOpen : 0)
  );
}

/** On-screen rise (tiles) of the rampart top: height / tan(theta) (ViewConfig.art.fortification). */
export function fortRiseTiles(view: Pick<ViewConfig, 'art'>): number {
  const f = view.art.fortification;
  return f.rampartHeightTiles / Math.tan((f.obliqueThetaDeg * Math.PI) / 180);
}

/** Lift (tiles) of a unit standing at `pos`: the rampart rise on a rampart tile, else 0. */
export function fortLiftAt(map: MapState, pos: Vec2, build: BuildConfig, view: Pick<ViewConfig, 'art'>): number {
  const x = Math.floor(pos.x);
  const y = Math.floor(pos.y);
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return 0;
  const kind = map.structures.building[y * map.width + x] ?? null;
  if (kind === null || build.structures[kind].fortification !== 'rampart') return 0;
  return fortRiseTiles(view);
}

/**
 * TileDrawer mask / flags of a completed fortification tile (both renderers): mask = connect, flags = fortDrawFlags.
 * null when `tile` is not one (the caller keeps its own same-kind mask and repair-lock flag).
 */
export function fortDrawArgs(
  world: WorldState,
  tile: TileIndex,
  build: BuildConfig,
  repairLocked: boolean,
): { readonly mask: number; readonly flags: number } | null {
  const info = getFortRenderInfo(world, tile, { build });
  if (info === null) return null;
  return { mask: info.connect, flags: fortDrawFlags(info, repairLocked) };
}
