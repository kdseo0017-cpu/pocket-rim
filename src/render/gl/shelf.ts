/**
 * Shelf rectangle allocator of the GL fallback cache page (pure state machine). Cells go left to right on the current
 * shelf; a cell that does not fit starts a new shelf below the tallest cell of the current one. When the page is full
 * `alloc` returns null and the caller resets the whole cache (every cell is re-drawn on demand).
 */

export interface ShelfCell {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface ShelfAllocator {
  alloc(w: number, h: number): ShelfCell | null;
  reset(): void;
  /** Number of cells handed out since the last reset. */
  count(): number;
}

export function createShelfAllocator(size: number, gap: number): ShelfAllocator {
  let x = 0;
  let y = 0;
  let shelfH = 0;
  let cells = 0;
  return {
    alloc(w: number, h: number): ShelfCell | null {
      if (w > size || h > size) return null;
      if (x + w > size) {
        y += shelfH + gap;
        x = 0;
        shelfH = 0;
      }
      if (y + h > size) return null;
      const cell = { x, y, w, h };
      x += w + gap;
      shelfH = Math.max(shelfH, h);
      cells += 1;
      return cell;
    },
    reset(): void {
      x = 0;
      y = 0;
      shelfH = 0;
      cells = 0;
    },
    count(): number {
      return cells;
    },
  };
}
