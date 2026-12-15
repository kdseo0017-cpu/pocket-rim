/**
 * CoC build UI (director 2026-12-13) pure edit logic: placement ghost (doubled centre, rotate / nudge / drag / clamp),
 * wall / wire line handles (axis lock, turning, thickness), [줄 선택] / [제거], and which context buttons show.
 */
import { describe, expect, it } from 'vitest';
import { VIEW_CONFIG } from '../data/viewConfig';
import type { ViewConfig } from '../data/viewConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { BUILDING_KIND_IDS, placeBlueprints, toIndex } from '../sim/map';
import type { OutwardChoice, TilePos } from '../sim/map';
import { createWorld } from '../sim/world';
import type { WorldState } from '../sim/world/types';
import {
  anchorOfCenter,
  buildingRange,
  centerOfTile,
  clampCenter,
  contextActions,
  dragCenter,
  extendLine,
  footprintCentre,
  footprintTiles,
  lineAxis,
  lineEnd,
  lineLength,
  lineMemberTest,
  lineRemove,
  isOutwardTool,
  lineStructure,
  lineThickness,
  lineThrough,
  nextOutward,
  nudgeCenter,
  placementSize,
} from './buildEdit';
import { TOOL_SPECS } from './tools';
import type { ToolId } from './types';

const cfg = SIM_CONFIG;
const GRID = { width: 40, height: 30 };
const W0 = createWorld(20261213, cfg);
const WIDTH = W0.map.width;
const HATCH: TilePos = { x: W0.map.hatchIndex % WIDTH, y: Math.floor(W0.map.hatchIndex / WIDTH) };
/** Tile relative to the shelter hatch (inside the object-free start clearing). */
const at = (dx: number, dy: number): TilePos => ({ x: HATCH.x + dx, y: HATCH.y + dy });

describe('placement ghost (doubled centre)', () => {
  it('placementSize swaps w / h on odd rotations (config sizes)', () => {
    const { w, h } = cfg.build.buildings.bed.size;
    expect(placementSize('bed', 0, cfg)).toEqual({ w, h });
    expect(placementSize('bed', 1, cfg)).toEqual({ w: h, h: w });
    expect(placementSize('bed', 2, cfg)).toEqual({ w, h });
  });

  it('a tapped tile is always inside the footprint centred on it', () => {
    for (const kind of BUILDING_KIND_IDS) {
      for (const rotation of [0, 1] as const) {
        const size = placementSize(kind, rotation, cfg);
        const tile = { x: 10, y: 10 };
        const tiles = footprintTiles(anchorOfCenter(centerOfTile(tile), size), size);
        expect(tiles).toHaveLength(size.w * size.h);
        expect(tiles).toContainEqual(tile);
      }
    }
  });

  it('rotating four times about the doubled centre returns to the same footprint (no drift)', () => {
    const c = centerOfTile({ x: 7, y: 9 });
    const footprints = ([0, 1, 2, 3, 0] as const).map((r) => {
      const size = placementSize('combatLocker', r, cfg);
      return anchorOfCenter(c, size);
    });
    expect(footprints[4]).toEqual(footprints[0]);
    // A 2x1 / 1x2 swap pivots: both footprints share the clicked tile.
    const s0 = placementSize('bed', 0, cfg);
    const s1 = placementSize('bed', 1, cfg);
    expect(footprintTiles(anchorOfCenter(c, s0), s0)).toContainEqual({ x: 7, y: 9 });
    expect(footprintTiles(anchorOfCenter(c, s1), s1)).toContainEqual({ x: 7, y: 9 });
  });

  it('clampCenter keeps the footprint inside the map (by whole tiles)', () => {
    const size = { w: 2, h: 4 };
    const c = clampCenter(centerOfTile({ x: GRID.width - 1, y: 0 }), size, GRID);
    const a = anchorOfCenter(c, size);
    expect(a).toEqual({ x: GRID.width - size.w, y: 0 });
    const inside = centerOfTile({ x: 5, y: 5 });
    expect(clampCenter(inside, size, GRID)).toEqual(inside);
  });

  it('nudgeCenter moves one tile toward the arrow, never off the map', () => {
    const size = { w: 1, h: 2 };
    const c = centerOfTile({ x: 5, y: 5 });
    const a0 = anchorOfCenter(c, size);
    expect(anchorOfCenter(nudgeCenter(c, 'up', size, GRID), size)).toEqual({ x: a0.x, y: a0.y - 1 });
    expect(anchorOfCenter(nudgeCenter(c, 'right', size, GRID), size)).toEqual({ x: a0.x + 1, y: a0.y });
    expect(anchorOfCenter(nudgeCenter(c, 'down', size, GRID), size)).toEqual({ x: a0.x, y: a0.y + 1 });
    expect(anchorOfCenter(nudgeCenter(c, 'left', size, GRID), size)).toEqual({ x: a0.x - 1, y: a0.y });
    const edge = clampCenter(centerOfTile({ x: 0, y: 0 }), size, GRID);
    expect(nudgeCenter(edge, 'left', size, GRID)).toEqual(edge);
    expect(nudgeCenter(edge, 'up', size, GRID)).toEqual(edge);
  });

  it('dragCenter: the grabbed tile follows the finger tile by tile (offset kept), clamped to the map', () => {
    const size = { w: 2, h: 2 };
    const start = centerOfTile({ x: 10, y: 10 });
    const a0 = anchorOfCenter(start, size);
    const moved = dragCenter(start, { x: 10, y: 11 }, { x: 13, y: 9 }, size, GRID);
    expect(anchorOfCenter(moved, size)).toEqual({ x: a0.x + 3, y: a0.y - 2 });
    expect(dragCenter(start, { x: 10, y: 10 }, { x: 10, y: 10 }, size, GRID)).toEqual(start);
    const far = dragCenter(start, { x: 10, y: 10 }, { x: 999, y: -999 }, size, GRID);
    expect(anchorOfCenter(far, size)).toEqual({ x: GRID.width - 2, y: 0 });
  });

  it('footprintCentre is the middle of the rotated footprint', () => {
    expect(footprintCentre({ x: 3, y: 4 }, { w: 1, h: 2 })).toEqual({ x: 3.5, y: 5 });
  });
});

describe('range circle table (ViewConfig.rangeCircles.buildings)', () => {
  it('empty for now: no building has a range circle', () => {
    for (const kind of BUILDING_KIND_IDS) expect(buildingRange(kind, cfg)).toBeNull();
  });

  it('a table entry reads its radius from the config', () => {
    const view: ViewConfig = { ...VIEW_CONFIG, rangeCircles: { buildings: { alarmRadar: (c) => c.combat.weapons.huntingRifle.rangeTiles } } };
    expect(buildingRange('alarmRadar', cfg, view)).toBe(cfg.combat.weapons.huntingRifle.rangeTiles);
    expect(buildingRange('bed', cfg, view)).toBeNull();
  });
});

describe('wall / wire line handles', () => {
  it('lineStructure: only blueprint tools of the configured structures (wall, wire)', () => {
    const tools = Object.keys(TOOL_SPECS) as ToolId[];
    const line = tools.filter((t) => lineStructure(t) !== null);
    for (const t of line) {
      const action = TOOL_SPECS[t].action;
      expect(action.kind).toBe('blueprint');
      if (action.kind === 'blueprint') expect(VIEW_CONFIG.lineHandles.structures).toContain(action.structure);
    }
    expect(line.map((t) => lineStructure(t)).sort()).toEqual([...VIEW_CONFIG.lineHandles.structures].sort());
    expect(lineStructure(null)).toBeNull();
  });

  it('axis lock: only the distance along the handle direction counts; dragging back gives nothing', () => {
    const from = { x: 5, y: 5 };
    expect(lineLength(from, 'right', { x: 9, y: 12 })).toBe(4);
    expect(lineLength(from, 'up', { x: -3, y: 2 })).toBe(3);
    expect(lineLength(from, 'right', { x: 2, y: 5 })).toBe(0);
    expect(extendLine(from, 'right', { x: 8, y: 0 }, 1)).toEqual([
      { x: 6, y: 5 },
      { x: 7, y: 5 },
      { x: 8, y: 5 },
    ]);
    expect(extendLine(from, 'left', { x: 9, y: 9 }, 1)).toEqual([]);
    expect(lineEnd(from, 'down', { x: 0, y: 7 })).toEqual({ x: 5, y: 7 });
    expect(lineEnd(from, 'down', { x: 0, y: 1 })).toEqual(from);
  });

  it('turning: a second drag from the new end goes along the other axis (ㄱ shape)', () => {
    const from = { x: 2, y: 2 };
    const first = extendLine(from, 'right', { x: 5, y: 3 }, 1);
    const corner = lineEnd(from, 'right', { x: 5, y: 3 });
    const second = extendLine(corner, 'down', { x: 9, y: 4 }, 1);
    expect(corner).toEqual({ x: 5, y: 2 });
    expect(first).toEqual([
      { x: 3, y: 2 },
      { x: 4, y: 2 },
      { x: 5, y: 2 },
    ]);
    expect(second).toEqual([
      { x: 5, y: 3 },
      { x: 5, y: 4 },
    ]);
  });

  it('thickness: extra rows across the axis on the +x / +y side, plus the rows beside the start tile (PR-S S2)', () => {
    // PR-S S2: a thick line also fills the extra rows beside `from` (the corner block of a turn).
    expect(extendLine({ x: 0, y: 0 }, 'right', { x: 2, y: 0 }, 2)).toEqual([
      { x: 0, y: 1 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 0 },
      { x: 2, y: 1 },
    ]);
    expect(extendLine({ x: 0, y: 0 }, 'down', { x: 0, y: 1 }, 2)).toEqual([
      { x: 1, y: 0 },
      { x: 0, y: 1 },
      { x: 1, y: 1 },
    ]);
    // Nothing added (dragged back) => no start-side rows either.
    expect(extendLine({ x: 0, y: 0 }, 'left', { x: 3, y: 0 }, 2)).toEqual([]);
    // Wall / wire stay 1 thick; the rampart line is 2 thick (outer firing row + inner walkway).
    expect(VIEW_CONFIG.lineHandles.thickness).toEqual({ wall: 1, wire: 1, rampartWood: 2 });
  });

  it('PR-S S2: a 2-thick ㄱ turn (right then down) leaves no notch at the corner', () => {
    const first = extendLine({ x: 0, y: 0 }, 'right', { x: 3, y: 0 }, 2);
    const corner = lineEnd({ x: 0, y: 0 }, 'right', { x: 3, y: 0 });
    const second = extendLine(corner, 'down', { x: 3, y: 3 }, 2);
    const all = new Set([...first, ...second].map((t) => `${t.x},${t.y}`));
    for (const t of ['3,0', '4,0', '3,1', '4,1', '3,3', '4,3']) expect(all.has(t), t).toBe(true);
  });

  it('PR-S S2 lineThickness: the line structure thickness of the tool (rampart 2), 1 for every other tool', () => {
    expect(lineThickness('rampart')).toBe(VIEW_CONFIG.lineHandles.thickness.rampartWood);
    expect(lineThickness('wall')).toBe(VIEW_CONFIG.lineHandles.thickness.wall);
    expect(lineThickness('gate')).toBe(1);
    expect(lineThickness('floor')).toBe(1);
    expect(lineThickness(null)).toBe(1);
  });
});

describe('[줄 선택] / [제거]', () => {
  const wallLayer = cfg.build.structures.wall.layer;
  const row = [at(-3, 3), at(-2, 3), at(-1, 3), at(0, 3)];
  const built: WorldState = (() => {
    const arr = [...W0.map.structures[wallLayer]];
    for (const t of row.slice(2)) arr[toIndex(WIDTH, t.x, t.y)] = 'wall';
    const map = { ...W0.map, structures: { ...W0.map.structures, [wallLayer]: arr } };
    const bp = placeBlueprints(map, 'wall', [row[1] as TilePos], cfg.map, cfg.build);
    return { ...W0, map: bp.map };
  })();
  const pending = [row[0] as TilePos];

  it('a line member is a pending tile, a wall blueprint or a built wall', () => {
    const isMember = lineMemberTest(built, 'wall', pending, cfg);
    for (const t of row) expect(isMember(t)).toBe(true);
    expect(isMember(at(1, 3))).toBe(false);
    expect(isMember({ x: -1, y: 0 })).toBe(false);
    expect(lineMemberTest(built, 'wire', [], cfg)(row[2] as TilePos)).toBe(false);
  });

  it('lineThrough finds the whole straight run through any member; lineAxis prefers the longer run', () => {
    const isMember = lineMemberTest(built, 'wall', pending, cfg);
    expect(lineThrough(row[2] as TilePos, 'h', isMember)).toEqual(row);
    expect(lineThrough(row[2] as TilePos, 'v', isMember)).toEqual([row[2]]);
    expect(lineAxis(row[1] as TilePos, isMember)).toBe('h');
    expect(lineThrough(at(5, 5), 'h', isMember)).toEqual([]);
    // Equal runs pick horizontal.
    expect(lineAxis({ x: 0, y: 0 }, (t) => t.x === 0 && t.y === 0)).toBe('h');
  });

  it('lineRemove: pending tiles leave the selection, blueprints are cancelled, built walls get demolish', () => {
    const { selection, commands } = lineRemove(built, 'wall', row, [...pending, at(4, 4)], cfg);
    expect(selection).toEqual([at(4, 4)]);
    expect(commands).toEqual([
      { type: 'cancelBlueprints', tiles: [row[1]] },
      { type: 'designateHarvest', designation: 'demolish', tiles: [row[2], row[3]] },
    ]);
    expect(lineRemove(built, 'wall', [], pending, cfg)).toEqual({ selection: pending, commands: [] });
  });

  it('lineRemove never re-designates a wall that already has a designation, never mutates the world', () => {
    const tile = toIndex(WIDTH, (row[2] as TilePos).x, (row[2] as TilePos).y);
    const designated: WorldState = {
      ...built,
      map: { ...built.map, designations: { ...built.map.designations, [String(tile)]: { kind: 'demolish', tile, workDone: 0 } } },
    };
    const before = JSON.stringify(designated.map.designations);
    const { commands } = lineRemove(designated, 'wall', row, [], cfg);
    expect(commands.find((c) => c.type === 'designateHarvest')).toEqual({
      type: 'designateHarvest',
      designation: 'demolish',
      tiles: [row[3]],
    });
    expect(JSON.stringify(designated.map.designations)).toBe(before);
  });
});

describe('context buttons (bottom centre)', () => {
  const none = { placement: null, lineTool: false, canPickLine: false, removeCount: 0 };

  it('placement: [비우기] while the ghost is on the map; [회전] only for rotatable kinds', () => {
    for (const kind of BUILDING_KIND_IDS) {
      const rotatable = cfg.build.buildings[kind].rotatable;
      const placed = contextActions({ ...none, placement: { kind, placed: true } }, cfg);
      expect(placed).toEqual(rotatable ? ['placeClear', 'rotate'] : ['placeClear']);
      const off = contextActions({ ...none, placement: { kind, placed: false } }, cfg);
      expect(off).toEqual(rotatable ? ['rotate'] : []);
    }
  });

  it('PR-S S2: a rampart / gate tool shows [바깥 방향] first; it cycles auto → N → E → S → W → auto', () => {
    expect(contextActions({ ...none, outwardTool: true }, cfg)).toEqual(['outward']);
    expect(contextActions({ ...none, outwardTool: true, lineTool: true, canPickLine: true, removeCount: 1 }, cfg)).toEqual([
      'outward',
      'lineSelect',
      'lineRemove',
    ]);
    expect(isOutwardTool('rampart', cfg)).toBe(true);
    expect(isOutwardTool('gate', cfg)).toBe(true);
    expect(isOutwardTool('fortUpgrade', cfg)).toBe(false);
    expect(isOutwardTool('wall', cfg)).toBe(false);
    expect(isOutwardTool(null, cfg)).toBe(false);
    const cycle: OutwardChoice[] = ['auto'];
    for (let i = 0; i < 5; i++) cycle.push(nextOutward(cycle[cycle.length - 1] ?? 'auto'));
    expect(cycle).toEqual(['auto', 'north', 'east', 'south', 'west', 'auto']);
  });

  it('line tool: [줄 선택] with something to pick, [제거] with something to remove; nothing otherwise', () => {
    expect(contextActions({ ...none, lineTool: true, canPickLine: true, removeCount: 3 }, cfg)).toEqual(['lineSelect', 'lineRemove']);
    expect(contextActions({ ...none, lineTool: true, canPickLine: true, removeCount: 0 }, cfg)).toEqual(['lineSelect']);
    expect(contextActions({ ...none, lineTool: true }, cfg)).toEqual([]);
    expect(contextActions(none, cfg)).toEqual([]);
  });
});
