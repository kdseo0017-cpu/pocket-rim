/**
 * Day-2 `?renderer=gl` spike (render-only, ARCH-16): the pure parts of the WebGL2 world layer.
 * - atlas manifest integrity + sprite id resolution (kit junctions, battery fill variants, unit fallbacks, roster);
 * - kit connection masks by family, the ground shader's terrain data texture, frame pacing, the fallback shelf;
 * - the overlay registry handed to the unchanged 2D renderer (GL-owned world drawers muted, the rest untouched);
 * - buildWorldDrawList on the raid preset world (warning + combat): kits / battery from the atlas, shader rock never
 *   as sprites, tile depth order, units + HP bars, facility lights, tracer / muzzle / EMP / hit flash juice, bounds,
 *   determinism and no input mutation;
 * - W0: the frame's time-of-day light (ambient of the interpolated clock, building light / emissive gains, combat
 *   effects and HP bars untouched, the glint clock) and the ground palette (director's PR #44 review: the rock floor
 *   keeps the PR #41 dirt, the 2D grey rockFloor family is only the rock dust seasoning, the PR #41 vein blotch colour
 *   with 2D iron streak materials, no basalt columns / floor cracks, every ground colour uniform declared by GROUND_FS).
 * - W2 (가속 W2 시험, director 2026-12-13): every colonist slot is the path-B otter (22 pictures incl. run, no casual
 *   set), a moving colonist shows run pictures when its WLD-142 gait is `run` and walk pictures otherwise, paced by
 *   plan A (slip x stride / (pictures x gait speed)) on the interpolated game clock; raiders keep walk at walkFrameMs.
 * Values come from GL_RENDERER_CONFIG / JUICE_CONFIG / the generated manifest; nothing is pinned twice.
 */

import { describe, expect, it } from 'vitest';
import { BUILD_CONFIG } from '../../data/buildConfig';
import { GL_RENDERER_CONFIG } from '../../data/glRendererConfig';
import { JUICE_CONFIG } from '../../data/juiceConfig';
import { MAP_CONFIG } from '../../data/mapConfig';
import { POWER_CONFIG } from '../../data/powerConfig';
import { RAID_PRESET_CONFIG } from '../../data/raidPresetConfig';
import { VIEW_CONFIG } from '../../data/viewConfig';
import { SIM_CONFIG } from '../../data/worldConfig';
import { ENEMY_KIND_IDS } from '../../sim/combat/types';
import type { MapState, StructureKind } from '../../sim/map/types';
import { createRaidPresetWorld, getGaitMode, getGaitTilesPerTick, stepWorld } from '../../sim/world';
import type { Job, Vec2, WorldState } from '../../sim/world/types';
import { interpolateColonistPositions, interpolateEnemyPositions } from '../interpolate';
import { colonistLooks, enemyLooks, facilityLook, facilityVisualState } from '../look';
import { visibleTileBounds } from '../projection';
import { projectionAt, record } from '../testHelpers';
import type { JuiceEffect, JuiceState, RenderFrame, TileBounds, Viewport, VisualRegistry } from '../types';
import { VISUALS } from '../visuals';
import { GL_PALETTE, PALETTE } from '../visuals/palette';
import { ATLAS_60 } from './atlas/manifest60';
import type { AtlasLayer, AtlasManifest, AtlasRect } from './atlasTypes';
import { atlasQuad, buildWorldDrawList, frameGameMs, gaitPictureMs, hash01, isWorldAnimating, kitConnections } from './drawList';
import type { DrawListConfigs } from './drawList';
import type { AtlasQuad, FallbackSprite, Prim, SpriteItem, WorldDrawList } from './drawTypes';
import { hexToRgba } from './glColor';
import { GROUND_COLOURS } from './groundPalette';
import { ambientAt, frameHour, glintPhase } from './lighting';
import { GL_OWNED_DRAWERS, overlayRegistryFor } from './overlayRegistry';
import { INITIAL_PACING, framePacing } from './pacing';
import { GROUND_FS } from './shaders';
import { createShelfAllocator } from './shelf';
import {
  buildingSpriteId,
  colonistIndividual,
  enemyIndividual,
  hasKit,
  kitSpriteId,
  unitFrameCount,
  unitSpriteId,
} from './spriteIds';
import { TERRAIN_VEIN, buildTerrainData, isShaderRock } from './terrainData';

const A = ATLAS_60;
const G = GL_RENDERER_CONFIG;
const J = JUICE_CONFIG;
const cfg = SIM_CONFIG;
const CONFIGS: DrawListConfigs = {
  gl: G,
  view: VIEW_CONFIG,
  build: BUILD_CONFIG,
  mapConfig: MAP_CONFIG,
  power: POWER_CONFIG,
  sim: cfg,
  juice: J,
};
const EPS = 1e-9;

function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error('missing value');
  return value;
}

// ---------------------------------------------------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------------------------------------------------

/** Raid preset (warning: no raid / raiders yet) and the first frame with raiders on the map (stepWorld is test-only). */
const { WARNING, COMBAT } = (() => {
  const preset = createRaidPresetWorld(cfg, RAID_PRESET_CONFIG);
  const warning = stepWorld(preset, [], cfg).world;
  let world = warning;
  for (let i = 0; i < 4000 && world.combat.enemies.length === 0; i++) world = stepWorld(world, [], cfg).world;
  return { WARNING: warning, COMBAT: world };
})();

const PX = 16;
const fullViewport = (world: WorldState): Viewport => ({ width: world.map.width * PX, height: world.map.height * PX });

function frameOf(world: WorldState, over: Partial<RenderFrame> = {}): RenderFrame {
  return {
    prevWorld: world,
    currWorld: world,
    alpha: 1,
    projection: projectionAt(PX),
    viewport: fullViewport(world),
    dpr: 1,
    overlay: { preview: [], selectedColonistId: null, lens: null, placement: null, lineHandle: null, lineHighlight: [] },
    timeMs: 5000,
    ...over,
  };
}

const juiceOf = (...effects: JuiceEffect[]): JuiceState => ({ effects, trauma: 0, traumaAtMs: 0 });
const draw = (world: WorldState, over: Partial<RenderFrame> = {}): WorldDrawList =>
  buildWorldDrawList(frameOf(world, over), A, CONFIGS);

const isAtlas = (item: SpriteItem): item is AtlasQuad => item.kind === 'atlas';
const isFallback = (item: SpriteItem): item is FallbackSprite => item.kind === 'fallback';
const unitQuads = (list: WorldDrawList): AtlasQuad[] => list.sprites.filter(isAtlas).filter((q) => q.outline);
const rectKey = (layer: AtlasLayer, page: number, px: number, py: number): string => `${layer}|${page}|${px}|${py}`;
const quadKey = (q: AtlasQuad): string => rectKey(q.layer, q.page, q.px, q.py);
const sameRect = (q: AtlasQuad, layer: AtlasLayer, rect: AtlasRect): boolean => quadKey(q) === rectKey(layer, rect[0], rect[1], rect[2]);

/** Colour rect -> sprite id (to name what a quad shows). */
const COLOR_ID = new Map(Object.entries(A.sprites).map(([id, s]) => [rectKey('color', s.c[0], s.c[1], s.c[2]), id]));
const idOf = (q: AtlasQuad): string => must(COLOR_ID.get(quadKey(q)));

const rgbaEq = (p: Prim, hex: string, alpha: number): boolean => {
  const want = hexToRgba(hex, alpha);
  return p.rgba.every((v, k) => Math.abs(v - (want[k] as number)) < 1e-6);
};

const tilesOf = (map: MapState, pick: (i: number) => boolean): { x: number; y: number }[] => {
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < map.width * map.height; i++) if (pick(i)) out.push({ x: i % map.width, y: Math.floor(i / map.width) });
  return out;
};

/** A minimal map exposing only the fields the GL helpers read. */
function tinyMap(
  width: number,
  height: number,
  cells: { building?: (StructureKind | null)[]; objects?: (string | null)[]; terrain?: string[]; floor?: (string | null)[] },
): MapState {
  const n = width * height;
  return {
    width,
    height,
    terrain: cells.terrain ?? Array<string>(n).fill('soil'),
    objects: cells.objects ?? Array<null>(n).fill(null),
    structures: {
      building: cells.building ?? Array<null>(n).fill(null),
      floor: cells.floor ?? Array<null>(n).fill(null),
    },
  } as unknown as MapState;
}

// ---------------------------------------------------------------------------------------------------------------------
// Atlas manifest + sprite ids
// ---------------------------------------------------------------------------------------------------------------------

describe('GL atlas manifest (60 deg, generated by tools/art/pack.py)', () => {
  it('every rect lies inside an existing page of its layer, kit / building sprites name their kind (regression: battery)', () => {
    const check = (layer: AtlasLayer, rect: AtlasRect, id: string): void => {
      const [page, x, y, w, h] = rect;
      expect(page, id).toBeLessThan(A.pages[layer].length);
      expect(x >= 0 && y >= 0 && w > 0 && h > 0, id).toBe(true);
      expect(x + w, id).toBeLessThanOrEqual(A.pageSize[layer]);
      expect(y + h, id).toBeLessThanOrEqual(A.pageSize[layer]);
    };
    for (const [id, s] of Object.entries(A.sprites)) {
      if (s.cat === 'kit' || s.cat === 'building') expect(s.kind, id).toBe(id.split('/')[1]);
      check('color', s.c, id);
      check('shadow', s.s, id);
      if (s.f !== undefined) check('fx', s.f, id);
    }
    expect(A.shadowPpt).toBeLessThan(A.ppt);
    expect(A.fxPpt).toBeLessThan(A.ppt);
    expect(A.theta).toBe(60);
  });

  it('the roster covers every raider kind and every colonist slot, and every roster individual has both idle facings', () => {
    for (const kind of ENEMY_KIND_IDS) expect(A.roster.enemies[kind], kind).toBeDefined();
    const individuals = new Set([
      ...A.roster.colonists,
      ...Object.values(A.roster.casual),
      ...Object.values(A.roster.enemies),
      A.roster.commander,
    ]);
    expect(A.roster.colonists.length).toBeGreaterThan(0);
    // W2: up to 8 colonists tell apart by scarf colour -> 8 distinct colonist individuals, no casual set (the path-B
    // otter carries the rifle only in its aim pictures).
    expect(new Set(A.roster.colonists).size).toBeGreaterThanOrEqual(8);
    expect(A.roster.casual).toEqual({});
    for (const ind of individuals) {
      expect(A.individuals[ind], ind).toBeDefined();
      expect(A.sprites[`unit/${ind}/idle0_l`], ind).toBeDefined();
      expect(A.sprites[`unit/${ind}/idle0_r`], ind).toBeDefined();
    }
  });
});

describe('GL sprite ids', () => {
  it('kit: a baked junction wins, an unbaked cross falls back to the plain mask, an unbaked mask / kind is null', () => {
    // Overhaul R0 deleted the sandbag, the only cross-kind junction partner: the baked atlas has no junction left, so
    // the junction path is checked on a copy with one synthetic junction sprite (same rect as its plain mask).
    expect(Object.values(A.sprites).some((s) => s.cat === 'kit' && s.nb !== undefined)).toBe(false);
    const kind = 'barricade';
    const mask = 1;
    const plain = `kit/${kind}/m${String(mask).padStart(2, '0')}`;
    const plainSprite = must(A.sprites[plain]);
    const id = `${plain}_Nwall`;
    const AJ: AtlasManifest = { ...A, sprites: { ...A.sprites, [id]: { ...plainSprite, nb: { N: 'wall' } } } };
    expect(kitSpriteId(AJ, kind, mask, { N: 'wall' })).toBe(id);
    expect(kitSpriteId(A, kind, mask, { N: 'wall' })).toBe(plain);
    expect(kitSpriteId(AJ, kind, mask, {})).toBe(plain);
    expect(kitSpriteId(AJ, kind, mask, { N: 'noSuchKind' })).toBe(plain);
    expect(kitSpriteId(AJ, 'noSuchKind', 0, {})).toBeNull();
    expect(hasKit(A, kind)).toBe(true);
    expect(hasKit(A, 'door')).toBe(false);
  });

  it('building: the nearest baked fill, the fullest for a null fill, rotations without variants keep their one fill', () => {
    const fills = Object.values(A.sprites)
      .filter((s) => s.cat === 'building' && s.kind === 'battery' && s.rotation === 0)
      .map((s) => must(s.fill))
      .sort((p, q) => p - q);
    expect(fills.length).toBeGreaterThan(2);
    const id = (f: number): string => `building/battery/r0_f${String(Math.round(f * 100)).padStart(3, '0')}`;
    const lo = fills[0] as number;
    const hi = fills[fills.length - 1] as number;
    const mid = fills[1] as number;
    expect(buildingSpriteId(A, 'battery', 0, null)).toBe(id(hi));
    expect(buildingSpriteId(A, 'battery', 0, lo)).toBe(id(lo));
    expect(buildingSpriteId(A, 'battery', 0, mid + (fills[2] as number - mid) * 0.4)).toBe(id(mid));
    expect(buildingSpriteId(A, 'battery', 0, hi + 1)).toBe(id(hi));
    for (const id2 of [buildingSpriteId(A, 'battery', 1, 0), buildingSpriteId(A, 'battery', 1, null)]) {
      expect(id2 === null ? null : A.sprites[id2]?.rotation).toBe(1);
    }
    expect(buildingSpriteId(A, 'noSuchKind', 0, null)).toBeNull();
  });

  it('unit: exact frame -> frame 0 -> idle0 -> null, with frame counts read from the manifest', () => {
    const base = must(A.roster.colonists[0]);
    const walk = unitFrameCount(A, base, 'walk');
    expect(walk).toBeGreaterThan(1);
    expect(unitSpriteId(A, base, 'walk', walk - 1, 'r')).toBe(`unit/${base}/walk${walk - 1}_r`);
    expect(unitSpriteId(A, base, 'walk', walk + 5, 'l')).toBe(`unit/${base}/walk0_l`);
    // A raider (old bpy art) has no run / casual pictures: run falls back to its idle0.
    const raider = must(A.roster.enemies[must(ENEMY_KIND_IDS[0])]);
    expect(unitFrameCount(A, raider, 'run')).toBe(0);
    expect(unitSpriteId(A, raider, 'run', 0, 'r')).toBe(`unit/${raider}/idle0_r`);
    expect(unitSpriteId(A, 'noSuchIndividual', 'idle', 0, 'r')).toBeNull();
  });

  it('W2: every colonist slot has the 22-picture path-B set (idle 1 + walk 4 + run 4 + aim 2, both facings) with sockets', () => {
    for (const ind of A.roster.colonists) {
      const counts = (['idle', 'walk', 'run', 'aim'] as const).map((a) => unitFrameCount(A, ind, a));
      expect(counts, ind).toEqual([1, 4, 4, 2]);
      for (const action of ['idle', 'walk', 'run', 'aim'] as const) {
        for (let f = 0; f < unitFrameCount(A, ind, action); f++) {
          for (const facing of ['l', 'r'] as const) {
            const sprite = must(A.sprites[`unit/${ind}/${action}${f}_${facing}`]);
            expect([sprite.individual, sprite.action, sprite.frame, sprite.facing]).toEqual([ind, action, f, facing]);
            expect(sprite.sockets?.foot, `${ind} ${action}${f}_${facing}`).toBeDefined();
          }
        }
      }
      expect(A.sprites[`unit/${ind}/aim0_r`]?.sockets?.muzzle, ind).toBeDefined();
    }
  });

  it('roster: colonist i wraps over the list, the casual look only off duty; raiders by kind, the commander its own', () => {
    const list = A.roster.colonists;
    for (let i = -1; i < list.length * 2; i++) {
      const base = list[((i % list.length) + list.length) % list.length] as string;
      expect(colonistIndividual(A, i, true)).toBe(base);
      expect(colonistIndividual(A, i, false)).toBe(A.roster.casual[base] ?? base);
    }
    for (const kind of ENEMY_KIND_IDS) {
      expect(enemyIndividual(A, kind, false)).toBe(A.roster.enemies[kind]);
      expect(enemyIndividual(A, kind, true)).toBe(A.roster.commander);
    }
    expect(enemyIndividual(A, 'noSuchKind', false)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------------------------------------------------

describe('GL kit connections', () => {
  it('connects within a family (barricade <-> barricade, wall <-> door), names the other kind, ignores other families and the map edge', () => {
    const fam = G.kitFamily;
    // Overhaul R0 deleted the sandbag: the defence family is the barricade alone.
    expect(fam.wall).toBe(fam.door);
    expect(fam.wall).not.toBe(fam.barricade);
    //  . B .
    //  W B W
    //  . B .
    const map = tinyMap(3, 3, {
      building: [null, 'barricade', null, 'wall', 'barricade', 'wall', null, 'barricade', null],
    });
    expect(kitConnections(map, 1, 1, 'barricade', fam)).toEqual({ mask: 1 | 4, cross: {} });
    expect(kitConnections(map, 1, 0, 'barricade', fam)).toEqual({ mask: 4, cross: {} });
    expect(kitConnections(map, 2, 1, 'wall', fam)).toEqual({ mask: 0, cross: {} });
    const walls = tinyMap(2, 1, { building: ['wall', 'door'] });
    expect(kitConnections(walls, 0, 0, 'wall', fam)).toEqual({ mask: 2, cross: { E: 'door' } });
  });

  it('atlasQuad places the rect anchor on the tile point and scales by the layer ppt', () => {
    const rect: AtlasRect = [1, 40, 80, 128, 192, 64, 160];
    const q = atlasQuad('color', rect, 128, 3.5, 7.5, { outline: true, gain: 2 });
    expect(q).toMatchObject({ layer: 'color', page: 1, px: 40, py: 80, pw: 128, ph: 192, outline: true, gain: 2, rot: 0, flash: 0 });
    expect(q.x).toBeCloseTo(3.5 - 64 / 128, 12);
    expect(q.y).toBeCloseTo(7.5 - 160 / 128, 12);
    expect(q.w).toBeCloseTo(1, 12);
    expect(q.h).toBeCloseTo(1.5, 12);
    expect([q.pivotX, q.pivotY]).toEqual([3.5, 7.5]);
  });

  it('hash01 is deterministic and stays in [0, 1)', () => {
    for (let x = -5; x < 40; x += 3) {
      for (let y = -5; y < 40; y += 7) {
        const h = hash01(x, y, 3);
        expect(h).toBe(hash01(x, y, 3));
        expect(h >= 0 && h < 1).toBe(true);
      }
    }
  });
});

describe('GL terrain data texture', () => {
  it('R soil, G shader rock, B floor (or steel vein), A rock height relative to bedrock', () => {
    const map = tinyMap(5, 1, {
      terrain: ['soil', 'rockFloor', 'rockFloor', 'rockFloor', 'soil'],
      objects: ['bedrock', 'rockHill', 'steelVein', 'tree', null],
      floor: [null, null, null, null, 'concrete'],
    });
    const data = buildTerrainData(map, G.rock);
    const hill = Math.round((255 * G.rock.hillHeightTiles) / G.rock.bedrockHeightTiles);
    expect(Array.from(data)).toEqual([
      255, 255, 0, 255,
      0, 255, 0, hill,
      0, 255, TERRAIN_VEIN, hill,
      0, 0, 0, 0,
      255, 0, 255, 0,
    ]);
    expect(['bedrock', 'rockHill', 'steelVein'].every(isShaderRock)).toBe(true);
    expect([null, undefined, 'tree', 'ruin'].some(isShaderRock)).toBe(false);
  });
});

describe('GL frame pacing', () => {
  const idle = 1000 / G.idleFps - G.pacingSlackMs;
  const combat = 1000 / G.combatFps - G.pacingSlackMs;
  const at = (timeMs: number, animating: boolean, viewKey = 'v', dirty = false) => ({ timeMs, viewKey, animating, dirty });

  it('draws the first frame, then idle frames at idleFps and combat frames at combatFps', () => {
    const first = framePacing(INITIAL_PACING, at(0, false), G);
    expect(first.draw).toBe(true);
    const s = first.state;
    expect(framePacing(s, at(idle - 0.5, false), G).draw).toBe(false);
    expect(framePacing(s, at(idle, false), G).draw).toBe(true);
    expect(framePacing(s, at(combat - 0.5, true), G).draw).toBe(false);
    expect(framePacing(s, at(combat, true), G).draw).toBe(true);
    expect(combat).toBeLessThan(idle);
  });

  it('a skipped frame keeps the same state; a view change, a dirty flag or a clock going back forces a frame', () => {
    const s = framePacing(INITIAL_PACING, at(1000, false), G).state;
    const skipped = framePacing(s, at(1001, false), G);
    expect(skipped.draw).toBe(false);
    expect(skipped.state).toBe(s);
    expect(framePacing(s, at(1001, false, 'moved'), G)).toEqual({ draw: true, state: { lastDrawMs: 1001, viewKey: 'moved' } });
    expect(framePacing(s, at(1001, false, 'v', true), G).draw).toBe(true);
    expect(framePacing(s, at(10, false), G).draw).toBe(true);
  });
});

describe('GL gait pictures (W2 plan A: slip x stride / (pictures x speed))', () => {
  const P = G.units.gaitPacing;
  const tps = cfg.world.ticksPerRealSecond1x;
  const speedOf = (gait: 'stroll' | 'walk' | 'run'): number => getGaitTilesPerTick(gait, cfg.movement) * tps;

  it('config: positive strides (run > walk), slip >= 1 (foot slip allowed, never negative), min < max', () => {
    expect(P.strideTiles.walk).toBeGreaterThan(0);
    expect(P.strideTiles.run).toBeGreaterThan(P.strideTiles.walk);
    expect(P.slip).toBeGreaterThanOrEqual(1);
    expect(P.minFrameMs).toBeGreaterThan(0);
    expect(P.minFrameMs).toBeLessThan(P.maxFrameMs);
  });

  it('picture time = slip x stride x 1000 / (pictures x tiles per second) at every gait speed, inside the clamp', () => {
    for (const [pictures, gait] of [
      ['walk', 'stroll'],
      ['walk', 'walk'],
      ['run', 'run'],
    ] as const) {
      const raw = (P.slip * P.strideTiles[pictures] * 1000) / (4 * speedOf(gait));
      expect(raw > P.minFrameMs && raw < P.maxFrameMs, gait).toBe(true);
      expect(gaitPictureMs(pictures, 4, speedOf(gait), P)).toBeCloseTo(raw, 9);
    }
    // Slower walkers step slower (stroll pictures last longer than walk ones).
    expect(gaitPictureMs('walk', 4, speedOf('stroll'), P)).toBeGreaterThan(gaitPictureMs('walk', 4, speedOf('walk'), P));
  });

  it('clamps: a crawl stays at maxFrameMs, a dash at minFrameMs; zero pictures / speed never divide by zero', () => {
    expect(gaitPictureMs('walk', 4, 1e-4, P)).toBe(P.maxFrameMs);
    expect(gaitPictureMs('run', 4, 1e4, P)).toBe(P.minFrameMs);
    expect(gaitPictureMs('walk', 0, 0, P)).toBe(P.maxFrameMs);
  });

  it('game clock: ticks x 1000 / ticks per second, interpolated by alpha; a tick going back (load) uses the current tick', () => {
    expect(frameGameMs(10, 11, 0, tps)).toBeCloseTo((10 * 1000) / tps, 9);
    expect(frameGameMs(10, 11, 0.5, tps)).toBeCloseTo((10.5 * 1000) / tps, 9);
    expect(frameGameMs(10, 11, 1, tps)).toBeCloseTo((11 * 1000) / tps, 9);
    expect(frameGameMs(10, 13, 0.5, tps)).toBeCloseTo((11.5 * 1000) / tps, 9);
    expect(frameGameMs(50, 3, 0.5, tps)).toBeCloseTo((3 * 1000) / tps, 9);
  });
});

describe('GL fallback shelf allocator', () => {
  it('fills shelves left to right, opens a new shelf under the tallest cell, refuses when full, resets', () => {
    const shelf = createShelfAllocator(100, 2);
    expect(shelf.alloc(40, 30)).toEqual({ x: 0, y: 0, w: 40, h: 30 });
    expect(shelf.alloc(40, 10)).toEqual({ x: 42, y: 0, w: 40, h: 10 });
    expect(shelf.alloc(40, 20)).toEqual({ x: 0, y: 32, w: 40, h: 20 });
    expect(shelf.count()).toBe(3);
    expect(shelf.alloc(101, 5)).toBeNull();
    expect(shelf.alloc(60, 50)).toBeNull();
  });

  it('returns null once the page is full and starts over after reset', () => {
    const shelf = createShelfAllocator(64, 0);
    expect(shelf.alloc(64, 40)).not.toBeNull();
    expect(shelf.alloc(64, 40)).toBeNull();
    shelf.reset();
    expect(shelf.count()).toBe(0);
    expect(shelf.alloc(64, 40)).toEqual({ x: 0, y: 0, w: 64, h: 40 });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Overlay registry
// ---------------------------------------------------------------------------------------------------------------------

function drawersAt(registry: VisualRegistry, path: string): ((...args: unknown[]) => unknown)[] {
  let value: unknown = registry;
  for (const part of path.split('.')) value = (value as Record<string, unknown>)[part];
  if (typeof value === 'function') return [value as (...args: unknown[]) => unknown];
  return Object.values(value as Record<string, unknown>).filter((v): v is (...args: unknown[]) => unknown => typeof v === 'function');
}

describe('GL overlay registry (the 2D canvas in front of the GL world)', () => {
  const overlay = overlayRegistryFor(VISUALS);

  it('mutes every GL-owned world drawer (no canvas call at all)', () => {
    for (const path of GL_OWNED_DRAWERS) {
      const drawers = drawersAt(overlay, path);
      expect(drawers.length, path).toBeGreaterThan(0);
      expect(drawersAt(VISUALS, path).length, path).toBe(drawers.length);
      for (const fn of drawers) {
        const calls = record(PX, (env) => fn(env, 1, 1, 1, 1, 1, 1));
        expect(calls, path).toEqual([]);
      }
    }
  });

  it('keeps every other drawer as the very same function (wires, roofs, smoke, previews, lenses, impact / burst juice)', () => {
    const owned = new Set(GL_OWNED_DRAWERS.filter((p) => !p.includes('.')));
    const keys = Object.keys(VISUALS) as (keyof VisualRegistry)[];
    for (const key of keys) {
      if (owned.has(key) || key === 'juice') continue;
      expect(overlay[key], key).toBe(VISUALS[key]);
    }
    expect(overlay.wire).toBe(VISUALS.wire);
    expect(overlay.juice.impact).toBe(VISUALS.juice.impact);
    expect(overlay.juice.burst).toBe(VISUALS.juice.burst);
    expect(VISUALS.colonist).not.toBe(overlay.colonist);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// buildWorldDrawList on the raid preset
// ---------------------------------------------------------------------------------------------------------------------

describe('GL draw list: raid preset world', () => {
  const warning = draw(WARNING);
  const combat = draw(COMBAT);
  const map = COMBAT.map;

  it('the fixtures: warning = no raid / raiders, combat = raid running with raiders on the map', () => {
    expect(WARNING.combat.raid).toBeNull();
    expect(WARNING.combat.enemies).toEqual([]);
    expect(COMBAT.combat.raid).not.toBeNull();
    expect(COMBAT.combat.enemies.length).toBeGreaterThan(0);
    expect(warning.animating).toBe(false);
    expect(combat.animating).toBe(true);
    expect(isWorldAnimating(WARNING, juiceOf({ kind: 'hitFlash', startMs: 0, targetId: 'x' }))).toBe(true);
  });

  it('every kit structure is one atlas colour quad (junction-aware) + one shadow quad on its tile; others fall back to 2D', () => {
    // PR-S S2: ramparts / gates draw their grey box (fallback) even when the atlas holds Z art for them — wiring that art
    // is the next PR (S3); so they count with the fallback structures here.
    const isFort = (s: StructureKind): boolean => BUILD_CONFIG.structures[s].fortification !== undefined;
    expect(tilesOf(map, (i) => isFort(map.structures.building[i] ?? 'wall')).length).toBeGreaterThan(0);
    const kitTiles = tilesOf(map, (i) => {
      const s = map.structures.building[i];
      return s !== null && s !== undefined && hasKit(A, s) && !isFort(s);
    });
    expect(kitTiles.length).toBeGreaterThan(0);
    const quads = combat.sprites.filter(isAtlas).filter((q) => !q.outline);
    for (const { x, y } of kitTiles) {
      const kind = must(map.structures.building[y * map.width + x]);
      const { mask, cross } = kitConnections(map, x, y, kind, G.kitFamily);
      const sprite = must(A.sprites[must(kitSpriteId(A, kind, mask, cross))]);
      const at = quads.filter((q) => Math.abs(q.pivotX - (x + 0.5)) < EPS && Math.abs(q.pivotY - (y + 0.5)) < EPS);
      expect(at.length, `${kind}@${x},${y}`).toBe(1);
      expect(sameRect(must(at[0]), 'color', sprite.c), `${kind}@${x},${y}`).toBe(true);
      const shadows = combat.shadowQuads.filter((q) => sameRect(q, 'shadow', sprite.s) && Math.abs(q.pivotX - (x + 0.5)) < EPS);
      expect(shadows.some((q) => Math.abs(q.pivotY - (y + 0.5)) < EPS), `${kind}@${x},${y}`).toBe(true);
    }
    const otherStructures = tilesOf(map, (i) => {
      const s = map.structures.building[i];
      return s !== null && s !== undefined && (!hasKit(A, s) || isFort(s));
    });
    for (const { x, y } of otherStructures) {
      const fb = combat.sprites.filter(isFallback).filter((f) => f.draw.kind === 'structure' && f.x === x && f.y === y);
      expect(fb.length).toBe(1);
    }
  });

  it('bedrock / rock hills / steel veins are never sprites (the ground shader draws them); other objects fall back once per tile', () => {
    const objects = combat.sprites.filter(isFallback).filter((f) => f.draw.kind === 'object');
    for (const f of objects) {
      const draw = f.draw;
      if (draw.kind !== 'object') continue;
      expect(isShaderRock(draw.object)).toBe(false);
      expect(draw.object).not.toBe('orbitalBeamNode');
    }
    const expected = tilesOf(map, (i) => {
      const o = map.objects[i];
      return o !== null && o !== undefined && !isShaderRock(o) && o !== 'orbitalBeamNode';
    });
    expect(objects.length).toBe(expected.length);
    expect(combat.decals.filter(isFallback).some((f) => f.draw.kind === 'beamNode')).toBe(true);
  });

  it('tile sprites come out in depth order (row by row), fallback variants stay in [0, variants)', () => {
    const tileRows: number[] = [];
    for (const item of combat.sprites) {
      if (isFallback(item) && (item.draw.kind === 'object' || item.draw.kind === 'structure' || item.draw.kind === 'item')) {
        tileRows.push(item.y);
        expect(item.variant >= 0 && item.variant < G.fallback.variants).toBe(true);
      } else if (isAtlas(item) && !item.outline && A.sprites[idOf(item)]?.cat === 'kit') {
        tileRows.push(item.pivotY - 0.5);
      }
    }
    expect(tileRows.length).toBeGreaterThan(0);
    for (let k = 1; k < tileRows.length; k++) expect(tileRows[k] as number).toBeGreaterThanOrEqual(tileRows[k - 1] as number);
  });

  it('batteries come from the atlas at their charge variant with a running / idle emissive gain; other facilities fall back', () => {
    const buildings = Object.values(map.buildingsById);
    let fromAtlas = 0;
    for (const building of buildings) {
      const ax = building.anchorTile % map.width;
      const ay = Math.floor(building.anchorTile / map.width);
      const look = facilityLook(COMBAT, building, { power: POWER_CONFIG, build: BUILD_CONFIG });
      const id = buildingSpriteId(A, building.kind, building.rotation, look.fillRatio);
      if (id === null) {
        const fb = combat.sprites.filter(isFallback).filter((f) => f.draw.kind === 'facility' && f.x === ax && f.y === ay);
        expect(fb.length, building.kind).toBe(1);
        continue;
      }
      expect(building.kind).toBe('battery');
      fromAtlas += 1;
      const sprite = must(A.sprites[id]);
      const quad = combat.sprites.filter(isAtlas).find((q) => sameRect(q, 'color', sprite.c) && q.pivotX === ax + 0.5 && q.pivotY === ay + 0.5);
      expect(quad, id).toBeDefined();
      if (sprite.f !== undefined) {
        const state = facilityVisualState(look);
        const lit = state === 'running' || state === 'overdrive' ? 1 : 0.35;
        const glow = combat.glowQuads.find((q) => sameRect(q, 'fx', must(sprite.f)) && q.pivotX === ax + 0.5 && q.pivotY === ay + 0.5);
        expect(must(glow).gain).toBeCloseTo(A.fxGain * lit * combat.ambient.emissiveGain, 12);
      }
    }
    expect(fromAtlas).toBe(buildings.filter((b) => b.kind === 'battery').length);
    expect(fromAtlas).toBeGreaterThan(0);
  });

  it('a light glow per running lit facility (config radius / lift / tone), none for the others', () => {
    let lit = 0;
    for (const building of Object.values(map.buildingsById)) {
      const light = G.lights[building.kind];
      if (light === undefined) continue;
      const ax = building.anchorTile % map.width;
      const ay = Math.floor(building.anchorTile / map.width);
      const size = BUILD_CONFIG.buildings[building.kind].size;
      const odd = building.rotation % 2 === 1;
      const w = odd ? size.h : size.w;
      const h = odd ? size.w : size.h;
      const state = facilityVisualState(facilityLook(COMBAT, building, { power: POWER_CONFIG, build: BUILD_CONFIG }));
      const glows = combat.glowPrims.filter(
        (p) =>
          p.kind === 'blob' &&
          Math.abs(p.x - (ax + w / 2)) < EPS &&
          Math.abs(p.y - (ay + h / 2 - light.liftTiles)) < EPS &&
          p.rx === light.radiusTiles,
      );
      const running = state === 'running' || state === 'overdrive';
      expect(glows.length, `${building.kind} ${state}`).toBe(running ? 1 : 0);
      if (running) lit += 1;
    }
    expect(lit).toBeGreaterThan(0);
  });

  it('one outlined unit quad per colonist and raider; colonists by slot (casual mapping if any), raiders by roster', () => {
    const casualIds = new Set(Object.values(A.roster.casual));
    const individualOf = (q: AtlasQuad): string => must(A.sprites[idOf(q)]?.individual);

    const calm = unitQuads(warning).map(individualOf);
    expect(calm.length).toBe(WARNING.colonistIds.length);
    for (const look of colonistLooks(WARNING, null, cfg)) {
      expect(calm).toContain(must(colonistIndividual(A, look.index, false)));
    }
    // W2: no casual set -> the off-duty look is the colonist's own individual (path-B otter, unarmed off aim).
    expect(calm.every((ind) => A.roster.colonists.includes(ind))).toBe(true);

    const fight = unitQuads(combat).map(individualOf);
    expect(fight.length).toBe(COMBAT.colonistIds.length + COMBAT.combat.enemies.length);
    expect(fight.some((ind) => casualIds.has(ind))).toBe(false);
    for (const look of enemyLooks(COMBAT, cfg)) {
      expect(fight).toContain(must(enemyIndividual(A, look.kind, look.commander)));
    }
    expect(combat.shadowQuads.length).toBeGreaterThanOrEqual(fight.length);
  });

  it('raider HP bars: back + fill per raider (fill = width x hp ratio), a rim only around the commander', () => {
    const looks = enemyLooks(COMBAT, cfg);
    const u = G.units;
    const bars = combat.overPrims.filter((p): p is Extract<Prim, { kind: 'bar' }> => p.kind === 'bar');
    const backs = bars.filter((p) => rgbaEq(p, GL_PALETTE.hpBack, 0.85));
    const fills = bars.filter((p) => rgbaEq(p, GL_PALETTE.hpFill, 1));
    const rims = bars.filter((p) => rgbaEq(p, GL_PALETTE.hpRim, 1));
    expect(backs.length).toBe(looks.length);
    expect(fills.length).toBe(looks.length);
    expect(rims.length).toBe(looks.filter((l) => l.commander).length);
    for (const back of backs) expect(back.w).toBeCloseTo(u.hpBarWidthTiles, 12);
    const ratios = fills.map((f) => f.w / u.hpBarWidthTiles).sort();
    expect(ratios).toEqual(looks.map((l) => Math.min(Math.max(l.hpRatio, 0), 1)).sort());
    expect(draw(WARNING).overPrims).toEqual([]);
  });

  it('a shot: tracer core + glow beam while the tracer lives, muzzle glow while the flash lives, shooter recoil on aim1', () => {
    const t0 = 5000;
    const pos = interpolateColonistPositions(COMBAT, COMBAT, 1, VIEW_CONFIG.snapDistanceTiles);
    const enemyPos = interpolateEnemyPositions(COMBAT, COMBAT, 1, VIEW_CONFIG.snapDistanceTiles);
    const shooter = must(
      colonistLooks(COMBAT, null, cfg).find((l) => l.life === 'active' && l.activity !== 'moving' && l.activity !== 'hauling'),
    );
    const from: Vec2 = must(pos[shooter.id]);
    const to: Vec2 = must(enemyPos[must(COMBAT.combat.enemies[0]).id]);
    const shot: JuiceEffect = { kind: 'shot', startMs: t0, from, to, side: 'colonist', hit: true, seed: 1 };
    const beams = (list: WorldDrawList, layer: 'overPrims' | 'glowPrims'): Prim[] => list[layer].filter((p) => p.kind === 'beam');

    const live = draw(COMBAT, { timeMs: t0 + 1, juice: juiceOf(shot) });
    expect(beams(live, 'overPrims').map((p) => (p.kind === 'beam' ? p.width : 0))).toEqual([G.juice.tracerWidthTiles]);
    expect(beams(live, 'glowPrims').map((p) => (p.kind === 'beam' ? p.width : 0))).toEqual([G.juice.tracerGlowTiles]);
    expect(rgbaEq(must(beams(live, 'overPrims')[0]), GL_PALETTE.tracerColonist, must(beams(live, 'overPrims')[0]).rgba[3])).toBe(true);
    const muzzle = live.glowPrims.filter((p) => p.kind === 'blob' && p.x === from.x && p.y === from.y - G.units.muzzleLiftTiles);
    expect(muzzle.length).toBe(1);

    const aim1 = unitQuads(live).filter((q) => /\/aim1_[lr]$/.test(idOf(q)));
    expect(aim1.length).toBe(1);
    expect(Math.abs(must(aim1[0]).pivotX - from.x)).toBeCloseTo(G.units.recoilTiles * (1 - 1 / G.units.recoilMs), 9);

    const afterFlash = draw(COMBAT, { timeMs: t0 + J.durationsMs.muzzleFlash, juice: juiceOf(shot) });
    expect(afterFlash.glowPrims.filter((p) => p.kind === 'blob' && p.x === from.x && p.y === from.y - G.units.muzzleLiftTiles)).toEqual([]);
    const gone = draw(COMBAT, { timeMs: t0 + Math.max(J.durationsMs.tracer, J.durationsMs.muzzleFlash, G.units.recoilMs), juice: juiceOf(shot) });
    expect(beams(gone, 'overPrims')).toEqual([]);
    expect(beams(gone, 'glowPrims')).toEqual([]);
    expect(unitQuads(gone).filter((q) => /\/aim1_[lr]$/.test(idOf(q)))).toEqual([]);
    const early = draw(COMBAT, { timeMs: t0 - 1, juice: juiceOf(shot) });
    expect(beams(early, 'overPrims')).toEqual([]);
  });

  it('an EMP ring: core ring over the world, a wider glow ring + an early flash blob, gone after its duration', () => {
    const t0 = 5000;
    const center: Vec2 = { x: 40.5, y: 30.5 };
    const ring: JuiceEffect = { kind: 'empRing', startMs: t0, center, radius: 4, strong: true };
    const live = draw(COMBAT, { timeMs: t0 + 1, juice: juiceOf(ring) });
    const core = live.overPrims.filter((p) => p.kind === 'ring');
    const glow = live.glowPrims.filter((p) => p.kind === 'ring');
    expect(core.length).toBe(1);
    expect(glow.length).toBe(1);
    const c = must(core[0]);
    const g = must(glow[0]);
    if (c.kind !== 'ring' || g.kind !== 'ring') throw new Error('ring expected');
    expect(c.r).toBeGreaterThan(0);
    expect(c.r).toBeLessThan(ring.radius);
    expect(g.width).toBeCloseTo(c.width * 4, 12);
    expect(live.glowPrims.some((p) => p.kind === 'blob' && p.x === center.x && p.y === center.y)).toBe(true);
    const late = draw(COMBAT, { timeMs: t0 + J.durationsMs.empRing * 0.5, juice: juiceOf(ring) });
    expect(late.glowPrims.some((p) => p.kind === 'blob' && p.x === center.x && p.y === center.y)).toBe(false);
    const gone = draw(COMBAT, { timeMs: t0 + J.durationsMs.empRing, juice: juiceOf(ring) });
    expect(gone.overPrims.filter((p) => p.kind === 'ring')).toEqual([]);
    expect(gone.glowPrims.filter((p) => p.kind === 'ring')).toEqual([]);
  });

  it('a hit flash whitens only the hit unit, only while it lasts', () => {
    const t0 = 5000;
    const target = must(COMBAT.combat.enemies[0]).id;
    const flash: JuiceEffect = { kind: 'hitFlash', startMs: t0, targetId: target };
    const live = unitQuads(draw(COMBAT, { timeMs: t0, juice: juiceOf(flash) }));
    expect(live.filter((q) => q.flash > 0).length).toBe(1);
    expect(must(live.find((q) => q.flash > 0)).flash).toBeCloseTo(1, 12);
    const gone = unitQuads(draw(COMBAT, { timeMs: t0 + J.durationsMs.hitFlash, juice: juiceOf(flash) }));
    expect(gone.filter((q) => q.flash > 0)).toEqual([]);
  });

  it('a partial view only emits tile sprites / units inside the grown bounds; an off-map view emits nothing', () => {
    const viewport: Viewport = { width: 20 * PX, height: 12 * PX };
    const projection = projectionAt(PX, -30 * PX, -40 * PX);
    const list = draw(COMBAT, { projection, viewport });
    const v = must(visibleTileBounds(projection, viewport, map));
    const b: TileBounds = { minX: v.minX - 1, minY: v.minY - 1, maxX: v.maxX + 1, maxY: v.maxY + 2 };
    const inside = (x: number, y: number): boolean => x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY;
    expect(list.sprites.length).toBeGreaterThan(0);
    expect(list.sprites.length).toBeLessThan(combat.sprites.length);
    for (const item of [...list.sprites, ...list.decals]) {
      if (isFallback(item)) {
        if (item.draw.kind === 'facility' || item.draw.kind === 'beamNode') {
          expect(item.x + item.w - 1 >= b.minX && item.x <= b.maxX && item.y + item.h - 1 >= b.minY && item.y <= b.maxY).toBe(true);
        } else {
          expect(inside(item.x, item.y), item.key).toBe(true);
        }
      }
    }
    const units = [
      ...Object.values(interpolateColonistPositions(COMBAT, COMBAT, 1, VIEW_CONFIG.snapDistanceTiles)),
      ...Object.values(interpolateEnemyPositions(COMBAT, COMBAT, 1, VIEW_CONFIG.snapDistanceTiles)),
    ].filter((p) => inside(Math.floor(p.x), Math.floor(p.y)));
    expect(unitQuads(list).length).toBe(units.length);
    const away = draw(COMBAT, { projection: projectionAt(PX, 10 * map.width * PX, 0) });
    expect(away.sprites).toEqual([]);
    expect(away.decals).toEqual([]);
    expect(away.animating).toBe(true);
  });

  it('is deterministic and leaves its inputs untouched', () => {
    const before = JSON.stringify(COMBAT);
    const juice = juiceOf({ kind: 'empRing', startMs: 5000, center: { x: 10, y: 10 }, radius: 3, strong: false });
    const a = draw(COMBAT, { juice, timeMs: 5050 });
    const b = draw(COMBAT, { juice, timeMs: 5050 });
    expect(a).toEqual(b);
    expect(JSON.stringify(COMBAT)).toBe(before);
    expect(juice.effects.length).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// W2 (가속 W2 시험): run / walk pictures by the WLD-142 gait, plan A pacing on the game clock
// ---------------------------------------------------------------------------------------------------------------------

describe('GL draw list: gait pictures (W2)', () => {
  const tps = cfg.world.ticksPerRealSecond1x;
  const T = WARNING.map.width * 3 + 3;
  const harvestTravel: Job = { kind: 'harvest', reservedKey: `harvest:${T}`, target: T, stage: 'travel' };
  const moveJob: Job = { kind: 'move', reservedKey: null, goal: T };
  const withJob = (world: WorldState, id: string, job: Job): WorldState => ({ ...world, jobById: { ...world.jobById, [id]: job } });
  const unitRe = /^unit\/([^/]+)\/(idle|walk|run|aim)(\d+)_[lr]$/;

  /** The picture the colonist's quad shows (matched by the colonist's slot individual and its position). */
  function colonistPicture(list: WorldDrawList, world: WorldState, id: string): { action: string; frame: number } {
    const look = must(colonistLooks(world, null, cfg).find((l) => l.id === id));
    const ind = must(colonistIndividual(A, look.index, world.combat.raid !== null));
    const pos = must(interpolateColonistPositions(world, world, 1, VIEW_CONFIG.snapDistanceTiles)[id]);
    const quad = must(
      unitQuads(list).find((q) => {
        const m = unitRe.exec(idOf(q));
        return m !== null && m[1] === ind && Math.abs(q.pivotX - pos.x) < 0.2 && Math.abs(q.pivotY - pos.y) < 0.2;
      }),
    );
    const m = must(unitRe.exec(idOf(quad)));
    return { action: must(m[2]), frame: Number(m[3]) };
  }
  const expectedFrame = (world: WorldState, id: string, pictures: 'walk' | 'run', alpha = 1): number => {
    const look = must(colonistLooks(world, null, cfg).find((l) => l.id === id));
    const ind = must(colonistIndividual(A, look.index, world.combat.raid !== null));
    const count = unitFrameCount(A, ind, pictures);
    const speed = getGaitTilesPerTick(getGaitMode(world, id, cfg), cfg.movement) * tps;
    const ms = gaitPictureMs(pictures, count, speed, G.units.gaitPacing);
    return Math.floor((frameGameMs(world.tick, world.tick, alpha, tps) + look.index * 37) / ms) % count;
  };

  it('peace + a work trip (gait walk): walk pictures at the plan A frame of the game clock', () => {
    const id = must(WARNING.colonistIds[0]);
    const world = withJob(WARNING, id, harvestTravel);
    expect(getGaitMode(world, id, cfg)).toBe('walk');
    const pic = colonistPicture(draw(world), world, id);
    expect(pic).toEqual({ action: 'walk', frame: expectedFrame(world, id, 'walk') });
  });

  it('peace + an urgent move (gait run) and every moving colonist in a raid: run pictures', () => {
    const id = must(WARNING.colonistIds[1]);
    const urgent = withJob(WARNING, id, moveJob);
    expect(getGaitMode(urgent, id, cfg)).toBe('run');
    expect(colonistPicture(draw(urgent), urgent, id)).toEqual({ action: 'run', frame: expectedFrame(urgent, id, 'run') });
    const raidId = must(COMBAT.colonistIds[2]);
    const raid = withJob(COMBAT, raidId, harvestTravel);
    expect(getGaitMode(raid, raidId, cfg)).toBe('run');
    expect(colonistPicture(draw(raid), raid, raidId)).toEqual({ action: 'run', frame: expectedFrame(raid, raidId, 'run') });
  });

  it('the legs follow the game clock: a paused game (same tick, later wall clock) holds the picture; ticks advance it', () => {
    const id = must(WARNING.colonistIds[0]);
    const world = withJob(WARNING, id, harvestTravel);
    const a = colonistPicture(draw(world, { timeMs: 5000 }), world, id);
    for (const t of [5017, 5333, 9999]) expect(colonistPicture(draw(world, { timeMs: t }), world, id)).toEqual(a);
    const frames = new Set<number>();
    for (let k = 0; k < 8; k++) {
      const later = { ...world, tick: world.tick + k };
      frames.add(colonistPicture(draw(later), later, id).frame);
    }
    expect(frames.size).toBeGreaterThan(1);
  });

  it('raiders keep the walk pictures at the fixed walkFrameMs on the game clock (no gait pacing for the old art)', () => {
    let world = COMBAT;
    for (let i = 0; i < 400 && !enemyLooks(world, cfg).some((l) => l.moving); i++) world = stepWorld(world, [], cfg).world;
    const list = draw(world);
    const positions = interpolateEnemyPositions(world, world, 1, VIEW_CONFIG.snapDistanceTiles);
    const gameMs = frameGameMs(world.tick, world.tick, 1, tps);
    const looks = enemyLooks(world, cfg);
    let moving = 0;
    looks.forEach((look, k) => {
      const ind = must(enemyIndividual(A, look.kind, look.commander));
      const pos = must(positions[look.id]);
      const quad = must(
        unitQuads(list).find((q) => {
          const m = unitRe.exec(idOf(q));
          return m !== null && m[1] === ind && Math.abs(q.pivotX - pos.x) < 0.2 && Math.abs(q.pivotY - pos.y) < 0.2;
        }),
      );
      const m = must(unitRe.exec(idOf(quad)));
      expect(m[2], look.id).not.toBe('run');
      if (!look.moving) return;
      moving += 1;
      const count = unitFrameCount(A, ind, 'walk');
      expect([m[2], Number(m[3])], look.id).toEqual(['walk', Math.floor((gameMs + k * 53) / G.units.walkFrameMs) % count]);
    });
    expect(moving).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// W0 (graphics track): time-of-day light on the draw list
// ---------------------------------------------------------------------------------------------------------------------

describe('GL draw list: time of day (W0)', () => {
  const cal = cfg.world;
  const dayTicks = cal.hoursPerGameDay * cal.ticksPerGameHour;
  /** The first tick at or after `world.tick` whose clock reads `hour` (only the clock changes). */
  const atHour = (world: WorldState, hour: number): WorldState => {
    const want = ((((hour - cal.startHour) * cal.ticksPerGameHour) % dayTicks) + dayTicks) % dayTicks;
    const base = world.tick - (world.tick % dayTicks);
    return { ...world, tick: base + want >= world.tick ? base + want : base + want + dayTicks };
  };
  interface BuildingLight {
    readonly x: number;
    readonly y: number;
    readonly intensity: number;
    readonly radius: number;
  }
  /** The light glow every running lit facility of `world` must emit. */
  const buildingLights = (world: WorldState): BuildingLight[] => {
    const out: BuildingLight[] = [];
    for (const building of Object.values(world.map.buildingsById)) {
      const light = G.lights[building.kind];
      if (light === undefined) continue;
      const state = facilityVisualState(facilityLook(world, building, { power: POWER_CONFIG, build: BUILD_CONFIG }));
      if (state !== 'running' && state !== 'overdrive') continue;
      const ax = building.anchorTile % world.map.width;
      const ay = Math.floor(building.anchorTile / world.map.width);
      const size = BUILD_CONFIG.buildings[building.kind].size;
      const odd = building.rotation % 2 === 1;
      const w = odd ? size.h : size.w;
      const h = odd ? size.w : size.h;
      out.push({ x: ax + w / 2, y: ay + h / 2 - light.liftTiles, intensity: light.intensity, radius: light.radiusTiles });
    }
    return out;
  };
  const isLight = (p: Prim, l: BuildingLight): boolean =>
    p.kind === 'blob' && Math.abs(p.x - l.x) < EPS && Math.abs(p.y - l.y) < EPS && p.rx === l.radius;

  const NOON = atHour(COMBAT, 12);
  const MIDNIGHT = atHour(COMBAT, 0);
  const t0 = 5000;
  const juice = juiceOf(
    { kind: 'shot', startMs: t0, from: { x: 10.5, y: 10.5 }, to: { x: 14.5, y: 12.5 }, side: 'enemy', hit: false, seed: 3 },
    { kind: 'empRing', startMs: t0, center: { x: 12, y: 12 }, radius: 3, strong: true },
  );
  const noon = draw(NOON, { timeMs: t0 + 1, juice });
  const midnight = draw(MIDNIGHT, { timeMs: t0 + 1, juice });

  it('carries ambientAt(frameHour(prev, curr, alpha)) of the frame clock, interpolated between the two worlds', () => {
    expect(noon.ambient).toEqual(ambientAt(frameHour(NOON.tick, NOON.tick, 1, cal), G.ambient));
    expect(noon.ambient.hour).toBeCloseTo(12, 9);
    expect(midnight.ambient.hour).toBeCloseTo(0, 9);
    const before = atHour(COMBAT, 17);
    const after: WorldState = { ...before, tick: before.tick + 2 * cal.ticksPerGameHour };
    const mid = buildWorldDrawList(frameOf(after, { prevWorld: before, alpha: 0.5 }), A, CONFIGS);
    expect(mid.ambient.hour).toBeCloseTo(18, 9);
    expect(mid.ambient).toEqual(ambientAt(frameHour(before.tick, after.tick, 0.5, cal), G.ambient));
    const away = draw(NOON, { projection: projectionAt(PX, 10 * NOON.map.width * PX, 0) });
    expect(away.ambient).toEqual(noon.ambient);
  });

  it('building lights glow at intensity x ambient.lightGain: dim by day, full at night', () => {
    const lights = buildingLights(COMBAT);
    expect(lights.length).toBeGreaterThan(0);
    for (const list of [noon, midnight]) {
      for (const l of lights) {
        const glow = list.glowPrims.filter((p) => isLight(p, l));
        expect(glow.length).toBe(1);
        expect(must(glow[0]).rgba[3]).toBeCloseTo(l.intensity * list.ambient.lightGain, 12);
      }
    }
    expect(noon.ambient.lightGain).toBeLessThan(midnight.ambient.lightGain);
  });

  it('every baked emissive fx quad carries its gain x ambient.emissiveGain (battery / unit glow dimmer by day)', () => {
    expect(noon.glowQuads.length).toBeGreaterThan(0);
    expect(midnight.glowQuads.length).toBe(noon.glowQuads.length);
    noon.glowQuads.forEach((q, k) => {
      const m = must(midnight.glowQuads[k]);
      expect(quadKey(q)).toBe(quadKey(m));
      expect(q.gain / noon.ambient.emissiveGain).toBeCloseTo(m.gain / midnight.ambient.emissiveGain, 12);
    });
    expect(noon.ambient.emissiveGain).toBeLessThan(midnight.ambient.emissiveGain);
  });

  it('combat effects, blood and HP bars keep their strength day and night (the ambient never touches them)', () => {
    const lights = buildingLights(COMBAT);
    const combatGlow = (list: WorldDrawList): Prim[] => list.glowPrims.filter((p) => !lights.some((l) => isLight(p, l)));
    expect(combatGlow(noon).length).toBeGreaterThan(0);
    expect(combatGlow(noon)).toEqual(combatGlow(midnight));
    expect(noon.overPrims.length).toBeGreaterThan(0);
    expect(noon.overPrims).toEqual(midnight.overPrims);
    expect(noon.decalPrims).toEqual(midnight.decalPrims);
  });

  it('the glint clock is glintPhase(frame.timeMs, vein.glintPeriodMs): it moves with the frame time and repeats', () => {
    const P = G.vein.glintPeriodMs;
    const at = (timeMs: number): number => draw(NOON, { timeMs }).glintPhase;
    expect(at(t0)).toBe(glintPhase(t0, P));
    expect(Math.abs(at(t0 + P / 2) - at(t0))).toBeCloseTo(0.5, 9);
    expect(at(t0 + P)).toBeCloseTo(at(t0), 9);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// W0 ground palette — director's PR #44 review (2026-12-12) changed the stage-1 "rockFloor unified with the 2D grey
// floor" tests: rockFloor = the PR #41 barren red-brown dirt, grey only as rock dust next to rock, PR #41 vein blotches.
// ---------------------------------------------------------------------------------------------------------------------

describe('GL ground palette (W0, director review: PR #41 dirt floor + grey rock dust, vein blotches + iron streaks)', () => {
  /** '#RRGGBB' / 'rgba(r,g,b,a)' -> [r, g, b, a] (0..255, alpha 0..1). */
  const parse = (token: string): number[] => {
    const hex = /^#([0-9a-fA-F]{6})$/.exec(token);
    if (hex !== null) {
      const v = parseInt(must(hex[1]), 16);
      return [(v >> 16) & 255, (v >> 8) & 255, v & 255, 1];
    }
    const m = must(/^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(token.replace(/\s+/g, '')));
    return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  };
  /** 0..255 channels of `top` painted over the opaque `base` (canvas source-over). */
  const over = (top: string, base: string): number[] => {
    const t = parse(top);
    const b = parse(base);
    const a = must(t[3]);
    return [0, 1, 2].map((k) => must(t[k]) * a + must(b[k]) * (1 - a));
  };
  const expectHex = (hex: string, want: readonly number[]): void => {
    expect(hex).toMatch(/^#[0-9A-Fa-f]{6}$/);
    const got = parse(hex);
    want.forEach((v, k) => expect(Math.abs(must(got[k]) - v), `${hex} channel ${k}`).toBeLessThanOrEqual(0.5 + 1e-9));
  };
  const uniforms = new Map(GROUND_COLOURS);

  it('the bare rock floor is the PR #41 bake dirt set, mapped as PR #41 mapped it (director: barren, unfarmable land)', () => {
    expect([GL_PALETTE.dirt, GL_PALETTE.dirtDark, GL_PALETTE.dirtLight]).toEqual(['#A8694B', '#8E553F', '#BD7C59']);
    expect([GL_PALETTE.dirtPebble, GL_PALETTE.dirtGrass]).toEqual(['#6F4A3A', '#8F7F4E']);
    expect(uniforms.get('cDirt')).toBe('dirt');
    expect(uniforms.get('cDirtDark')).toBe('dirtDark');
    expect(uniforms.get('cDirtLight')).toBe('dirtLight');
    expect(uniforms.get('cPebble')).toBe('dirtPebble');
    expect(uniforms.get('cDirtGrass')).toBe('dirtGrass');
  });

  it('the grey rock dust seasoning is the frozen 2D rockFloor family as the 2D renderer paints it (no crack token)', () => {
    expect(GL_PALETTE.rockFloor).toBe(PALETTE.rockFloor);
    expectHex(GL_PALETTE.rockFloorDark, over(PALETTE.rockStrataDark, PALETTE.rockFloor));
    expectHex(GL_PALETTE.rockFloorLight, over(PALETTE.rockStrataLight, PALETTE.rockFloor));
    expectHex(GL_PALETTE.rockFloorPebble, over(PALETTE.rockScree, PALETTE.rockFloor));
    expect(uniforms.get('cDust')).toBe('rockFloor');
    expect(uniforms.get('cDustDark')).toBe('rockFloorDark');
    expect(uniforms.get('cDustLight')).toBe('rockFloorLight');
    expect(uniforms.get('cDustPebble')).toBe('rockFloorPebble');
    expect(Object.keys(GL_PALETTE)).not.toContain('rockFloorCrack');
  });

  it('regression (director review): no basalt columns, no floor cracks; the grey dust and the streaks have uniforms', () => {
    expect(GROUND_FS).not.toMatch(/basalt|uCliff|crack/i);
    expect(GROUND_FS).toMatch(/uniform float uGreyMix;/);
    expect(GROUND_FS).toMatch(/uniform float uStreak;/);
  });

  it('steel veins keep the PR #41 blotch colour and take the streak / glint / rust colours from the 2D vein', () => {
    expect(GL_PALETTE.steelVein).toBe('#7F8C96');
    expect(GL_PALETTE.veinDark).toBe(PALETTE.ironCrystal);
    expect(GL_PALETTE.veinHi).toBe(PALETTE.ironCrystalHi);
    expectHex(GL_PALETTE.veinOxide, parse(PALETTE.ironOxide).slice(0, 3));
    expect(uniforms.get('cVein')).toBe('steelVein');
    expect(uniforms.get('cVeinDark')).toBe('veinDark');
    expect(uniforms.get('cVeinHi')).toBe('veinHi');
    expect(uniforms.get('cVeinOxide')).toBe('veinOxide');
  });

  it('every ground colour uniform is unique, a GL palette token and declared exactly once by GROUND_FS', () => {
    const names = GROUND_COLOURS.map(([name]) => name);
    expect(new Set(names).size).toBe(names.length);
    for (const [name, token] of GROUND_COLOURS) {
      expect(GL_PALETTE[token], name).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(GROUND_FS.split(`uniform vec3 ${name};`).length - 1, name).toBe(1);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// 개편 R8 WRP-20 / 21 automatic room light glows and the combat-power blackout
// ---------------------------------------------------------------------------------------------------------------------

describe('개편 R8 WRP-20 room light glows', () => {
  const P = createRaidPresetWorld(SIM_CONFIG, RAID_PRESET_CONFIG);
  const room = Object.values(P.functionalRooms).find((r) => r.indoor && r.lampCount > 0);
  const lampBlob = (p: Prim): boolean =>
    p.kind === 'blob' && p.rx === GL_RENDERER_CONFIG.roomLight.radiusTiles && p.ry === GL_RENDERER_CONFIG.roomLight.radiusTiles;

  it('a lit indoor room adds lampCount glows; switched off (shed) it adds none', () => {
    expect(room).toBeDefined();
    if (room === undefined) return;
    const lit: WorldState = { ...P, roomLights: { ...P.roomLights, [room.roomId]: { powered: true, restartTick: 0 } } };
    const dark: WorldState = { ...P, roomLights: { ...P.roomLights, [room.roomId]: { powered: false, restartTick: 999_999 } } };
    const others = (w: WorldState): number =>
      Object.values(w.functionalRooms)
        .filter((r) => r.roomId !== room.roomId && r.indoor && w.roomLights[r.roomId]?.powered === true)
        .reduce((s, r) => s + r.lampCount, 0);
    expect(draw(lit).glowPrims.filter(lampBlob)).toHaveLength(room.lampCount + others(lit));
    expect(draw(dark).glowPrims.filter(lampBlob)).toHaveLength(others(dark));
  });
});

describe('개편 R8 WRP-21 combat power blackout juice', () => {
  it('the lever pulled on adds one blackout effect (lifetime = durationsMs.blackout); pulled off adds none', async () => {
    const { applyJuiceEvents, createJuiceState, effectLifetime } = await import('../juice');
    const W = createRaidPresetWorld(SIM_CONFIG, RAID_PRESET_CONFIG);
    const ctx = { prev: W, curr: W, timeMs: 1000, combat: SIM_CONFIG.combat, config: JUICE_CONFIG };
    const on = applyJuiceEvents(createJuiceState(), [
      { id: 1, tick: 5, kind: 'combatPowerSwitched', causeKey: 'power', payload: { on: true, x: 1, y: 1 } },
    ] as never, ctx);
    const blackout = on.state.effects.filter((e) => e.kind === 'blackout');
    expect(blackout).toHaveLength(1);
    expect(effectLifetime(blackout[0]!, JUICE_CONFIG)).toBe(JUICE_CONFIG.durationsMs.blackout);
    const off = applyJuiceEvents(createJuiceState(), [
      { id: 2, tick: 6, kind: 'combatPowerSwitched', causeKey: 'power', payload: { on: false, x: 1, y: 1 } },
    ] as never, ctx);
    expect(off.state.effects.filter((e) => e.kind === 'blackout')).toHaveLength(0);
  });
});
