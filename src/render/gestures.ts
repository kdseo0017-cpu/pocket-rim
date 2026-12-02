/**
 * Pure pointer / touch state machine (ARCH-16). The app feeds PointerEvent data in;
 * this module only returns the next state and the resulting gesture events. No DOM, no timers.
 *
 * Rules are numbered G1..G10 in the task / docs/UX_V1.md (UX-15).
 */

import type { ViewConfig } from '../data/viewConfig';
import type {
  DragMode,
  GestureEvent,
  GestureResult,
  GestureState,
  PanSample,
  PointerButton,
  PointerInput,
  TrackedPointer,
} from './types';

function tracked(p: PointerInput): TrackedPointer {
  return { id: p.id, sx: p.sx, sy: p.sy };
}

function distance(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

/**
 * Keeps the samples within the sample window of `now`; the newest sample is always kept
 * (G4: even if it is the only one and the window is empty).
 */
function trimSamples(samples: readonly PanSample[], now: number, view: ViewConfig): readonly PanSample[] {
  const kept = samples.filter((s) => s.t >= now - view.inertia.sampleWindowMs);
  if (kept.length > 0) return kept;
  const newest = samples[samples.length - 1];
  return newest === undefined ? kept : [newest];
}

export function createGestureState(): GestureState {
  return {
    phase: 'idle',
    pointers: [],
    startX: 0,
    startY: 0,
    startT: 0,
    dragMode: 'pan',
    button: 'primary',
    pinchDistance: 0,
    pinchMidX: 0,
    pinchMidY: 0,
    panSamples: [],
  };
}

/** G1 / G2. */
export function pointerDown(
  state: GestureState,
  p: PointerInput,
  button: PointerButton,
  mode: DragMode,
  _view: ViewConfig,
): GestureResult {
  if (state.phase === 'idle') {
    return {
      state: {
        ...state,
        phase: 'pressed',
        pointers: [tracked(p)],
        startX: p.sx,
        startY: p.sy,
        startT: p.t,
        button,
        dragMode: button === 'primary' ? mode : 'pan',
        panSamples: [],
      },
      events: [],
    };
  }

  // G2: ignore when cooling down, already two pointers, or a mouse right / middle drag.
  if (state.phase === 'cooldown' || state.pointers.length >= 2 || state.button !== 'primary') {
    return { state, events: [] };
  }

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
      panSamples: [],
    },
    events,
  };
}

/** G3 / G4. */
export function pointerMove(state: GestureState, p: PointerInput, view: ViewConfig): GestureResult {
  const index = state.pointers.findIndex((q) => q.id === p.id);
  const prev = state.pointers[index];
  if (prev === undefined) return { state, events: [] };

  const pointers = state.pointers.map((q, i) => (i === index ? tracked(p) : q));

  switch (state.phase) {
    case 'pressed': {
      if (distance(state.startX, state.startY, p.sx, p.sy) < view.dragThresholdPx) {
        return { state: { ...state, pointers }, events: [] };
      }
      if (state.dragMode === 'pan') {
        const samples: readonly PanSample[] = trimSamples(
          [
            { sx: state.startX, sy: state.startY, t: state.startT },
            { sx: p.sx, sy: p.sy, t: p.t },
          ],
          p.t,
          view,
        );
        return {
          state: { ...state, phase: 'dragging', pointers, panSamples: samples },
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

    case 'dragging': {
      const samples = trimSamples([...state.panSamples, { sx: p.sx, sy: p.sy, t: p.t }], p.t, view);
      return {
        state: { ...state, pointers, panSamples: samples },
        events: [{ kind: 'pan', dx: p.sx - prev.sx, dy: p.sy - prev.sy }],
      };
    }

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

/** G6 / G7 / G8. */
export function pointerUp(state: GestureState, p: PointerInput, view: ViewConfig): GestureResult {
  const index = state.pointers.findIndex((q) => q.id === p.id);
  if (index < 0) return { state, events: [] };

  switch (state.phase) {
    case 'pressed': {
      let events: readonly GestureEvent[] = [];
      if (state.button === 'primary') {
        events = [{ kind: 'tap', sx: state.startX, sy: state.startY }];
      } else if (state.button === 'secondary') {
        events = [{ kind: 'secondaryTap', sx: state.startX, sy: state.startY }];
      }
      return { state: createGestureState(), events };
    }

    case 'dragging': {
      const candidates = state.panSamples.filter((s) => s.t >= p.t - view.inertia.sampleWindowMs);
      const s0 = candidates[0];
      if (s0 === undefined) return { state: createGestureState(), events: [] };

      const dtMs = p.t - s0.t;
      if (dtMs <= 0) return { state: createGestureState(), events: [] };

      let vx = ((p.sx - s0.sx) / dtMs) * 1000;
      let vy = ((p.sy - s0.sy) / dtMs) * 1000;
      const speed = Math.hypot(vx, vy);
      if (speed < view.inertia.minFlingSpeed) return { state: createGestureState(), events: [] };
      if (speed > view.inertia.maxFlingSpeed) {
        const scale = view.inertia.maxFlingSpeed / speed;
        vx *= scale;
        vy *= scale;
      }
      return { state: createGestureState(), events: [{ kind: 'fling', vx, vy }] };
    }

    case 'selecting':
      return { state: createGestureState(), events: [{ kind: 'selectEnd', sx: p.sx, sy: p.sy }] };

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

/** G9. */
export function pointerCancel(state: GestureState, id: number): GestureResult {
  const index = state.pointers.findIndex((q) => q.id === id);
  if (index < 0) return { state, events: [] };

  const events: readonly GestureEvent[] = state.phase === 'selecting' ? [{ kind: 'selectCancel' }] : [];
  const pointers = state.pointers.filter((_, i) => i !== index);
  return {
    state: pointers.length === 0 ? createGestureState() : { ...state, phase: 'cooldown', pointers },
    events,
  };
}

/** G10 (ESC). */
export function cancelGesture(state: GestureState): GestureResult {
  if (state.phase === 'idle') return { state, events: [] };
  const events: readonly GestureEvent[] = state.phase === 'selecting' ? [{ kind: 'selectCancel' }] : [];
  return { state: { ...state, phase: 'cooldown', panSamples: [] }, events };
}
