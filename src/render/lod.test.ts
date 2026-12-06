import { describe, expect, it } from 'vitest';
import { MAP_CONFIG } from '../data/mapConfig';
import { VIEW_CONFIG } from '../data/viewConfig';
import { BUILD_CONFIG } from '../data/buildConfig';
import { ITEM_KIND_IDS } from '../sim/items/types';
import { BUILDING_KIND_IDS, GROWING_CROP_IDS, ROTATIONS, STOCKPILE_PRIORITIES, STRUCTURE_KINDS } from '../sim/map/types';
import type { GrowingCropId, StockpilePriority, StructureKind, ZoneKind } from '../sim/map/types';
import { VISUALS, VISUALS_BY_LOD, lodForZoom } from './visuals';
import { presetZoom } from './camera';
import {
  appearanceFixture,
  colonistLookFixture,
  expectArtInvariants,
  expectInsideBox,
  paintedShapes,
  record,
  screenBox,
  OFFSET_X,
  OFFSET_Y,
} from './testHelpers';
import type { FacilityLook, MapSize, Projection, Viewport, ColonistLook, DrawEnv, ZoneEdgeMask } from './types';
import { BODY_TYPE_IDS, BODY_TYPES, GROUND_RESOURCE_GROUP_BY_ITEM, HAT_HEADGEAR_IDS, HEADGEAR_IDS, LOD_LEVELS, TILE_OBJECT_IDS } from './types';
import { zoneFill } from './visuals/lens';
import {
  CROP_SIMPLE_COLOURS,
  FACILITY_SIMPLE_COLOURS,
  OBJECT_SIMPLE_COLOURS,
  PALETTE,
  RESOURCE_GROUP_SIMPLE_COLOURS,
} from './visuals/palette';

const view = VIEW_CONFIG;
/** Building-layer structure kinds, read from the build registry (ARCH-18). */
const BUILDING_KINDS: readonly StructureKind[] = STRUCTURE_KINDS.filter((kind) => BUILD_CONFIG.structures[kind].layer === 'building');

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('missing registry entry');
  return value;
}
const GAME_MAP: MapSize = { width: MAP_CONFIG.width, height: MAP_CONFIG.height };
const REFERENCE_VIEWPORTS: readonly Viewport[] = [
  { width: 852, height: 393 },
  { width: 780, height: 360 },
];

/** Records every canvas call (method name + args) of a fake 2D context. */
function recordingCtx(calls: Array<{ readonly fn: string; readonly args: readonly unknown[] }>): CanvasRenderingContext2D {
  return new Proxy({} as Record<string, unknown>, {
    get: (_t, prop) =>
      prop === 'canvas'
        ? {}
        : (...args: unknown[]) => {
            calls.push({ fn: String(prop), args });
          },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
}

const projectionAt = (px: number): Projection => ({
  tileToScreen: (x, y) => ({ sx: x * px, sy: y * px }),
  screenToTile: (sx, sy) => ({ x: sx / px, y: sy / px }),
  lengthToScreen: (t) => t * px,
});

const LOOK: ColonistLook = colonistLookFixture();

describe('ARCH-16 LOD: strategic overview uses the simplified visual registry', () => {
  it('lodForZoom: simple strictly below lod.simpleBelowZoom, detailed otherwise (presets included)', () => {
    const z = view.lod.simpleBelowZoom;
    expect(lodForZoom(z, view)).toBe('detailed');
    expect(lodForZoom(z - 0.01, view)).toBe('simple');
    expect(lodForZoom(view.minZoom, view)).toBe('simple');
    expect(lodForZoom(view.maxZoom, view)).toBe('detailed');
    for (const vp of REFERENCE_VIEWPORTS) {
      expect(lodForZoom(presetZoom('strategic', GAME_MAP, vp, view), view)).toBe('simple');
      expect(lodForZoom(presetZoom('base', GAME_MAP, vp, view), view)).toBe('detailed');
      expect(lodForZoom(presetZoom('tactical', GAME_MAP, vp, view), view)).toBe('detailed');
    }
  });

  it('one registry per LOD level; detailed is the existing VISUALS; simple is a different, complete registry', () => {
    expect(Object.keys(VISUALS_BY_LOD).sort()).toEqual([...LOD_LEVELS].sort());
    expect(VISUALS_BY_LOD.detailed).toBe(VISUALS);
    const simple = VISUALS_BY_LOD.simple;
    expect(simple).not.toBe(VISUALS);
    for (const id of TILE_OBJECT_IDS) expect(typeof simple.objects[id]).toBe('function');
    expect(Object.keys(simple.objects).sort()).toEqual([...TILE_OBJECT_IDS].sort());
    expect(typeof simple.orbitalBeamNode).toBe('function');
    expect(Object.keys(simple).sort()).toEqual(Object.keys(VISUALS).sort());
  });

  it('ARCH-18 both registries draw exactly the building-layer kinds of buildConfig', () => {
    expect(BUILDING_KINDS.length).toBeGreaterThan(0);
    for (const registry of [VISUALS_BY_LOD.detailed, VISUALS_BY_LOD.simple]) {
      expect(Object.keys(registry.buildings).sort()).toEqual([...BUILDING_KINDS].sort());
      for (const kind of BUILDING_KINDS) expect(typeof registry.buildings[kind]).toBe('function');
    }
  });

  it('simple visuals draw every entity without text, and a colonist dot keeps the minimum on-screen radius', () => {
    // The smallest strategic zoom of the reference viewports (780 px wide).
    const px = Math.min(...REFERENCE_VIEWPORTS.map((vp) => presetZoom('strategic', GAME_MAP, vp, view)));
    const calls: Array<{ readonly fn: string; readonly args: readonly unknown[] }> = [];
    const env: DrawEnv = { ctx: recordingCtx(calls), projection: projectionAt(px), timeMs: 0 };
    const s = VISUALS_BY_LOD.simple;
    s.terrain.soil(env, 1, 1);
    s.terrain.rockFloor(env, 2, 1);
    for (const id of TILE_OBJECT_IDS) s.objects[id](env, 3, 3);
    s.orbitalBeamNode(env, 12, 12, MAP_CONFIG.orbitalBeamNodes.size.w, MAP_CONFIG.orbitalBeamNodes.size.h);
    BUILDING_KINDS.forEach((kind, k) => must(s.buildings[kind])(env, 4 + k, 5));
    s.floor(env, 6, 4);
    s.groundItem(env, 7, 4, 'wood', 10);
    s.roof(env, 8, 4);
    s.blueprint(env, 9, 4, 'wall', 0.5);
    s.designation.chop(env, 10, 4);
    s.preview(env, 11, 4, true);
    s.path(env, [
      { x: 1.5, y: 1.5 },
      { x: 4.5, y: 1.5 },
    ]);
    s.selection(env, { x: 2.5, y: 2.5 });
    expect(calls.some((c) => c.fn === 'fillText' || c.fn === 'strokeText')).toBe(false);

    calls.length = 0;
    s.colonist(env, { x: 5.5, y: 5.5 }, LOOK);
    const arcs = calls.filter((c) => c.fn === 'arc');
    expect(arcs.length).toBeGreaterThan(0);
    const maxRadius = Math.max(...arcs.map((c) => c.args[2] as number));
    expect(maxRadius).toBeGreaterThanOrEqual(view.lod.unitMinRadiusPx);
  });
});

describe('PR-2.5B-1 simplified (strategic) registry: v4.0 Simple LOD shapes and colours (master DB "Simple LOD" column)', () => {
  const simple = VISUALS_BY_LOD.simple;
  const PX = 8;
  const X0 = 10;
  const Y0 = 20;
  const ALL_EDGES: ZoneEdgeMask = { top: true, right: true, bottom: true, left: true };

  it('B-01~B-03 facilities: one flat block of the kind colour over the rotated footprint, whatever the state', () => {
    const looks: readonly Partial<FacilityLook>[] = [{}, { enabled: false }, { overdrive: true }, { broken: true }, { working: true }];
    for (const kind of BUILDING_KIND_IDS) {
      for (const rotation of ROTATIONS) {
        const size = BUILD_CONFIG.buildings[kind].size;
        const w = rotation % 2 === 1 ? size.h : size.w;
        const h = rotation % 2 === 1 ? size.w : size.h;
        for (const over of looks) {
          const look: FacilityLook = {
            rotation,
            enabled: true,
            powered: true,
            shed: false,
            broken: false,
            overdrive: false,
            fillRatio: null,
            working: false,
            ...over,
          };
          const calls = record(PX, (env) => simple.facility(env, X0, Y0, w, h, kind, look));
          const label = `${kind} r${rotation} ${JSON.stringify(over)}`;
          expectArtInvariants(calls, label);
          const box = screenBox(PX, X0, Y0, w, h);
          expect(paintedShapes(calls), label).toEqual([
            { op: 'fill', colour: FACILITY_SIMPLE_COLOURS[kind], alpha: 1, dash: [], prims: [{ kind: 'rect', x: box.x0, y: box.y0, w: w * PX, h: h * PX }] },
          ]);
        }
      }
    }
  });

  it('B-04a~e natural objects: one full-tile block of the object colour', () => {
    for (const id of TILE_OBJECT_IDS) {
      if (id === 'shelterHatch') continue;
      const calls = record(PX, (env) => simple.objects[id](env, X0, Y0));
      expectArtInvariants(calls, id);
      const box = screenBox(PX, X0, Y0, 1, 1);
      expect(paintedShapes(calls), id).toEqual([
        { op: 'fill', colour: OBJECT_SIMPLE_COLOURS[id], alpha: 1, dash: [], prims: [{ kind: 'rect', x: box.x0, y: box.y0, w: PX, h: PX }] },
      ]);
    }
  });

  it('B-04h shelter hatch: a centred circle (hatchTop) + a square amber LED of art.simpleHatchLedPx, inside the tile', () => {
    for (const px of [5, PX]) {
      const calls = record(px, (env) => simple.objects.shelterHatch(env, X0, Y0));
      expectArtInvariants(calls, `hatch px${px}`);
      expectInsideBox(calls, screenBox(px, X0, Y0, 1, 1), `hatch px${px}`);
      const shapes = paintedShapes(calls);
      const circle = shapes.find((s) => s.op === 'fill' && s.colour === PALETTE.hatchTop);
      const arc = circle?.prims.find((p) => p.kind === 'arc');
      expect(arc, `px${px} circle`).toBeDefined();
      if (arc?.kind === 'arc') {
        expect(arc.cx).toBeCloseTo((X0 + 0.5) * px + OFFSET_X, 9);
        expect(arc.cy).toBeCloseTo((Y0 + 0.5) * px + OFFSET_Y, 9);
        expect(arc.r).toBeGreaterThan(0);
        expect(arc.r).toBeLessThanOrEqual(px / 2);
      }
      const led = shapes.find((s) => s.op === 'fill' && s.colour === PALETTE.amberGlow);
      const square = led?.prims[0];
      expect(square?.kind, `px${px} LED`).toBe('rect');
      if (square?.kind === 'rect') {
        expect(square.w).toBeCloseTo(VIEW_CONFIG.art.simpleHatchLedPx, 9);
        expect(square.h).toBeCloseTo(VIEW_CONFIG.art.simpleHatchLedPx, 9);
      }
    }
  });

  it('B-04i orbital beam node: one square pad block over the footprint + one centred core circle, no text', () => {
    const { w: W2, h: H2 } = MAP_CONFIG.orbitalBeamNodes.size;
    for (const [w, h] of [[W2, H2], [1, 1]] as const) {
      const calls = record(6, (env) => simple.orbitalBeamNode(env, X0, Y0, w, h));
      const label = `node ${w}x${h}`;
      expectArtInvariants(calls, label);
      expectInsideBox(calls, screenBox(6, X0, Y0, w, h), label);
      const shapes = paintedShapes(calls);
      expect(shapes, label).toHaveLength(2);
      const box = screenBox(6, X0, Y0, w, h);
      expect(shapes[0], label).toMatchObject({
        op: 'fill',
        colour: PALETTE.beamSimplePad,
        prims: [{ kind: 'rect', x: box.x0, y: box.y0, w: w * 6, h: h * 6 }],
      });
      expect(shapes[1]?.colour, label).toBe(PALETTE.beamSimpleCore);
      const core = shapes[1]?.prims[0];
      expect(core?.kind, label).toBe('arc');
      if (core?.kind === 'arc') {
        expect(core.cx).toBeCloseTo((box.x0 + box.x1) / 2, 9);
        expect(core.cy).toBeCloseTo((box.y0 + box.y1) / 2, 9);
        expect(core.r).toBeGreaterThan(0);
        expect(core.r).toBeLessThanOrEqual((Math.min(w, h) * 6) / 2);
      }
    }
  });

  it('B-04f/g ripe crops: a centred s/2 marker of the crop colour', () => {
    for (const crop of GROWING_CROP_IDS) {
      const calls = record(PX, (env) => simple.crop(env, X0, Y0, crop, 1, 0));
      const box = screenBox(PX, X0, Y0, 1, 1);
      const shapes = paintedShapes(calls);
      expect(shapes[0], crop).toEqual({
        op: 'fill',
        colour: CROP_SIMPLE_COLOURS[crop],
        alpha: 1,
        dash: [],
        prims: [{ kind: 'rect', x: box.x0 + PX / 4, y: box.y0 + PX / 4, w: PX / 2, h: PX / 2 }],
      });
    }
  });

  it('B-06 ground items: a centred s/2 square marker in the colour of the item group (6 groups)', () => {
    for (const item of ITEM_KIND_IDS) {
      const calls = record(PX, (env) => simple.groundItem(env, X0, Y0, item, 10));
      expectArtInvariants(calls, item);
      const box = screenBox(PX, X0, Y0, 1, 1);
      expect(paintedShapes(calls), item).toEqual([
        {
          op: 'fill',
          colour: RESOURCE_GROUP_SIMPLE_COLOURS[GROUND_RESOURCE_GROUP_BY_ITEM[item]],
          alpha: 1,
          dash: [],
          prims: [{ kind: 'rect', x: box.x0 + PX / 4, y: box.y0 + PX / 4, w: PX / 2, h: PX / 2 }],
        },
      ]);
    }
  });

  it('B-08 wall / door: one full-tile block of wallTop / doorTop', () => {
    for (const [kind, colour] of [
      ['wall', PALETTE.wallTop],
      ['door', PALETTE.doorTop],
    ] as const) {
      const box = screenBox(PX, X0, Y0, 1, 1);
      const calls = record(PX, (env) => must(simple.buildings[kind])(env, X0, Y0));
      expect(paintedShapes(calls), kind).toEqual([
        { op: 'fill', colour, alpha: 1, dash: [], prims: [{ kind: 'rect', x: box.x0, y: box.y0, w: PX, h: PX }] },
      ]);
    }
  });

  it('B-07 zones: the low-saturation face fill only — never a border, at any zoom and with every edge outer', () => {
    const cases: ReadonlyArray<readonly [ZoneKind, StockpilePriority | null, GrowingCropId | null]> = [
      ...STOCKPILE_PRIORITIES.map((p) => ['stockpile', p, null] as const),
      ['growing', null, 'rice'],
      ['growing', null, 'sweetPotato'],
      ['growing', null, null],
    ];
    for (const [zone, priority, crop] of cases) {
      for (const px of [PX, 40]) {
        const calls = record(px, (env) => simple.lens.zoneTile(env, X0, Y0, zone, priority, crop, ALL_EDGES));
        const box = screenBox(px, X0, Y0, 1, 1);
        expect(paintedShapes(calls), `${zone}/${priority}/${crop} px${px}`).toEqual([
          { op: 'fill', colour: zoneFill(zone, priority, crop), alpha: 1, dash: [], prims: [{ kind: 'rect', x: box.x0, y: box.y0, w: px, h: px }] },
        ]);
      }
    }
  });

  it('B-05 colonist (active): a shirt-coloured body circle at p of radius max(simpleR * s, unitMinRadiusPx) + a two-tone head inside it', () => {
    for (const bodyType of BODY_TYPE_IDS) {
      for (const headgear of HEADGEAR_IDS) {
        for (const px of [4.5, 5, PX, 9.99]) {
          const a = appearanceFixture({ bodyType, headgear });
          const calls = record(px, (env) => simple.colonist(env, { x: X0 + 0.5, y: Y0 + 0.5 }, colonistLookFixture({ appearance: a })));
          const label = `${bodyType}/${headgear} px${px}`;
          expectArtInvariants(calls, label);
          const R = Math.max(BODY_TYPES[bodyType].simpleR * px, view.lod.unitMinRadiusPx);
          const cx = (X0 + 0.5) * px + OFFSET_X;
          const cy = (Y0 + 0.5) * px + OFFSET_Y;
          const shapes = paintedShapes(calls);
          // The body: the first fill, one circle of the shirt colour.
          expect(shapes[0]?.colour, label).toBe(a.shirtColour);
          const body = shapes[0]?.prims[0];
          expect(body?.kind, label).toBe('arc');
          if (body?.kind === 'arc') {
            expect(body.r, label).toBeCloseTo(R, 9);
            expect(body.cx, label).toBeCloseTo(cx, 9);
            expect(body.cy, label).toBeCloseTo(cy, 9);
          }
          // The two-tone head: skin + (hat colour for a hat, else hair colour), every part inside the body circle.
          const top = HAT_HEADGEAR_IDS.includes(headgear) ? a.hatColour : a.hairColour;
          const rest = shapes.slice(1);
          expect(rest.some((sh) => sh.op === 'fill' && sh.colour === a.skinColour), `${label}: skin`).toBe(true);
          expect(rest.some((sh) => sh.op === 'fill' && sh.colour === top), `${label}: hair / hat`).toBe(true);
          for (const sh of rest) {
            for (const prim of sh.prims) {
              if (prim.kind !== 'arc') continue;
              expect(Math.hypot(prim.cx - cx, prim.cy - cy) + prim.r, `${label}: head inside the body`).toBeLessThanOrEqual(R + 1e-6);
            }
          }
        }
      }
    }
  });

  it('B-05 colonist radii: bulky > standard = tall > slim = petite (above the minimum radius)', () => {
    const radius = (bodyType: (typeof BODY_TYPE_IDS)[number]): number => {
      const calls = record(9, (env) => simple.colonist(env, { x: 3.5, y: 3.5 }, colonistLookFixture({ appearance: appearanceFixture({ bodyType }) })));
      const body = paintedShapes(calls)[0]?.prims[0];
      return body?.kind === 'arc' ? body.r : NaN;
    };
    expect(radius('bulky')).toBeGreaterThan(radius('standard'));
    expect(radius('standard')).toBeCloseTo(radius('tall'), 9);
    expect(radius('standard')).toBeGreaterThan(radius('slim'));
    expect(radius('slim')).toBeCloseTo(radius('petite'), 9);
  });

  it('B-05 colonist (incapacitated / dead): one circle of PALETTE.incapacitated (#8B8B8B) / PALETTE.dead, never the shirt colour', () => {
    expect(PALETTE.incapacitated).toBe('#8B8B8B');
    for (const bodyType of BODY_TYPE_IDS) {
      for (const [life, colour] of [
        ['incapacitated', PALETTE.incapacitated],
        ['dead', PALETTE.dead],
      ] as const) {
        const a = appearanceFixture({ bodyType });
        const calls = record(PX, (env) => simple.colonist(env, { x: X0 + 0.5, y: Y0 + 0.5 }, colonistLookFixture({ appearance: a, life })));
        const R = Math.max(BODY_TYPES[bodyType].simpleR * PX, view.lod.unitMinRadiusPx);
        expect(paintedShapes(calls), `${bodyType}/${life}`).toEqual([
          { op: 'fill', colour, alpha: 1, dash: [], prims: [{ kind: 'arc', cx: (X0 + 0.5) * PX + OFFSET_X, cy: (Y0 + 0.5) * PX + OFFSET_Y, r: R }] },
        ]);
      }
    }
  });

  it('B-05 colonist selected: the selection ring at twice the body radius', () => {
    for (const bodyType of BODY_TYPE_IDS) {
      const calls = record(PX, (env) =>
        simple.colonist(env, { x: X0 + 0.5, y: Y0 + 0.5 }, colonistLookFixture({ appearance: appearanceFixture({ bodyType }), selected: true })),
      );
      const R = Math.max(BODY_TYPES[bodyType].simpleR * PX, view.lod.unitMinRadiusPx);
      const ring = paintedShapes(calls).find((sh) => sh.op === 'stroke' && sh.colour === PALETTE.selection)?.prims[0];
      expect(ring?.kind, bodyType).toBe('arc');
      if (ring?.kind === 'arc') expect(ring.r, bodyType).toBeCloseTo(2 * R, 9);
    }
  });

  it('B-05 the simplified registry draws no colonist shadow (Layer 3 is detailed-only)', () => {
    const calls = record(PX, (env) => simple.shadow.colonist(env, { x: X0 + 0.5, y: Y0 + 0.5 }, colonistLookFixture()));
    expect(calls).toEqual([]);
  });

  it('the detailed and simplified registries stay separate objects for every PR-2.5B-1 drawer', () => {
    expect(simple.facility).not.toBe(VISUALS.facility);
    expect(simple.orbitalBeamNode).not.toBe(VISUALS.orbitalBeamNode);
    expect(simple.objects.shelterHatch).not.toBe(VISUALS.objects.shelterHatch);
    expect(simple.groundItem).not.toBe(VISUALS.groundItem);
    expect(simple.lens.zoneTile).not.toBe(VISUALS.lens.zoneTile);
  });
});
