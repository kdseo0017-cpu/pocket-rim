import { describe, expect, it } from 'vitest';
import { VIEW_CONFIG } from '../data/viewConfig';
import { cancelGesture, createGestureState, pointerCancel, pointerDown, pointerMove, pointerUp } from './gestures';
import type { DragMode, GestureEvent, GestureState, PointerButton } from './types';

const view = VIEW_CONFIG;
const T = view.dragThresholdPx;
const W = view.inertia.sampleWindowMs;
const MIN = view.inertia.minFlingSpeed;
const MAX = view.inertia.maxFlingSpeed;

type Action =
  | readonly ['down', number, number, number, number]
  | readonly ['move' | 'up', number, number, number, number]
  | readonly ['cancel', number]
  | readonly ['esc'];

/**
 * Drives a sequence of pointer actions and collects every event.
 * ['down' | 'move' | 'up', id, sx, sy, t], ['cancel', id], ['esc'] (cancelGesture).
 */
function run(
  mode: DragMode,
  actions: readonly Action[],
  button: PointerButton = 'primary',
): { state: GestureState; events: GestureEvent[]; perStep: GestureEvent[][] } {
  let state = createGestureState();
  const events: GestureEvent[] = [];
  const perStep: GestureEvent[][] = [];
  for (const a of actions) {
    let r;
    if (a[0] === 'esc') r = cancelGesture(state);
    else if (a[0] === 'cancel') r = pointerCancel(state, a[1]);
    else {
      const p = { id: a[1], sx: a[2], sy: a[3], t: a[4] };
      r =
        a[0] === 'down'
          ? pointerDown(state, p, button, mode, view)
          : a[0] === 'move'
            ? pointerMove(state, p, view)
            : pointerUp(state, p, view);
    }
    state = r.state;
    events.push(...r.events);
    perStep.push([...r.events]);
  }
  return { state, events, perStep };
}

const flings = (events: readonly GestureEvent[]): GestureEvent[] => events.filter((e) => e.kind === 'fling');

describe('touch / mouse gestures (pure pointer state machine)', () => {
  it('starts idle with no pointers and no pan samples', () => {
    const s = createGestureState();
    expect(s.phase).toBe('idle');
    expect(s.pointers).toEqual([]);
    expect(s.panSamples).toEqual([]);
  });

  it('G1 the first press records start point / time, button and the drag mode of the gesture', () => {
    const r = pointerDown(createGestureState(), { id: 1, sx: 10, sy: 20, t: 5 }, 'primary', 'select', view);
    expect(r.events).toEqual([]);
    expect(r.state.phase).toBe('pressed');
    expect(r.state).toMatchObject({ startX: 10, startY: 20, startT: 5, button: 'primary', dragMode: 'select' });
    // G1: a non-primary button always pans, whatever the app mode.
    for (const button of ['secondary', 'middle'] as const) {
      const s = pointerDown(createGestureState(), { id: 1, sx: 0, sy: 0, t: 0 }, button, 'select', view).state;
      expect(s.dragMode).toBe('pan');
      expect(s.button).toBe(button);
    }
  });

  it('G6 a press that moves less than the drag threshold is a tap at the press point', () => {
    const r = run('pan', [
      ['down', 1, 100, 100, 0],
      ['move', 1, 100 + T - 1, 100, 10],
      ['up', 1, 100 + T - 1, 100, 20],
    ]);
    expect(r.events).toEqual([{ kind: 'tap', sx: 100, sy: 100 }]);
    expect(r.state.phase).toBe('idle');
    expect(r.state.pointers).toEqual([]);
  });

  it('G6 right click without a drag is a secondaryTap; a middle click emits nothing', () => {
    const right = run('select', [['down', 1, 40, 50, 0], ['up', 1, 41, 50, 30]], 'secondary');
    expect(right.events).toEqual([{ kind: 'secondaryTap', sx: 40, sy: 50 }]);
    const middle = run('select', [['down', 1, 40, 50, 0], ['up', 1, 41, 50, 30]], 'middle');
    expect(middle.events).toEqual([]);
    expect(middle.state.phase).toBe('idle');
  });

  it('G3/G4 pan mode: crossing the threshold pans by the delta since the press, then by per-move deltas', () => {
    const r = run('pan', [
      ['down', 1, 100, 100, 0],
      ['move', 1, 100 + T + 12, 100, 16],
      ['move', 1, 100 + T + 22, 110, 32],
      ['up', 1, 100 + T + 22, 110, 400],
    ]);
    expect(r.perStep[1]).toEqual([{ kind: 'pan', dx: T + 12, dy: 0 }]);
    expect(r.perStep[2]).toEqual([{ kind: 'pan', dx: 10, dy: 10 }]);
    expect(r.perStep[3]).toEqual([]); // no tap after a drag; released long after the last move -> no fling
    expect(r.state.phase).toBe('idle');
  });

  it('G3/G4 secondary / middle drags pan even in select mode (desktop pan in every mode)', () => {
    for (const button of ['secondary', 'middle'] as const) {
      const r = run(
        'select',
        [
          ['down', 1, 100, 100, 0],
          ['move', 1, 100 + T + 5, 100, 16],
        ],
        button,
      );
      expect(r.perStep[1]).toEqual([{ kind: 'pan', dx: T + 5, dy: 0 }]);
      expect(r.events.some((e) => e.kind === 'selectStart')).toBe(false);
    }
  });

  it('G3 select mode: the drag selects (start at the press point) instead of panning', () => {
    const r = run('select', [
      ['down', 1, 100, 100, 0],
      ['move', 1, 100 + T + 20, 100, 16],
      ['move', 1, 100 + T + 30, 140, 32],
      ['up', 1, 100 + T + 31, 141, 48],
    ]);
    expect(r.perStep[1]).toEqual([
      { kind: 'selectStart', sx: 100, sy: 100 },
      { kind: 'selectMove', sx: 100 + T + 20, sy: 100 },
    ]);
    expect(r.perStep[2]).toEqual([{ kind: 'selectMove', sx: 100 + T + 30, sy: 140 }]);
    expect(r.perStep[3]).toEqual([{ kind: 'selectEnd', sx: 100 + T + 31, sy: 141 }]);
    expect(r.events.some((e) => e.kind === 'pan' || e.kind === 'fling')).toBe(false);
  });

  it('select mode: a short press is still a tap', () => {
    const r = run('select', [
      ['down', 1, 50, 60, 0],
      ['up', 1, 51, 60, 40],
    ]);
    expect(r.events).toEqual([{ kind: 'tap', sx: 50, sy: 60 }]);
  });

  it('G7 releasing a quick pan flings with the velocity over the sample window (px per second)', () => {
    const r = run('pan', [
      ['down', 1, 100, 100, 0],
      ['move', 1, 120, 100, 16],
      ['move', 1, 140, 110, 32],
      ['move', 1, 160, 120, 48],
      ['up', 1, 160, 120, 48],
    ]);
    // Every sample is within W of the release, so the oldest one (the press) is the reference.
    expect(W).toBeGreaterThanOrEqual(48);
    const f = flings(r.perStep[4] ?? []);
    expect(f).toHaveLength(1);
    const fling = f[0] as { kind: 'fling'; vx: number; vy: number };
    expect(fling.vx).toBeCloseTo((60 / 48) * 1000, 9);
    expect(fling.vy).toBeCloseTo((20 / 48) * 1000, 9);
    expect(Math.hypot(fling.vx, fling.vy)).toBeGreaterThanOrEqual(MIN);
    expect(r.state.phase).toBe('idle');
    expect(r.state.panSamples).toEqual([]);
  });

  it('G7 samples older than the window before the release are ignored', () => {
    // Slow start, then a quick final stretch: only the last W ms decide the velocity.
    const r = run('pan', [
      ['down', 1, 0, 0, 0],
      ['move', 1, T + 1, 0, 1000],
      ['move', 1, T + 2, 0, 1100],
      ['move', 1, T + 52, 0, 1100 + W / 2],
      ['up', 1, T + 52, 0, 1100 + W / 2],
    ]);
    const fling = flings(r.events)[0] as { kind: 'fling'; vx: number; vy: number };
    expect(fling.vx).toBeCloseTo((50 / (W / 2)) * 1000, 9);
    expect(fling.vy).toBeCloseTo(0, 9);
  });

  it('G7 no fling when the pointer rested before the release or the release speed is below the minimum', () => {
    const rested = run('pan', [
      ['down', 1, 100, 100, 0],
      ['move', 1, 160, 100, 16],
      ['up', 1, 160, 100, 16 + W + 1],
    ]);
    expect(flings(rested.events)).toEqual([]);

    // Exactly representable slow drag: (MIN / 2) px per second over the window.
    const dist = ((MIN / 2) * W) / 1000;
    const slow = run('pan', [
      ['down', 1, 0, 0, 0],
      ['move', 1, T + 1, 0, 1],
      ['move', 1, T + 1 + dist, 0, 1 + W],
      ['up', 1, T + 1 + dist, 0, 1 + W],
    ]);
    expect(flings(slow.events)).toEqual([]);
  });

  it('G7 release speeds above the maximum are scaled down to it, keeping the direction', () => {
    const r = run('pan', [
      ['down', 1, 0, 0, 0],
      ['move', 1, 300, 400, 10],
      ['up', 1, 300, 400, 10],
    ]);
    const fling = flings(r.events)[0] as { kind: 'fling'; vx: number; vy: number };
    expect(Math.hypot(fling.vx, fling.vy)).toBeCloseTo(MAX, 6);
    expect(fling.vx / fling.vy).toBeCloseTo(300 / 400, 9);
  });

  it('G4 panSamples keep only the samples within the window of the newest one (newest always kept)', () => {
    const actions: Action[] = [['down', 1, 0, 0, 0]];
    for (let i = 1; i <= 20; i++) actions.push(['move', 1, i * 20, 0, i * 16]);
    const r = run('pan', actions);
    const samples = r.state.panSamples;
    const newest = samples[samples.length - 1];
    expect(newest).toEqual({ sx: 400, sy: 0, t: 320 });
    expect(samples.length).toBeGreaterThan(1);
    for (const s of samples) expect(s.t).toBeGreaterThanOrEqual(320 - W);
    for (let i = 1; i < samples.length; i++) expect((samples[i] as { t: number }).t).toBeGreaterThan((samples[i - 1] as { t: number }).t);
    // A select drag never records pan samples.
    expect(run('select', actions).state.panSamples).toEqual([]);
  });

  it('G5 two fingers pinch: pan by the midpoint delta, then zoom by the distance ratio at the new midpoint', () => {
    const r = run('pan', [
      ['down', 1, 100, 100, 0],
      ['down', 2, 200, 100, 5],
      ['move', 2, 300, 100, 20],
    ]);
    expect(r.perStep[1]).toEqual([]);
    expect(r.state.phase).toBe('pinching');
    expect(r.perStep[2]).toEqual([
      { kind: 'pan', dx: 50, dy: 0 },
      { kind: 'pinch', factor: 2, anchor: { sx: 200, sy: 100 } },
    ]);
  });

  it('G2 a second finger also starts a pinch from select mode (two fingers pan + zoom in every mode)', () => {
    const r = run('select', [
      ['down', 1, 100, 100, 0],
      ['down', 2, 200, 100, 5],
      ['move', 2, 300, 100, 20],
    ]);
    expect(r.state.phase).toBe('pinching');
    expect(r.perStep[2]?.map((e) => e.kind)).toEqual(['pan', 'pinch']);
  });

  it('G2/G7 a pinch never flings; after it the remaining finger does nothing until every finger is up', () => {
    const r = run('pan', [
      ['down', 1, 100, 100, 0],
      ['down', 2, 200, 100, 5],
      ['move', 2, 250, 100, 10],
      ['up', 2, 250, 100, 12],
      ['move', 1, 160, 160, 14],
      ['up', 1, 160, 160, 16],
    ]);
    expect(r.perStep[3]).toEqual([]);
    expect(r.perStep[4]).toEqual([]);
    expect(r.perStep[5]).toEqual([]);
    expect(r.state.phase).toBe('idle');
    expect(r.state.pointers).toEqual([]);
  });

  it('G2 a second finger during a selection cancels the selection and starts a pinch', () => {
    const r = run('select', [
      ['down', 1, 100, 100, 0],
      ['move', 1, 100 + T + 5, 100, 16],
      ['down', 2, 300, 300, 20],
    ]);
    expect(r.perStep[2]).toEqual([{ kind: 'selectCancel' }]);
    expect(r.state.phase).toBe('pinching');
  });

  it('G2 a third finger is ignored; a second pointer during a mouse right / middle drag is ignored', () => {
    const r = run('pan', [
      ['down', 1, 100, 100, 0],
      ['down', 2, 200, 100, 1],
      ['down', 3, 300, 300, 2],
      ['move', 3, 400, 400, 3],
    ]);
    expect(r.state.pointers.map((p) => p.id)).toEqual([1, 2]);
    expect(r.perStep[2]).toEqual([]);
    expect(r.perStep[3]).toEqual([]);

    const mouse = run(
      'pan',
      [
        ['down', 1, 100, 100, 0],
        ['down', 2, 200, 100, 1],
      ],
      'secondary',
    );
    expect(mouse.state.phase).toBe('pressed');
    expect(mouse.state.pointers.map((p) => p.id)).toEqual([1]);
  });

  it('G9 pointer cancel during a selection emits selectCancel, during a pan never flings; unknown pointers are ignored', () => {
    const r = run('select', [
      ['down', 1, 100, 100, 0],
      ['move', 1, 100 + T + 5, 100, 16],
      ['cancel', 1],
    ]);
    expect(r.perStep[2]).toEqual([{ kind: 'selectCancel' }]);
    expect(r.state.phase).toBe('idle');

    const pan = run('pan', [
      ['down', 1, 0, 0, 0],
      ['move', 1, 300, 0, 10],
      ['cancel', 1],
    ]);
    expect(flings(pan.events)).toEqual([]);

    const u = run('pan', [
      ['up', 9, 10, 10, 0],
      ['move', 9, 20, 20, 1],
    ]);
    expect(u.events).toEqual([]);
    expect(u.state.phase).toBe('idle');
  });

  it('G10 cancelGesture (ESC): a selection emits selectCancel; the held pointer then does nothing until released', () => {
    const r = run('select', [
      ['down', 1, 100, 100, 0],
      ['move', 1, 100 + T + 5, 100, 16],
      ['esc'],
      ['move', 1, 200, 200, 32],
      ['up', 1, 200, 200, 48],
    ]);
    expect(r.perStep[2]).toEqual([{ kind: 'selectCancel' }]);
    expect(r.state.phase).toBe('idle');
    expect(r.perStep[3]).toEqual([]);
    expect(r.perStep[4]).toEqual([]);
  });

  it('G10 cancelGesture: a pressed pointer no longer taps, a pan no longer flings, idle stays idle', () => {
    const pressed = run('pan', [['down', 1, 10, 10, 0], ['esc'], ['up', 1, 10, 10, 50]]);
    expect(pressed.events).toEqual([]);
    expect(pressed.state.phase).toBe('idle');

    const pan = run('pan', [['down', 1, 0, 0, 0], ['move', 1, 300, 0, 10], ['esc'], ['up', 1, 300, 0, 10]]);
    expect(pan.perStep[2]).toEqual([]);
    expect(flings(pan.events)).toEqual([]);

    const idle = createGestureState();
    const r = cancelGesture(idle);
    expect(r.events).toEqual([]);
    expect(r.state).toEqual(idle);
  });

  it('never mutates the input state', () => {
    const s0 = pointerDown(createGestureState(), { id: 1, sx: 0, sy: 0, t: 0 }, 'primary', 'pan', view).state;
    const s1 = pointerMove(s0, { id: 1, sx: 50, sy: 50, t: 16 }, view).state;
    const frozen0 = JSON.stringify(s0);
    const frozen1 = JSON.stringify(s1);
    pointerMove(s0, { id: 1, sx: 50, sy: 50, t: 16 }, view);
    pointerMove(s1, { id: 1, sx: 90, sy: 50, t: 32 }, view);
    pointerDown(s0, { id: 2, sx: 80, sy: 80, t: 20 }, 'primary', 'pan', view);
    pointerUp(s1, { id: 1, sx: 50, sy: 50, t: 20 }, view);
    cancelGesture(s1);
    pointerCancel(s1, 1);
    expect(JSON.stringify(s0)).toBe(frozen0);
    expect(JSON.stringify(s1)).toBe(frozen1);
  });
});
