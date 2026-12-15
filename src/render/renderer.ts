/**
 * Canvas 2D world renderer (ARCH-16). Draws the fixed layer order
 * ground -> floor/indoor-room -> shadow -> depth (y-sorted) -> overlay.
 *
 * The renderer only READS WorldState (ARCH-01, ARCH-12) and never draws by itself: every entity is
 * handed to the injected `VisualRegistry`, so a 2.5D renderer can swap the visuals later.
 */

import { BUILD_CONFIG } from '../data/buildConfig';
import { MAP_CONFIG } from '../data/mapConfig';
import { POWER_CONFIG } from '../data/powerConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { JUICE_CONFIG } from '../data/juiceConfig';
import type { ViewConfig } from '../data/viewConfig';
import { isRepairLockedByCombat } from '../sim/combat';
import { getBlueprintFootprint, getOrbitalBeamNodeFootprints, isBuildingKind } from '../sim/map';
import type { BlueprintKind, BuildConfig, MapConfig, MapState, TileIndex, ZoneId } from '../sim/map/types';
import { STRUCTURE_LAYERS } from '../sim/map/types';
import type { PowerConfig } from '../sim/power/types';
import type { ColonistId, Vec2, WorldState } from '../sim/world/types';
import { interpolateColonistPositions, interpolateEnemyPositions } from './interpolate';
import { overlayArrows } from './handles';
import { drawJuice } from './juice';
import { drawStructureHpBars } from './structureHpBars';
import { bleedingColonists, colonistLooks, enemyLooks, facilityLook } from './look';
import { fortDrawArgs, fortLiftAt } from './fortRender';
import { createCacheProjection, visibleTileBounds } from './projection';
import type {
  ColonistLookConfig,
  DrawEnv,
  RenderFrame,
  TempBand,
  TerrainCache,
  TileBounds,
  VisualRegistry,
  ZoneEdgeMask,
} from './types';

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

/** 4-way neighbor bitmask (N=1, E=2, S=4, W=8) for contiguous tile arrays. */
function sameNeighborMask<T>(
  cells: readonly T[],
  width: number,
  height: number,
  x: number,
  y: number,
  value: T,
  edgeMatches: boolean,
): number {
  let mask = 0;
  if (y === 0 ? edgeMatches : cells[(y - 1) * width + x] === value) mask |= 1;
  if (x === width - 1 ? edgeMatches : cells[y * width + (x + 1)] === value) mask |= 2;
  if (y === height - 1 ? edgeMatches : cells[(y + 1) * width + x] === value) mask |= 4;
  if (x === 0 ? edgeMatches : cells[y * width + (x - 1)] === value) mask |= 8;
  return mask;
}

/** Smooth proximity [0, 1] to the eastern canyon approach centerline for subtle trail dusting. */
function canyonTrailFactor(map: MapState, x: number, y: number): number {
  const canyon = map.canyon;
  if (canyon === null) return 0;
  if (x < canyon.x0 - 3 || y < canyon.y0 || y > canyon.y1) return 0;
  const midY = (canyon.y0 + canyon.y1) * 0.5;
  const dist = Math.abs(y - midY);
  if (dist > 2.2) return 0;
  const edgeFade = x < canyon.x0 ? (x - (canyon.x0 - 4)) / 4 : 1;
  return clamp01((1 - dist / 2.4) * edgeFade);
}

interface DepthEntry {
  readonly depth: number;
  readonly rank: number;
  readonly x: number;
  readonly order: number;
  readonly draw: () => void;
}

interface BlueprintEntry {
  readonly tile: number;
  readonly x: number;
  readonly y: number;
  readonly layerIndex: number;
  readonly kind: BlueprintKind;
  readonly progress: number;
}

export function renderFrame(
  ctx: CanvasRenderingContext2D,
  frame: RenderFrame,
  registry: VisualRegistry,
  view: ViewConfig,
  build: BuildConfig = BUILD_CONFIG,
  terrainCache: TerrainCache | null = null,
  mapConfig: MapConfig = MAP_CONFIG,
  power: PowerConfig = POWER_CONFIG,
  sim: ColonistLookConfig = SIM_CONFIG,
): void {
  const { prevWorld, currWorld, projection, viewport } = frame;
  const map = currWorld.map;

  ctx.setTransform(frame.dpr, 0, 0, frame.dpr, 0, 0);
  ctx.clearRect(0, 0, viewport.width, viewport.height);

  const positions = interpolateColonistPositions(prevWorld, currWorld, frame.alpha, view.snapDistanceTiles);
  const looks = colonistLooks(currWorld, frame.overlay.selectedColonistId, sim);
  // PR-W3-3A raiders: interpolated positions + read-only looks (combat.enemies order).
  const enemyPos = interpolateEnemyPositions(prevWorld, currWorld, frame.alpha, view.snapDistanceTiles);
  const enemies = enemyLooks(currWorld, sim);
  const bounds = visibleTileBounds(projection, viewport, map);
  const env: DrawEnv = { ctx, projection, timeMs: frame.timeMs };

  // 1. ground -----------------------------------------------------------------
  // With a terrain cache the whole ground + floor layer comes from one blit of the pre-drawn surface.
  if (bounds !== null) {
    if (terrainCache !== null) {
      const cacheProj = createCacheProjection(terrainCache.pxPerTile);
      const surface = terrainCache.surfaceFor(map, registry);
      const src = cacheProj.tileToScreen(bounds.minX, bounds.minY);
      const sw = cacheProj.lengthToScreen(bounds.maxX - bounds.minX + 1);
      const sh = cacheProj.lengthToScreen(bounds.maxY - bounds.minY + 1);
      const dst = projection.tileToScreen(bounds.minX, bounds.minY);
      const dw = projection.lengthToScreen(bounds.maxX - bounds.minX + 1);
      const dh = projection.lengthToScreen(bounds.maxY - bounds.minY + 1);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(surface.image, src.sx, src.sy, sw, sh, dst.sx, dst.sy, dw, dh);
    } else {
      const overlay = registry.terrainOverlay;
      for (let y: number = bounds.minY; y <= bounds.maxY; y++) {
        for (let x: number = bounds.minX; x <= bounds.maxX; x++) {
          const i = y * map.width + x;
          const terrain = map.terrain[i];
          if (terrain !== undefined) {
            registry.terrain[terrain](env, x, y);
            if (overlay !== undefined && map.objects[i] !== 'bedrock') {
              const soilEdgeMask =
                terrain === 'rockFloor'
                  ? sameNeighborMask(map.terrain, map.width, map.height, x, y, 'soil', false)
                  : 0;
              let cliffMask = 0;
              if (y > 0 && map.objects[(y - 1) * map.width + x] === 'bedrock') cliffMask |= 1;
              if (x > 0 && map.objects[y * map.width + (x - 1)] === 'bedrock') cliffMask |= 8;
              const trail = terrain === 'rockFloor' ? canyonTrailFactor(map, x, y) : 0;
              if (soilEdgeMask !== 0 || cliffMask !== 0 || trail > 0) {
                overlay(env, x, y, soilEdgeMask, cliffMask, trail);
              }
            }
          }
        }
      }
    }
  }

  // 2. floor / wire / indoor room ---------------------------------------------
  if (bounds !== null) {
    for (let y = bounds.minY; y <= bounds.maxY; y++) {
      for (let x = bounds.minX; x <= bounds.maxX; x++) {
        const i = y * map.width + x;
        if (terrainCache === null) {
          const floor = map.structures.floor[i];
          if (floor !== null && floor !== undefined) registry.floor(env, x, y);
        }
        const roomId = map.roomIdByTile[i];
        if (roomId !== undefined && roomId >= 0) {
          const room = map.rooms[roomId];
          if (room?.indoor === true) registry.indoorRoom(env, x, y);
        }
        const wire = map.structures.wire[i];
        if (wire !== null && wire !== undefined) registry.wire(env, x, y);
        const planted = currWorld.cropsByTile[String(i)];
        if (planted !== undefined) registry.crop(env, x, y, planted.crop, planted.growth, planted.frost);
      }
    }
    // Multi-tile orbital beam nodes (MAP-16): one draw per footprint from its anchor, never once per tile.
    for (const footprint of getOrbitalBeamNodeFootprints(map, mapConfig)) {
      const ax = footprint.anchor % map.width;
      const ay = (footprint.anchor - ax) / map.width;
      const intersects =
        ax + footprint.w - 1 >= bounds.minX &&
        ax <= bounds.maxX &&
        ay + footprint.h - 1 >= bounds.minY &&
        ay <= bounds.maxY;
      if (intersects) registry.orbitalBeamNode(env, ax, ay, footprint.w, footprint.h);
    }
  }

  // 3. shadow -----------------------------------------------------------------
  if (bounds !== null) {
    for (let ty = bounds.minY; ty <= bounds.maxY; ty++) {
      for (let tx = bounds.minX; tx <= bounds.maxX; tx++) {
        const i = ty * map.width + tx;
        const object = map.objects[i];
        if (object !== null && object !== undefined && object !== 'orbitalBeamNode') registry.shadow.object(env, tx, ty);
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
    if (pos !== undefined) registry.shadow.colonist(env, pos, look);
  }
  for (const look of enemies) {
    const pos = enemyPos[look.id];
    if (pos !== undefined) registry.shadow.enemy(env, pos, look);
  }
  // PR-W3-3A blood dots under bleeding colonists (seeded by the colonist index — stable dots).
  for (const bleeding of bleedingColonists(currWorld, sim, JUICE_CONFIG.bleedRefRatePerHour)) {
    const pos = positions[bleeding.id];
    if (pos !== undefined) registry.bleed(env, pos, bleeding.intensity, currWorld.colonistIds.indexOf(bleeding.id) + 1);
  }

  // 4. depth (y-sorted) -------------------------------------------------------
  const entries: DepthEntry[] = [];
  let order = 0;

  if (bounds !== null) {
    for (let y = bounds.minY; y <= bounds.maxY; y++) {
      for (let x = bounds.minX; x <= bounds.maxX; x++) {
        const i = y * map.width + x;
        const object = map.objects[i];
        if (object !== null && object !== undefined && object !== 'orbitalBeamNode') {
          const regrow = currWorld.berryRegrowByTile[String(i)];
          const regrowing = object === 'berryBush' && regrow !== undefined && regrow > currWorld.tick;
          const objectMask = sameNeighborMask(map.objects, map.width, map.height, x, y, object, true);
          entries.push({
            depth: y + 0.5,
            rank: 0,
            x,
            order: order++,
            draw: regrowing
              ? () => registry.berryBushRegrowing(env, x, y)
              : () => registry.objects[object](env, x, y, objectMask),
          });
        }
        const building = map.structures.building[i];
        if (building !== null && building !== undefined) {
          const drawer = registry.buildings[building];
          if (drawer !== undefined) {
            const lastHit = currWorld.combat.lastHitTickByTile[String(i)] ?? null;
            const locked = isRepairLockedByCombat(lastHit, currWorld.tick, sim.combat);
            // PR-S S2 MAP-81: a rampart / gate draws from its render info (connect mask · outward · gate open).
            const fort = fortDrawArgs(currWorld, i, build, locked);
            const buildingMask =
              fort?.mask ?? sameNeighborMask(map.structures.building, map.width, map.height, x, y, building, false);
            const flags = fort?.flags ?? (locked ? 1 : 0);
            entries.push({
              depth: y + 0.5,
              rank: 0,
              x,
              order: order++,
              draw: () => drawer(env, x, y, buildingMask, flags),
            });
          }
        }
      }
    }
  }

  for (const building of Object.values(map.buildingsById).sort((a, b) => a.id - b.id)) {
    if (bounds === null) break;
    const anchorX = tileX(map.width, building.anchorTile);
    const anchorY = tileY(map.width, building.anchorTile);
    const size = build.buildings[building.kind].size;
    const odd = building.rotation % 2 === 1;
    const w = odd ? size.h : size.w;
    const h = odd ? size.w : size.h;
    const intersects =
      anchorX + w - 1 >= bounds.minX &&
      anchorX <= bounds.maxX &&
      anchorY + h - 1 >= bounds.minY &&
      anchorY <= bounds.maxY;
    if (!intersects) continue;
    const look = facilityLook(currWorld, building, { power, build });
    const underUnit = view.art.underUnitFacilityKinds.includes(building.kind);
    entries.push({
      depth: underUnit ? anchorY : anchorY + h - 1 + 0.5,
      rank: 0,
      x: anchorX,
      order: order++,
      draw: () => registry.facility(env, anchorX, anchorY, w, h, building.kind, look),
    });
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
      draw: () => registry.groundItem(env, x, y, item.itemKind, item.amount),
    });
  }

  for (const look of looks) {
    const pos = positions[look.id];
    if (pos === undefined) continue;
    // PR-S S2: a colonist on a rampart tile stands on its top (lifted by the rampart rise; depth stays its tile).
    const lift = fortLiftAt(map, pos, build, view);
    const drawAt = lift > 0 ? { x: pos.x, y: pos.y - lift } : pos;
    entries.push({
      depth: pos.y,
      rank: 2,
      x: pos.x,
      order: order++,
      draw: () => registry.colonist(env, drawAt, look),
    });
  }

  for (const look of enemies) {
    const pos = enemyPos[look.id];
    if (pos === undefined) continue;
    entries.push({
      depth: pos.y,
      rank: 2,
      x: pos.x,
      order: order++,
      draw: () => registry.enemy(env, pos, look),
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

  // 5a. PR-W3-3A smoke clouds (CMB-53), over the roofs, fading out over the last JUICE_CONFIG.smokeFadeTicks ticks.
  for (const area of currWorld.combat.smokeAreas) {
    const left = area.expiresAtTick - currWorld.tick;
    if (left <= 0) continue;
    const centre = { x: tileX(map.width, area.center) + 0.5, y: tileY(map.width, area.center) + 0.5 };
    registry.smoke(env, centre, area.radius, clamp01(left / JUICE_CONFIG.smokeFadeTicks));
  }
  // PR-R S1: HP bars over damaged structures / buildings (MAP-70), over the roofs and smoke (2D and the GL overlay).
  drawStructureHpBars(env, map, bounds, build, view.combatHud.hpBar);

  const blueprints: BlueprintEntry[] = [];
  for (const blueprint of Object.values(map.blueprints)) {
    if (isBuildingKind(blueprint.kind)) {
      const spec = build.buildings[blueprint.kind];
      const progress = clamp01(blueprint.workDone / spec.workTicks);
      for (const tile of getBlueprintFootprint(map, blueprint, build)) {
        blueprints.push({
          tile,
          x: tileX(map.width, tile),
          y: tileY(map.width, tile),
          layerIndex: 0,
          kind: blueprint.kind,
          progress,
        });
      }
    } else {
      blueprints.push({
        tile: blueprint.tile,
        x: tileX(map.width, blueprint.tile),
        y: tileY(map.width, blueprint.tile),
        layerIndex: STRUCTURE_LAYERS.indexOf(build.structures[blueprint.kind].layer),
        kind: blueprint.kind,
        progress: clamp01(blueprint.workDone / build.structures[blueprint.kind].workTicks),
      });
    }
  }
  blueprints.sort((a, b) => a.tile - b.tile || a.layerIndex - b.layerIndex);
  for (const entry of blueprints) {
    if (!isVisible(bounds, entry.x, entry.y)) continue;
    registry.blueprint(env, entry.x, entry.y, entry.kind, entry.progress);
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

  // CoC build UI (2026-12-13): the [줄 선택] picked line under the paint preview.
  for (const tile of frame.overlay.lineHighlight) {
    if (isVisible(bounds, tile.x, tile.y)) registry.lineHighlight(env, tile.x, tile.y);
  }

  for (const mark of frame.overlay.preview) {
    registry.preview(env, mark.x, mark.y, mark.valid, mark.outward ?? 0);
  }

  // PR-S S2: marks that sit on a colonist or a rampart tile follow the rampart top, like the colonist sprite (5).
  const lifted = (p: Vec2): Vec2 => {
    const lift = fortLiftAt(map, p, build, view);
    return lift > 0 ? { x: p.x, y: p.y - lift } : p;
  };
  const selectedId = frame.overlay.selectedColonistId;
  if (selectedId !== null) {
    const pos = positions[selectedId];
    if (pos !== undefined) {
      const path = currentPath(currWorld, selectedId);
      if (path.length > 0) {
        const points = [
          pos,
          ...path.map((tile) => ({ x: tileX(map.width, tile) + 0.5, y: tileY(map.width, tile) + 0.5 })),
        ].map(lifted);
        registry.path(env, points);
      }
      registry.selection(env, lifted(pos));
    }
  }

  // 5a'. PR-W3-3A formation slots, base-support aim and the combat juice (render-only effects).
  for (const slot of frame.overlay.formationSlots ?? []) {
    if (!isVisible(bounds, slot.x, slot.y)) continue;
    const top = lifted({ x: slot.x + 0.5, y: slot.y + 0.5 });
    registry.formationSlot(env, slot.x, top.y - 0.5, slot.occupied);
  }
  // CoC build UI shared white range circles (under the cyan support-aim ring).
  for (const circle of frame.overlay.rangeCircles ?? []) {
    const centre = circle.at === 'point' ? circle.center : (positions[circle.id] ?? null);
    if (centre !== null) registry.rangeCircle(env, centre, circle.radius);
  }
  const aim = frame.overlay.supportAim ?? null;
  if (aim !== null) registry.supportAim(env, aim.center, aim.radius, aim.kind, aim.valid);
  const juice = frame.juice ?? null;
  if (juice !== null && juice.effects.length > 0) {
    const colonistTops: Record<ColonistId, Vec2> = {};
    for (const [id, p] of Object.entries(positions) as [ColonistId, Vec2][]) colonistTops[id] = lifted(p);
    drawJuice(env, juice, registry, { ...colonistTops, ...enemyPos }, JUICE_CONFIG);
  }

  // 5b. lens overlays (UX-04), drawn after preview / selection / path -----------------
  const lens = frame.overlay.lens;
  if (lens !== null) {
    if (lens.kind === 'power') {
      if (bounds !== null) {
        for (let y = bounds.minY; y <= bounds.maxY; y++) {
          for (let x = bounds.minX; x <= bounds.maxX; x++) {
            const net = lens.netByTile[y * map.width + x];
            if (net !== undefined && net >= 0) {
              const status = lens.netStatus[net];
              if (status !== undefined) registry.lens.netTile(env, x, y, status);
            }
          }
        }
      }
      for (const building of lens.buildings) {
        let minX = tileX(map.width, building.anchor);
        let minY = tileY(map.width, building.anchor);
        let maxX = minX;
        let maxY = minY;
        for (const tile of building.tiles) {
          const tx = tileX(map.width, tile);
          const ty = tileY(map.width, tile);
          if (tx < minX) minX = tx;
          if (ty < minY) minY = ty;
          if (tx > maxX) maxX = tx;
          if (ty > maxY) maxY = ty;
        }
        registry.lens.building(env, minX, minY, maxX - minX + 1, maxY - minY + 1, building.state);
      }
    } else if (lens.kind === 'temp') {
      const bandByRoom = new Map<number, TempBand>();
      for (const room of lens.rooms) bandByRoom.set(room.roomId, room.band);
      if (bounds !== null) {
        for (let y = bounds.minY; y <= bounds.maxY; y++) {
          for (let x = bounds.minX; x <= bounds.maxX; x++) {
            const roomId = map.roomIdByTile[y * map.width + x];
            if (roomId !== undefined && roomId >= 0) {
              const band = bandByRoom.get(roomId);
              if (band !== undefined) registry.lens.roomTile(env, x, y, band);
            }
          }
        }
      }
      for (const room of lens.rooms) {
        registry.lens.roomLabel(
          env,
          tileX(map.width, room.labelTile),
          tileY(map.width, room.labelTile),
          room.tempC,
          room.band,
        );
      }
    } else {
      // B-07: the mask is computed from ALL listed tiles (culled / off-screen neighbours still count as inside);
      // only the draw itself is culled.
      const zoneByTile = new Map<TileIndex, ZoneId>();
      for (const mark of lens.tiles) zoneByTile.set(mark.tile, mark.zoneId);
      const isOuterSide = (nx: number, ny: number, zoneId: ZoneId): boolean => {
        if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) return true;
        return zoneByTile.get(ny * map.width + nx) !== zoneId;
      };
      for (const mark of lens.tiles) {
        const x = tileX(map.width, mark.tile);
        const y = tileY(map.width, mark.tile);
        if (!isVisible(bounds, x, y)) continue;
        const edges: ZoneEdgeMask = {
          top: isOuterSide(x, y - 1, mark.zoneId),
          right: isOuterSide(x + 1, y, mark.zoneId),
          bottom: isOuterSide(x, y + 1, mark.zoneId),
          left: isOuterSide(x - 1, y, mark.zoneId),
        };
        registry.lens.zoneTile(env, x, y, mark.kind, mark.priority, mark.crop, edges);
      }
    }
  }

  // 5c. CoC build UI (director 2026-12-13): the facility being placed — floor, translucent ghost art — then the arrow
  // handles (placement move arrows, wall / wire line handles), over the lens so an auto lens never hides them. The
  // wall-embedded front / back arrows are gone: the cooler / vent art shows its sides ("direction by shape").
  const placement = frame.overlay.placement;
  if (placement !== null) {
    for (let dy = 0; dy < placement.h; dy++) {
      for (let dx = 0; dx < placement.w; dx++) {
        const tx = placement.x + dx;
        const ty = placement.y + dy;
        const edges = (dy === 0 ? 1 : 0) | (dx === placement.w - 1 ? 2 : 0) | (dy === placement.h - 1 ? 4 : 0) | (dx === 0 ? 8 : 0);
        if (tx >= 0 && ty >= 0 && tx < map.width && ty < map.height) registry.placementTile(env, tx, ty, placement.valid, edges);
      }
    }
    registry.placementGhost(env, placement.x, placement.y, placement.w, placement.h, placement.kind, placement.rotation);
  }
  const arrows = overlayArrows(frame.overlay, projection, view.buildHandles);
  for (const arrow of arrows.extend) registry.handleArrow(env, arrow.sx, arrow.sy, arrow.dir, view.buildHandles.arrowPx, 'extend');
  for (const arrow of arrows.move) registry.handleArrow(env, arrow.sx, arrow.sy, arrow.dir, view.buildHandles.arrowPx, 'move');
}

function currentPath(world: WorldState, id: ColonistId): readonly number[] {
  return world.movementById[id]?.path ?? [];
}
