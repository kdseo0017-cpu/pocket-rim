/**
 * PR-2.5B-2 (B-05 v3.4 composite colonist, ART_PIPELINE v4.0 §3 이원화 외곽선 · 이중 그림자 금지 · 기존 유닛 상태 보존):
 * the detailed colonist drawer (VISUALS.colonist) and its Layer 3 shadow (VISUALS.shadow.colonist). The contract is the
 * doc of VisualRegistry.colonist / shadow.colonist in src/render/types.ts; proportions come from BODY_TYPES, colours from
 * palette.ts, thresholds from VIEW_CONFIG.art.
 */

import { describe, expect, it } from 'vitest';
import { VIEW_CONFIG } from '../data/viewConfig';
import { ITEM_KIND_IDS } from '../sim/items/types';
import {
  appearanceFixture,
  colonistLookFixture,
  expectArtInvariants,
  expectInsideBox,
  fullSignature,
  geometrySignature,
  OFFSET_X,
  OFFSET_Y,
  paintedColours,
  paintedShapes,
  record,
  shapesExtent,
  strokeWidthsOf,
} from './testHelpers';
import type { Box, CtxCall, Shape } from './testHelpers';
import {
  BODY_TYPE_IDS,
  BODY_TYPES,
  COLONIST_ACCESSORY_IDS,
  COLONIST_TOOL_IDS,
  COLONIST_TRAIT_IDS,
  HEADGEAR_IDS,
  OUTFIT_IDS,
} from './types';
import type { BodyTypeId, ColonistActivity, ColonistLook, MoodEmote } from './types';
import { VISUALS } from './visuals';
import { PALETTE, RESOURCE_COLOURS } from './visuals/palette';
import type { LifeState } from '../sim/world/types';

const art = VIEW_CONFIG.art;
const POS = { x: 10.5, y: 20.5 };
const PX = 32;

const screenOf = (px: number): { x: number; y: number } => ({ x: POS.x * px + OFFSET_X, y: POS.y * px + OFFSET_Y });
const draw = (look: ColonistLook, px = PX, timeMs = 0): CtxCall[] => record(px, (env) => VISUALS.colonist(env, POS, look), timeMs);
const look = colonistLookFixture;
const appearance = appearanceFixture;

/** The unit box of the contract: [p.x - 0.8s, p.x + 0.8s] x [p.y - 1.3s, p.y + 0.7s]. */
function unitBox(px: number): Box {
  const p = screenOf(px);
  return { x0: p.x - 0.8 * px, y0: p.y - 1.3 * px, x1: p.x + 0.8 * px, y1: p.y + 0.7 * px };
}

const shapesIn = (calls: readonly CtxCall[], colours: readonly string[]): Shape[] =>
  paintedShapes(calls).filter((s) => typeof s.colour === 'string' && colours.includes(s.colour));
const paints = (calls: readonly CtxCall[], colours: readonly string[]): boolean => shapesIn(calls, colours).length > 0;

const EMOTE_TOKENS = [PALETTE.emoteBubble, PALETTE.emoteHappy, PALETTE.emoteTired, PALETTE.emoteAlert];
const TOOL_TOKENS = [PALETTE.toolHandle, PALETTE.toolMetal, PALETTE.toolMetalDark, PALETTE.toolCan];
const THERMAL_TOKENS = [PALETTE.unitBreath, PALETTE.unitBlush, PALETTE.unitSweat];
/**
 * The week-1 colonist tokens: `colonist` stays in PALETTE (StartSetup, D-02); colonistOutline '#ffffff' / lifeMark
 * '#d63b3b' are retired from PALETTE in phase 2 (visuals.test.ts), so their former values are pinned here as literals.
 */
const LEGACY_TOKENS: readonly string[] = ['#ffffff', '#d63b3b', ...PALETTE.colonist];
const MOOD_MARK: Readonly<Record<Exclude<MoodEmote, 'calm'>, string>> = {
  happy: PALETTE.emoteHappy,
  tired: PALETTE.emoteTired,
  alert: PALETTE.emoteAlert,
};

/** Sample times over 4000 ms, outside the fixture blink window [2000, 2125). */
const SAMPLES: readonly number[] = Array.from({ length: 80 }, (_, i) => i * 50).filter((t) => t < 2000 || t >= 2125);

/** The filled arc of `colour` with radius r (the head circle), or undefined. */
function arcOf(calls: readonly CtxCall[], colour: string, r: number): { cx: number; cy: number; r: number } | undefined {
  for (const shape of shapesIn(calls, [colour])) {
    if (shape.op !== 'fill') continue;
    for (const p of shape.prims) if (p.kind === 'arc' && Math.abs(p.r - r) < 1e-6) return p;
  }
  return undefined;
}

function lineCount(shapes: readonly Shape[]): number {
  return shapes.filter((s) => s.op === 'stroke').reduce((n, s) => n + s.prims.filter((p) => p.kind === 'line').length, 0);
}

describe('PR-2.5B-2 detailed colonist: invariants over every appearance / state combination', () => {
  const LIVES: readonly LifeState[] = ['active', 'incapacitated', 'dead'];
  const ACTIVITIES: readonly ColonistActivity[] = ['idle', 'moving', 'working', 'hauling'];

  function check(l: ColonistLook, label: string, px = PX, t = 0): void {
    const calls = draw(l, px, t);
    expectArtInvariants(calls, label);
    expectInsideBox(calls, unitBox(px), label);
    const colours = paintedColours(calls);
    // Layer 3 draws the one shadow (no double shadow); the week-1 tokens are gone.
    expect(colours.has(PALETTE.shadow), `${label}: own shadow`).toBe(false);
    for (const legacy of LEGACY_TOKENS) expect(colours.has(legacy), `${label}: legacy ${legacy}`).toBe(false);
  }

  it('body type x outfit x headgear: palette only, no text / images / gradients / transforms / blur, inside the unit box', () => {
    for (const bodyType of BODY_TYPE_IDS) {
      for (const outfit of OUTFIT_IDS) {
        for (const headgear of HEADGEAR_IDS) {
          check(look({ appearance: appearance({ bodyType, outfit, headgear }) }), `${bodyType}/${outfit}/${headgear}`);
        }
      }
    }
  });

  it('body type x accessory x trait x life x activity (carrying wood, working with its tool, moving on soil)', () => {
    for (const bodyType of BODY_TYPE_IDS) {
      for (const accessory of [null, ...COLONIST_ACCESSORY_IDS]) {
        for (const trait of [null, ...COLONIST_TRAIT_IDS]) {
          for (const life of LIVES) {
            for (const activity of ACTIVITIES) {
              const l = look({
                appearance: appearance({ bodyType, accessory, trait }),
                life,
                activity,
                carrying: activity === 'hauling' ? 'wood' : null,
                tool: activity === 'working' && life === 'active' ? 'pickaxe' : null,
                onSoil: true,
              });
              check(l, `${bodyType}/${accessory}/${trait}/${life}/${activity}`);
            }
          }
        }
      }
    }
  });

  it('thermal x mood x facing x tool x zoom x time', () => {
    for (const bodyType of BODY_TYPE_IDS) {
      for (const thermal of ['cold', 'comfort', 'hot'] as const) {
        for (const moodEmote of ['calm', 'happy', 'tired', 'alert'] as const) {
          for (const facing of [-1, 1] as const) {
            for (const tool of COLONIST_TOOL_IDS) {
              const l = look({ appearance: appearance({ bodyType, tool }), thermal, moodEmote, facing, activity: 'working', tool });
              for (const px of [10, 64]) {
                for (const t of [0, 2050]) check(l, `${bodyType}/${thermal}/${moodEmote}/${facing}/${tool} px${px} t${t}`, px, t);
              }
            }
          }
        }
      }
    }
  });
});

describe('PR-2.5B-2 detailed colonist: B-05 body proportions (BODY_TYPES x s)', () => {
  it('head: a skin-coloured circle of radius headR * s centred at (p.x, p.y + headY * s), both facings', () => {
    for (const bodyType of BODY_TYPE_IDS) {
      const body = BODY_TYPES[bodyType];
      for (const px of [20, PX]) {
        for (const facing of [-1, 1] as const) {
          const a = appearance({ bodyType });
          const calls = draw(look({ appearance: a, facing }), px);
          const head = arcOf(calls, a.skinColour, body.headR * px);
          const label = `${bodyType} px${px} facing ${facing}`;
          expect(head, `${label}: head circle`).toBeDefined();
          if (head === undefined) continue;
          const p = screenOf(px);
          expect(head.cx, label).toBeCloseTo(p.x, 6);
          expect(head.cy, label).toBeCloseTo(p.y + body.headY * px, 6);
        }
      }
    }
  });

  it('torso: the shirt-coloured extent is bodyW * s wide (up to the sleeves) and ordered bulky > standard > tall > petite > slim', () => {
    const widths = new Map<BodyTypeId, number>();
    for (const bodyType of BODY_TYPE_IDS) {
      const body = BODY_TYPES[bodyType];
      const a = appearance({ bodyType, outfit: 'crewneck' });
      const extent = shapesExtent(shapesIn(draw(look({ appearance: a })), [a.shirtColour, a.shirtShade]));
      expect(extent, bodyType).not.toBeNull();
      if (extent === null) continue;
      const width = extent.x1 - extent.x0;
      widths.set(bodyType, width);
      expect(width, `${bodyType} >= bodyW`).toBeGreaterThanOrEqual(body.bodyW * PX - 0.02 * PX);
      expect(width, `${bodyType} <= bodyW + 2 armW`).toBeLessThanOrEqual((body.bodyW + 2 * body.armW) * PX + 0.02 * PX);
    }
    const order: readonly BodyTypeId[] = ['bulky', 'standard', 'tall', 'petite', 'slim'];
    for (let i = 1; i < order.length; i++) {
      expect(widths.get(order[i - 1] as BodyTypeId), `${order[i - 1]} > ${order[i]}`).toBeGreaterThan(widths.get(order[i] as BodyTypeId) ?? Infinity);
    }
  });

  it('the five body types are five different drawings', () => {
    const sigs = BODY_TYPE_IDS.map((bodyType) => geometrySignature(draw(look({ appearance: appearance({ bodyType, outfit: 'crewneck', headgear: 'short' }) }))));
    expect(new Set(sigs).size).toBe(BODY_TYPE_IDS.length);
  });
});

describe('PR-2.5B-2 detailed colonist: #2A211C outline, dot eyes, ID-hash blink', () => {
  it('outline: PALETTE.unitOutline strokes, every lineWidth within [unitOutlineMinPx, unitOutlineMaxPx] at every detailed zoom', () => {
    for (const bodyType of BODY_TYPE_IDS) {
      for (const px of [10, 14, 20, PX, 64]) {
        const widths = strokeWidthsOf(draw(look({ appearance: appearance({ bodyType }) }), px), PALETTE.unitOutline);
        const label = `${bodyType} px${px}`;
        expect(widths.length, `${label}: outlined`).toBeGreaterThan(0);
        for (const w of widths) {
          expect(w, label).toBeGreaterThanOrEqual(art.unitOutlineMinPx - 1e-9);
          expect(w, label).toBeLessThanOrEqual(art.unitOutlineMaxPx + 1e-9);
        }
      }
    }
  });

  it('open eyes: two filled PALETTE.unitEye dots and no unitEye stroke', () => {
    for (const bodyType of BODY_TYPE_IDS) {
      for (const facing of [-1, 1] as const) {
        const shapes = shapesIn(draw(look({ appearance: appearance({ bodyType }), facing }), PX, 0), [PALETTE.unitEye]);
        const dots = shapes.filter((s) => s.op === 'fill').reduce((n, s) => n + s.prims.filter((p) => p.kind === 'arc' || p.kind === 'ellipse').length, 0);
        expect(dots, `${bodyType} ${facing}`).toBe(2);
        expect(shapes.some((s) => s.op === 'stroke'), `${bodyType} ${facing}`).toBe(false);
      }
    }
  });

  it('blink: eyes closed (unitEye strokes, no unitEye fill) exactly while ((t + offset) mod period) < blinkDurationMs', () => {
    const a = appearance({ blinkPeriodMs: 3333, blinkOffsetMs: 777 });
    for (let t = 0; t < 8000; t += 25) {
      const closed = (t + a.blinkOffsetMs) % a.blinkPeriodMs < art.blinkDurationMs;
      const shapes = shapesIn(draw(look({ appearance: a }), PX, t), [PALETTE.unitEye]);
      const fills = shapes.filter((s) => s.op === 'fill');
      expect(fills.length === 0, `t${t} closed=${closed}`).toBe(closed);
      if (closed) expect(lineCount(shapes), `t${t}: two closed-eye strokes`).toBeGreaterThanOrEqual(2);
    }
    // The fixture window: open at 0 / 1999 / 2125, closed at 2000 / 2124.
    const f = appearance();
    expect(shapesIn(draw(look({ appearance: f }), PX, 2000), [PALETTE.unitEye]).some((s) => s.op === 'fill')).toBe(false);
    expect(shapesIn(draw(look({ appearance: f }), PX, 2124), [PALETTE.unitEye]).some((s) => s.op === 'fill')).toBe(false);
    for (const t of [0, 1999, 2125]) {
      expect(shapesIn(draw(look({ appearance: f }), PX, t), [PALETTE.unitEye]).some((s) => s.op === 'fill'), `t${t}`).toBe(true);
    }
  });
});

describe('PR-2.5B-2 detailed colonist: week-1 states kept (life marks, hauling marker, working arc)', () => {
  it('active: paints the shirt colour; never PALETTE.incapacitated / dead / downMark', () => {
    const a = appearance();
    const colours = paintedColours(draw(look({ appearance: a })));
    expect(colours.has(a.shirtColour)).toBe(true);
    for (const token of [PALETTE.incapacitated, PALETTE.dead, PALETTE.downMark]) expect(colours.has(token), token).toBe(false);
  });

  it("incapacitated: PALETTE.incapacitated torso + a '+' of two downMark strokes; no shirt colour, emote, tool or thermal effect", () => {
    for (const bodyType of BODY_TYPE_IDS) {
      const a = appearance({ bodyType });
      for (const t of SAMPLES) {
        const calls = draw(
          look({ appearance: a, life: 'incapacitated', moodEmote: 'alert', thermal: 'cold', activity: 'working', tool: 'hammer' }),
          PX,
          t,
        );
        const colours = paintedColours(calls);
        const label = `${bodyType} t${t}`;
        expect(colours.has(PALETTE.incapacitated), label).toBe(true);
        expect(colours.has(a.shirtColour), label).toBe(false);
        expect(lineCount(shapesIn(calls, [PALETTE.downMark])), label).toBeGreaterThanOrEqual(2);
        expect(paints(calls, EMOTE_TOKENS), `${label}: emote`).toBe(false);
        expect(paints(calls, TOOL_TOKENS), `${label}: tool`).toBe(false);
        expect(paints(calls, THERMAL_TOKENS), `${label}: thermal`).toBe(false);
      }
    }
  });

  it("dead: PALETTE.dead torso + an 'x' of two hazardBlack strokes; no shirt colour, emote, tool or thermal effect", () => {
    for (const bodyType of BODY_TYPE_IDS) {
      const a = appearance({ bodyType });
      for (const t of SAMPLES) {
        const calls = draw(look({ appearance: a, life: 'dead', moodEmote: 'happy', thermal: 'hot', tool: 'wrench' }), PX, t);
        const colours = paintedColours(calls);
        const label = `${bodyType} t${t}`;
        expect(colours.has(PALETTE.dead), label).toBe(true);
        expect(colours.has(a.shirtColour), label).toBe(false);
        expect(lineCount(shapesIn(calls, [PALETTE.hazardBlack])), label).toBeGreaterThanOrEqual(2);
        expect(paints(calls, EMOTE_TOKENS), `${label}: emote`).toBe(false);
        expect(paints(calls, TOOL_TOKENS), `${label}: tool`).toBe(false);
        expect(paints(calls, THERMAL_TOKENS), `${label}: thermal`).toBe(false);
      }
    }
  });

  it('hauling: a filled RESOURCE_COLOURS[item] square wholly above the top of the head, for every item and body type', () => {
    for (const bodyType of BODY_TYPE_IDS) {
      const body = BODY_TYPES[bodyType];
      const headTop = screenOf(PX).y + (body.headY - body.headR) * PX;
      for (const item of ITEM_KIND_IDS) {
        const calls = draw(look({ appearance: appearance({ bodyType }), activity: 'hauling', carrying: item }));
        const marker = shapesIn(calls, [RESOURCE_COLOURS[item]]).filter((s) => s.op === 'fill');
        const extent = shapesExtent(marker);
        expect(extent, `${bodyType}/${item}`).not.toBeNull();
        if (extent !== null) expect(extent.y1, `${bodyType}/${item} above the head`).toBeLessThanOrEqual(headTop + 1e-6);
      }
    }
  });

  it('working: the PALETTE.workingArc stroke arc spins with timeMs; idle has none', () => {
    const working = look({ activity: 'working', tool: 'hammer' });
    const arcs = (t: number): Shape[] => shapesIn(draw(working, PX, t), [PALETTE.workingArc]).filter((s) => s.op === 'stroke');
    expect(arcs(0).length).toBeGreaterThan(0);
    expect(fullSignature(draw(working, PX, 0))).not.toBe(fullSignature(draw(working, PX, 300)));
    expect(paints(draw(look()), [PALETTE.workingArc])).toBe(false);
  });
});

describe('PR-2.5B-2 detailed colonist: liveliness (job tools, foot dust, thermal, mood emotes, facing)', () => {
  it('job tool: only with look.tool, only at s >= toolMinTilePx, only in the PALETTE.tool* tokens; four distinct tools', () => {
    const sigs: string[] = [];
    for (const tool of COLONIST_TOOL_IDS) {
      const l = look({ appearance: appearance({ tool }), activity: 'working', tool });
      const at = draw(l, art.toolMinTilePx);
      expect(paints(at, TOOL_TOKENS), `${tool} at the threshold`).toBe(true);
      expect(paints(draw(l, art.toolMinTilePx - 0.01), TOOL_TOKENS), `${tool} below the threshold`).toBe(false);
      sigs.push(geometrySignature(draw(l, PX)));
    }
    expect(new Set(sigs).size).toBe(COLONIST_TOOL_IDS.length);
    // Working without a tool in the look (e.g. never derived): no tool tokens.
    expect(paints(draw(look({ activity: 'working', tool: null })), TOOL_TOKENS)).toBe(false);
    // Nothing else uses the tool tokens.
    expect(paints(draw(look({ appearance: appearance({ accessory: 'toolbelt' }) })), TOOL_TOKENS)).toBe(false);
  });

  it('foot dust: PALETTE.unitDust only while moving on soil at s >= footDustMinTilePx (at least once per 4000 ms)', () => {
    const dusty = (l: ColonistLook, px: number): boolean => SAMPLES.some((t) => paints(draw(l, px, t), [PALETTE.unitDust]));
    expect(dusty(look({ activity: 'moving', onSoil: true }), art.footDustMinTilePx)).toBe(true);
    expect(dusty(look({ activity: 'moving', onSoil: true }), 64)).toBe(true);
    expect(dusty(look({ activity: 'moving', onSoil: true }), art.footDustMinTilePx - 0.01)).toBe(false);
    expect(dusty(look({ activity: 'moving', onSoil: false }), PX)).toBe(false);
    expect(dusty(look({ activity: 'idle', onSoil: true }), PX)).toBe(false);
    expect(dusty(look({ activity: 'working', onSoil: true, tool: 'hammer' }), PX)).toBe(false);
  });

  it('cold: shiver (the head x moves with timeMs), breath and blush; never sweat', () => {
    const a = appearance();
    const r = BODY_TYPES[a.bodyType].headR * PX;
    const l = look({ appearance: a, thermal: 'cold' });
    const frames = SAMPLES.map((t) => draw(l, PX, t));
    const heads = new Set(frames.map((c) => Math.round((arcOf(c, a.skinColour, r)?.cx ?? NaN) * 1000)));
    expect(heads.size, 'shiver').toBeGreaterThan(1);
    expect(frames.some((c) => paints(c, [PALETTE.unitBreath])), 'breath').toBe(true);
    expect(frames.some((c) => paints(c, [PALETTE.unitBlush])), 'blush').toBe(true);
    expect(frames.some((c) => paints(c, [PALETTE.unitSweat])), 'sweat').toBe(false);
  });

  it('hot: sweat drops; never breath / blush', () => {
    const frames = SAMPLES.map((t) => draw(look({ thermal: 'hot' }), PX, t));
    expect(frames.some((c) => paints(c, [PALETTE.unitSweat]))).toBe(true);
    expect(frames.some((c) => paints(c, [PALETTE.unitBreath, PALETTE.unitBlush]))).toBe(false);
  });

  it('comfort + calm + idle: no thermal effect, no emote, and a still figure (same drawing at every non-blink time)', () => {
    for (const bodyType of BODY_TYPE_IDS) {
      const l = look({ appearance: appearance({ bodyType }) });
      const frames = SAMPLES.map((t) => draw(l, PX, t));
      expect(frames.some((c) => paints(c, THERMAL_TOKENS)), bodyType).toBe(false);
      expect(frames.some((c) => paints(c, EMOTE_TOKENS)), bodyType).toBe(false);
      expect(new Set(frames.map(fullSignature)).size, `${bodyType} still`).toBe(1);
    }
  });

  it('mood emotes: happy / tired / alert paint their own mark at least once per 4000 ms, never another mood mark', () => {
    for (const mood of ['happy', 'tired', 'alert'] as const) {
      for (const bodyType of BODY_TYPE_IDS) {
        const frames = SAMPLES.map((t) => draw(look({ appearance: appearance({ bodyType }), moodEmote: mood }), PX, t));
        const others = Object.entries(MOOD_MARK).filter(([m]) => m !== mood).map(([, c]) => c);
        expect(frames.some((c) => paints(c, [MOOD_MARK[mood]])), `${mood}/${bodyType}`).toBe(true);
        expect(frames.some((c) => paints(c, others)), `${mood}/${bodyType} other marks`).toBe(false);
      }
    }
  });

  it('facing: -1 mirrors the figure about p.x (extent mirrored, drawing different for an asymmetric look)', () => {
    const cases: readonly ColonistLook[] = [
      look(),
      look({ activity: 'working', tool: 'pickaxe', appearance: appearance({ tool: 'pickaxe', accessory: 'sling', trait: 'bandaid' }) }),
      look({ moodEmote: 'happy', appearance: appearance({ bodyType: 'tall', headgear: 'ponytail', accessory: 'patch' }) }),
    ];
    const p = screenOf(PX);
    cases.forEach((base, i) => {
      const right = shapesExtent(paintedShapes(draw({ ...base, facing: 1 })));
      const left = shapesExtent(paintedShapes(draw({ ...base, facing: -1 })));
      expect(right, `case ${i}`).not.toBeNull();
      expect(left, `case ${i}`).not.toBeNull();
      if (right === null || left === null) return;
      expect(left.x0, `case ${i} x0`).toBeCloseTo(2 * p.x - right.x1, 6);
      expect(left.x1, `case ${i} x1`).toBeCloseTo(2 * p.x - right.x0, 6);
      expect(left.y0, `case ${i} y0`).toBeCloseTo(right.y0, 6);
      expect(left.y1, `case ${i} y1`).toBeCloseTo(right.y1, 6);
    });
    const asym = cases[1] as ColonistLook;
    expect(geometrySignature(draw({ ...asym, facing: -1 }))).not.toBe(geometrySignature(draw({ ...asym, facing: 1 })));
  });
});

describe('PR-2.5B-2 Layer 3 colonist shadow (the one shadow, sized by body type)', () => {
  it('one PALETTE.shadow ellipse with rx = shadowRx * s and 0 < ry < rx, for every body type and life state', () => {
    for (const bodyType of BODY_TYPE_IDS) {
      for (const life of ['active', 'incapacitated', 'dead'] as const) {
        for (const px of [10, PX]) {
          const l = look({ appearance: appearance({ bodyType }), life });
          const calls = record(px, (env) => VISUALS.shadow.colonist(env, POS, l));
          const label = `${bodyType}/${life} px${px}`;
          expectArtInvariants(calls, label);
          const shapes = paintedShapes(calls);
          expect(shapes, label).toHaveLength(1);
          const shape = shapes[0];
          expect(shape?.op, label).toBe('fill');
          expect(shape?.colour, label).toBe(PALETTE.shadow);
          const prim = shape?.prims[0];
          expect(shape?.prims, label).toHaveLength(1);
          expect(prim?.kind, label).toBe('ellipse');
          if (prim?.kind === 'ellipse') {
            expect(prim.rx, label).toBeCloseTo(BODY_TYPES[bodyType].shadowRx * px, 6);
            expect(prim.ry, label).toBeGreaterThan(0);
            expect(prim.ry, label).toBeLessThan(prim.rx);
          }
        }
      }
    }
  });
});
