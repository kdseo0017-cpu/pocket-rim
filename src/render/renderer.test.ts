import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../data/worldConfig';
import { VIEW_CONFIG } from '../data/viewConfig';
import {
  blueprintKey,
  completeBlueprint,
  completeHarvest,
  designate,
  placeBlueprints,
  placeBuildingBlueprint,
  toIndex,
} from '../sim/map';
import type { BuildingInstance, BuildingKindId, MapState, TilePos } from '../sim/map/types';
import { createRaidPresetWorld, createWorld, stepWorld } from '../sim/world';
import type { Job, WorldState } from '../sim/world/types';
import { colonistActivity, colonistLooks, enemyLooks, facilityLook } from './look';
import { RAID_PRESET_CONFIG } from '../data/raidPresetConfig';
import { JUICE_CONFIG } from '../data/juiceConfig';
import { interpolateEnemyPositions } from './interpolate';
import { applyJuiceEvents, createJuiceState } from './juice';
import { createCacheProjection } from './projection';
import { fortRiseTiles } from './fortRender';
import { renderFrame } from './renderer';
import { createTerrainCache } from './terrainCache';
import type {
  CacheSurface,
  CacheSurfaceFactory,
  DrawEnv,
  Projection,
  RenderFrame,
  RenderLayer,
  Viewport,
  VisualRegistry,
  ZoneEdgeMask,
  ZoneLensMark,
} from './types';
import type { FacilityLook } from './types';

// ---------------------------------------------------------------------------
// Test doubles: a fixed 10 px-per-tile projection, a no-op canvas, a recording registry
// ---------------------------------------------------------------------------

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('unexpected empty value');
  return value;
}

const PX = 10;
const stubProjection = (offsetTiles = 0): Projection => ({
  tileToScreen: (x, y) => ({ sx: (x - offsetTiles) * PX, sy: (y - offsetTiles) * PX }),
  screenToTile: (sx, sy) => ({ x: sx / PX + offsetTiles, y: sy / PX + offsetTiles }),
  lengthToScreen: (t) => t * PX,
});

const fakeCtx = new Proxy({} as Record<string, unknown>, {
  get: (_target, prop) => (prop === 'canvas' ? {} : () => undefined),
  set: () => true,
}) as unknown as CanvasRenderingContext2D;

interface Call {
  readonly layer: RenderLayer;
  readonly what: string;
  readonly x: number;
  readonly y: number;
  readonly extra?: unknown;
}

function recordingRegistry(calls: Call[]): VisualRegistry {
  const tile =
    (layer: RenderLayer, what: string) =>
    (_env: DrawEnv, x: number, y: number): void => {
      calls.push({ layer, what, x, y });
    };
  return {
    terrain: { soil: tile('ground', 'terrain'), rockFloor: tile('ground', 'terrain') },
    floor: tile('floor', 'floor'),
    wire: tile('floor', 'wire'),
    indoorRoom: tile('floor', 'indoorRoom'),
    crop: (_e, x, y, crop, growth, frost) => calls.push({ layer: 'floor', what: 'crop', x, y, extra: { crop, growth, frost } }),
    orbitalBeamNode: (_e, x, y, w, h) => calls.push({ layer: 'floor', what: 'orbitalBeamNode', x, y, extra: { w, h } }),
    shadow: {
      object: tile('shadow', 'shadowObject'),
      building: tile('shadow', 'shadowBuilding'),
      colonist: (_e, p, look) => calls.push({ layer: 'shadow', what: 'shadowColonist', x: p.x, y: p.y, extra: look }),
      enemy: (_e, p, look) => calls.push({ layer: 'shadow', what: 'shadowEnemy', x: p.x, y: p.y, extra: look }),
    },
    bleed: (_e, p, intensity) => calls.push({ layer: 'shadow', what: 'bleed', x: p.x, y: p.y, extra: intensity }),
    objects: {
      rockHill: tile('depth', 'object'),
      steelVein: tile('depth', 'object'),
      ruin: tile('depth', 'object'),
      tree: tile('depth', 'object'),
      berryBush: tile('depth', 'object'),
      shelterHatch: tile('depth', 'object'),
      bedrock: tile('depth', 'object'),
      debris: tile('depth', 'object'),
    },
    berryBushRegrowing: tile('depth', 'berryBushRegrowing'),
    buildings: { wall: tile('depth', 'building'), door: tile('depth', 'building') },
    facility: (_e, x, y, w, h, kind) => calls.push({ layer: 'depth', what: 'facility', x, y, extra: { w, h, kind } }),
    groundItem: (_e, x, y, itemKind, amount) =>
      calls.push({ layer: 'depth', what: 'item', x, y, extra: { itemKind, amount } }),
    colonist: (_e, p, look) => calls.push({ layer: 'depth', what: 'colonist', x: p.x, y: p.y, extra: look }),
    enemy: (_e, p, look) => calls.push({ layer: 'depth', what: 'enemy', x: p.x, y: p.y, extra: look }),
    roof: tile('overlay', 'roof'),
    blueprint: (_e, x, y, kind, progress) =>
      calls.push({ layer: 'overlay', what: 'blueprint', x, y, extra: { kind, progress } }),
    designation: {
      mine: tile('overlay', 'designation'),
      chop: tile('overlay', 'designation'),
      deconstruct: tile('overlay', 'designation'),
      demolish: tile('overlay', 'designation'),
      forage: tile('overlay', 'designation'),
    },
    preview: (_e, x, y, valid) => calls.push({ layer: 'overlay', what: 'preview', x, y, extra: valid }),
    rangeCircle: (_e, c, radius) => calls.push({ layer: 'overlay', what: 'rangeCircle', x: c.x, y: c.y, extra: radius }),
    placementTile: (_e, x, y, valid, edges) => calls.push({ layer: 'overlay', what: 'placementTile', x, y, extra: { valid, edges } }),
    placementGhost: (_e, x, y, w, h, kind, rotation) =>
      calls.push({ layer: 'overlay', what: 'placementGhost', x, y, extra: { w, h, kind, rotation } }),
    handleArrow: (_e, sx, sy, dir, sizePx, tone) =>
      calls.push({ layer: 'overlay', what: 'handleArrow', x: sx, y: sy, extra: { dir, sizePx, tone } }),
    lineHighlight: (_e, x, y) => calls.push({ layer: 'overlay', what: 'lineHighlight', x, y }),
    selection: (_e, p) => calls.push({ layer: 'overlay', what: 'selection', x: p.x, y: p.y }),
    path: (_e, points) => calls.push({ layer: 'overlay', what: 'path', x: 0, y: 0, extra: points }),
    smoke: (_e, c, radius, fade) => calls.push({ layer: 'overlay', what: 'smoke', x: c.x, y: c.y, extra: { radius, fade } }),
    formationSlot: (_e, x, y, occupied) => calls.push({ layer: 'overlay', what: 'formationSlot', x, y, extra: occupied }),
    supportAim: (_e, c, radius, kind, valid) =>
      calls.push({ layer: 'overlay', what: 'supportAim', x: c.x, y: c.y, extra: { radius, kind, valid } }),
    juice: {
      tracer: (_e, from, to, side) => calls.push({ layer: 'overlay', what: 'tracer', x: from.x, y: from.y, extra: { to, side } }),
      muzzleFlash: (_e, at) => calls.push({ layer: 'overlay', what: 'muzzleFlash', x: at.x, y: at.y }),
      impact: (_e, at, hit) => calls.push({ layer: 'overlay', what: 'impact', x: at.x, y: at.y, extra: hit }),
      hitFlash: (_e, at) => calls.push({ layer: 'overlay', what: 'hitFlash', x: at.x, y: at.y }),
      empRing: (_e, c, radius, strong) => calls.push({ layer: 'overlay', what: 'empRing', x: c.x, y: c.y, extra: { radius, strong } }),
      burst: (_e, at, kind) => calls.push({ layer: 'overlay', what: 'burst', x: at.x, y: at.y, extra: kind }),
    },
    lens: {
      netTile: (_e, x, y, status) => calls.push({ layer: 'overlay', what: 'netTile', x, y, extra: status }),
      building: (_e, x, y, w, h, state) => calls.push({ layer: 'overlay', what: 'lensBuilding', x, y, extra: { w, h, state } }),
      roomTile: (_e, x, y, band) => calls.push({ layer: 'overlay', what: 'roomTile', x, y, extra: band }),
      roomLabel: (_e, x, y, tempC, band) => calls.push({ layer: 'overlay', what: 'roomLabel', x, y, extra: { tempC, band } }),
      zoneTile: (_e, x, y, zone, priority, crop) => calls.push({ layer: 'overlay', what: 'zoneTile', x, y, extra: { zone, priority, crop } }),
    },
  };
}

// ---------------------------------------------------------------------------
// Fixture world: a floor, a wall, a roof, a blueprint, a designation, an item and an indoor room
// ---------------------------------------------------------------------------

const cfg = SIM_CONFIG;
const W0 = createWorld(20261201, cfg);
const WIDTH = W0.map.width;
const hatch = { x: W0.map.hatchIndex % WIDTH, y: Math.floor(W0.map.hatchIndex / WIDTH) };
const at = (dx: number, dy: number): TilePos => ({ x: hatch.x + dx, y: hatch.y + dy });

function build(map: MapState, kind: 'wall' | 'floor' | 'roof', p: TilePos): MapState {
  const placed = placeBlueprints(map, kind, [p], cfg.map, cfg.build).map;
  const layer = cfg.build.structures[kind].layer;
  return completeBlueprint(placed, blueprintKey(layer, toIndex(WIDTH, p.x, p.y)), cfg.build);
}

function fixture(): WorldState {
  let map = W0.map;
  map = build(map, 'floor', at(2, 2));
  map = build(map, 'wall', at(3, 2));
  map = build(map, 'roof', at(2, 2));
  map = placeBlueprints(map, 'wall', [at(4, 4)], cfg.map, cfg.build).map;
  const bpKey = blueprintKey('building', toIndex(WIDTH, at(4, 4).x, at(4, 4).y));
  const bp = map.blueprints[bpKey];
  if (bp === undefined) throw new Error('blueprint not placed');
  map = { ...map, blueprints: { ...map.blueprints, [bpKey]: { ...bp, workDone: cfg.build.structures.wall.workTicks / 4 } } };
  // Any mineable object for a designation.
  const objectTile = map.objects.findIndex((o) => o === 'rockHill');
  map = designate(map, 'mine', [{ x: objectTile % WIDTH, y: Math.floor(objectTile / WIDTH) }], cfg.map).map;
  // Fake an indoor room on one tile (room cache is plain data).
  const roomTile = toIndex(WIDTH, at(-2, -2).x, at(-2, -2).y);
  const roomIdByTile = map.roomIdByTile.map((id, i) => (i === roomTile ? map.rooms.length : id));
  map = {
    ...map,
    roomIdByTile,
    rooms: [...map.rooms, { id: map.rooms.length, tileCount: 1, roofedCount: 1, indoor: true }],
  };
  const itemTile = toIndex(WIDTH, at(-3, 1).x, at(-3, 1).y);
  return {
    ...W0,
    map,
    items: { i1: { id: 'i1', seq: 1, itemKind: 'wood', amount: 7, tile: itemTile, freshness: null } },
    nextItemSeq: 2,
  };
}

const WORLD = fixture();
const [C1, C2] = WORLD.colonistIds;
if (C1 === undefined || C2 === undefined) throw new Error('need colonists');
const P1 = WORLD.positionById[C1];
if (P1 === undefined) throw new Error('missing position');
const CURR: WorldState = {
  ...WORLD,
  positionById: { ...WORLD.positionById, [C1]: { x: P1.x + 0.25, y: P1.y } },
  movementById: { ...WORLD.movementById, [C1]: { path: [toIndex(WIDTH, at(1, 0).x, at(1, 0).y)] } },
};
const FULL: Viewport = { width: WIDTH * PX, height: W0.map.height * PX };

function frame(over: Partial<RenderFrame> = {}): RenderFrame {
  return {
    prevWorld: WORLD,
    currWorld: CURR,
    alpha: 0.5,
    projection: stubProjection(),
    viewport: FULL,
    dpr: 1,
    overlay: { preview: [], selectedColonistId: null, lens: null, placement: null, lineHandle: null, lineHighlight: [] },
    timeMs: 0,
    ...over,
  };
}

function draw(f: RenderFrame): Call[] {
  const calls: Call[] = [];
  renderFrame(fakeCtx, f, recordingRegistry(calls), VIEW_CONFIG);
  return calls;
}

describe('ARCH-16 renderer: fixed depth layers', () => {
  it('draws ground -> floor/room -> shadow -> depth -> overlay, never interleaved', () => {
    const calls = draw(
      frame({ overlay: { preview: [{ x: 1, y: 1, valid: true }], selectedColonistId: C1, lens: null, placement: null, lineHandle: null, lineHighlight: [] } }),
    );
    const order: readonly RenderLayer[] = ['ground', 'floor', 'shadow', 'depth', 'overlay'];
    const ranks = calls.map((c) => order.indexOf(c.layer));
    for (let i = 1; i < ranks.length; i++) expect(ranks[i]).toBeGreaterThanOrEqual(ranks[i - 1] as number);
    for (const layer of order) expect(calls.some((c) => c.layer === layer)).toBe(true);
  });

  it('draws the terrain of every visible tile exactly once', () => {
    const calls = draw(frame());
    const terrain = calls.filter((c) => c.what === 'terrain');
    expect(terrain).toHaveLength(WIDTH * W0.map.height);
    expect(new Set(terrain.map((c) => `${c.x},${c.y}`)).size).toBe(terrain.length);
  });

  it('culls tiles outside the viewport', () => {
    const vp: Viewport = { width: 10 * PX, height: 5 * PX };
    const calls = draw(frame({ viewport: vp, projection: stubProjection(20) }));
    const terrain = calls.filter((c) => c.what === 'terrain');
    expect(terrain).toHaveLength(10 * 5);
    for (const c of terrain) {
      expect(c.x).toBeGreaterThanOrEqual(20);
      expect(c.x).toBeLessThan(30);
      expect(c.y).toBeGreaterThanOrEqual(20);
      expect(c.y).toBeLessThan(25);
    }
  });

  it('floor layer: completed floors and indoor-room tiles', () => {
    const calls = draw(frame());
    expect(calls.filter((c) => c.what === 'floor').map((c) => [c.x, c.y])).toEqual([[at(2, 2).x, at(2, 2).y]]);
    expect(calls.filter((c) => c.what === 'indoorRoom').map((c) => [c.x, c.y])).toEqual([[at(-2, -2).x, at(-2, -2).y]]);
  });

  it('depth layer is sorted by depth (tile entities at y + 0.5, colonists at their y)', () => {
    const calls = draw(frame());
    const depth = calls.filter((c) => c.layer === 'depth');
    const key = (c: Call): number => (c.what === 'colonist' ? c.y : c.y + 0.5);
    for (let i = 1; i < depth.length; i++) {
      expect(key(depth[i] as Call)).toBeGreaterThanOrEqual(key(depth[i - 1] as Call));
    }
    expect(depth.filter((c) => c.what === 'building').map((c) => [c.x, c.y])).toEqual([[at(3, 2).x, at(3, 2).y]]);
    expect(depth.filter((c) => c.what === 'item')).toEqual([
      { layer: 'depth', what: 'item', x: at(-3, 1).x, y: at(-3, 1).y, extra: { itemKind: 'wood', amount: 7 } },
    ]);
    // Per-tile objects only: the 2x2 orbital beam nodes are drawn once per footprint in the floor layer (MAP-16).
    const objectCount = WORLD.map.objects.filter((o) => o !== null && o !== 'orbitalBeamNode').length;
    expect(depth.filter((c) => c.what === 'object')).toHaveLength(objectCount);
    expect(calls.filter((c) => c.what === 'shadowObject')).toHaveLength(objectCount);
    expect(calls.filter((c) => c.what === 'shadowBuilding')).toHaveLength(1);
  });

  it('ARCH-18 building-layer cells are drawn and shadowed through the registry entry of their kind (no id checks)', () => {
    // A door next to the wall: both building-layer kinds have registry entries.
    const doorTile = toIndex(WIDTH, at(3, 3).x, at(3, 3).y);
    const building = [...CURR.map.structures.building];
    building[doorTile] = 'door';
    const withDoor: WorldState = { ...CURR, map: { ...CURR.map, structures: { ...CURR.map.structures, building } } };
    const calls = draw(frame({ prevWorld: withDoor, currWorld: withDoor }));
    expect(calls.filter((c) => c.what === 'building').map((c) => [c.x, c.y])).toEqual([
      [at(3, 2).x, at(3, 2).y],
      [at(3, 3).x, at(3, 3).y],
    ]);
    expect(calls.filter((c) => c.what === 'shadowBuilding')).toHaveLength(2);

    // A registry without a door entry draws (and shadows) only the wall: the renderer follows the registry.
    const noDoor: Call[] = [];
    const registry = recordingRegistry(noDoor);
    renderFrame(fakeCtx, frame({ prevWorld: withDoor, currWorld: withDoor }), { ...registry, buildings: { wall: registry.buildings.wall } }, VIEW_CONFIG);
    expect(noDoor.filter((c) => c.what === 'building').map((c) => [c.x, c.y])).toEqual([[at(3, 2).x, at(3, 2).y]]);
    expect(noDoor.filter((c) => c.what === 'shadowBuilding')).toHaveLength(1);
  });

  it('colonists are drawn at lerp(prev, curr, alpha) with their look', () => {
    const calls = draw(frame({ alpha: 0.5 }));
    const colonists = calls.filter((c) => c.what === 'colonist');
    expect(colonists).toHaveLength(CURR.colonistIds.length);
    const c1 = colonists.find((c) => (c.extra as { id: string }).id === C1);
    expect(c1?.x).toBeCloseTo(P1.x + 0.125, 12);
    expect(c1?.y).toBeCloseTo(P1.y, 12);
    expect(calls.filter((c) => c.what === 'shadowColonist')).toHaveLength(CURR.colonistIds.length);
  });

  it('overlay: roofs, blueprints with progress, designations and previews', () => {
    const calls = draw(
      frame({
        overlay: {
          preview: [
            { x: 5, y: 6, valid: true },
            { x: 7, y: 8, valid: false },
          ],
          selectedColonistId: null,
          lens: null,
          placement: null,
          lineHandle: null,
          lineHighlight: [],
        },
      }),
    );
    expect(calls.filter((c) => c.what === 'roof').map((c) => [c.x, c.y])).toEqual([[at(2, 2).x, at(2, 2).y]]);
    const bp = calls.filter((c) => c.what === 'blueprint');
    expect(bp).toHaveLength(1);
    expect(bp[0]?.extra).toEqual({ kind: 'wall', progress: 0.25 });
    expect(calls.filter((c) => c.what === 'designation')).toHaveLength(1);
    expect(calls.filter((c) => c.what === 'preview').map((c) => [c.x, c.y, c.extra])).toEqual([
      [5, 6, true],
      [7, 8, false],
    ]);
    expect(calls.some((c) => c.what === 'selection' || c.what === 'path')).toBe(false);
  });

  it('selected colonist: selection ring + path from its interpolated position through waypoint centres', () => {
    const calls = draw(frame({ alpha: 0.5, overlay: { preview: [], selectedColonistId: C1, lens: null, placement: null, lineHandle: null, lineHighlight: [] } }));
    const ring = calls.filter((c) => c.what === 'selection');
    expect(ring).toHaveLength(1);
    expect(ring[0]?.x).toBeCloseTo(P1.x + 0.125, 12);
    const path = calls.find((c) => c.what === 'path');
    const points = path?.extra as ReadonlyArray<{ x: number; y: number }>;
    expect(points).toHaveLength(2);
    expect(points[0]?.x).toBeCloseTo(P1.x + 0.125, 12);
    expect(points[1]).toEqual({ x: at(1, 0).x + 0.5, y: at(1, 0).y + 0.5 });
    const look = calls.find((c) => c.what === 'colonist' && (c.extra as { id: string }).id === C1)?.extra as {
      selected: boolean;
    };
    expect(look.selected).toBe(true);
  });
});

describe('ARCH-16/18 W2-0 drawables: wires, buildings, building blueprints', () => {
  const ix = (p: TilePos): number => toIndex(WIDTH, p.x, p.y);

  it('wires are drawn in the floor layer on every completed wire tile', () => {
    const placed = placeBlueprints(CURR.map, 'wire', [at(5, 0), at(6, 0)], cfg.map, cfg.build).map;
    let map = completeBlueprint(placed, blueprintKey('wire', ix(at(5, 0))), cfg.build);
    map = completeBlueprint(map, blueprintKey('wire', ix(at(6, 0))), cfg.build);
    const world: WorldState = { ...CURR, map };
    const calls = draw(frame({ prevWorld: world, currWorld: world }));
    expect(calls.filter((c) => c.what === 'wire')).toEqual([
      { layer: 'floor', what: 'wire', x: at(5, 0).x, y: at(5, 0).y },
      { layer: 'floor', what: 'wire', x: at(6, 0).x, y: at(6, 0).y },
    ]);
  });

  it('a completed building is drawn once through the registry with its anchor and rotated size; its blueprint on every footprint tile', () => {
    const bed = placeBuildingBlueprint(CURR.map, 'bed', at(-5, -4), 1, cfg.map, cfg.build); // rotated: 2 wide, 1 tall
    const table = placeBuildingBlueprint(bed.map, 'table', at(5, -5), 0, cfg.map, cfg.build);
    if (bed.placed === null || table.placed === null) throw new Error('setup');
    const map = completeBlueprint(table.map, bed.placed, cfg.build);
    const world: WorldState = { ...CURR, map };
    const calls = draw(frame({ prevWorld: world, currWorld: world }));
    expect(calls.filter((c) => c.what === 'facility')).toEqual([
      { layer: 'depth', what: 'facility', x: at(-5, -4).x, y: at(-5, -4).y, extra: { w: 2, h: 1, kind: 'bed' } },
    ]);
    const tableTiles = calls.filter((c) => c.what === 'blueprint' && (c.extra as { kind: string }).kind === 'table');
    expect(tableTiles.map((c) => [c.x, c.y])).toEqual([
      [at(5, -5).x, at(5, -5).y],
      [at(6, -5).x, at(6, -5).y],
      [at(5, -4).x, at(5, -4).y],
      [at(6, -4).x, at(6, -4).y],
    ]);
    expect(tableTiles.every((c) => (c.extra as { progress: number }).progress === 0)).toBe(true);
  });
});

describe('ARCH-16 W2-0 static terrain cache (offscreen surface + drawImage)', () => {
  const PPT = VIEW_CONFIG.terrainCache.pxPerTile;

  interface CtxCall {
    readonly name: string;
    readonly args: readonly unknown[];
  }
  function recordingCtx(log: CtxCall[]): CanvasRenderingContext2D {
    return new Proxy({} as Record<string, unknown>, {
      get: (_t, prop) => (prop === 'canvas' ? {} : (...args: unknown[]) => log.push({ name: String(prop), args })),
      set: (_t, prop, value) => {
        log.push({ name: `set:${String(prop)}`, args: [value] });
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
  }
  function recordingFactory(made: Array<[number, number]>): CacheSurfaceFactory {
    return (widthPx, heightPx): CacheSurface => {
      made.push([widthPx, heightPx]);
      return { ctx: fakeCtx, image: { surface: made.length } as unknown as CanvasImageSource, widthPx, heightPx };
    };
  }
  function drawCached(f: RenderFrame, registry: VisualRegistry, cache: ReturnType<typeof createTerrainCache>): CtxCall[] {
    const log: CtxCall[] = [];
    renderFrame(recordingCtx(log), f, registry, VIEW_CONFIG, cfg.build, cache);
    return log;
  }

  it('createCacheProjection maps tile (x, y) to (x, y) x pxPerTile on the cache surface', () => {
    const p = createCacheProjection(PPT);
    expect(p.tileToScreen(3, 4)).toEqual({ sx: 3 * PPT, sy: 4 * PPT });
    expect(p.screenToTile(3 * PPT, 4 * PPT)).toEqual({ x: 3, y: 4 });
    expect(p.lengthToScreen(2)).toBe(2 * PPT);
  });

  it('the first frame draws terrain + floors of the whole map once onto a W x H x pxPerTile surface, then blits the visible part', () => {
    const made: Array<[number, number]> = [];
    const cache = createTerrainCache(recordingFactory(made), PPT);
    const calls: Call[] = [];
    const registry = recordingRegistry(calls);
    const log = drawCached(frame(), registry, cache);
    expect(made).toEqual([[WIDTH * PPT, W0.map.height * PPT]]);
    expect(cache.buildCount()).toBe(1);
    expect(calls.filter((c) => c.what === 'terrain')).toHaveLength(WIDTH * W0.map.height);
    expect(calls.filter((c) => c.what === 'floor').map((c) => [c.x, c.y])).toEqual([[at(2, 2).x, at(2, 2).y]]);
    const blits = log.filter((c) => c.name === 'drawImage');
    expect(blits).toEqual([
      { name: 'drawImage', args: [{ surface: 1 }, 0, 0, WIDTH * PPT, W0.map.height * PPT, 0, 0, WIDTH * PX, W0.map.height * PX] },
    ]);
    expect(log.some((c) => c.name === 'set:imageSmoothingEnabled' && c.args[0] === false)).toBe(true);
    // Indoor-room tints are still drawn per tile on top of the cached image.
    expect(calls.filter((c) => c.what === 'indoorRoom')).toHaveLength(1);
  });

  it('later frames reuse the surface (no terrain / floor drawer calls) and blit only the visible tiles', () => {
    const cache = createTerrainCache(recordingFactory([]), PPT);
    const calls: Call[] = [];
    const registry = recordingRegistry(calls);
    drawCached(frame(), registry, cache);
    calls.length = 0;
    const vp: Viewport = { width: 10 * PX, height: 5 * PX };
    const log = drawCached(frame({ viewport: vp, projection: stubProjection(20) }), registry, cache);
    expect(cache.buildCount()).toBe(1);
    expect(calls.some((c) => c.what === 'terrain' || c.what === 'floor')).toBe(false);
    expect(log.filter((c) => c.name === 'drawImage')).toEqual([
      { name: 'drawImage', args: [{ surface: 1 }, 20 * PPT, 20 * PPT, 10 * PPT, 5 * PPT, 0, 0, 10 * PX, 5 * PX] },
    ]);
  });

  it('the surface is redrawn only when terrain / floor references, the map size or the registry drawers change', () => {
    const made: Array<[number, number]> = [];
    const cache = createTerrainCache(recordingFactory(made), PPT);
    const registry = recordingRegistry([]);
    const show = (w: WorldState): void => {
      drawCached(frame({ prevWorld: w, currWorld: w }), registry, cache);
    };
    show(CURR);
    show({ ...CURR });
    expect(cache.buildCount()).toBe(1);
    // Objects / walls / roofs change: the cache stays (MAP-29 keeps terrain and floor references).
    const tree = CURR.map.objects.findIndex((o) => o === 'tree');
    const chopped = completeHarvest(designate(CURR.map, 'chop', [{ x: tree % WIDTH, y: Math.floor(tree / WIDTH) }], cfg.map).map, tree, cfg.map, cfg.build).map;
    show({ ...CURR, map: chopped });
    const walled = completeBlueprint(placeBlueprints(CURR.map, 'wall', [at(6, 6)], cfg.map, cfg.build).map, blueprintKey('building', toIndex(WIDTH, at(6, 6).x, at(6, 6).y)), cfg.build);
    show({ ...CURR, map: walled });
    expect(cache.buildCount()).toBe(1);
    // A new floor array: redrawn on the same surface.
    const floored = completeBlueprint(placeBlueprints(CURR.map, 'floor', [at(6, 6)], cfg.map, cfg.build).map, blueprintKey('floor', toIndex(WIDTH, at(6, 6).x, at(6, 6).y)), cfg.build);
    show({ ...CURR, map: floored });
    expect(cache.buildCount()).toBe(2);
    expect(made).toHaveLength(1);
    // A different registry (LOD switch): redrawn.
    drawCached(frame({ prevWorld: { ...CURR, map: floored }, currWorld: { ...CURR, map: floored } }), recordingRegistry([]), cache);
    expect(cache.buildCount()).toBe(3);
    // A different map size: a new surface.
    const small: MapState = { ...floored, width: 10, height: 10, terrain: floored.terrain.slice(0, 100), structures: { ...floored.structures, floor: floored.structures.floor.slice(0, 100) } };
    cache.surfaceFor(small, registry);
    expect(made).toEqual([
      [WIDTH * PPT, W0.map.height * PPT],
      [10 * PPT, 10 * PPT],
    ]);
  });

  it('without a cache the renderer draws terrain per visible tile (detailed LOD path, unchanged)', () => {
    const calls = draw(frame());
    expect(calls.filter((c) => c.what === 'terrain')).toHaveLength(WIDTH * W0.map.height);
  });
});

describe('colonist look (work / haul state display)', () => {
  const harvest = (stage: 'travel' | 'work'): Job => ({ kind: 'harvest', reservedKey: 'designation:1', target: 1, stage });
  const buildJob = (stage: 'travel' | 'work'): Job => ({
    kind: 'build',
    reservedKey: 'blueprint:building:1',
    blueprintKey: 'building:1',
    target: 1,
    stage,
  });

  it('W2-4 research job (WLD-114): travel moves, work works', () => {
    const research = (stage: 'travel' | 'work') =>
      colonistActivity({ kind: 'research', reservedKey: 'bench:1', benchId: 1, stage, sessionTicks: 0 });
    expect(research('travel')).toBe('moving');
    expect(research('work')).toBe('working');
  });

  it('W2-2 jobs: travel stages move; sow / harvestCrop / cook work; unload hauls; eat / sleep in place are idle', () => {
    expect(colonistActivity({ kind: 'unload', reservedKey: 'slot:1', itemKind: 'wood', amount: 5, tile: 1, stage: 'toStorage' })).toBe('hauling');
    const eat = (stage: 'travel' | 'toTable' | 'eat') =>
      colonistActivity({ kind: 'eat', reservedKey: null, source: { kind: 'storage' }, itemKind: 'preservedMeal', stage, progress: 0, unitsEaten: 0, resumeSleep: false, resumeSleepEmergency: false, table: null, plannedUnits: 1 });
    expect(eat('travel')).toBe('moving');
    expect(eat('eat')).toBe('idle');
    // W2-4 WLD-113: carrying the meal to the table is a travel stage.
    expect(eat('toTable')).toBe('moving');
    const sleep = (stage: 'travel' | 'sleep') => colonistActivity({ kind: 'sleep', reservedKey: null, bedId: null, target: 1, stage, emergency: false });
    expect(sleep('travel')).toBe('moving');
    expect(sleep('sleep')).toBe('idle');
    for (const kind of ['sow', 'harvestCrop'] as const) {
      const job = (stage: 'travel' | 'work') =>
        kind === 'sow'
          ? colonistActivity({ kind, reservedKey: 'crop:1', target: 1, crop: 'rice', stage, workDone: 0 })
          : colonistActivity({ kind, reservedKey: 'crop:1', target: 1, stage, workDone: 0 });
      expect(job('travel')).toBe('moving');
      expect(job('work')).toBe('working');
    }
    const cook = (stage: 'fetch' | 'toStove' | 'work') =>
      colonistActivity({ kind: 'cook', reservedKey: 'stove:1', buildingId: 1, billId: 1, recipe: 'simpleMeal', ingredients: [], fetched: 0, stage, workDone: 0 });
    expect(cook('fetch')).toBe('moving');
    expect(cook('toStove')).toBe('moving');
    expect(cook('work')).toBe('working');
  });

  it('maps the job FSM to idle / moving / working / hauling', () => {
    expect(colonistActivity(null)).toBe('idle');
    expect(colonistActivity({ kind: 'move', reservedKey: null, goal: 3 })).toBe('moving');
    expect(colonistActivity(harvest('travel'))).toBe('moving');
    expect(colonistActivity(harvest('work'))).toBe('working');
    expect(colonistActivity(buildJob('travel'))).toBe('moving');
    expect(colonistActivity(buildJob('work'))).toBe('working');
    expect(
      colonistActivity({
        kind: 'deliver',
        reservedKey: 'blueprint:building:1',
        blueprintKey: 'building:1',
        target: 1,
        resource: 'stone',
        amount: 5,
        source: { kind: 'storage' },
        stage: 'toSite',
      }),
    ).toBe('hauling');
    expect(
      colonistActivity({
        kind: 'haul',
        reservedKey: null,
        itemId: 'i1',
        destination: { kind: 'storage' },
        slotKey: null,
        stage: 'toStorage',
      }),
    ).toBe('hauling');
  });

  it('colonistLooks: one look per colonist in spawn order with carry, life and selection', () => {
    const world: WorldState = {
      ...WORLD,
      carryById: { ...WORLD.carryById, [C2]: { itemKind: 'steel', amount: 3, freshness: null } },
      lifeById: { ...WORLD.lifeById, [C2]: 'incapacitated' },
    };
    const looks = colonistLooks(world, C2, cfg);
    expect(looks.map((l) => l.id)).toEqual(world.colonistIds);
    expect(looks.map((l) => l.index)).toEqual(world.colonistIds.map((_, i) => i));
    const second = looks[1];
    // PR-2.5B-2 extended the look (appearance / facing / onSoil / thermal / moodEmote / tool); the week-1 fields stay.
    expect(second).toMatchObject({ id: C2, index: 1, activity: 'idle', carrying: 'steel', life: 'incapacitated', selected: true });
    expect(looks[0]?.selected).toBe(false);
  });
});

describe('W2-1 lens overlays (UX-04)', () => {
  const idx = (p: TilePos): number => toIndex(WIDTH, p.x, p.y);
  const lensFrame = (lens: RenderFrame['overlay']['lens']) =>
    frame({ overlay: { preview: [], selectedColonistId: null, lens, placement: null, lineHandle: null, lineHighlight: [] } });

  it('no lens => no lens drawer calls', () => {
    expect(draw(frame()).filter((c) => ['netTile', 'lensBuilding', 'roomTile', 'roomLabel'].includes(c.what))).toEqual([]);
  });

  it('power lens: every visible conducting tile with its net status, then one mark per building (bounding box)', () => {
    const netByTile = new Int32Array(WIDTH * W0.map.height).fill(-1);
    netByTile[idx(at(1, 1))] = 0;
    netByTile[idx(at(2, 1))] = 0;
    netByTile[idx(at(5, 5))] = 1;
    const calls = draw(
      lensFrame({
        kind: 'power',
        netByTile,
        netStatus: ['ok', 'deficit'],
        buildings: [{ id: 3, anchor: idx(at(5, 5)), tiles: [idx(at(5, 5)), idx(at(6, 5)), idx(at(5, 6)), idx(at(6, 6))], state: 'shed' }],
      }),
    );
    const tiles = calls.filter((c) => c.what === 'netTile');
    expect(tiles.map((c) => [c.x, c.y, c.extra])).toEqual([
      [at(1, 1).x, at(1, 1).y, 'ok'],
      [at(2, 1).x, at(2, 1).y, 'ok'],
      [at(5, 5).x, at(5, 5).y, 'deficit'],
    ]);
    expect(tiles.every((c) => c.layer === 'overlay')).toBe(true);
    const marks = calls.filter((c) => c.what === 'lensBuilding');
    expect(marks.map((c) => [c.x, c.y, c.extra])).toEqual([[at(5, 5).x, at(5, 5).y, { w: 2, h: 2, state: 'shed' }]]);
    const lastTile = calls.map((c) => c.what).lastIndexOf('netTile');
    expect(calls.findIndex((c) => c.what === 'lensBuilding')).toBeGreaterThan(lastTile);
    expect(calls.some((c) => c.what === 'roomTile' || c.what === 'roomLabel')).toBe(false);
  });

  it('power lens culls tiles outside the viewport', () => {
    const netByTile = new Int32Array(WIDTH * W0.map.height).fill(0);
    const calls = draw({ ...lensFrame({ kind: 'power', netByTile, netStatus: ['ok'], buildings: [] }), viewport: { width: 3 * PX, height: 2 * PX } });
    expect(calls.filter((c) => c.what === 'netTile')).toHaveLength(6);
  });

  it('temperature lens: every visible tile of each listed room, then one label per room', () => {
    const roomTile = idx(at(-2, -2));
    const roomId = must(WORLD.map.roomIdByTile[roomTile]);
    const calls = draw(lensFrame({ kind: 'temp', rooms: [{ roomId, labelTile: roomTile, tempC: 7.6, band: 'cold', status: 'danger' }] }));
    expect(calls.filter((c) => c.what === 'roomTile').map((c) => [c.x, c.y, c.extra])).toEqual([[at(-2, -2).x, at(-2, -2).y, 'cold']]);
    expect(calls.filter((c) => c.what === 'roomLabel').map((c) => [c.x, c.y, c.extra])).toEqual([
      [at(-2, -2).x, at(-2, -2).y, { tempC: 7.6, band: 'cold' }],
    ]);
    expect(calls.some((c) => c.what === 'netTile')).toBe(false);
    // Rooms that are not listed are not tinted.
    expect(draw(lensFrame({ kind: 'temp', rooms: [] })).filter((c) => c.what === 'roomTile' || c.what === 'roomLabel')).toEqual([]);
  });

  it('W2-2 zone lens: one zoneTile per listed tile with kind / priority / crop; other lenses draw no zone tiles', () => {
    const t1 = at(3, 3);
    const t2 = at(4, 3);
    const calls = draw(
      lensFrame({
        kind: 'zone',
        tiles: [
          { tile: idx(t1), zoneId: 1, kind: 'stockpile', priority: 'high', crop: null },
          { tile: idx(t2), zoneId: 2, kind: 'growing', priority: null, crop: 'sweetPotato' },
        ],
      }),
    );
    expect(calls.filter((c) => c.what === 'zoneTile').map((c) => [c.layer, c.x, c.y, c.extra])).toEqual([
      ['overlay', t1.x, t1.y, { zone: 'stockpile', priority: 'high', crop: null }],
      ['overlay', t2.x, t2.y, { zone: 'growing', priority: null, crop: 'sweetPotato' }],
    ]);
    expect(draw(lensFrame({ kind: 'temp', rooms: [] })).some((c) => c.what === 'zoneTile')).toBe(false);
  });

});

describe('CoC build UI overlays (director 2026-12-13): placement, handles, line highlight, range circles', () => {
  const NO_OVERLAY: RenderFrame['overlay'] = {
    preview: [],
    selectedColonistId: null,
    lens: null,
    placement: null,
    lineHandle: null,
    lineHighlight: [],
  };
  const withOverlay = (over: Partial<RenderFrame['overlay']>): RenderFrame => frame({ overlay: { ...NO_OVERLAY, ...over } });
  const H = VIEW_CONFIG.buildHandles;

  it('nothing placed => no placement / handle / highlight / range calls', () => {
    const calls = draw(frame());
    expect(calls.filter((c) => ['placementTile', 'placementGhost', 'handleArrow', 'lineHighlight', 'rangeCircle'].includes(c.what))).toEqual([]);
  });

  it('placement: every footprint tile green / red, then the ghost once, then 4 move arrows (up, right, down, left)', () => {
    const placement = { kind: 'bed', x: 4, y: 5, w: 1, h: 2, rotation: 0, valid: false } as const;
    const calls = draw(withOverlay({ placement }));
    // Outer sides per tile (N=1 E=2 S=4 W=8): the top tile has N/E/W, the bottom one E/S/W (rim band outside).
    expect(calls.filter((c) => c.what === 'placementTile').map((c) => [c.x, c.y, c.extra])).toEqual([
      [4, 5, { valid: false, edges: 1 | 2 | 8 }],
      [4, 6, { valid: false, edges: 2 | 4 | 8 }],
    ]);
    expect(calls.filter((c) => c.what === 'placementGhost').map((c) => [c.x, c.y, c.extra])).toEqual([
      [4, 5, { w: 1, h: 2, kind: 'bed', rotation: 0 }],
    ]);
    const arrows = calls.filter((c) => c.what === 'handleArrow');
    // Valid or not, the move arrows stay (they mean "moving", not the building's direction).
    expect(arrows.map((c) => (c.extra as { dir: string; tone: string }).dir)).toEqual(['up', 'right', 'down', 'left']);
    expect(arrows.every((c) => (c.extra as { tone: string; sizePx: number }).tone === 'move')).toBe(true);
    expect(arrows.every((c) => (c.extra as { sizePx: number }).sizePx === H.arrowPx)).toBe(true);
    const push = H.gapPx + H.arrowPx / 2;
    expect([arrows[0]?.x, arrows[0]?.y]).toEqual([4.5 * PX, 5 * PX - push]);
    expect([arrows[2]?.x, arrows[2]?.y]).toEqual([4.5 * PX, 7 * PX + push]);
    const order = calls.map((c) => c.what);
    expect(order.lastIndexOf('placementTile')).toBeLessThan(order.indexOf('placementGhost'));
    expect(order.indexOf('placementGhost')).toBeLessThan(order.indexOf('handleArrow'));
    // The old wall-embedded front / back markers are gone (direction by shape).
    expect(order.includes('embedSide')).toBe(false);
  });

  it('placement tiles outside the map are skipped; the ghost is still drawn', () => {
    const placement = { kind: 'table', x: WIDTH - 1, y: 0, w: 2, h: 1, rotation: 0, valid: false } as const;
    const calls = draw(withOverlay({ placement }));
    expect(calls.filter((c) => c.what === 'placementTile').map((c) => [c.x, c.y, c.extra])).toEqual([
      [WIDTH - 1, 0, { valid: false, edges: 1 | 4 | 8 }],
    ]);
    expect(calls.filter((c) => c.what === 'placementGhost')).toHaveLength(1);
  });

  it('line handle: 4 cyan extend arrows around the end tile; the highlight tiles come before the preview', () => {
    const calls = draw(
      withOverlay({ lineHandle: { x: 3, y: 3 }, lineHighlight: [{ x: 1, y: 1 }, { x: 2, y: 1 }], preview: [{ x: 3, y: 3, valid: true }] }),
    );
    const arrows = calls.filter((c) => c.what === 'handleArrow');
    expect(arrows.map((c) => (c.extra as { dir: string; tone: string }).tone)).toEqual(['extend', 'extend', 'extend', 'extend']);
    expect(calls.filter((c) => c.what === 'lineHighlight').map((c) => [c.x, c.y])).toEqual([
      [1, 1],
      [2, 1],
    ]);
    const order = calls.map((c) => c.what);
    expect(order.lastIndexOf('lineHighlight')).toBeLessThan(order.indexOf('preview'));
  });

  it('range circles: a point circle at its centre, a colonist circle at its interpolated position; before the aim ring', () => {
    const calls = draw(
      withOverlay({
        rangeCircles: [
          { at: 'point', center: { x: 7.5, y: 2.5 }, radius: 3 },
          { at: 'colonist', id: C1, radius: 6 },
          { at: 'colonist', id: 'nobody', radius: 9 },
        ],
        supportAim: { center: { x: 5, y: 5 }, radius: 2, kind: 'weakPulse', valid: true },
      }),
    );
    const circles = calls.filter((c) => c.what === 'rangeCircle');
    expect(circles).toHaveLength(2);
    expect([circles[0]?.x, circles[0]?.y, circles[0]?.extra]).toEqual([7.5, 2.5, 3]);
    expect(circles[1]?.x).toBeCloseTo(P1.x + 0.125, 12);
    expect(circles[1]?.extra).toBe(6);
    const order = calls.map((c) => c.what);
    expect(order.lastIndexOf('rangeCircle')).toBeLessThan(order.indexOf('supportAim'));
  });
});

describe('W2-2 crops and berry bushes (FOOD-10~20)', () => {
  const idx = (p: TilePos): number => toIndex(WIDTH, p.x, p.y);
  it('a crop is drawn on the floor layer with its growth / frost; tiles without a crop draw none', () => {
    const tile = at(3, 3);
    const w: WorldState = { ...CURR, cropsByTile: { [String(idx(tile))]: { crop: 'rice', growth: 0.5, frost: 0.25 } } };
    const calls = draw(frame({ prevWorld: w, currWorld: w }));
    expect(calls.filter((c) => c.what === 'crop').map((c) => [c.layer, c.x, c.y, c.extra])).toEqual([
      ['floor', tile.x, tile.y, { crop: 'rice', growth: 0.5, frost: 0.25 }],
    ]);
    expect(draw(frame()).some((c) => c.what === 'crop')).toBe(false);
  });

  it('a bush whose regrow tick has not passed draws as regrowing (with its shadow); once passed, as the object again', () => {
    const bush = W0.map.objects.findIndex((o) => o === 'berryBush');
    expect(bush).toBeGreaterThanOrEqual(0);
    const bx = bush % WIDTH;
    const by = Math.floor(bush / WIDTH);
    const at0 = (w: WorldState, what: string) => draw(frame({ prevWorld: w, currWorld: w })).filter((c) => c.what === what && c.x === bx && c.y === by);
    const regrowing: WorldState = { ...CURR, berryRegrowByTile: { [String(bush)]: CURR.tick + 10 } };
    expect(at0(regrowing, 'berryBushRegrowing')).toHaveLength(1);
    expect(at0(regrowing, 'object')).toHaveLength(0);
    expect(at0(regrowing, 'shadowObject')).toHaveLength(1);
    const ready: WorldState = { ...CURR, berryRegrowByTile: { [String(bush)]: CURR.tick } };
    expect(at0(ready, 'berryBushRegrowing')).toHaveLength(0);
    expect(at0(ready, 'object')).toHaveLength(1);
  });

  it('PR-W3-0 bedrock tiles (MAP-03 / MAP-18) are drawn per tile in the depth layer through registry.objects.bedrock (ARCH-18, no id checks)', () => {
    // Two bedrock tiles in the (object-free) start clearing.
    const tiles = [toIndex(WIDTH, at(-3, -3).x, at(-3, -3).y), toIndex(WIDTH, at(-2, -3).x, at(-2, -3).y)];
    const objects = [...CURR.map.objects];
    for (const t of tiles) objects[t] = 'bedrock';
    const withBedrock: WorldState = { ...CURR, map: { ...CURR.map, objects } };
    const calls: Call[] = [];
    const registry = recordingRegistry(calls);
    const bedrock = (_e: DrawEnv, x: number, y: number): void => {
      calls.push({ layer: 'depth', what: 'bedrock', x, y });
    };
    renderFrame(
      fakeCtx,
      frame({ prevWorld: withBedrock, currWorld: withBedrock }),
      { ...registry, objects: { ...registry.objects, bedrock } },
      VIEW_CONFIG,
    );
    const bedrockCalls = calls.filter((c) => c.what === 'bedrock');
    // PR-W3-0 stage 2: the generated map is the canyon map, so its outer band is bedrock too — pick the two injected tiles.
    expect(bedrockCalls.filter((c) => tiles.includes(toIndex(WIDTH, c.x, c.y)))).toEqual(
      tiles.map((t) => ({ layer: 'depth', what: 'bedrock', x: t % WIDTH, y: Math.floor(t / WIDTH) })),
    );
    // Every bedrock draw is on a bedrock tile, once per tile (the band of the generated map included).
    expect(bedrockCalls.every((c) => withBedrock.map.objects[toIndex(WIDTH, c.x, c.y)] === 'bedrock')).toBe(true);
    expect(new Set(bedrockCalls.map((c) => toIndex(WIDTH, c.x, c.y))).size).toBe(bedrockCalls.length);
    // Nothing else draws those tiles as another object.
    const drawnAsObject = calls.filter((c) => c.what === 'object' && tiles.includes(toIndex(WIDTH, c.x, c.y)));
    expect(drawnAsObject).toEqual([]);
  });
});

describe('ARCH-16 / MAP-16 orbital beam nodes: one draw per footprint', () => {
  const NODE = WORLD.map.orbitalBeamNodeAnchors[0] as number;
  const NX = NODE % WIDTH;
  const NY = Math.floor(NODE / WIDTH);
  const SIZE = cfg.map.orbitalBeamNodes.size;
  const keyOf = (i: number): string => `${i % WIDTH},${Math.floor(i / WIDTH)}`;
  /** A projection whose screen origin is tile (ox, oy). */
  const projectionAt = (ox: number, oy: number): Projection => ({
    tileToScreen: (x, y) => ({ sx: (x - ox) * PX, sy: (y - oy) * PX }),
    screenToTile: (sx, sy) => ({ x: sx / PX + ox, y: sy / PX + oy }),
    lengthToScreen: (t) => t * PX,
  });

  it('each node is drawn exactly once in the floor layer from its anchor with the config size; its tiles get no object drawer and no object shadow', () => {
    const calls = draw(frame());
    const anchors = WORLD.map.orbitalBeamNodeAnchors;
    expect(anchors).toHaveLength(cfg.map.orbitalBeamNodes.count);
    expect(calls.filter((c) => c.what === 'orbitalBeamNode')).toEqual(
      anchors.map((a) => ({ layer: 'floor', what: 'orbitalBeamNode', x: a % WIDTH, y: Math.floor(a / WIDTH), extra: { w: SIZE.w, h: SIZE.h } })),
    );
    const nodeTiles = new Set(WORLD.map.objects.flatMap((o, i) => (o === 'orbitalBeamNode' ? [keyOf(i)] : [])));
    expect(nodeTiles.size).toBe(anchors.length * SIZE.w * SIZE.h);
    const perTile = calls.filter((c) => (c.what === 'object' || c.what === 'shadowObject') && nodeTiles.has(`${c.x},${c.y}`));
    expect(perTile).toEqual([]);
  });

  it('culling: a node is drawn once (from its anchor) when any footprint tile is visible, and not at all when none is', () => {
    // Only the bottom-right footprint tile is visible: the anchor itself lies outside the view.
    const corner = draw(frame({ projection: projectionAt(NX + SIZE.w - 1, NY + SIZE.h - 1), viewport: { width: 3 * PX, height: 3 * PX } }));
    expect(corner.filter((c) => c.what === 'orbitalBeamNode')).toEqual([
      { layer: 'floor', what: 'orbitalBeamNode', x: NX, y: NY, extra: { w: SIZE.w, h: SIZE.h } },
    ]);
    // Just past the footprint: nothing of the node is drawn.
    const past = draw(frame({ projection: projectionAt(NX + SIZE.w, NY + SIZE.h), viewport: { width: 3 * PX, height: 3 * PX } }));
    expect(past.filter((c) => c.what === 'orbitalBeamNode')).toEqual([]);
  });

  it('a legacy 1x1 node (WLD-88: only the stored tile holds the node) is drawn once with w = h = 1 and never as a tile object', () => {
    const objects = [...CURR.map.objects];
    for (let dy = 0; dy < SIZE.h; dy++) {
      for (let dx = 0; dx < SIZE.w; dx++) if (dx !== 0 || dy !== 0) objects[NODE + dy * WIDTH + dx] = null;
    }
    const legacy: WorldState = { ...CURR, map: { ...CURR.map, objects } };
    const calls = draw(frame({ prevWorld: legacy, currWorld: legacy }));
    expect(calls.filter((c) => c.what === 'orbitalBeamNode' && c.x === NX && c.y === NY)).toEqual([
      { layer: 'floor', what: 'orbitalBeamNode', x: NX, y: NY, extra: { w: 1, h: 1 } },
    ]);
    expect(calls.filter((c) => (c.what === 'object' || c.what === 'shadowObject') && c.x === NX && c.y === NY)).toEqual([]);
  });
});

describe('PR-2.5B-1 renderer wiring: facility look snapshot (B-01~B-03)', () => {
  const idx = (p: TilePos): number => toIndex(WIDTH, p.x, p.y);
  const genCap = must(cfg.power.fuelGenerators.woodGenerator).fuelCapacity;
  const batCap = must(cfg.power.batteries.battery).capacity;
  const BUILDINGS: readonly BuildingInstance[] = [
    { id: 901, kind: 'woodGenerator', anchorTile: idx(at(-9, 3)), rotation: 0, enabled: true, state: { fuel: genCap / 2, overdrive: true } },
    { id: 902, kind: 'battery', anchorTile: idx(at(9, 3)), rotation: 1, enabled: true, state: { stored: batCap / 4 } },
    { id: 903, kind: 'lamp', anchorTile: idx(at(9, -3)), rotation: 0, enabled: true, state: { powered: false, shed: true } },
    { id: 904, kind: 'electricStove', anchorTile: idx(at(-9, -3)), rotation: 2, enabled: true, state: { powered: true } },
  ];
  const cook: Job = {
    kind: 'cook',
    reservedKey: 'stove:904',
    buildingId: 904,
    billId: 1,
    recipe: 'simpleMeal',
    ingredients: [],
    fetched: 0,
    stage: 'work',
    workDone: 0,
  };
  const WORLD_B: WorldState = {
    ...CURR,
    map: { ...CURR.map, buildingsById: { ...CURR.map.buildingsById, ...Object.fromEntries(BUILDINGS.map((b) => [b.id, b])) } },
    jobById: { ...CURR.jobById, [C1]: cook },
  };

  function drawLooks(): Map<BuildingKindId, { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly look: FacilityLook }> {
    const out = new Map<BuildingKindId, { x: number; y: number; w: number; h: number; look: FacilityLook }>();
    const registry: VisualRegistry = {
      ...recordingRegistry([]),
      facility: (_e, x, y, w, h, kind, look) => {
        out.set(kind, { x, y, w, h, look });
      },
    };
    renderFrame(fakeCtx, frame({ prevWorld: WORLD_B, currWorld: WORLD_B }), registry, VIEW_CONFIG);
    return out;
  }

  it('registry.facility receives facilityLook(currWorld, building, config) for every drawn building', () => {
    const drawn = drawLooks();
    for (const b of BUILDINGS) {
      expect(drawn.get(b.kind)?.look, b.kind).toEqual(facilityLook(WORLD_B, b, cfg));
    }
  });

  it('the snapshot carries rotation, fuel / charge ratio, overdrive, shed and the working cook', () => {
    const drawn = drawLooks();
    expect(drawn.get('woodGenerator')?.look).toMatchObject({ rotation: 0, fillRatio: 0.5, overdrive: true, broken: false, powered: true });
    expect(drawn.get('battery')?.look).toMatchObject({ rotation: 1, fillRatio: 0.25, overdrive: false });
    expect(drawn.get('battery')).toMatchObject({ w: 2, h: 1 });
    expect(drawn.get('lamp')?.look).toMatchObject({ powered: false, shed: true, fillRatio: null });
    expect(drawn.get('electricStove')?.look).toMatchObject({ rotation: 2, working: true, powered: true });
  });
});

describe('PR-2.5B-1 renderer wiring: zone lens outer edges (B-07)', () => {
  const idx = (p: TilePos): number => toIndex(WIDTH, p.x, p.y);
  const H = W0.map.height;
  const A = at(3, 3);
  const B = at(4, 3);
  const C = at(3, 4);
  const D = at(4, 4);
  const E = at(5, 3);
  const F: TilePos = { x: 0, y: Math.floor(H / 2) };
  const G: TilePos = { x: WIDTH - 1, y: Math.floor(H / 2) - 1 };
  const mark = (p: TilePos, zoneId: number): ZoneLensMark => ({ tile: idx(p), zoneId, kind: 'stockpile', priority: 'normal', crop: null });
  const MARKS: readonly ZoneLensMark[] = [mark(A, 1), mark(B, 1), mark(C, 1), mark(D, 1), mark(E, 2), mark(F, 3), mark(G, 3)];
  const edges = (top: boolean, right: boolean, bottom: boolean, left: boolean): ZoneEdgeMask => ({ top, right, bottom, left });
  const ALL = edges(true, true, true, true);

  function drawEdges(over: Partial<RenderFrame> = {}): Array<{ readonly x: number; readonly y: number; readonly edges: ZoneEdgeMask }> {
    const out: Array<{ x: number; y: number; edges: ZoneEdgeMask }> = [];
    const base = recordingRegistry([]);
    const registry: VisualRegistry = {
      ...base,
      lens: { ...base.lens, zoneTile: (_e, x, y, _zone, _priority, _crop, e) => out.push({ x, y, edges: e }) },
    };
    const f = frame({ overlay: { preview: [], selectedColonistId: null, lens: { kind: 'zone', tiles: MARKS }, placement: null, lineHandle: null, lineHighlight: [] }, ...over });
    renderFrame(fakeCtx, f, registry, VIEW_CONFIG);
    return out;
  }

  it('fixture sanity: F and G are neighbours in index order only (row wrap), not on the map', () => {
    expect(idx(F) - 1).toBe(idx(G));
  });

  it('a side is outer when its neighbour is off the map or not a tile of the same zone (another zone of the same kind included)', () => {
    expect(drawEdges()).toEqual([
      { x: A.x, y: A.y, edges: edges(true, false, false, true) },
      { x: B.x, y: B.y, edges: edges(true, true, false, false) },
      { x: C.x, y: C.y, edges: edges(false, false, true, true) },
      { x: D.x, y: D.y, edges: edges(false, true, true, false) },
      { x: E.x, y: E.y, edges: ALL },
      { x: F.x, y: F.y, edges: ALL },
      { x: G.x, y: G.y, edges: ALL },
    ]);
  });

  it('culled neighbours still count: with only tile A on screen, A keeps its inner right / bottom sides', () => {
    const projection: Projection = {
      tileToScreen: (x, y) => ({ sx: (x - A.x) * PX, sy: (y - A.y) * PX }),
      screenToTile: (sx, sy) => ({ x: sx / PX + A.x, y: sy / PX + A.y }),
      lengthToScreen: (t) => t * PX,
    };
    expect(drawEdges({ projection, viewport: { width: PX, height: PX } })).toEqual([{ x: A.x, y: A.y, edges: edges(true, false, false, true) }]);
  });
});

describe('PR-2.5B-2 renderer wiring: colonist looks and their one shadow (B-05)', () => {
  it('registry.colonist receives colonistLooks(currWorld, selectedId, config); shadow.colonist receives the same look', () => {
    const calls = draw(frame({ overlay: { preview: [], selectedColonistId: C2, lens: null, placement: null, lineHandle: null, lineHighlight: [] } }));
    const expected = colonistLooks(CURR, C2, cfg);
    const drawn = calls.filter((c) => c.what === 'colonist').map((c) => c.extra);
    const shadows = calls.filter((c) => c.what === 'shadowColonist').map((c) => c.extra);
    expect(drawn).toEqual(expect.arrayContaining(expected));
    expect(drawn).toHaveLength(expected.length);
    expect(shadows).toEqual(expected);
  });
});

describe('PR-2.5B-2 renderer: a colonist on a bed is drawn over it (y-sort fix, VIEW_CONFIG.art.underUnitFacilityKinds)', () => {
  const idx = (p: TilePos): number => toIndex(WIDTH, p.x, p.y);
  const ANCHOR = at(-7, 5);
  const OTHER = at(7, 5);
  const ID1 = must(C1);

  function scene(kind: BuildingKindId, rotation: BuildingInstance['rotation'], pos: { x: number; y: number }, anchor: TilePos = ANCHOR): WorldState {
    const building: BuildingInstance = { id: 950, kind, anchorTile: idx(anchor), rotation, enabled: true, state: {} };
    const sleep: Job = { kind: 'sleep', reservedKey: 'bed:950', bedId: 950, target: idx(anchor), stage: 'sleep', emergency: false };
    return {
      ...CURR,
      map: { ...CURR.map, buildingsById: { ...CURR.map.buildingsById, 950: building } },
      positionById: { ...CURR.positionById, [ID1]: pos },
      movementById: { ...CURR.movementById, [ID1]: { path: [] } },
      jobById: { ...CURR.jobById, [ID1]: kind === 'bed' ? sleep : null },
    };
  }

  /** Index of the facility draw and of C1's colonist draw in the depth layer. */
  function order(world: WorldState, view = VIEW_CONFIG): { readonly facility: number; readonly colonist: number } {
    const calls: Call[] = [];
    renderFrame(fakeCtx, frame({ prevWorld: world, currWorld: world }), recordingRegistry(calls), view);
    const depth = calls.filter((c) => c.layer === 'depth');
    return {
      facility: depth.findIndex((c) => c.what === 'facility'),
      colonist: depth.findIndex((c) => c.what === 'colonist' && (c.extra as { id: string }).id === ID1),
    };
  }

  it('fixture: a vertical bed is 1 x 2 at rotation 0; the bed is listed as an under-unit facility', () => {
    expect(cfg.build.buildings.bed.size).toEqual({ w: 1, h: 2 });
    expect(VIEW_CONFIG.art.underUnitFacilityKinds).toContain('bed');
    expect(VIEW_CONFIG.art.underUnitFacilityKinds).not.toContain('battery');
  });

  it('vertical bed (1 x 2): a colonist asleep on its anchor (top) tile is drawn AFTER the bed', () => {
    const o = order(scene('bed', 0, { x: ANCHOR.x + 0.5, y: ANCHOR.y + 0.5 }));
    expect(o.facility).toBeGreaterThanOrEqual(0);
    expect(o.colonist).toBeGreaterThan(o.facility);
  });

  it('vertical bed: a colonist anywhere on it (top edge, bottom tile) is drawn after it', () => {
    for (const y of [ANCHOR.y, ANCHOR.y + 0.01, ANCHOR.y + 1, ANCHOR.y + 1.5, ANCHOR.y + 1.99]) {
      const o = order(scene('bed', 0, { x: ANCHOR.x + 0.5, y }));
      expect(o.colonist, `y ${y}`).toBeGreaterThan(o.facility);
    }
  });

  it('every bed rotation: a colonist on the anchor tile is drawn after the bed', () => {
    for (const rotation of [0, 1, 2, 3] as const) {
      const o = order(scene('bed', rotation, { x: ANCHOR.x + 0.5, y: ANCHOR.y + 0.5 }));
      expect(o.colonist, `rotation ${rotation}`).toBeGreaterThan(o.facility);
    }
  });

  it('a colonist north of the bed (above its top edge) is still drawn before it', () => {
    const o = order(scene('bed', 0, { x: ANCHOR.x + 0.5, y: ANCHOR.y - 0.5 }));
    expect(o.colonist).toBeLessThan(o.facility);
  });

  it('regression: other facilities keep the bottom-row depth (a 1 x 2 battery covers a colonist on its top tile)', () => {
    expect(cfg.build.buildings.battery.size).toEqual({ w: 1, h: 2 });
    const o = order(scene('battery', 0, { x: OTHER.x + 0.5, y: OTHER.y + 0.5 }, OTHER));
    expect(o.colonist).toBeLessThan(o.facility);
  });

  it('ARCH-18: the rule follows the config list, not the kind id (an empty list restores the bottom-row depth for beds)', () => {
    const noUnder = { ...VIEW_CONFIG, art: { ...VIEW_CONFIG.art, underUnitFacilityKinds: [] } };
    const o = order(scene('bed', 0, { x: ANCHOR.x + 0.5, y: ANCHOR.y + 0.5 }), noUnder);
    expect(o.colonist).toBeLessThan(o.facility);
  });
});

describe('PR-W3-3A renderer wiring: raiders, smoke, formation slots, support aim and the combat juice', () => {
  const RAID: { prev: WorldState; curr: WorldState } = (() => {
    let world = createRaidPresetWorld(cfg, RAID_PRESET_CONFIG);
    for (let i = 0; i < 2000 && world.combat.enemies.length === 0; i++) world = stepWorld(world, [], cfg).world;
    const prev = world;
    for (let i = 0; i < 2; i++) world = stepWorld(world, [], cfg).world;
    return { prev, curr: world };
  })();
  const raidFrame = (over: Partial<RenderFrame> = {}): RenderFrame =>
    frame({
      prevWorld: RAID.prev,
      currWorld: RAID.curr,
      viewport: { width: RAID.curr.map.width * PX, height: RAID.curr.map.height * PX },
      ...over,
    });

  it('every raider: one shadow in the shadow layer and one enemy drawer call in the depth layer with its look, at the interpolated position', () => {
    expect(RAID.curr.combat.enemies.length).toBeGreaterThan(0);
    const calls = draw(raidFrame());
    const looks = enemyLooks(RAID.curr, cfg);
    const pos = interpolateEnemyPositions(RAID.prev, RAID.curr, 0.5, VIEW_CONFIG.snapDistanceTiles);
    const enemies = calls.filter((c) => c.what === 'enemy');
    expect(enemies.map((c) => c.extra)).toEqual(expect.arrayContaining(looks));
    expect(enemies).toHaveLength(looks.length);
    for (const c of enemies) {
      const look = c.extra as (typeof looks)[number];
      expect(c.layer).toBe('depth');
      expect({ x: c.x, y: c.y }).toEqual(pos[look.id]);
    }
    expect(calls.filter((c) => c.what === 'shadowEnemy')).toHaveLength(looks.length);
    // Layer order holds with raiders: every shadow before the first depth entry.
    const firstDepth = calls.findIndex((c) => c.layer === 'depth');
    const lastShadow = calls.map((c) => c.layer).lastIndexOf('shadow');
    expect(lastShadow).toBeLessThan(firstDepth);
  });

  it('smoke: one cloud per live area over the roofs, fading over the last smokeFadeTicks; expired areas draw none', () => {
    const w = RAID.curr;
    const centre = w.map.hatchIndex;
    const left = Math.floor(JUICE_CONFIG.smokeFadeTicks / 2);
    const withSmoke: WorldState = {
      ...w,
      combat: {
        ...w.combat,
        smokeAreas: [
          { center: centre, radius: 2.5, expiresAtTick: w.tick + JUICE_CONFIG.smokeFadeTicks * 3 },
          { center: centre + 1, radius: 1.5, expiresAtTick: w.tick + left },
          { center: centre + 2, radius: 1.5, expiresAtTick: w.tick },
        ],
      },
    };
    const calls = draw(raidFrame({ prevWorld: withSmoke, currWorld: withSmoke }));
    const smoke = calls.filter((c) => c.what === 'smoke');
    expect(smoke.map((c) => c.extra)).toEqual([
      { radius: 2.5, fade: 1 },
      { radius: 1.5, fade: left / JUICE_CONFIG.smokeFadeTicks },
    ]);
    expect(smoke[0]).toMatchObject({ x: (centre % w.map.width) + 0.5, y: Math.floor(centre / w.map.width) + 0.5 });
    const lastRoof = calls.map((c) => c.what).lastIndexOf('roof');
    expect(calls.indexOf(must(smoke[0]))).toBeGreaterThan(lastRoof);
  });

  it('overlay: formation slots and the support aim are drawn only when the overlay lists them', () => {
    expect(draw(raidFrame()).filter((c) => c.what === 'formationSlot' || c.what === 'supportAim')).toEqual([]);
    const calls = draw(
      raidFrame({
        overlay: {
          preview: [],
          selectedColonistId: null,
          lens: null,
          placement: null,
          lineHandle: null,
          lineHighlight: [],
          formationSlots: [
            { x: 3, y: 4, occupied: true },
            { x: 5, y: 4, occupied: false },
          ],
          supportAim: { center: { x: 10.5, y: 8.5 }, radius: 3, kind: 'strongPulse', valid: false },
        },
      }),
    );
    expect(calls.filter((c) => c.what === 'formationSlot').map((c) => [c.x, c.y, c.extra])).toEqual([
      [3, 4, true],
      [5, 4, false],
    ]);
    expect(calls.filter((c) => c.what === 'supportAim')).toEqual([
      { layer: 'overlay', what: 'supportAim', x: 10.5, y: 8.5, extra: { radius: 3, kind: 'strongPulse', valid: false } },
    ]);
  });

  it('juice: frame.juice effects are drawn through registry.juice after everything else; none without juice', () => {
    expect(draw(raidFrame()).some((c) => c.what === 'tracer')).toBe(false);
    const enemy = must(RAID.curr.combat.enemies[0]);
    const colonist = must(RAID.curr.colonistIds[0]);
    const event = {
      id: 1,
      tick: RAID.curr.tick,
      kind: 'shotResolved',
      causeKey: 'combat',
      payload: { shooterId: colonist, targetId: enemy.id, weapon: 'carbine', p: 0.5, hit: true, part: 'torso', damage: 3, prdStreak: 0 },
    } as const;
    const juice = applyJuiceEvents(createJuiceState(), [event], {
      prev: RAID.prev,
      curr: RAID.curr,
      timeMs: 0,
      combat: cfg.combat,
      config: JUICE_CONFIG,
    }).state;
    const calls = draw(raidFrame({ juice, timeMs: 0 }));
    const kinds = calls.filter((c) => ['tracer', 'muzzleFlash', 'hitFlash'].includes(c.what)).map((c) => c.what);
    expect(kinds).toEqual(['tracer', 'muzzleFlash', 'hitFlash']);
    const firstJuice = calls.findIndex((c) => c.what === 'tracer');
    expect(calls.slice(0, firstJuice).every((c) => c.what !== 'tracer')).toBe(true);
    expect(calls.findIndex((c) => c.layer === 'depth' && c.what === 'enemy')).toBeLessThan(firstJuice);
  });
});

describe('PR-S S2 renderer: marks on a rampart follow the lifted colonist (selection · path · formation slot)', () => {
  it('lifts the selection ring, the path points on rampart tiles and a formation slot by the rampart rise', () => {
    const p = CURR.positionById[C1];
    if (p === undefined) throw new Error('missing position');
    const tx = Math.floor(p.x);
    const ty = Math.floor(p.y);
    const building = [...CURR.map.structures.building];
    building[toIndex(WIDTH, tx, ty)] = 'rampartWood';
    const map: MapState = { ...CURR.map, structures: { ...CURR.map.structures, building } };
    const rise = fortRiseTiles(VIEW_CONFIG);
    expect(rise).toBeGreaterThan(0);
    const calls = draw(
      frame({
        prevWorld: { ...CURR, map },
        currWorld: { ...CURR, map },
        overlay: {
          preview: [],
          selectedColonistId: C1,
          lens: null,
          placement: null,
          lineHandle: null,
          lineHighlight: [],
          formationSlots: [
            { x: tx, y: ty, occupied: true },
            { x: tx, y: ty + 3, occupied: false },
          ],
        },
      }),
    );
    const colonist = calls.find((c) => c.what === 'colonist' && (c.extra as { id: string }).id === C1);
    const selection = calls.find((c) => c.what === 'selection');
    expect(colonist?.y).toBeCloseTo(p.y - rise);
    // The ring sits where the sprite stands (before the fix it stayed on the ground under the rampart).
    expect(selection).toMatchObject({ x: p.x });
    expect(selection?.y).toBeCloseTo(p.y - rise);
    const path = calls.find((c) => c.what === 'path')?.extra as readonly { x: number; y: number }[];
    expect(path[0]?.y).toBeCloseTo(p.y - rise); // starts at the lifted colonist
    expect(path[1]?.y).toBeCloseTo(ty + 0.5); // the next tile (at(1, 0)) is ground: not lifted
    expect(calls.filter((c) => c.what === 'formationSlot').map((c) => [c.x, c.y])).toEqual([
      [tx, ty - rise],
      [tx, ty + 3],
    ]);
  });
});
