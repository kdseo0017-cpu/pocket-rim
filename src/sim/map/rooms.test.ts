import { describe, expect, it } from 'vitest';
import { createRng } from '../rng';
import {
  computeRooms,
  generateMap,
  isTilePassable,
  toIndex,
} from './index';
import type { CanyonMeta, MapState, StructureKind } from './types';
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

  it('MAP-40 a wall-embedded cooler / vent closes the wall ring like a wall (OQ-122)', () => {
    for (const kind of ['cooler', 'vent'] as const) {
      const room = withBuilding(shell, kind, 2, 4, 3);
      expect(isTilePassable(room, 4 * 12 + 2, mcfg, bcfg), kind).toBe(false);
      expect(computeRooms(room, mcfg, bcfg).rooms, kind).toEqual([{ id: 0, tileCount: 16, roofedCount: 0, indoor: false }]);
    }
  });

  it('MAP-40 an impassable building that is not a room boundary (table) does not split or shrink the room', () => {
    const room = withBuilding(withBuilding(shell, 'cooler', 2, 4, 3), 'table', 3, 3);
    expect(computeRooms(room, mcfg, bcfg).rooms).toEqual([{ id: 0, tileCount: 16, roofedCount: 0, indoor: false }]);
  });
});


describe('MAP-40 canyon map (PR-W3-0)', () => {
  it('MAP-40 canyon map: the outdoor flood enters from the canyon entrance; a sealed canyon makes one non-indoor room', () => {
    // Hand-made canyon-like map: bedrock all around, a 2-row corridor open at the east edge (x = 11, rows 3..4).
    //             012345678901
    const rows = ['XXXXXXXXXXXX', // 0
      'X..........X', //           1
      'X..H....XXXX', //           2  corridor wall
      'X...........', //           3  corridor (x0 = 8 .. x1 = 11)
      'X...........', //           4
      'X.......XXXX', //           5  corridor wall
      'X..........X', //           6
      'XXXXXXXXXXXX']; //          7
    const width = 12;
    const canyon: CanyonMeta = {
      entry: 'east',
      x0: 8,
      x1: 11,
      y0: 3,
      y1: 4,
      mouthTile: toIndex(width, 8, 3),
      entranceTiles: [toIndex(width, 11, 3), toIndex(width, 11, 4)],
    };
    const map = makeMap(rows, { layout: 'mountainEast', canyon });
    // Open canyon: everything flood-fills from the entrance -> outdoors, no room.
    const open = computeRooms(map, mcfg, bcfg);
    expect(open.rooms).toEqual([]);
    expect([...open.roomIdByTile].every((id) => id === -1)).toBe(true);

    // Wall + door across the corridor just inside the entrance (x = 10): the whole plain becomes one room, not indoor.
    const sealed = withStructures(map, [
      ['wall', 10, 3],
      ['door', 10, 4],
    ]);
    const r = computeRooms(sealed, mcfg, bcfg);
    const inside: number[] = [];
    rows.forEach((row, y) => [...row].forEach((ch, x) => {
      // Everything but bedrock, minus the sealed corridor cells (x >= 10 on the corridor rows: wall, door, entrance).
      if (ch !== 'X' && !(x >= 10 && y >= canyon.y0 && y <= canyon.y1)) inside.push(toIndex(width, x, y));
    }));
    expect(r.rooms).toEqual([{ id: 0, tileCount: inside.length, roofedCount: 0, indoor: false }]);
    r.roomIdByTile.forEach((id, i) => expect(id, `tile ${i}`).toBe(inside.includes(i) ? 0 : -1));
    for (const t of canyon.entranceTiles) expect(r.roomIdByTile[t]).toBe(-1);
  });

  it('MAP-40/13 generated canyon map: no room before building; walling the corridor next to the entrance makes the whole plain one non-indoor room', () => {
    const { map } = generateMap(createRng(1), mcfg);
    expect(map.canyon).not.toBeNull();
    const c = map.canyon as CanyonMeta;
    expect(computeRooms(map, mcfg, bcfg).rooms).toEqual([]);
    const sealColumn = c.x1 - 1;
    const walls: [StructureKind, number, number][] = [];
    for (let y = c.y0; y <= c.y1; y++) walls.push(['wall', sealColumn, y]);
    const sealed = withStructures(map, walls);
    const entrance = new Set(c.entranceTiles);
    let inside = 0;
    for (let i = 0; i < map.width * map.height; i++) if (isTilePassable(sealed, i, mcfg, bcfg) && !entrance.has(i)) inside++;
    const r = computeRooms(sealed, mcfg, bcfg);
    expect(r.rooms).toEqual([{ id: 0, tileCount: inside, roofedCount: 0, indoor: false }]);
    expect(r.roomIdByTile[map.hatchIndex]).toBe(0);
    for (const t of c.entranceTiles) expect(r.roomIdByTile[t]).toBe(-1);
  });
});
