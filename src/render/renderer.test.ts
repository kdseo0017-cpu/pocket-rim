import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../data/worldConfig';
import { VIEW_CONFIG } from '../data/viewConfig';
import { blueprintKey, completeBlueprint, designate, placeBlueprints, toIndex } from '../sim/map';
import type { MapState, TilePos } from '../sim/map/types';
import { createWorld } from '../sim/world';
import type { Job, WorldState } from '../sim/world/types';
import { colonistActivity, colonistLooks } from './look';
import { renderFrame } from './renderer';
import type { DrawEnv, Projection, RenderFrame, RenderLayer, Viewport, VisualRegistry } from './types';

// ---------------------------------------------------------------------------
// Test doubles: a fixed 10 px-per-tile projection, a no-op canvas, a recording registry
// ---------------------------------------------------------------------------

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
    indoorRoom: tile('floor', 'indoorRoom'),
    shadow: {
      object: tile('shadow', 'shadowObject'),
      building: tile('shadow', 'shadowBuilding'),
      colonist: (_e, p) => calls.push({ layer: 'shadow', what: 'shadowColonist', x: p.x, y: p.y }),
    },
    objects: {
      rockHill: tile('depth', 'object'),
      steelVein: tile('depth', 'object'),
      ruin: tile('depth', 'object'),
      tree: tile('depth', 'object'),
      berryBush: tile('depth', 'object'),
      geyser: tile('depth', 'object'),
      shelterHatch: tile('depth', 'object'),
    },
    buildings: { wall: tile('depth', 'building'), door: tile('depth', 'building') },
    groundItem: (_e, x, y, resource, amount) =>
      calls.push({ layer: 'depth', what: 'item', x, y, extra: { resource, amount } }),
    colonist: (_e, p, look) => calls.push({ layer: 'depth', what: 'colonist', x: p.x, y: p.y, extra: look }),
    roof: tile('overlay', 'roof'),
    blueprint: (_e, x, y, kind, progress) =>
      calls.push({ layer: 'overlay', what: 'blueprint', x, y, extra: { kind, progress } }),
    designation: {
      mine: tile('overlay', 'designation'),
      chop: tile('overlay', 'designation'),
      deconstruct: tile('overlay', 'designation'),
      demolish: tile('overlay', 'designation'),
    },
    preview: (_e, x, y, valid) => calls.push({ layer: 'overlay', what: 'preview', x, y, extra: valid }),
    selection: (_e, p) => calls.push({ layer: 'overlay', what: 'selection', x: p.x, y: p.y }),
    path: (_e, points) => calls.push({ layer: 'overlay', what: 'path', x: 0, y: 0, extra: points }),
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
    items: { i1: { id: 'i1', seq: 1, resource: 'wood', amount: 7, tile: itemTile } },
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
    overlay: { preview: [], selectedColonistId: null },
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
      frame({ overlay: { preview: [{ x: 1, y: 1, valid: true }], selectedColonistId: C1 } }),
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
      { layer: 'depth', what: 'item', x: at(-3, 1).x, y: at(-3, 1).y, extra: { resource: 'wood', amount: 7 } },
    ]);
    const objectCount = WORLD.map.objects.filter((o) => o !== null).length;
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
    const calls = draw(frame({ alpha: 0.5, overlay: { preview: [], selectedColonistId: C1 } }));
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

describe('colonist look (work / haul state display)', () => {
  const harvest = (stage: 'travel' | 'work'): Job => ({ kind: 'harvest', reservedKey: 'designation:1', target: 1, stage });
  const buildJob = (stage: 'travel' | 'work'): Job => ({
    kind: 'build',
    reservedKey: 'blueprint:building:1',
    blueprintKey: 'building:1',
    target: 1,
    stage,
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
        stage: 'toSite',
      }),
    ).toBe('hauling');
    expect(colonistActivity({ kind: 'haul', reservedKey: null, itemId: 'i1', stage: 'toStorage' })).toBe('hauling');
  });

  it('colonistLooks: one look per colonist in spawn order with carry, life and selection', () => {
    const world: WorldState = {
      ...WORLD,
      carryById: { ...WORLD.carryById, [C2]: { resource: 'steel', amount: 3 } },
      lifeById: { ...WORLD.lifeById, [C2]: 'incapacitated' },
    };
    const looks = colonistLooks(world, C2);
    expect(looks.map((l) => l.id)).toEqual(world.colonistIds);
    expect(looks.map((l) => l.index)).toEqual(world.colonistIds.map((_, i) => i));
    const second = looks[1];
    expect(second).toEqual({ id: C2, index: 1, activity: 'idle', carrying: 'steel', life: 'incapacitated', selected: true });
    expect(looks[0]?.selected).toBe(false);
  });
});
