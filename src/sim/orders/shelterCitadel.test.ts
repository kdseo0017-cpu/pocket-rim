/**
 * 개편 R6 ORD-80~83 — 2-step automatic shelter (citadel seal → interior; breach → indoor fallback) and gate warning
 * (1B RED tests).
 */
import { describe, expect, it } from 'vitest';
import { activateShelter, computeAutoSafeZone, computeCitadelStatus, createOrdersState, refreshShelterZone } from './index';
import type { FortGridTile, GridTileKind, OrdersGrid, TilePos } from './types';

/** ASCII: '.' open, '#' wall, '+' door, 'R' rampart, 'G' gate. */
function grid(rows: readonly string[], hatch: TilePos | null): OrdersGrid {
  const width = rows[0]?.length ?? 0;
  const tiles: GridTileKind[] = [];
  const fortifications: FortGridTile[] = [];
  rows.forEach((row) => {
    [...row].forEach((ch) => {
      tiles.push(ch === '#' ? 'wall' : ch === '+' ? 'door' : 'open');
      fortifications.push(ch === 'R' ? 'rampart' : ch === 'G' ? 'gate' : 'none');
    });
  });
  const base: OrdersGrid = { width, height: rows.length, tiles, fortifications };
  return hatch === null ? base : { ...base, hatchIndex: hatch.y * width + hatch.x };
}

const RING = [
  'RRRRRRR',
  'R.....R',
  'R.....R',
  'R.....R',
  'R.....R',
  'R.....R',
  'RRRRRRR',
];
const RING_GATE = [
  'RRRGRRR',
  'R.....R',
  'R.....R',
  'R.....R',
  'R.....R',
  'R.....R',
  'RRRRRRR',
];
const RING_BREACH = [
  'RRR.RRR',
  'R.....R',
  'R.....R',
  'R.....R',
  'R.....R',
  'R.....R',
  'RRRRRRR',
];
const HATCH: TilePos = { x: 3, y: 3 };

const marked = (x0: number, y0: number, x1: number, y1: number): TilePos[] => {
  const out: TilePos[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ x, y });
  return out;
};

describe('ORD-80 computeCitadelStatus', () => {
  it('a closed rampart ring seals the hatch; outsideCitadelMask marks only outside non-fort tiles; a gate touching outside clears the warning', () => {
    const status = computeCitadelStatus(grid(RING, HATCH));
    expect(status.sealed).toBe(true);
    expect(status.sealedWithoutGate).toBe(true);
    expect(status.outsideCitadelMask[HATCH.y * 7 + HATCH.x]).toBe(0);
    expect(status.outsideCitadelMask[0]).toBe(0); // fortification tile itself is 0
    expect(status.outsideCitadelMask[3 * 7 + 0]).toBe(0);

    const gated = computeCitadelStatus(grid(RING_GATE, HATCH));
    expect(gated.sealed).toBe(true);
    expect(gated.sealedWithoutGate).toBe(false);
  });

  it('a breach (one missing rampart) opens the hatch to the outside; no hatch index never seals', () => {
    const breached = computeCitadelStatus(grid(RING_BREACH, HATCH));
    expect(breached.sealed).toBe(false);
    expect(breached.outsideCitadelMask[HATCH.y * 7 + HATCH.x]).toBe(1);
    expect(breached.sealedWithoutGate).toBe(false);
    expect(computeCitadelStatus(grid(RING, null)).sealed).toBe(false);
  });
});

describe('ORD-81 2-step automatic safe zone', () => {
  it('sealed citadel: the whole interior non-fortification ground is the safe zone (row-major)', () => {
    expect(computeAutoSafeZone(grid(RING_GATE, HATCH))).toEqual(marked(1, 1, 5, 5));
  });

  it('breached / incomplete citadel: falls back to the indoor + corridor safe zone', () => {
    // a 5x5 walled room inside a 9x9 rampart ring; breach on the outer ring
    const innerRoom = [
      'RRRRRRRRR',
      'R.......R',
      'R.#####.R',
      'R.#...#.R',
      'R.#...#.R',
      'R.#...#.R',
      'R.#####.R',
      'R.......R',
      'RRRR.RRRR',
    ];
    const hatch: TilePos = { x: 4, y: 4 };
    const fallback = marked(3, 3, 5, 5);
    expect(computeAutoSafeZone(grid(innerRoom, hatch))).toEqual(fallback);
    // without the breach the whole interior (not just the room) is safe — minus the impassable wall tiles ('#')
    const closed = innerRoom.map((row) => row.replace('RRRR.RRRR', 'RRRRRRRRR'));
    const noWalls = marked(1, 1, 7, 7).filter((p) => closed[p.y]?.[p.x] !== '#');
    expect(noWalls.length).toBe(49 - 16);
    expect(computeAutoSafeZone(grid(closed, hatch))).toEqual(noWalls);
  });

  it('refresh / activate keep the 2-step zone updated while inactive and on breach', () => {
    const idle = createOrdersState().shelter;
    const on = activateShelter(idle, grid(RING_GATE, HATCH));
    expect(on.safeZone).toEqual(marked(1, 1, 5, 5));
    const breached = refreshShelterZone(on, grid(RING_BREACH, HATCH));
    expect(breached.safeZone).toEqual([]);
    expect(refreshShelterZone(idle, grid(RING_GATE, HATCH)).safeZone).toEqual(marked(1, 1, 5, 5));
  });
});
