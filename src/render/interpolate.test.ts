import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../data/worldConfig';
import { VIEW_CONFIG } from '../data/viewConfig';
import { createWorld } from '../sim/world';
import type { WorldState } from '../sim/world/types';
import { interpolateColonistPositions, lerp, lerpVec } from './interpolate';

const SNAP = VIEW_CONFIG.snapDistanceTiles;

describe('ARCH-16 60 fps interpolation', () => {
  it('lerp(a, b, t) = a + (b - a) * t with t clamped to [0, 1]', () => {
    expect(lerp(0, 10, 0)).toBe(0);
    expect(lerp(0, 10, 1)).toBe(10);
    expect(lerp(0, 10, 0.25)).toBeCloseTo(2.5, 12);
    expect(lerp(4, -2, 0.5)).toBeCloseTo(1, 12);
    expect(lerp(0, 10, -1)).toBe(0);
    expect(lerp(0, 10, 2)).toBe(10);
  });

  it('lerpVec interpolates both axes; jumps longer than the snap distance snap to b', () => {
    // |b - a| = sqrt(1 + 0.25) < SNAP -> both axes interpolate.
    expect(lerpVec({ x: 1, y: 2 }, { x: 2, y: 2.5 }, 0.5, SNAP)).toEqual({ x: 1.5, y: 2.25 });
    // Regression: the snap test is Euclidean (|(1, 2)| = 2.24 > 1.5 snaps even though each axis alone is small).
    const diagonal = { x: 2, y: 4 };
    expect(lerpVec({ x: 1, y: 2 }, diagonal, 0.5, SNAP)).toBe(diagonal);
    const far = { x: 1 + SNAP + 0.01, y: 2 };
    expect(lerpVec({ x: 1, y: 2 }, far, 0.5, SNAP)).toEqual(far);
    // Exactly the snap distance still interpolates.
    const edge = { x: 1 + SNAP, y: 2 };
    expect(lerpVec({ x: 1, y: 2 }, edge, 0.5, SNAP).x).toBeCloseTo(1 + SNAP / 2, 12);
  });

  it('interpolateColonistPositions: every current colonist, lerped from its previous position', () => {
    const prev = createWorld(7, SIM_CONFIG);
    const ids = prev.colonistIds;
    const [a, b, c] = ids;
    if (a === undefined || b === undefined || c === undefined) throw new Error('need 3 colonists');
    const pa = prev.positionById[a];
    const pb = prev.positionById[b];
    if (pa === undefined || pb === undefined) throw new Error('missing position');

    const curr: WorldState = {
      ...prev,
      positionById: { ...prev.positionById, [a]: { x: pa.x + 0.25, y: pa.y }, [b]: { x: pb.x + 10, y: pb.y } },
    };
    // c only exists in curr (spawned this tick): drop it from prev.
    const prevWithoutC: WorldState = {
      ...prev,
      colonistIds: [a, b],
      positionById: { [a]: pa, [b]: pb },
    };
    const frozen = JSON.stringify(prevWithoutC);

    const out = interpolateColonistPositions(prevWithoutC, curr, 0.4, SNAP);
    expect(Object.keys(out).sort()).toEqual([...ids].sort());
    expect(out[a]?.x).toBeCloseTo(pa.x + 0.1, 12);
    expect(out[a]?.y).toBeCloseTo(pa.y, 12);
    expect(out[b]).toEqual(curr.positionById[b]); // snapped
    expect(out[c]).toEqual(curr.positionById[c]); // no previous position
    expect(JSON.stringify(prevWithoutC)).toBe(frozen);
  });

  it('a colonist removed this tick is not drawn', () => {
    const prev = createWorld(7, SIM_CONFIG);
    const [a] = prev.colonistIds;
    if (a === undefined) throw new Error('need a colonist');
    const curr: WorldState = { ...prev, colonistIds: prev.colonistIds.filter((id) => id !== a) };
    const out = interpolateColonistPositions(prev, curr, 0.5, SNAP);
    expect(out[a]).toBeUndefined();
  });
});
