import { describe, expect, it } from 'vitest';
import { getStoveHygiene } from '../food';
import type { BuildingId, TilePos } from '../map';
import * as worldModule from './index';
import type { ResearchMoodWorldApi, WorldState } from './types';
import {
  W0,
  at,
  atHour,
  cfg,
  idxOf,
  must,
  rect,
  ringOf,
  withBuilt,
  withBuildingPatch,
  withBuildings,
  withSlots,
} from './testHelpers';

// W2-4 1B contracts: the world gains these queries in phase 2 (the cast keeps typecheck green).
const api = worldModule as unknown as ResearchMoodWorldApi;

const R = cfg.research.light.radius;
/** RES-22 daylight = the PWR-13 solar window (no new number). */
const { sunriseHour, sunsetHour } = must(cfg.power.solarPanels.solarPanel);
const { comfort } = cfg.temp;
const NOON = Math.floor((sunriseHour + sunsetHour) / 2);
const MIDNIGHT = 0;

const lit = (w: WorldState, p: TilePos): boolean => api.isTileLit(w, idxOf(p), cfg);

/**
 * North of the hatch (object-free dx -6..7, dy -6..-1): a wall ring, roof over the interior (dx -5..6, dy -5..-2,
 * 12×4 = one big indoor room), optionally floored, optionally split by a wall column at dx 1 into room A
 * (dx -5..0) and room B (dx 2..6).
 */
function northRoom(opts: { readonly split?: boolean; readonly floor?: boolean } = {}): WorldState {
  const walls = [...ringOf(-6, -6, 7, -1), ...(opts.split === true ? rect(1, -5, 1, -2) : [])];
  const interior = rect(-5, -5, 6, -2).filter((p) => !walls.some((q) => q.x === p.x && q.y === p.y));
  let w = withBuilt(W0, 'wall', walls, false);
  w = withBuilt(w, 'roof', interior, false);
  if (opts.floor === true) w = withBuilt(w, 'floor', interior, false);
  return w;
}

/** A completed lamp at `pos`, working by default (enabled, powered, not broken). */
function withLamp(w: WorldState, pos: TilePos, working = true): { world: WorldState; lampId: BuildingId } {
  const b = withBuildings(w, [{ kind: 'lamp', pos }]);
  const lampId = must(b.ids[0]);
  return { world: working ? withSlots(b.world, lampId) : b.world, lampId };
}

const roomIdOf = (w: WorldState, p: TilePos): number => w.map.roomIdByTile[idxOf(p)] ?? -1;
const withRoomTemp = (w: WorldState, p: TilePos, celsius: number): WorldState => ({
  ...w,
  climate: { ...w.climate, roomTemps: { ...w.climate.roomTemps, [String(roomIdOf(w, p))]: celsius } },
});

describe('RES-22 isTileLit (director W2-4 1B: same space + Euclidean radius)', () => {
  it('RES-22 config: radius is a positive integer (tests below derive every distance from it)', () => {
    expect(Number.isInteger(R) && R > 0).toBe(true);
    expect(cfg.research.light.sourceKinds).toContain('lamp');
  });

  it('RES-22 the north room is ONE indoor room (fixture check)', () => {
    const w = northRoom();
    const id = roomIdOf(w, at(-5, -5));
    expect(id).toBeGreaterThanOrEqual(0);
    expect(roomIdOf(w, at(6, -2))).toBe(id);
    expect(must(w.map.rooms.find((r) => r.id === id)).indoor).toBe(true);
  });

  it('RES-22 indoor, big room: a lamp OUTSIDE the radius in the same room = dark; ON the radius boundary = lit', () => {
    // lamp at the room's west end (-5, -5); distances along the row and a (3, 4)-style diagonal derived from R.
    const { world } = withLamp(northRoom(), at(-5, -5));
    expect(R).toBeLessThanOrEqual(10); // the room interior spans 12 columns: both sides of the boundary fit inside
    expect(lit(world, at(-5 + R, -5))).toBe(true); // dx = R, dy = 0 -> dx² + dy² = R² (boundary, inclusive)
    expect(lit(world, at(-5 + R + 1, -5))).toBe(false); // R + 1 -> outside, same room
    expect(lit(world, at(6, -2))).toBe(false); // far end of the big room
    // just outside diagonally: dx = R, dy = 1 -> R² + 1 > R²
    expect(lit(world, at(-5 + R, -4))).toBe(false);
    expect(lit(world, at(-5, -5))).toBe(true); // the lamp's own tile
  });

  it('RES-22 indoor, (3, 4, 5) Euclidean boundary: dx 4 dy 3 = 25 lit at radius 5; Chebyshev / Manhattan are not used', () => {
    const { world } = withLamp(northRoom(), at(-5, -5));
    const d2 = (dx: number, dy: number): boolean => dx * dx + dy * dy <= R * R;
    for (const [dx, dy] of [
      [4, 3],
      [3, 3],
      [5, 3],
      [6, 0],
      [2, 3],
    ] as const) {
      expect(lit(world, at(-5 + dx, -5 + dy))).toBe(d2(dx, dy));
    }
  });

  it('RES-22 indoor: a lamp in the ADJACENT room through the wall = dark, even within the radius', () => {
    const split = northRoom({ split: true });
    expect(roomIdOf(split, at(0, -3))).not.toBe(roomIdOf(split, at(2, -3)));
    const { world } = withLamp(split, at(0, -3)); // room A, east edge
    expect(lit(world, at(-2, -3))).toBe(true); // room A, distance 2
    expect(lit(world, at(2, -3))).toBe(false); // room B through the wall, distance 2
    expect(lit(world, at(3, -3))).toBe(false);
    // control: the same distance inside room B with a lamp in room B is lit
    const inB = withLamp(split, at(2, -5)).world;
    expect(lit(inB, at(2, -3))).toBe(true);
  });

  it('RES-22 indoor: no daylight indoors — an unlit room tile is dark at noon too', () => {
    const w = atHour(northRoom(), NOON);
    expect(lit(w, at(0, -3))).toBe(false);
  });

  it('RES-22 indoor: an outdoor lamp within the radius does not light an indoor tile', () => {
    const { world } = withLamp(northRoom(), at(0, 1)); // outdoors, south of the hatch
    expect(lit(atHour(world, NOON), at(0, -2))).toBe(false); // distance 3, indoor
    expect(lit(atHour(world, MIDNIGHT), at(0, -2))).toBe(false);
  });

  it('RES-22 outdoor: day hours (sunriseHour <= hour < sunsetHour) are lit without any lamp', () => {
    for (const hour of [sunriseHour, NOON, sunsetHour - 1]) expect(lit(atHour(W0, hour), at(3, 3))).toBe(true);
    for (const hour of [sunsetHour, MIDNIGHT, sunriseHour - 1]) expect(lit(atHour(W0, hour), at(3, 3))).toBe(false);
  });

  it('RES-22 outdoor at night: an outdoor working lamp within the radius lights the tile (boundary inclusive)', () => {
    const { world } = withLamp(W0, at(R + 1, 3));
    const night = atHour(world, MIDNIGHT);
    expect(lit(night, at(1, 3))).toBe(true); // dx = R
    expect(lit(night, at(0, 3))).toBe(false); // dx = R + 1
    expect(lit(night, at(R + 1, 3))).toBe(true);
  });

  it('RES-22 outdoor at night: a lamp inside an indoor room never lights an outdoor tile (wall-blocked)', () => {
    const { world } = withLamp(northRoom(), at(0, -2)); // indoor, distance 3 to (0, 1)
    expect(lit(atHour(world, MIDNIGHT), at(0, 1))).toBe(false);
    expect(lit(atHour(world, NOON), at(0, 1))).toBe(true); // daylight still applies outdoors
  });

  it('RES-22 working source = completed lamp AND enabled AND powered AND not broken', () => {
    const base = withLamp(W0, at(R + 1, 3), false);
    const night = (w: WorldState): WorldState => atHour(w, MIDNIGHT);
    const tile = at(3, 3);
    expect(lit(night(base.world), tile)).toBe(false); // never balanced: powered slot false
    const powered = withSlots(base.world, base.lampId);
    expect(lit(night(powered), tile)).toBe(true);
    expect(lit(night(withBuildingPatch(powered, base.lampId, { enabled: false })), tile)).toBe(false);
    expect(lit(night(withSlots(powered, base.lampId, { broken: true })), tile)).toBe(false);
  });

  it('RES-22 only light.sourceKinds light: a powered electric stove in range does not', () => {
    const b = withBuildings(W0, [{ kind: 'electricStove', pos: at(4, 3) }]);
    const w = atHour(withSlots(b.world, must(b.ids[0])), MIDNIGHT);
    expect(lit(w, at(3, 3))).toBe(false);
  });

  it('RES-22 pure: the same world gives the same answer and is not mutated', () => {
    const { world } = withLamp(northRoom(), at(-5, -5));
    const snapshot = JSON.stringify(world.map.buildingsById);
    expect(lit(world, at(0, -5))).toBe(lit(world, at(0, -5)));
    expect(JSON.stringify(world.map.buildingsById)).toBe(snapshot);
  });
});

describe('RES-21~23 getResearchBenchConditions (judged at the bench anchor)', () => {
  /** A floored north room, a bench anchored at `benchAt` (2×1, rotation 0), a lamp at (-5, -5). */
  const benchRoom = (benchAt: TilePos, floor = true): { world: WorldState; benchId: BuildingId; lampId: BuildingId } => {
    const lamp = withLamp(northRoom({ floor }), at(-5, -5));
    const b = withBuildings(lamp.world, [{ kind: 'researchBench', pos: benchAt }]);
    return { world: b.world, benchId: must(b.ids[0]), lampId: lamp.lampId };
  };

  it('null for an unknown building and for a building that is not a research.benchKinds kind', () => {
    const { world, lampId } = benchRoom(at(-3, -5));
    expect(api.getResearchBenchConditions(world, 999, cfg)).toBeNull();
    expect(api.getResearchBenchConditions(world, lampId, cfg)).toBeNull();
  });

  it('a floored, lit, comfortable room: no penalty', () => {
    const { world, benchId } = benchRoom(at(-3, -5));
    const w = withRoomTemp(world, at(-3, -5), (comfort.min + comfort.max) / 2);
    expect(api.getResearchBenchConditions(w, benchId, cfg)).toEqual({ dirty: false, dark: false, temperatureOutOfRange: false });
  });

  it('RES-21 dirty = FOOD-35 getStoveHygiene(bench) === dirty (soil floor in the room)', () => {
    const clean = benchRoom(at(-3, -5));
    const dirty = benchRoom(at(-3, -5), false);
    const judge = (w: WorldState, id: BuildingId): boolean =>
      getStoveHygiene(w.map, must(w.map.buildingsById[id]), cfg.food, cfg.build) === 'dirty';
    expect(judge(clean.world, clean.benchId)).toBe(false);
    expect(judge(dirty.world, dirty.benchId)).toBe(true);
    expect(must(api.getResearchBenchConditions(clean.world, clean.benchId, cfg)).dirty).toBe(false);
    expect(must(api.getResearchBenchConditions(dirty.world, dirty.benchId, cfg)).dirty).toBe(true);
    // outdoors on bare soil: the footprint is dirty
    const out = withBuildings(W0, [{ kind: 'researchBench', pos: at(3, 3) }]);
    expect(must(api.getResearchBenchConditions(out.world, must(out.ids[0]), cfg)).dirty).toBe(true);
  });

  it('RES-22 dark is judged at the ANCHOR: anchor on the radius boundary = lit even if the other footprint tile is outside', () => {
    const onEdge = benchRoom(at(-5 + R, -5)); // anchor dx = R (lit), second tile dx = R + 1 (outside)
    expect(must(api.getResearchBenchConditions(onEdge.world, onEdge.benchId, cfg)).dark).toBe(false);
    const beyond = benchRoom(at(-5 + R + 1, -5));
    expect(must(api.getResearchBenchConditions(beyond.world, beyond.benchId, cfg)).dark).toBe(true);
  });

  it('RES-23 temperatureOutOfRange: comfort bounds are comfortable; just outside on either side is not', () => {
    const { world, benchId } = benchRoom(at(-3, -5));
    const judge = (celsius: number): boolean =>
      must(api.getResearchBenchConditions(withRoomTemp(world, at(-3, -5), celsius), benchId, cfg)).temperatureOutOfRange;
    expect(judge(comfort.min)).toBe(false);
    expect(judge(comfort.max)).toBe(false);
    expect(judge(comfort.min - 0.5)).toBe(true);
    expect(judge(comfort.max + 0.5)).toBe(true);
  });
});
