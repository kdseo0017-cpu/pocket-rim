/**
 * PR-R S1 structure HP bars (map.md MAP-70, combat.md CMB-45): one small bar per damaged feature (map.structureHp
 * entry), none for full-HP features, the combat HUD's three colour bands, a 1x1 bar over its tile and a building's bar
 * over its footprint's top row, culled by the visible bounds, never thinner / narrower than the pixel floors.
 * Oracles come from the config and the sim map API — never from the drawer.
 */
import { describe, expect, it } from 'vitest';
import { RAID_PRESET_CONFIG } from '../data/raidPresetConfig';
import { VIEW_CONFIG } from '../data/viewConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { getBuildingFootprint, toTilePos } from '../sim/map';
import type { MapState } from '../sim/map/types';
import { createRaidPresetWorld } from '../sim/world';
import { drawStructureHpBars, structureHpBarColour } from './structureHpBars';
import { OFFSET_X, OFFSET_Y, record } from './testHelpers';
import type { CtxCall } from './testHelpers';
import type { TileBounds } from './types';
import { PALETTE } from './visuals/palette';

const build = SIM_CONFIG.build;
const bands = VIEW_CONFIG.combatHud.hpBar;
const base = createRaidPresetWorld(SIM_CONFIG, RAID_PRESET_CONFIG).map;
const ALL: TileBounds = { minX: 0, minY: 0, maxX: base.width - 1, maxY: base.height - 1 };
const wallTile = base.structures.building.indexOf('wall');
const wallMax = build.structures.wall.maxHp ?? Number.NaN;
const building = Object.values(base.buildingsById).find((b) => {
  const fp = getBuildingFootprint(base, b.kind, toTilePos(base.width, b.anchorTile), b.rotation, build) ?? [];
  return fp.length > 1;
});

const withHp = (hp: Record<string, number>): MapState => ({ ...base, structureHp: hp });
const fillRects = (calls: readonly CtxCall[]): { colour: unknown; x: number; y: number; w: number; h: number }[] => {
  const out: { colour: unknown; x: number; y: number; w: number; h: number }[] = [];
  let colour: unknown = null;
  for (const c of calls) {
    if (c.fn === 'set:fillStyle') colour = c.args[0];
    if (c.fn === 'fillRect') {
      const [x, y, w, h] = c.args as number[];
      out.push({ colour, x: x ?? 0, y: y ?? 0, w: w ?? 0, h: h ?? 0 });
    }
  }
  return out;
};

describe('PR-R S1 structure HP bars', () => {
  it('no damaged feature → nothing drawn (a full-HP feature has no entry and no bar)', () => {
    expect(base.structureHp).toEqual({});
    expect(record(32, (env) => drawStructureHpBars(env, base, ALL, build, bands))).toEqual([]);
  });

  it('a damaged wall: a dark back plate then a fill as wide as the HP ratio, over the wall tile, in the HUD colour band', () => {
    expect(wallTile).toBeGreaterThanOrEqual(0);
    const px = 32;
    const hp = wallMax * 0.5;
    const rects = fillRects(record(px, (env) => drawStructureHpBars(env, withHp({ [String(wallTile)]: hp }), ALL, build, bands)));
    expect(rects).toHaveLength(2);
    const [back, fill] = rects as [(typeof rects)[number], (typeof rects)[number]];
    expect(back.colour).toBe(PALETTE.enemyHpBack);
    expect(fill.colour).toBe(structureHpBarColour(0.5, bands));
    expect(back.w).toBeGreaterThan(fill.w);
    expect(fill.w / (back.w - 2)).toBeCloseTo(0.5, 1);
    // over its tile: inside the tile's screen columns and in the tile's upper half
    const p = toTilePos(base.width, wallTile);
    expect(fill.x).toBeGreaterThanOrEqual(p.x * px + OFFSET_X);
    expect(fill.x + back.w - 2).toBeLessThanOrEqual((p.x + 1) * px + OFFSET_X);
    expect(fill.y).toBeGreaterThanOrEqual(p.y * px + OFFSET_Y);
    expect(fill.y).toBeLessThan((p.y + 0.5) * px + OFFSET_Y);
  });

  it('three colour bands: green ≥ yellowBelow > yellow ≥ redBelow > red', () => {
    expect(structureHpBarColour(1, bands)).toBe(PALETTE.facBatteryOk);
    expect(structureHpBarColour(bands.yellowBelow, bands)).toBe(PALETTE.facBatteryOk);
    expect(structureHpBarColour(bands.yellowBelow - 0.01, bands)).toBe(PALETTE.facBoltYellow);
    expect(structureHpBarColour(bands.redBelow, bands)).toBe(PALETTE.facBoltYellow);
    expect(structureHpBarColour(bands.redBelow - 0.01, bands)).toBe(PALETTE.facBroken);
  });

  it('zoomed far out the bar keeps its pixel floors (still visible)', () => {
    const rects = fillRects(record(4, (env) => drawStructureHpBars(env, withHp({ [String(wallTile)]: wallMax * 0.9 }), ALL, build, bands)));
    const fill = rects[1]!;
    expect(rects[0]!.w - 2).toBeGreaterThanOrEqual(14);
    expect(fill.h).toBeGreaterThanOrEqual(3);
  });

  it('a multi-tile building: one bar centred over its footprint top row', () => {
    expect(building).toBeDefined();
    const b = building!;
    const fp = (getBuildingFootprint(base, b.kind, toTilePos(base.width, b.anchorTile), b.rotation, build) ?? []).map((t) => toTilePos(base.width, t));
    const minX = Math.min(...fp.map((p) => p.x));
    const maxX = Math.max(...fp.map((p) => p.x));
    const minY = Math.min(...fp.map((p) => p.y));
    const px = 32;
    const maxHp = build.buildings[b.kind].maxHp;
    const rects = fillRects(record(px, (env) => drawStructureHpBars(env, withHp({ [String(b.anchorTile)]: maxHp * 0.2 }), ALL, build, bands)));
    expect(rects).toHaveLength(2);
    const back = rects[0]!;
    expect(rects[1]!.colour).toBe(PALETTE.facBroken);
    const centre = back.x + back.w / 2;
    expect(Math.abs(centre - (((minX + maxX + 1) / 2) * px + OFFSET_X))).toBeLessThanOrEqual(1);
    expect(back.y).toBeGreaterThanOrEqual(minY * px + OFFSET_Y - 1);
    expect(back.y).toBeLessThan((minY + 0.5) * px + OFFSET_Y);
  });

  it('culled outside the visible bounds; null bounds draw nothing', () => {
    const p = toTilePos(base.width, wallTile);
    const map = withHp({ [String(wallTile)]: 1 });
    const away: TileBounds = { minX: p.x + 2, minY: p.y + 2, maxX: p.x + 10, maxY: p.y + 10 };
    expect(record(32, (env) => drawStructureHpBars(env, map, away, build, bands))).toEqual([]);
    expect(record(32, (env) => drawStructureHpBars(env, map, null, build, bands))).toEqual([]);
  });
});
