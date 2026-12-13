/**
 * CoC build UI (director 2026-12-13) — screen geometry of the build handles and the support-aim label (ARCH-16).
 *
 * One source of truth for where the arrow handles are DRAWN and where a press HITS them: the renderer and the app's
 * pointer routing both call these pure functions with the same Projection. Arrows are screen-fixed (CSS px, zoom
 * independent); their positions follow the tiles through the Projection only (no tile-size multiplication here).
 */

import type { TilePos } from '../sim/map/types';
import type {
  Dir4,
  HandleHit,
  HandleSpec,
  OverlayState,
  Projection,
  ScreenArrow,
  ScreenPoint,
  Viewport,
} from './types';
import { DIR4 } from './types';

/** Tile step of each screen direction (the grid is screen-aligned: up = -y). */
export const DIR4_STEP: Readonly<Record<Dir4, { readonly dx: number; readonly dy: number }>> = {
  up: { dx: 0, dy: -1 },
  right: { dx: 1, dy: 0 },
  down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
};

/** Tile rectangle (top-left x, y; size w x h in tiles). */
export interface TileRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface ScreenBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

function screenBox(projection: Projection, rect: TileRect): ScreenBox {
  const a = projection.tileToScreen(rect.x, rect.y);
  const b = projection.tileToScreen(rect.x + rect.w, rect.y + rect.h);
  return {
    left: Math.min(a.sx, b.sx),
    top: Math.min(a.sy, b.sy),
    right: Math.max(a.sx, b.sx),
    bottom: Math.max(a.sy, b.sy),
  };
}

/**
 * The 4 arrow handles of a tile rectangle: each centred on the middle of one side, pushed outward by
 * `gapPx + arrowPx / 2` (so the arrow's near end sits `gapPx` off the edge). Order: up, right, down, left.
 */
export function rectArrows(projection: Projection, rect: TileRect, spec: HandleSpec): ScreenArrow[] {
  const box = screenBox(projection, rect);
  const cx = (box.left + box.right) / 2;
  const cy = (box.top + box.bottom) / 2;
  const push = spec.gapPx + spec.arrowPx / 2;
  return DIR4.map((dir): ScreenArrow => {
    switch (dir) {
      case 'up':
        return { dir, sx: cx, sy: box.top - push };
      case 'right':
        return { dir, sx: box.right + push, sy: cy };
      case 'down':
        return { dir, sx: cx, sy: box.bottom + push };
      case 'left':
        return { dir, sx: box.left - push, sy: cy };
    }
  });
}

/** Screen point inside the tile rectangle (edges included). */
export function hitRect(projection: Projection, rect: TileRect, sx: number, sy: number): boolean {
  const box = screenBox(projection, rect);
  return sx >= box.left && sx <= box.right && sy >= box.top && sy <= box.bottom;
}

/**
 * The arrow whose square hit box (side spec.hitPx, centred on the arrow) contains the point; overlapping boxes go to
 * the nearest arrow centre (ties: DIR4 order). null = none.
 */
export function hitArrow(arrows: readonly ScreenArrow[], sx: number, sy: number, spec: HandleSpec): Dir4 | null {
  const half = spec.hitPx / 2;
  let best: Dir4 | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const arrow of arrows) {
    const dx = Math.abs(sx - arrow.sx);
    const dy = Math.abs(sy - arrow.sy);
    if (dx > half || dy > half) continue;
    const dist = Math.hypot(dx, dy);
    if (dist < bestDist) {
      bestDist = dist;
      best = arrow.dir;
    }
  }
  return best;
}

/** Arrow handles of the overlay's placement ghost ('move') and line handle ('extend'), in draw order. */
export function overlayArrows(
  overlay: Pick<OverlayState, 'placement' | 'lineHandle'>,
  projection: Projection,
  spec: HandleSpec,
): { readonly move: readonly ScreenArrow[]; readonly extend: readonly ScreenArrow[] } {
  const p = overlay.placement;
  const t = overlay.lineHandle;
  return {
    move: p === null ? [] : rectArrows(projection, { x: p.x, y: p.y, w: p.w, h: p.h }, spec),
    extend: t === null ? [] : rectArrows(projection, { x: t.x, y: t.y, w: 1, h: 1 }, spec),
  };
}

/**
 * What a press at (sx, sy) lands on, by priority:
 * 1. the placement ghost's footprint ('placementBody': a drag moves it, a tap does nothing);
 * 2. a placement move arrow ('placementArrow': a drag moves it, a tap nudges one tile that way);
 * 3. a line handle arrow ('lineArrow': a drag extends the line on that axis, a tap adds one tile) — never on the
 *    handle tile itself, so tapping that tile still toggles it like any other tile.
 * null = none (the press keeps its normal pan / paint / tap behaviour).
 */
export function handleHitTest(
  overlay: Pick<OverlayState, 'placement' | 'lineHandle'>,
  projection: Projection,
  sx: number,
  sy: number,
  spec: HandleSpec,
): HandleHit | null {
  const p = overlay.placement;
  if (p !== null) {
    const rect = { x: p.x, y: p.y, w: p.w, h: p.h };
    if (hitRect(projection, rect, sx, sy)) return { kind: 'placementBody' };
    const dir = hitArrow(rectArrows(projection, rect, spec), sx, sy, spec);
    if (dir !== null) return { kind: 'placementArrow', dir };
  }
  const t = overlay.lineHandle;
  if (t !== null) {
    const rect = { x: t.x, y: t.y, w: 1, h: 1 };
    if (hitRect(projection, rect, sx, sy)) return null;
    const dir = hitArrow(rectArrows(projection, rect, spec), sx, sy, spec);
    if (dir !== null) return { kind: 'lineArrow', dir };
  }
  return null;
}

/** Tile of the line handle stepped `n` tiles toward `dir`. */
export function stepTile(tile: TilePos, dir: Dir4, n: number): TilePos {
  const step = DIR4_STEP[dir];
  return { x: tile.x + step.dx * n, y: tile.y + step.dy * n };
}

/**
 * Top-left of the support-aim label box (w x h CSS px): centred above `anchor` (the ring's top point) with its bottom
 * edge `gapPx` above it, then pushed back inside the viewport keeping `marginPx` from every edge (a box wider / taller
 * than the room left is pinned to the left / top margin).
 */
export function placeAimLabel(
  anchor: ScreenPoint,
  size: { readonly w: number; readonly h: number },
  viewport: Viewport,
  gapPx: number,
  marginPx: number,
): ScreenPoint {
  const rawX = anchor.sx - size.w / 2;
  const rawY = anchor.sy - gapPx - size.h;
  const maxX = viewport.width - marginPx - size.w;
  const maxY = viewport.height - marginPx - size.h;
  return {
    sx: Math.max(marginPx, Math.min(rawX, maxX)),
    sy: Math.max(marginPx, Math.min(rawY, maxY)),
  };
}
