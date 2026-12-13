/**
 * CoC build UI (director 2026-12-13) handle geometry: placement move arrows / wall line handles around a footprint
 * (fixed screen size at any zoom), their >= 44 px hit boxes, the hit priority, and the aim label kept on screen.
 */
import { describe, expect, it } from 'vitest';
import { VIEW_CONFIG } from '../data/viewConfig';
import { handleHitTest, hitArrow, overlayArrows, placeAimLabel, rectArrows } from './handles';
import type { OverlayState, Projection } from './types';

const projectionAt = (px: number, ox = 0, oy = 0): Projection => ({
  tileToScreen: (x, y) => ({ sx: ox + x * px, sy: oy + y * px }),
  screenToTile: (sx, sy) => ({ x: (sx - ox) / px, y: (sy - oy) / px }),
  lengthToScreen: (t) => t * px,
});
const SPEC = VIEW_CONFIG.buildHandles;
const EMPTY: OverlayState = { preview: [], selectedColonistId: null, lens: null, placement: null, lineHandle: null, lineHighlight: [] };

describe('arrow positions', () => {
  it('one arrow per side, outside the footprint by gap + half the arrow, at the side midpoints (up, right, down, left)', () => {
    const p = projectionAt(20);
    const arrows = rectArrows(p, { x: 2, y: 3, w: 1, h: 2 }, SPEC);
    const push = SPEC.gapPx + SPEC.arrowPx / 2;
    expect(arrows).toEqual([
      { dir: 'up', sx: 50, sy: 60 - push },
      { dir: 'right', sx: 60 + push, sy: 80 },
      { dir: 'down', sx: 50, sy: 100 + push },
      { dir: 'left', sx: 40 - push, sy: 80 },
    ]);
  });

  it('the screen offset does not scale with zoom (fixed-size arrows)', () => {
    const push = SPEC.gapPx + SPEC.arrowPx / 2;
    for (const px of [8, 20, 64]) {
      const up = rectArrows(projectionAt(px), { x: 0, y: 0, w: 1, h: 1 }, SPEC)[0];
      expect(up?.sy).toBeCloseTo(-push, 9);
    }
  });

  it('the hit box is at least 44 CSS px (UX-16 touch target) and the arrow is ~20 px', () => {
    expect(SPEC.hitPx).toBeGreaterThanOrEqual(VIEW_CONFIG.hud.minTouchTargetPx);
    expect(SPEC.arrowPx).toBe(20);
  });
});

describe('hit testing', () => {
  const p = projectionAt(10);
  const placement = { kind: 'bed', x: 10, y: 10, w: 1, h: 2, rotation: 0, valid: true } as const;

  it('hitArrow: inside the square hit box of an arrow; outside it nothing', () => {
    const arrows = rectArrows(p, placement, SPEC);
    const right = arrows[1]!;
    expect(hitArrow(arrows, right.sx + SPEC.hitPx / 2 - 1, right.sy, SPEC)).toBe('right');
    expect(hitArrow(arrows, right.sx + SPEC.hitPx / 2 + 1, right.sy, SPEC)).toBeNull();
  });

  it('priority: placement body, then placement arrow; nothing placed = no hit', () => {
    const overlay: OverlayState = { ...EMPTY, placement };
    expect(handleHitTest(overlay, p, 105, 115, SPEC)).toEqual({ kind: 'placementBody' });
    const up = rectArrows(p, placement, SPEC)[0]!;
    expect(handleHitTest(overlay, p, up.sx, up.sy - 5, SPEC)).toEqual({ kind: 'placementArrow', dir: 'up' });
    expect(handleHitTest(EMPTY, p, 105, 115, SPEC)).toBeNull();
  });

  it('line handle arrows hit, but a press on the handle tile itself does not (it stays a normal tap / paint)', () => {
    const overlay: OverlayState = { ...EMPTY, lineHandle: { x: 20, y: 20 } };
    const arrows = overlayArrows(overlay, p, SPEC);
    expect(arrows.move).toEqual([]);
    expect(arrows.extend.map((a) => a.dir)).toEqual(['up', 'right', 'down', 'left']);
    const down = arrows.extend[2]!;
    expect(handleHitTest(overlay, p, down.sx, down.sy, SPEC)).toEqual({ kind: 'lineArrow', dir: 'down' });
    expect(handleHitTest(overlay, p, 205, 205, SPEC)).toBeNull();
    expect(handleHitTest(overlay, p, 400, 400, SPEC)).toBeNull();
  });
});

describe('aim label placement', () => {
  const vp = { width: 932, height: 430 };
  const size = { w: 120, h: 20 };
  const { gapPx, marginPx } = VIEW_CONFIG.aimLabel;

  it('centred above the ring top by the gap', () => {
    expect(placeAimLabel({ sx: 400, sy: 200 }, size, vp, gapPx, marginPx)).toEqual({ sx: 340, sy: 200 - gapPx - 20 });
  });

  it('pushed back inside the viewport on every side', () => {
    expect(placeAimLabel({ sx: 10, sy: 5 }, size, vp, gapPx, marginPx)).toEqual({ sx: marginPx, sy: marginPx });
    expect(placeAimLabel({ sx: 930, sy: 900 }, size, vp, gapPx, marginPx)).toEqual({
      sx: vp.width - marginPx - size.w,
      sy: vp.height - marginPx - size.h,
    });
  });

  it('a label wider than the viewport pins to the left margin', () => {
    expect(placeAimLabel({ sx: 400, sy: 200 }, { w: 2000, h: 20 }, vp, gapPx, marginPx).sx).toBe(marginPx);
  });
});
