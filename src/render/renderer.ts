/**
 * Canvas 2D world renderer (ARCH-16). Draws the fixed layer order
 * ground -> floor/indoor-room -> shadow -> depth (y-sorted) -> overlay.
 *
 * The renderer only READS WorldState (ARCH-01, ARCH-12) and never draws by itself: every entity is
 * handed to the injected `VisualRegistry`, so a 2.5D renderer can swap the visuals later.
 */

import { BUILD_CONFIG } from '../data/buildConfig';
import type { ViewConfig } from '../data/viewConfig';
import type { Blueprint, BuildConfig } from '../sim/map/types';
import { STRUCTURE_LAYERS } from '../sim/map/types';
import type { ColonistId, WorldState } from '../sim/world/types';
import { interpolateColonistPositions } from './interpolate';
import { colonistLooks } from './look';
import { visibleTileBounds } from './projection';
import type { DrawEnv, RenderFrame, TileBounds, VisualRegistry } from './types';

function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}

function isVisible(bounds: TileBounds | null, x: number, y: number): boolean {
  if (bounds === null) return false;
  return x >= bounds.minX && x <= bounds.maxX && y >= bounds.minY && y <= bounds.maxY;
}

function tileX(width: number, index: number): number {
  return index % width;
}

function tileY(width: number, index: number): number {
  return Math.floor(index / width);
}

interface DepthEntry {
  readonly depth: number;
  readonly rank: number;
  readonly x: number;
  readonly order: number;
  readonly draw: () => void;
}

interface BlueprintEntry {
  readonly blueprint: Blueprint;
  readonly x: number;
  readonly y: number;
  readonly layerIndex: number;
}

export function renderFrame(
  ctx: CanvasRenderingContext2D,
  frame: RenderFrame,
  registry: VisualRegistry,
  view: ViewConfig,
  build: BuildConfig = BUILD_CONFIG,
): void {
  const { prevWorld, currWorld, projection, viewport } = frame;
  const map = currWorld.map;

  ctx.setTransform(frame.dpr, 0, 0, frame.dpr, 0, 0);
  ctx.clearRect(0, 0, viewport.width, viewport.height);

  const positions = interpolateColonistPositions(prevWorld, currWorld, frame.alpha, view.snapDistanceTiles);
  const looks = colonistLooks(currWorld, frame.overlay.selectedColonistId);
  const bounds = visibleTileBounds(projection, viewport, map);
  const env: DrawEnv = { ctx, projection, timeMs: frame.timeMs };

  // 1. ground -----------------------------------------------------------------
  if (bounds !== null) {
    for (let y = bounds.minY; y <= bounds.maxY; y++) {
      for (let x = bounds.minX; x <= bounds.maxX; x++) {
        const terrain = map.terrain[y * map.width + x];
        if (terrain !== undefined) registry.terrain[terrain](env, x, y);
      }
    }
  }

  // 2. floor / indoor room ----------------------------------------------------
  if (bounds !== null) {
    for (let y = bounds.minY; y <= bounds.maxY; y++) {
      for (let x = bounds.minX; x <= bounds.maxX; x++) {
        const i = y * map.width + x;
        const floor = map.structures.floor[i];
        if (floor !== null && floor !== undefined) registry.floor(env, x, y);
        const roomId = map.roomIdByTile[i];
        if (roomId !== undefined && roomId >= 0) {
          const room = map.rooms[roomId];
          if (room?.indoor === true) registry.indoorRoom(env, x, y);
        }
      }
    }
  }

  // 3. shadow -----------------------------------------------------------------
  if (bounds !== null) {
    for (let ty = bounds.minY; ty <= bounds.maxY; ty++) {
      for (let tx = bounds.minX; tx <= bounds.maxX; tx++) {
        const i = ty * map.width + tx;
        const object = map.objects[i];
        if (object !== null && object !== undefined) registry.shadow.object(env, tx, ty);
        const building = map.structures.building[i];
        if (building !== null && building !== undefined) {
          const drawer = registry.buildings[building];
          if (drawer !== undefined) registry.shadow.building(env, tx, ty);
        }
      }
    }
  }
  for (const look of looks) {
    const pos = positions[look.id];
    if (pos !== undefined) registry.shadow.colonist(env, pos);
  }

  // 4. depth (y-sorted) -------------------------------------------------------
  const entries: DepthEntry[] = [];
  let order = 0;

  if (bounds !== null) {
    for (let y = bounds.minY; y <= bounds.maxY; y++) {
      for (let x = bounds.minX; x <= bounds.maxX; x++) {
        const i = y * map.width + x;
        const object = map.objects[i];
        if (object !== null && object !== undefined) {
          entries.push({
            depth: y + 0.5,
            rank: 0,
            x,
            order: order++,
            draw: () => registry.objects[object](env, x, y),
          });
        }
        const building = map.structures.building[i];
        if (building !== null && building !== undefined) {
          const drawer = registry.buildings[building];
          if (drawer !== undefined) {
            entries.push({
              depth: y + 0.5,
              rank: 0,
              x,
              order: order++,
              draw: () => drawer(env, x, y),
            });
          }
        }
      }
    }
  }

  for (const item of Object.values(currWorld.items)) {
    const x = tileX(map.width, item.tile);
    const y = tileY(map.width, item.tile);
    if (!isVisible(bounds, x, y)) continue;
    entries.push({
      depth: y + 0.5,
      rank: 1,
      x,
      order: order++,
      draw: () => registry.groundItem(env, x, y, item.resource, item.amount),
    });
  }

  for (const look of looks) {
    const pos = positions[look.id];
    if (pos === undefined) continue;
    entries.push({
      depth: pos.y,
      rank: 2,
      x: pos.x,
      order: order++,
      draw: () => registry.colonist(env, pos, look),
    });
  }

  entries.sort((a, b) => a.depth - b.depth || a.rank - b.rank || a.x - b.x || a.order - b.order);
  for (const entry of entries) entry.draw();

  // 5. overlay ----------------------------------------------------------------
  if (bounds !== null) {
    for (let y = bounds.minY; y <= bounds.maxY; y++) {
      for (let x = bounds.minX; x <= bounds.maxX; x++) {
        const roof = map.structures.roof[y * map.width + x];
        if (roof !== null && roof !== undefined) registry.roof(env, x, y);
      }
    }
  }

  const blueprints: BlueprintEntry[] = Object.values(map.blueprints)
    .map((blueprint) => ({
      blueprint,
      x: tileX(map.width, blueprint.tile),
      y: tileY(map.width, blueprint.tile),
      layerIndex: STRUCTURE_LAYERS.indexOf(build.structures[blueprint.kind].layer),
    }))
    .filter((entry) => isVisible(bounds, entry.x, entry.y))
    .sort((a, b) => a.blueprint.tile - b.blueprint.tile || a.layerIndex - b.layerIndex);
  for (const { blueprint, x, y } of blueprints) {
    const spec = build.structures[blueprint.kind];
    registry.blueprint(env, x, y, blueprint.kind, clamp01(blueprint.workDone / spec.workTicks));
  }

  const designations = Object.values(map.designations)
    .map((designation) => ({
      designation,
      x: tileX(map.width, designation.tile),
      y: tileY(map.width, designation.tile),
    }))
    .filter((entry) => isVisible(bounds, entry.x, entry.y))
    .sort((a, b) => a.designation.tile - b.designation.tile);
  for (const { designation, x, y } of designations) {
    registry.designation[designation.kind](env, x, y);
  }

  for (const mark of frame.overlay.preview) {
    registry.preview(env, mark.x, mark.y, mark.valid);
  }

  const selectedId = frame.overlay.selectedColonistId;
  if (selectedId !== null) {
    const pos = positions[selectedId];
    if (pos !== undefined) {
      const path = currentPath(currWorld, selectedId);
      if (path.length > 0) {
        const points = [
          pos,
          ...path.map((tile) => ({ x: tileX(map.width, tile) + 0.5, y: tileY(map.width, tile) + 0.5 })),
        ];
        registry.path(env, points);
      }
      registry.selection(env, pos);
    }
  }
}

function currentPath(world: WorldState, id: ColonistId): readonly number[] {
  return world.movementById[id]?.path ?? [];
}
