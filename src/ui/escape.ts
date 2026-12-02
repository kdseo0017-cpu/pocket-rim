/**
 * ESC / simple right-click cascade (UX: one press undoes exactly one level).
 * Pure function; reads EscapeContext and returns the single action to perform.
 */

import type { EscapeAction, EscapeContext } from './types';

export function escapeAction(ctx: EscapeContext): EscapeAction {
  if (ctx.hubOpen) return 'closeHub';
  if (ctx.lensOpen) return 'closeLens';
  if (ctx.dragging) return 'cancelDrag';
  if (ctx.pendingTiles > 0) return 'clearTiles';
  if (ctx.hasTarget) return 'deselect';
  if (ctx.mode !== 'select') return 'exitMode';
  return 'none';
}
