import { describe, expect, it } from 'vitest';
import { escapeAction } from './escape';
import type { EscapeContext } from './types';

const idle: EscapeContext = {
  hubOpen: false,
  lensOpen: false,
  dragging: false,
  pendingTiles: 0,
  hasTarget: false,
  mode: 'select',
};

describe('ESC / right-click cascade (1.5-week controls: drag -> selection -> view mode)', () => {
  it('E1 each press undoes exactly one level, highest first', () => {
    const all: EscapeContext = { hubOpen: true, lensOpen: true, dragging: true, pendingTiles: 3, hasTarget: true, mode: 'build' };
    expect(escapeAction(all)).toBe('closeHub');
    expect(escapeAction({ ...all, hubOpen: false })).toBe('closeLens');
    expect(escapeAction({ ...all, hubOpen: false, lensOpen: false })).toBe('cancelDrag');
    expect(escapeAction({ ...all, hubOpen: false, lensOpen: false, dragging: false })).toBe('clearTiles');
    expect(escapeAction({ ...all, hubOpen: false, lensOpen: false, dragging: false, pendingTiles: 0 })).toBe('deselect');
    expect(
      escapeAction({ ...all, hubOpen: false, lensOpen: false, dragging: false, pendingTiles: 0, hasTarget: false }),
    ).toBe('exitMode');
  });

  it('E2 build and command modes both exit to the view state; the view state with nothing selected does nothing', () => {
    expect(escapeAction({ ...idle, mode: 'build' })).toBe('exitMode');
    expect(escapeAction({ ...idle, mode: 'designate' })).toBe('exitMode');
    expect(escapeAction(idle)).toBe('none');
  });

  it('E3 in the view state a selected colonist / object is deselected', () => {
    expect(escapeAction({ ...idle, hasTarget: true })).toBe('deselect');
  });
});
