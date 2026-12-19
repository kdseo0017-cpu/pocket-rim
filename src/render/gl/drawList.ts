/**
 * Day-2 `?renderer=gl` spike: RenderFrame -> WorldDrawList (pure, ARCH-16). Reads the world exactly like renderer.ts
 * (same looks, interpolated positions, depth rules) and emits tile-space quads / prims for the WebGL2 layer:
 * - 60 deg atlas sprites for kits (wall, barricade — overhaul R0: sandbag gone), baked buildings (battery) and units;
 * - 2D-registry fallback sprites for everything the atlas does not cover yet (trees, doors, furniture, items, ...);
 * - sprite shadows (atlas shadow quads + blobs), light map glows (fx quads, lamps, muzzle / tracer / EMP glow),
 *   blood decals, tracer cores, EMP rings and raider HP bars;
 * - W0 the frame's time-of-day light (lighting.ts) and the steel vein glint clock.
 * Bedrock / rock hills / steel veins are not sprites: the ground shader draws them from the terrain data texture.
 */

import type { GlLightTone, GlRendererConfig } from '../../data/glRendererConfig';
import type { JuiceConfig } from '../../data/juiceConfig';
import type { ViewConfig } from '../../data/viewConfig';
import { isRepairLockedByCombat } from '../../sim/combat';
import { getOrbitalBeamNodeFootprints } from '../../sim/map';
import type { BuildConfig, GaitMode, MapConfig, MapState, StructureKind } from '../../sim/map/types';
import type { PowerConfig } from '../../sim/power/types';
import { getGaitMode, getGaitTilesPerTick } from '../../sim/world';
import type { Vec2, WorldState } from '../../sim/world/types';
import { interpolateColonistPositions, interpolateEnemyPositions } from '../interpolate';
import { bleedingColonists, colonistLooks, enemyLooks, facilityLook, facilityVisualState } from '../look';
import { fortDrawArgs, fortLiftAt } from '../fortRender';
import { visibleTileBounds } from '../projection';
import type { ColonistLookConfig, FacilityLook, JuiceState, RenderFrame, TileBounds } from '../types';
import { GL_PALETTE } from '../visuals/palette';
import type { GlPaletteToken } from '../visuals/palette';
import type { AtlasDir, AtlasLayer, AtlasManifest, AtlasRect, AtlasSprite } from './atlasTypes';
import type { AtlasQuad, FallbackDraw, FallbackSprite, Prim, Rgba, SpriteItem, WorldDrawList } from './drawTypes';
import { hexToRgba } from './glColor';
import { ambientAt, frameHour, glintPhase } from './lighting';
import {
  KIT_DIRS,
  buildingSpriteId,
  colonistIndividual,
  enemyIndividual,
  hasKit,
  kitSpriteId,
  unitFrameCount,
  unitSpriteId,
} from './spriteIds';
import type { UnitAction } from './spriteIds';
import { isShaderRock } from './terrainData';

export interface DrawListConfigs {
  readonly gl: GlRendererConfig;
  readonly view: ViewConfig;
  readonly build: BuildConfig;
  readonly mapConfig: MapConfig;
  readonly power: PowerConfig;
  readonly sim: ColonistLookConfig;
  readonly juice: JuiceConfig;
  /**
   * W0 GL-only dev query `?glHour=` (app/rendererMode.ts glDevFromQuery): a fixed game hour for the frame light instead
   * of the world clock (captures / reviews of the time of day; the simulation never sees it). Absent / null = clock.
   */
  readonly devHour?: number | null;
}

interface DepthEntry {
  readonly depth: number;
  readonly rank: number;
  readonly x: number;
  readonly order: number;
  readonly item: SpriteItem;
}

/** Natural objects drawn flush with the ground (no blob shadow). */
const FLAT_OBJECTS: ReadonlySet<string> = new Set(['shelterHatch']);
const LIGHT_TOKEN: Readonly<Record<GlLightTone, GlPaletteToken>> = {
  warm: 'lightWarm',
  cool: 'lightCool',
  hazard: 'lightHazard',
  alarm: 'lightAlarm',
};

function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}

/** Integer tile hash -> [0, 1) (deterministic details, same as the 2D visuals' idea). */
export function hash01(x: number, y: number, salt = 0): number {
  let h = (x * 374761393 + y * 668265263 + salt * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) % 100000) / 100000;
}

function colour(token: GlPaletteToken, alpha = 1): Rgba {
  return hexToRgba(GL_PALETTE[token], alpha);
}

interface QuadOptions {
  readonly rot?: number;
  readonly outline?: boolean;
  readonly flash?: number;
  readonly gain?: number;
}

/** Atlas rect placed by its anchor at tile point (ax, ay); `ppt` = page px per tile of the rect's layer. */
export function atlasQuad(
  layer: AtlasLayer,
  rect: AtlasRect,
  ppt: number,
  anchorX: number,
  anchorY: number,
  options: QuadOptions = {},
): AtlasQuad {
  const [page, px, py, pw, ph, ax, ay] = rect;
  return {
    kind: 'atlas',
    layer,
    page,
    px,
    py,
    pw,
    ph,
    x: anchorX - ax / ppt,
    y: anchorY - ay / ppt,
    w: pw / ppt,
    h: ph / ppt,
    pivotX: anchorX,
    pivotY: anchorY,
    rot: options.rot ?? 0,
    outline: options.outline ?? false,
    flash: options.flash ?? 0,
    gain: options.gain ?? 1,
  };
}

/** Bounds grown so sprites that overhang into the view (tall pieces below it, shadows) are kept. */
function grownBounds(bounds: TileBounds, map: MapState): TileBounds {
  return {
    minX: Math.max(bounds.minX - 1, 0),
    minY: Math.max(bounds.minY - 1, 0),
    maxX: Math.min(bounds.maxX + 1, map.width - 1),
    maxY: Math.min(bounds.maxY + 2, map.height - 1),
  };
}

function inBounds(b: TileBounds, x: number, y: number): boolean {
  return x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY;
}

function sameNeighborMask<T>(cells: readonly T[], map: MapState, x: number, y: number, value: T, edge: boolean): number {
  let mask = 0;
  for (const [, bit, dx, dy] of KIT_DIRS) {
    const nx = x + dx;
    const ny = y + dy;
    const outside = nx < 0 || ny < 0 || nx >= map.width || ny >= map.height;
    if (outside ? edge : cells[ny * map.width + nx] === value) mask |= bit;
  }
  return mask;
}

/** Kit mask by family (wall <-> door; overhaul R0 deleted the sandbag) + the other kit kind on each connected side. */
export function kitConnections(
  map: MapState,
  x: number,
  y: number,
  kind: StructureKind,
  family: Readonly<Partial<Record<StructureKind, string>>>,
): { readonly mask: number; readonly cross: Partial<Record<AtlasDir, string>> } {
  const fam = family[kind] ?? kind;
  let mask = 0;
  const cross: Partial<Record<AtlasDir, string>> = {};
  for (const [dir, bit, dx, dy] of KIT_DIRS) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
    const other = map.structures.building[ny * map.width + nx];
    if (other === null || other === undefined) continue;
    if ((family[other] ?? other) !== fam) continue;
    mask |= bit;
    if (other !== kind) cross[dir] = other;
  }
  return { mask, cross };
}

function fallbackSprite(
  key: string,
  draw: FallbackDraw,
  x: number,
  y: number,
  w: number,
  h: number,
  variants: number,
): FallbackSprite {
  const variant = Math.floor(hash01(x, y, 7) * variants);
  return { kind: 'fallback', key: `${key}|v${variant}`, draw, x, y, w, h, variant };
}

function quantizedLook(look: FacilityLook): FacilityLook {
  return { ...look, fillRatio: look.fillRatio === null ? null : Math.round(look.fillRatio * 4) / 4 };
}

function facilityKey(kind: string, w: number, h: number, look: FacilityLook): string {
  const flags = [look.enabled, look.powered, look.shed, look.broken, look.overdrive, look.working]
    .map((b) => (b ? 1 : 0))
    .join('');
  return `f|${kind}|${w}x${h}|r${look.rotation}|${facilityVisualState(look)}|${flags}|${look.fillRatio ?? '-'}`;
}

function spriteOf(atlas: AtlasManifest, id: string | null): AtlasSprite | null {
  return id === null ? null : (atlas.sprites[id] ?? null);
}

/**
 * W2 plan A (director 2026-12-13): picture time (ms) of a gait cycle of `pictures` pictures for a unit moving at
 * `tilesPerSecond` = slip x stride / (pictures x speed), clamped to [minFrameMs, maxFrameMs] (`run` pictures use the
 * run stride, everything else the walk stride).
 */
export function gaitPictureMs(
  pictures: 'walk' | 'run',
  count: number,
  tilesPerSecond: number,
  pacing: GlRendererConfig['units']['gaitPacing'],
): number {
  const ms = (pacing.slip * pacing.strideTiles[pictures] * 1000) / (Math.max(count, 1) * Math.max(tilesPerSecond, 1e-6));
  return Math.min(Math.max(ms, pacing.minFrameMs), pacing.maxFrameMs);
}

/** Interpolated game time in ms of 1x play (tick x 1000 / ticks per second; a load that goes back = currTick). */
export function frameGameMs(prevTick: number, currTick: number, alpha: number, ticksPerSecond1x: number): number {
  const tick = currTick >= prevTick ? prevTick + (currTick - prevTick) * alpha : currTick;
  return (tick * 1000) / ticksPerSecond1x;
}

/** Combat frame rate: a raid is running, raiders are on the map or combat juice is live. */
export function isWorldAnimating(world: WorldState, juice: JuiceState | null | undefined): boolean {
  return world.combat.raid !== null || world.combat.enemies.length > 0 || (juice?.effects.length ?? 0) > 0;
}

export function buildWorldDrawList(frame: RenderFrame, atlas: AtlasManifest, cfg: DrawListConfigs): WorldDrawList {
  const { prevWorld, currWorld, projection, viewport } = frame;
  const map = currWorld.map;
  const gl = cfg.gl;
  const now = frame.timeMs;
  const tps = cfg.sim.world.ticksPerRealSecond1x;
  const gameMs = frameGameMs(prevWorld.tick, currWorld.tick, frame.alpha, tps);
  const juice = frame.juice ?? null;
  const effects = juice?.effects ?? [];
  const raidActive = currWorld.combat.raid !== null;
  const animating = isWorldAnimating(currWorld, juice);
  // W0 time-of-day light: building light glows x lightGain, baked emissive fx quads x emissiveGain (combat effects,
  // blood and HP bars keep their strength); the GL layer lights the surfaces with ambient.tint + the light map.
  const hour = cfg.devHour ?? frameHour(prevWorld.tick, currWorld.tick, frame.alpha, cfg.sim.world);
  const ambient = ambientAt(hour, gl.ambient);
  const fxGain = atlas.fxGain * ambient.emissiveGain;

  const decals: SpriteItem[] = [];
  const decalPrims: Prim[] = [];
  const shadowQuads: AtlasQuad[] = [];
  const shadowPrims: Prim[] = [];
  const glowQuads: AtlasQuad[] = [];
  const glowPrims: Prim[] = [];
  const overPrims: Prim[] = [];
  const entries: DepthEntry[] = [];
  let order = 0;
  const push = (depth: number, rank: number, x: number, item: SpriteItem): void => {
    entries.push({ depth, rank, x, order: order++, item });
  };

  const visible = visibleTileBounds(projection, viewport, map);
  const empty: WorldDrawList = {
    decals,
    decalPrims,
    sprites: [],
    shadowQuads,
    shadowPrims,
    glowQuads,
    glowPrims,
    overPrims,
    animating,
    ambient,
    glintPhase: glintPhase(now, gl.vein.glintPeriodMs),
  };
  if (visible === null) return empty;
  const b = grownBounds(visible, map);
  const fb = gl.fallback;
  const blob = (x: number, y: number, rx: number, ry: number): void => {
    shadowPrims.push({
      kind: 'blob',
      x: x + fb.blobOffsetX,
      y: y + fb.blobOffsetY,
      rx,
      ry,
      rgba: [fb.blobStrength, fb.blobStrength * 0.6, 0, 1],
    });
  };

  // Tiles: natural objects, building-layer structures, crops --------------------------------------------------------
  for (let y = b.minY; y <= b.maxY; y++) {
    for (let x = b.minX; x <= b.maxX; x++) {
      const i = y * map.width + x;
      const object = map.objects[i];
      if (object !== null && object !== undefined && object !== 'orbitalBeamNode' && !isShaderRock(object)) {
        const regrow = currWorld.berryRegrowByTile[String(i)];
        const regrowing = object === 'berryBush' && regrow !== undefined && regrow > currWorld.tick;
        const mask = sameNeighborMask(map.objects, map, x, y, object, true);
        const draw: FallbackDraw = { kind: 'object', object, mask, regrowing };
        push(y + 0.5, 0, x, fallbackSprite(`o|${object}|${mask}|${regrowing ? 1 : 0}`, draw, x, y, 1, 1, fb.variants));
        if (!FLAT_OBJECTS.has(object)) blob(x + 0.5, y + 0.62, 0.42, 0.24);
      }

      const structure = map.structures.building[i];
      if (structure !== null && structure !== undefined) {
        // PR-S S2: ramparts / gates stay grey boxes (fortDrawArgs below) even though the atlas now holds the Z art —
        // wiring its pieces (crenel / corner / notch overlays, 2×2 gate frames) to MAP-81 is the next PR (S3).
        const fortKind = cfg.build.structures[structure].fortification !== undefined;
        const sprite = !fortKind && hasKit(atlas, structure)
          ? (() => {
              const { mask, cross } = kitConnections(map, x, y, structure, gl.kitFamily);
              return spriteOf(atlas, kitSpriteId(atlas, structure, mask, cross));
            })()
          : null;
        if (sprite !== null) {
          push(y + 0.5, 0, x, atlasQuad('color', sprite.c, atlas.ppt, x + 0.5, y + 0.5));
          shadowQuads.push(atlasQuad('shadow', sprite.s, atlas.shadowPpt, x + 0.5, y + 0.5));
          if (sprite.f !== undefined) {
            glowQuads.push(atlasQuad('fx', sprite.f, atlas.fxPpt, x + 0.5, y + 0.5, { gain: fxGain }));
          }
        } else {
          const lastHit = currWorld.combat.lastHitTickByTile[String(i)] ?? null;
          const locked = isRepairLockedByCombat(lastHit, currWorld.tick, cfg.sim.combat);
          // PR-S S2 MAP-81: a rampart / gate draws its grey box from the render info (connect · outward · gate open);
          // one variant only — its key already spreads over tier × connect × outward (fallback page budget).
          const fort = fortDrawArgs(currWorld, i, cfg.build, locked);
          const mask = fort?.mask ?? sameNeighborMask(map.structures.building, map, x, y, structure, false);
          const flags = fort?.flags ?? (locked ? 1 : 0);
          const draw: FallbackDraw = { kind: 'structure', structure, mask, flags };
          const variants = fort === null ? fb.variants : 1;
          push(y + 0.5, 0, x, fallbackSprite(`s|${structure}|${mask}|${flags}`, draw, x, y, 1, 1, variants));
          blob(x + 0.5, y + 0.6, 0.45, 0.22);
        }
      }

      const planted = currWorld.cropsByTile[String(i)];
      if (planted !== undefined) {
        const growth = Math.round(clamp01(planted.growth) * 10) / 10;
        const draw: FallbackDraw = { kind: 'crop', crop: planted.crop, growth };
        decals.push(fallbackSprite(`c|${planted.crop}|${growth}`, draw, x, y, 1, 1, fb.variants));
      }
    }
  }

  // Orbital beam node pads (flat decals, once per footprint) ----------------------------------------------------------
  for (const footprint of getOrbitalBeamNodeFootprints(map, cfg.mapConfig)) {
    const ax = footprint.anchor % map.width;
    const ay = (footprint.anchor - ax) / map.width;
    const hits = ax + footprint.w - 1 >= b.minX && ax <= b.maxX && ay + footprint.h - 1 >= b.minY && ay <= b.maxY;
    if (!hits) continue;
    const draw: FallbackDraw = { kind: 'beamNode' };
    decals.push(fallbackSprite(`n|${footprint.w}x${footprint.h}`, draw, ax, ay, footprint.w, footprint.h, fb.variants));
  }

  // Facilities --------------------------------------------------------------------------------------------------------
  for (const building of Object.values(map.buildingsById).sort((p, q) => p.id - q.id)) {
    const ax = building.anchorTile % map.width;
    const ay = Math.floor(building.anchorTile / map.width);
    const size = cfg.build.buildings[building.kind].size;
    const odd = building.rotation % 2 === 1;
    const w = odd ? size.h : size.w;
    const h = odd ? size.w : size.h;
    const hits = ax + w - 1 >= b.minX && ax <= b.maxX && ay + h - 1 >= b.minY && ay <= b.maxY;
    if (!hits) continue;
    const look = facilityLook(currWorld, building, { power: cfg.power, build: cfg.build });
    const state = facilityVisualState(look);
    const depth = cfg.view.art.underUnitFacilityKinds.includes(building.kind) ? ay : ay + h - 1 + 0.5;
    const sprite = spriteOf(atlas, buildingSpriteId(atlas, building.kind, building.rotation, look.fillRatio));
    if (sprite !== null) {
      push(depth, 0, ax, atlasQuad('color', sprite.c, atlas.ppt, ax + 0.5, ay + 0.5));
      shadowQuads.push(atlasQuad('shadow', sprite.s, atlas.shadowPpt, ax + 0.5, ay + 0.5));
      if (sprite.f !== undefined) {
        const lit = state === 'running' || state === 'overdrive' ? 1 : 0.35;
        const gain = atlas.fxGain * lit * ambient.emissiveGain;
        glowQuads.push(atlasQuad('fx', sprite.f, atlas.fxPpt, ax + 0.5, ay + 0.5, { gain }));
      }
    } else {
      const q = quantizedLook(look);
      const draw: FallbackDraw = { kind: 'facility', building: building.kind, look: q };
      push(depth, 0, ax, fallbackSprite(facilityKey(building.kind, w, h, q), draw, ax, ay, w, h, fb.variants));
      blob(ax + w / 2, ay + h - 0.35, w * 0.5, Math.min(h, 1) * 0.3);
    }
    const light = gl.lights[building.kind];
    if (light !== undefined && (state === 'running' || state === 'overdrive')) {
      glowPrims.push({
        kind: 'blob',
        x: ax + w / 2,
        y: ay + h / 2 - light.liftTiles,
        rx: light.radiusTiles,
        ry: light.radiusTiles,
        rgba: colour(LIGHT_TOKEN[light.tone], light.intensity * ambient.lightGain),
      });
    }
  }

  // 개편 R8 WRP-20 automatic room lights: every lit indoor room spreads its `lampCount` glows evenly over its tiles
  // (row-major). The combat power lever sheds them in the sim (PWR-71) — they vanish the same frame (WRP-21).
  const litRooms = new Map<number, number>();
  for (const room of Object.values(currWorld.functionalRooms)) {
    if (room.indoor && room.lampCount > 0 && currWorld.roomLights[room.roomId]?.powered === true) {
      litRooms.set(room.roomId, room.lampCount);
    }
  }
  if (litRooms.size > 0) {
    const tilesByRoom = new Map<number, number[]>();
    for (let t = 0; t < map.roomIdByTile.length; t++) {
      const id = map.roomIdByTile[t] ?? -1;
      if (!litRooms.has(id)) continue;
      const list = tilesByRoom.get(id);
      if (list === undefined) tilesByRoom.set(id, [t]);
      else list.push(t);
    }
    const lamp = gl.roomLight;
    for (const [id, tiles] of tilesByRoom) {
      const lamps = litRooms.get(id) ?? 0;
      for (let i = 0; i < lamps; i++) {
        const tile = tiles[Math.min(tiles.length - 1, Math.floor(((i + 0.5) * tiles.length) / lamps))] as number;
        const x = tile % map.width;
        const y = Math.floor(tile / map.width);
        if (!inBounds(b, x, y)) continue;
        glowPrims.push({
          kind: 'blob',
          x: x + 0.5,
          y: y + 0.5 - lamp.liftTiles,
          rx: lamp.radiusTiles,
          ry: lamp.radiusTiles,
          rgba: colour(LIGHT_TOKEN[lamp.tone], lamp.intensity * ambient.lightGain),
        });
      }
    }
  }

  // Ground items ------------------------------------------------------------------------------------------------------
  for (const item of Object.values(currWorld.items)) {
    const x = item.tile % map.width;
    const y = Math.floor(item.tile / map.width);
    if (!inBounds(b, x, y)) continue;
    const draw: FallbackDraw = { kind: 'item', item: item.itemKind, amount: item.amount };
    push(y + 0.5, 1, x, fallbackSprite(`i|${item.itemKind}|${item.amount}`, draw, x, y, 1, 1, fb.variants));
  }

  // Juice: recoil sources and hit flashes -----------------------------------------------------------------------------
  const d = cfg.juice.durationsMs;
  const recoilShots: { readonly at: Vec2; readonly amount: number }[] = [];
  const flashById = new Map<string, number>();
  for (const effect of effects) {
    const age = now - effect.startMs;
    if (age < 0) continue;
    if (effect.kind === 'shot' && age < gl.units.recoilMs) {
      recoilShots.push({ at: effect.from, amount: 1 - age / gl.units.recoilMs });
    } else if (effect.kind === 'hitFlash' && age < d.hitFlash) {
      flashById.set(effect.targetId, Math.max(flashById.get(effect.targetId) ?? 0, 1 - age / d.hitFlash));
    }
  }
  const recoilAt = (pos: Vec2): number => {
    let best = 0;
    for (const shot of recoilShots) {
      if (Math.hypot(shot.at.x - pos.x, shot.at.y - pos.y) <= gl.units.shooterMatchTiles) best = Math.max(best, shot.amount);
    }
    return best;
  };
  // PR-S S2: a unit on a rampart tile stands on its top (the rampart rise, ViewConfig.art.fortification).
  const liftAt = (pos: Vec2): number => fortLiftAt(map, pos, cfg.build, cfg.view);

  interface UnitDraw {
    readonly id: string;
    readonly individual: string;
    readonly pos: Vec2;
    readonly facing: -1 | 1;
    readonly moving: boolean;
    readonly aiming: boolean;
    readonly tilt: number;
    readonly phase: number;
    /** Colonists: WLD-142 gait (run pictures + plan A pacing); raiders: null (walk pictures at walkFrameMs). */
    readonly gait: GaitMode | null;
  }
  const unitHeads = new Map<string, { readonly x: number; readonly y: number }>();
  const drawUnit = (u: UnitDraw): void => {
    const facing = u.facing === 1 ? 'r' : 'l';
    const procedural = atlas.individuals[u.individual]?.anim === 'procedural';
    const recoil = u.tilt === 0 ? recoilAt(u.pos) : 0;
    let action: UnitAction = 'idle';
    let frameIndex = 0;
    if (u.tilt === 0 && u.moving) {
      const pictures = u.gait === 'run' && unitFrameCount(atlas, u.individual, 'run') > 0 ? 'run' : 'walk';
      action = pictures;
      const count = unitFrameCount(atlas, u.individual, pictures);
      const frameMs =
        u.gait === null
          ? gl.units.walkFrameMs
          : gaitPictureMs(pictures, count, getGaitTilesPerTick(u.gait, cfg.sim.movement) * tps, gl.units.gaitPacing);
      if (count > 0 && !procedural) frameIndex = Math.floor((gameMs + u.phase) / frameMs) % count;
    } else if (u.tilt === 0 && u.aiming && unitFrameCount(atlas, u.individual, 'aim') > 0) {
      action = 'aim';
      frameIndex = recoil > 0 && unitFrameCount(atlas, u.individual, 'aim') > 1 ? 1 : 0;
    }
    const sprite = spriteOf(atlas, unitSpriteId(atlas, u.individual, action, frameIndex, facing));
    if (sprite === null) return;
    let lift = liftAt(u.pos);
    let rot = u.tilt;
    if (procedural && u.tilt === 0 && u.moving) {
      const t = ((now + u.phase) % gl.units.hopPeriodMs) / gl.units.hopPeriodMs;
      lift += gl.units.hopTiles * Math.abs(Math.sin(Math.PI * t));
      rot = gl.units.swayRad * Math.sin(2 * Math.PI * t);
    }
    const ax = u.pos.x - u.facing * gl.units.recoilTiles * recoil;
    const ay = u.pos.y - lift;
    const flash = flashById.get(u.id) ?? 0;
    push(u.pos.y, 2, u.pos.x, atlasQuad('color', sprite.c, atlas.ppt, ax, ay, { rot, outline: true, flash }));
    shadowQuads.push(atlasQuad('shadow', sprite.s, atlas.shadowPpt, u.pos.x, u.pos.y, { rot: u.tilt }));
    if (sprite.f !== undefined) {
      glowQuads.push(atlasQuad('fx', sprite.f, atlas.fxPpt, ax, ay, { rot, gain: fxGain }));
    }
    const head = sprite.sockets?.['head'];
    const top = head !== undefined ? ay - (sprite.c[6] - head[1]) / atlas.ppt : ay - sprite.c[4] / atlas.ppt;
    unitHeads.set(u.id, { x: u.pos.x, y: top });
  };

  // Colonists ---------------------------------------------------------------------------------------------------------
  const positions = interpolateColonistPositions(prevWorld, currWorld, frame.alpha, cfg.view.snapDistanceTiles);
  for (const look of colonistLooks(currWorld, frame.overlay.selectedColonistId, cfg.sim)) {
    const pos = positions[look.id];
    if (pos === undefined || !inBounds(b, Math.floor(pos.x), Math.floor(pos.y))) continue;
    const individual = colonistIndividual(atlas, look.index, raidActive);
    if (individual === null) continue;
    const tilt =
      look.life === 'incapacitated' ? look.facing * gl.units.downTiltRad : 0;
    drawUnit({
      id: look.id,
      individual,
      pos,
      facing: look.facing,
      moving: look.activity === 'moving' || look.activity === 'hauling',
      aiming: raidActive,
      tilt,
      phase: look.index * 37,
      gait: getGaitMode(currWorld, look.id, cfg.sim),
    });
  }

  // Raiders -----------------------------------------------------------------------------------------------------------
  const enemyPos = interpolateEnemyPositions(prevWorld, currWorld, frame.alpha, cfg.view.snapDistanceTiles);
  const enemies = enemyLooks(currWorld, cfg.sim);
  for (const [k, look] of enemies.entries()) {
    const pos = enemyPos[look.id];
    if (pos === undefined || !inBounds(b, Math.floor(pos.x), Math.floor(pos.y))) continue;
    const individual = enemyIndividual(atlas, look.kind, look.commander);
    if (individual === null) continue;
    drawUnit({
      id: look.id,
      individual,
      pos,
      facing: look.facing,
      moving: look.moving,
      aiming: true,
      tilt: 0,
      phase: k * 53,
      gait: null,
    });
    const head = unitHeads.get(look.id);
    if (head === undefined) continue;
    const u = gl.units;
    const x = head.x - u.hpBarWidthTiles / 2;
    const y = head.y - u.hpBarGapTiles - u.hpBarHeightTiles;
    const rim = u.hpBarHeightTiles * 0.35;
    if (look.commander) {
      overPrims.push({
        kind: 'bar',
        x: x - rim,
        y: y - rim,
        w: u.hpBarWidthTiles + rim * 2,
        h: u.hpBarHeightTiles + rim * 2,
        rgba: colour('hpRim'),
      });
    }
    overPrims.push({ kind: 'bar', x, y, w: u.hpBarWidthTiles, h: u.hpBarHeightTiles, rgba: colour('hpBack', 0.85) });
    overPrims.push({
      kind: 'bar',
      x,
      y,
      w: u.hpBarWidthTiles * clamp01(look.hpRatio),
      h: u.hpBarHeightTiles,
      rgba: colour('hpFill'),
    });
  }

  // Blood decals ------------------------------------------------------------------------------------------------------
  for (const bleeding of bleedingColonists(currWorld, cfg.juice.bleedRefRatePerHour)) {
    const pos = positions[bleeding.id];
    if (pos === undefined) continue;
    const seed = currWorld.colonistIds.indexOf(bleeding.id) + 1;
    for (let k = 0; k < gl.bleed.dots; k++) {
      const a = hash01(seed, k, 11) * Math.PI * 2;
      const r = hash01(seed, k, 13) * gl.bleed.spreadTiles;
      const s = gl.bleed.dotTiles * (0.6 + 0.8 * hash01(seed, k, 17)) * Math.sqrt(bleeding.intensity);
      decalPrims.push({
        kind: 'blob',
        x: pos.x + Math.cos(a) * r,
        y: pos.y + Math.sin(a) * r * 0.6,
        rx: s,
        ry: s * 0.7,
        rgba: colour('blood', 0.85),
      });
    }
  }

  // Juice: tracers, muzzle flashes, EMP rings -------------------------------------------------------------------------
  const ju = gl.juice;
  for (const effect of effects) {
    const age = now - effect.startMs;
    if (age < 0) continue;
    if (effect.kind === 'shot') {
      const fx = effect.from.x;
      const fy = effect.from.y - gl.units.muzzleLiftTiles;
      const tx = effect.to.x;
      const ty = effect.to.y - gl.units.bodyLiftTiles;
      if (age < d.tracer) {
        const t = age / d.tracer;
        const head = Math.min(1, t * 1.6);
        const tail = Math.max(0, t * 1.6 - 0.45);
        const token: GlPaletteToken = effect.side === 'colonist' ? 'tracerColonist' : 'tracerEnemy';
        const beam = {
          x0: fx + (tx - fx) * tail,
          y0: fy + (ty - fy) * tail,
          x1: fx + (tx - fx) * head,
          y1: fy + (ty - fy) * head,
        };
        overPrims.push({ kind: 'beam', ...beam, width: ju.tracerWidthTiles, rgba: colour(token, 1 - t * t) });
        glowPrims.push({ kind: 'beam', ...beam, width: ju.tracerGlowTiles, rgba: colour(token, 0.55 * (1 - t)) });
      }
      if (age < d.muzzleFlash) {
        const t = age / d.muzzleFlash;
        const r = ju.muzzleGlowTiles * (1 - 0.5 * t);
        glowPrims.push({ kind: 'blob', x: fx, y: fy, rx: r, ry: r, rgba: colour('muzzle', 0.9 * (1 - t)) });
      }
    } else if (effect.kind === 'empRing' && age < d.empRing) {
      const t = age / d.empRing;
      const ease = 1 - (1 - t) * (1 - t);
      const r = effect.radius * (0.15 + 0.85 * ease);
      const strength = effect.strong ? 1 : 0.7;
      const width = ju.empRingWidthTiles * (1 - 0.5 * t);
      overPrims.push({ kind: 'ring', x: effect.center.x, y: effect.center.y, r, width, rgba: colour('empCore', strength * (1 - t)) });
      glowPrims.push({
        kind: 'ring',
        x: effect.center.x,
        y: effect.center.y,
        r,
        width: width * 4,
        rgba: colour('emp', 0.8 * strength * (1 - t)),
      });
      if (t < 0.3) {
        const flash = 1 - t / 0.3;
        const fr = effect.radius * 0.5;
        glowPrims.push({ kind: 'blob', x: effect.center.x, y: effect.center.y, rx: fr, ry: fr, rgba: colour('emp', 0.6 * flash * strength) });
      }
    }
  }

  entries.sort((p, q) => p.depth - q.depth || p.rank - q.rank || p.x - q.x || p.order - q.order);
  return { ...empty, sprites: entries.map((e) => e.item) };
}
