import { describe, expect, it } from 'vitest';
import { VIEW_CONFIG } from '../data/viewConfig';
import { createGestureState, pointerCancel, pointerDown, pointerMove, pointerUp } from './gestures';
import type { DragMode, GestureEvent, GestureState } from './types';

const view = VIEW_CONFIG;
const T = view.dragThresholdPx;

/** Drives a sequence of pointer actions and collects every event. */
function run(
  mode: DragMode,
  actions: ReadonlyArray<readonly ['down' | 'move' | 'up' | 'cancel', number, number, number]>,
): { state: GestureState; events: GestureEvent[]; perStep: GestureEvent[][] } {
  let state = createGestureState();
  const events: GestureEvent[] = [];
  const perStep: GestureEvent[][] = [];
  for (const [kind, id, sx, sy] of actions) {
    const p = { id, sx, sy };
    const r =
      kind === 'down'
        ? pointerDown(state, p, mode, view)
        : kind === 'move'
          ? pointerMove(state, p, mode, view)
          : kind === 'up'
            ? pointerUp(state, p, mode, view)
            : pointerCancel(state, id);
    state = r.state;
    events.push(...r.events);
    perStep.push([...r.events]);
  }
  return { state, events, perStep };
}

describe('touch / mouse gestures (pure pointer state machine)', () => {
  it('starts idle with no pointers', () => {
    const s = createGestureState();
    expect(s.phase).toBe('idle');
    expect(s.pointers).toEqual([]);
  });

  it('a press that moves less than the drag threshold is a tap at the press point', () => {
    const r = run('pan', [
      ['down', 1, 100, 100],
      ['move', 1, 100 + T - 1, 100],
      ['up', 1, 100 + T - 1, 100],
    ]);
    expect(r.events).toEqual([{ kind: 'tap', sx: 100, sy: 100 }]);
    expect(r.state.phase).toBe('idle');
    expect(r.state.pointers).toEqual([]);
  });

  it('pan mode: crossing the threshold pans by the delta since the press, then by per-move deltas', () => {
    const r = run('pan', [
      ['down', 1, 100, 100],
      ['move', 1, 100 + T + 12, 100],
      ['move', 1, 100 + T + 22, 110],
      ['up', 1, 100 + T + 22, 110],
    ]);
    expect(r.perStep[1]).toEqual([{ kind: 'pan', dx: T + 12, dy: 0 }]);
    expect(r.perStep[2]).toEqual([{ kind: 'pan', dx: 10, dy: 10 }]);
    expect(r.perStep[3]).toEqual([]); // no tap after a drag
    expect(r.state.phase).toBe('idle');
  });

  it('select mode: the drag selects (start at the press point) instead of panning', () => {
    const r = run('select', [
      ['down', 1, 100, 100],
      ['move', 1, 100 + T + 20, 100],
      ['move', 1, 100 + T + 30, 140],
      ['up', 1, 100 + T + 31, 141],
    ]);
    expect(r.perStep[1]).toEqual([
      { kind: 'selectStart', sx: 100, sy: 100 },
      { kind: 'selectMove', sx: 100 + T + 20, sy: 100 },
    ]);
    expect(r.perStep[2]).toEqual([{ kind: 'selectMove', sx: 100 + T + 30, sy: 140 }]);
    expect(r.perStep[3]).toEqual([{ kind: 'selectEnd', sx: 100 + T + 31, sy: 141 }]);
    expect(r.events.some((e) => e.kind === 'pan')).toBe(false);
  });

  it('select mode: a short press is still a tap', () => {
    const r = run('select', [
      ['down', 1, 50, 60],
      ['up', 1, 51, 60],
    ]);
    expect(r.events).toEqual([{ kind: 'tap', sx: 50, sy: 60 }]);
  });

  it('two fingers pinch: pan by the midpoint delta, then zoom by the distance ratio at the new midpoint', () => {
    const r = run('pan', [
      ['down', 1, 100, 100],
      ['down', 2, 200, 100],
      ['move', 2, 300, 100],
    ]);
    expect(r.perStep[1]).toEqual([]);
    expect(r.state.phase).toBe('pinching');
    expect(r.perStep[2]).toEqual([
      { kind: 'pan', dx: 50, dy: 0 },
      { kind: 'pinch', factor: 2, anchor: { sx: 200, sy: 100 } },
    ]);
  });

  it('after a pinch, the remaining finger does nothing until every finger is up (no tap)', () => {
    const r = run('pan', [
      ['down', 1, 100, 100],
      ['down', 2, 200, 100],
      ['move', 2, 250, 100],
      ['up', 2, 250, 100],
      ['move', 1, 160, 160],
      ['up', 1, 160, 160],
    ]);
    expect(r.perStep[3]).toEqual([]);
    expect(r.perStep[4]).toEqual([]);
    expect(r.perStep[5]).toEqual([]);
    expect(r.state.phase).toBe('idle');
    expect(r.state.pointers).toEqual([]);
  });

  it('a second finger during a selection cancels the selection and starts a pinch', () => {
    const r = run('select', [
      ['down', 1, 100, 100],
      ['move', 1, 100 + T + 5, 100],
      ['down', 2, 300, 300],
    ]);
    expect(r.perStep[2]).toEqual([{ kind: 'selectCancel' }]);
    expect(r.state.phase).toBe('pinching');
  });

  it('a third finger is ignored', () => {
    const r = run('pan', [
      ['down', 1, 100, 100],
      ['down', 2, 200, 100],
      ['down', 3, 300, 300],
      ['move', 3, 400, 400],
    ]);
    expect(r.state.pointers.map((p) => p.id)).toEqual([1, 2]);
    expect(r.perStep[2]).toEqual([]);
    expect(r.perStep[3]).toEqual([]);
  });

  it('pointer cancel during a selection emits selectCancel; unknown pointers are ignored', () => {
    const r = run('select', [
      ['down', 1, 100, 100],
      ['move', 1, 100 + T + 5, 100],
      ['cancel', 1, 0, 0],
    ]);
    expect(r.perStep[2]).toEqual([{ kind: 'selectCancel' }]);
    expect(r.state.phase).toBe('idle');

    const u = run('pan', [
      ['up', 9, 10, 10],
      ['move', 9, 20, 20],
    ]);
    expect(u.events).toEqual([]);
    expect(u.state.phase).toBe('idle');
  });

  it('never mutates the input state', () => {
    const s0 = pointerDown(createGestureState(), { id: 1, sx: 0, sy: 0 }, 'pan', view).state;
    const frozen = JSON.stringify(s0);
    pointerMove(s0, { id: 1, sx: 50, sy: 50 }, 'pan', view);
    pointerDown(s0, { id: 2, sx: 80, sy: 80 }, 'pan', view);
    pointerUp(s0, { id: 1, sx: 50, sy: 50 }, 'pan', view);
    expect(JSON.stringify(s0)).toBe(frozen);
  });
});
