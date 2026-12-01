/**
 * Pure pointer / touch state machine (ARCH-16). The app feeds PointerEvent data in;
 * this module only returns the next state and the resulting gesture events. No DOM, no timers.
 */

import type { ViewConfig } from '../data/viewConfig';
import type {
  DragMode,
  GestureEvent,
  GestureResult,
  GestureState,
  PointerInput,
  TrackedPointer,
} from './types';

function tracked(p: PointerInput): TrackedPointer {
  return { id: p.id, sx: p.sx, sy: p.sy };
}

function distance(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

export function createGestureState(): GestureState {
  return {
    phase: 'idle',
    pointers: [],
    startX: 0,
    startY: 0,
    pinchDistance: 0,
    pinchMidX: 0,
    pinchMidY: 0,
  };
}

export function pointerDown(state: GestureState, p: PointerInput, _mode: DragMode, _view: ViewConfig): GestureResult {
  if (state.phase === 'idle') {
    return {
      state: { ...state, phase: 'pressed', pointers: [tracked(p)], startX: p.sx, startY: p.sy },
      events: [],
    };
  }

  if (state.phase === 'cooldown' || state.pointers.length >= 2) return { state, events: [] };

  const first = state.pointers[0];
  if (first === undefined) return { state, events: [] };

  const events: GestureEvent[] = state.phase === 'selecting' ? [{ kind: 'selectCancel' }] : [];
  return {
    state: {
      ...state,
      phase: 'pinching',
      pointers: [first, tracked(p)],
      pinchDistance: distance(first.sx, first.sy, p.sx, p.sy),
      pinchMidX: (first.sx + p.sx) / 2,
      pinchMidY: (first.sy + p.sy) / 2,
    },
    events,
  };
}

export function pointerMove(state: GestureState, p: PointerInput, mode: DragMode, view: ViewConfig): GestureResult {
  const index = state.pointers.findIndex((q) => q.id === p.id);
  const prev = state.pointers[index];
  if (prev === undefined) return { state, events: [] };

  const pointers = state.pointers.map((q, i) => (i === index ? tracked(p) : q));

  switch (state.phase) {
    case 'pressed': {
      if (distance(state.startX, state.startY, p.sx, p.sy) < view.dragThresholdPx) {
        return { state: { ...state, pointers }, events: [] };
      }
      if (mode === 'pan') {
        return {
          state: { ...state, phase: 'dragging', pointers },
          events: [{ kind: 'pan', dx: p.sx - state.startX, dy: p.sy - state.startY }],
        };
      }
      return {
        state: { ...state, phase: 'selecting', pointers },
        events: [
          { kind: 'selectStart', sx: state.startX, sy: state.startY },
          { kind: 'selectMove', sx: p.sx, sy: p.sy },
        ],
      };
    }

    case 'dragging':
      return {
        state: { ...state, pointers },
        events: [{ kind: 'pan', dx: p.sx - prev.sx, dy: p.sy - prev.sy }],
      };

    case 'selecting':
      return { state: { ...state, pointers }, events: [{ kind: 'selectMove', sx: p.sx, sy: p.sy }] };

    case 'pinching': {
      const a = pointers[0];
      const b = pointers[1];
      if (a === undefined || b === undefined) return { state: { ...state, pointers }, events: [] };

      const midX = (a.sx + b.sx) / 2;
      const midY = (a.sy + b.sy) / 2;
      const dist = distance(a.sx, a.sy, b.sx, b.sy);
      const events: GestureEvent[] = [{ kind: 'pan', dx: midX - state.pinchMidX, dy: midY - state.pinchMidY }];
      if (state.pinchDistance > 0) {
        events.push({ kind: 'pinch', factor: dist / state.pinchDistance, anchor: { sx: midX, sy: midY } });
      }
      return { state: { ...state, pointers, pinchDistance: dist, pinchMidX: midX, pinchMidY: midY }, events };
    }

    default:
      return { state: { ...state, pointers }, events: [] };
  }
}

export function pointerUp(state: GestureState, p: PointerInput, _mode: DragMode, _view: ViewConfig): GestureResult {
  const index = state.pointers.findIndex((q) => q.id === p.id);
  if (index < 0) return { state, events: [] };

  switch (state.phase) {
    case 'pressed':
      return { state: createGestureState(), events: [{ kind: 'tap', sx: state.startX, sy: state.startY }] };

    case 'selecting':
      return { state: createGestureState(), events: [{ kind: 'selectEnd', sx: p.sx, sy: p.sy }] };

    case 'dragging':
      return { state: createGestureState(), events: [] };

    case 'pinching': {
      const pointers = state.pointers.filter((_, i) => i !== index);
      return { state: { ...state, phase: 'cooldown', pointers }, events: [] };
    }

    case 'cooldown': {
      const pointers = state.pointers.filter((_, i) => i !== index);
      return { state: pointers.length === 0 ? createGestureState() : { ...state, pointers }, events: [] };
    }

    default:
      return { state, events: [] };
  }
}

export function pointerCancel(state: GestureState, id: number): GestureResult {
  const index = state.pointers.findIndex((q) => q.id === id);
  if (index < 0) return { state, events: [] };

  const events: GestureEvent[] = state.phase === 'selecting' ? [{ kind: 'selectCancel' }] : [];
  const pointers = state.pointers.filter((_, i) => i !== index);
  return {
    state: pointers.length === 0 ? createGestureState() : { ...state, phase: 'cooldown', pointers },
    events,
  };
}
