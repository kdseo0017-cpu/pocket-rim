import { describe, expect, it } from 'vitest';
import { createRng } from '../rng';
import {
  computeRooms,
  generateMap,
  isTilePassable,
} from './index';
import type { MapState, StructureKind } from './types';
import {
  CLEAN,
  bcfg,
  blankRows,
  makeMap,
  mcfg,
  rect,
  ring,
  withBuilding,
  withStructures,
} from './testHelpers';

describe('MAP-40 room detection', () => {
  const big = makeMap(blankRows(12, 10));
  // 6x6 outer ring at (2,2) with a door at (2,4) -> 4x4 interior (3..6, 3..6)
  const walls = ring(2, 2, 6, 6).filter((t) => !(t.x === 2 && t.y === 4));
  const room = withStructures(big, [
    ...walls.map((t) => ['wall', t.x, t.y] as [StructureKind, number, number]),
    ['door', 2, 4],
  ]);
  const interior = rect(3, 3, 4, 4).map((t) => t.y * 12 + t.x);

  it('MAP-40 a closed wall + door ring makes one room of its interior', () => {
    const r = computeRooms(room, mcfg, bcfg);
    expect(r.rooms).toEqual([{ id: 0, tileCount: 16, roofedCount: 0, indoor: false }]);
    r.roomIdByTile.forEach((id, i) => expect(id).toBe(interior.includes(i) ? 0 : -1));
  });

  it('MAP-40 indoor when roofed ratio >= 0.75 (inclusive)', () => {
    const roofs = (n: number): MapState =>
      withStructures(
        room,
        interior.slice(0, n).map((i) => ['roof', i % 12, Math.floor(i / 12)] as [StructureKind, number, number]),
      );
    expect(computeRooms(roofs(12), mcfg, bcfg).rooms[0]).toEqual({ id: 0, tileCount: 16, roofedCount: 12, indoor: true });
    expect(computeRooms(roofs(11), mcfg, bcfg).rooms[0]?.indoor).toBe(false);
  });

  it('MAP-40 an open gap (no door) means no room', () => {
    const open = withStructures(
      big,
      walls.map((t) => ['wall', t.x, t.y] as [StructureKind, number, number]),
    );
    expect(computeRooms(open, mcfg, bcfg).rooms).toEqual([]);
  });

  it('MAP-40 room ids follow row-major order of their first tile; natural rock is a boundary', () => {
    const rows = blankRows(12, 10);
    rows[6] = '...RRR......';
    rows[7] = '...R.R......';
    rows[8] = '...RRR......';
    const two = withStructures(
      makeMap(rows),
      ring(6, 1, 3, 3).map((t) => ['wall', t.x, t.y] as [StructureKind, number, number]),
    );
    const r = computeRooms(two, mcfg, bcfg);
    expect(r.rooms).toEqual([
      { id: 0, tileCount: 1, roofedCount: 0, indoor: false },
      { id: 1, tileCount: 1, roofedCount: 0, indoor: false },
    ]);
    expect(r.roomIdByTile[2 * 12 + 7]).toBe(0);
    expect(r.roomIdByTile[7 * 12 + 4]).toBe(1);
  });

  it('MAP-40 does not mutate the input map', () => {
    expect(() => computeRooms(room, mcfg, bcfg)).not.toThrow();
    expect(room.dirtyFlags).toEqual(CLEAN);
    expect(computeRooms(room, mcfg, bcfg).roomIdByTile).not.toBe(room.roomIdByTile);
  });
});


describe('MAP-40 room boundaries from buildings', () => {
  const big = makeMap(blankRows(12, 10));
  const walls = ring(2, 2, 6, 6).filter((t) => !(t.x === 2 && t.y === 4));
  const shell = withStructures(
    big,
    walls.map((t) => ['wall', t.x, t.y] as [StructureKind, number, number]),
  );

  it('MAP-40 hvac is not a boundary', () => {
    const built = withStructures(shell, [
      ['wall', 2, 4],
      ['floor', 3, 3],
      ...rect(3, 3, 4, 4).map((t) => ['roof', t.x, t.y] as [StructureKind, number, number]),
    ]);
    const room = withBuilding({ ...built, ...computeRooms(built, mcfg, bcfg) }, 'hvac', 3, 3);
    expect(isTilePassable(room, 3 * 12 + 3, mcfg, bcfg)).toBe(false);
    expect(computeRooms(room, mcfg, bcfg).rooms).toEqual([{ id: 0, tileCount: 16, roofedCount: 16, indoor: true }]);
  });

  it('MAP-40 an impassable building that is not a room boundary (wood generator) does not split or shrink the room', () => {
    const room = withBuilding(withStructures(shell, [['wall', 2, 4]]), 'woodGenerator', 3, 3);
    expect(computeRooms(room, mcfg, bcfg).rooms).toEqual([{ id: 0, tileCount: 16, roofedCount: 0, indoor: false }]);
  });
});


describe('MAP-40 open plain (overhaul R0 MAP-91)', () => {
  it('MAP-40 generated 120x90 map: no room before building (every tile floods from the open map edge)', () => {
    const { map } = generateMap(createRng(1), mcfg);
    const r = computeRooms(map, mcfg, bcfg);
    expect(r.rooms).toEqual([]);
    expect([...r.roomIdByTile].every((id) => id === -1)).toBe(true);
  });
});
