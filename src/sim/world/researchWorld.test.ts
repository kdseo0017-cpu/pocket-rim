import { describe, expect, it } from 'vitest';
import { getStoveHygiene } from '../food';
import type { BuildingId, TilePos } from '../map';
import * as worldModule from './index';
import type { ResearchMoodWorldApi, WorldState } from './types';
import {
  W0,
  at,
  cfg,
  idxOf,
  must,
  rect,
  ringOf,
  withBuilt,
  withBuildings,
} from './testHelpers';

// W2-4 1B contracts: the world gains these queries in phase 2 (the cast keeps typecheck green).
const api = worldModule as unknown as ResearchMoodWorldApi;

const { comfort } = cfg.temp;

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

const roomIdOf = (w: WorldState, p: TilePos): number => w.map.roomIdByTile[idxOf(p)] ?? -1;
const withRoomTemp = (w: WorldState, p: TilePos, celsius: number): WorldState => ({
  ...w,
  climate: { ...w.climate, roomTemps: { ...w.climate.roomTemps, [String(roomIdOf(w, p))]: celsius } },
});

describe('RES-22 darkness (deleted by overhaul R0)', () => {
  it('RES-22 no isTileLit query, no light config and no dark condition remain', () => {
    expect('isTileLit' in worldModule).toBe(false);
    expect('light' in cfg.research).toBe(false);
    expect('darkMultiplier' in cfg.research.speed).toBe(false);
  });
});

describe('RES-21~23 getResearchBenchConditions (judged at the bench anchor)', () => {
  /** A floored north room, a bench anchored at `benchAt` (2×1, rotation 0), a heater (not a bench kind) at (-5, -5). */
  const benchRoom = (benchAt: TilePos, floor = true): { world: WorldState; benchId: BuildingId; otherId: BuildingId } => {
    const other = withBuildings(northRoom({ floor }), [{ kind: 'heater', pos: at(-5, -5) }]);
    const b = withBuildings(other.world, [{ kind: 'researchBench', pos: benchAt }]);
    return { world: b.world, benchId: must(b.ids[0]), otherId: must(other.ids[0]) };
  };

  it('null for an unknown building and for a building that is not a research.benchKinds kind', () => {
    const { world, otherId } = benchRoom(at(-3, -5));
    expect(api.getResearchBenchConditions(world, 999, cfg)).toBeNull();
    expect(api.getResearchBenchConditions(world, otherId, cfg)).toBeNull();
  });

  it('a floored, comfortable room: no penalty (overhaul R0: no dark condition)', () => {
    const { world, benchId } = benchRoom(at(-3, -5));
    const w = withRoomTemp(world, at(-3, -5), (comfort.min + comfort.max) / 2);
    expect(api.getResearchBenchConditions(w, benchId, cfg)).toEqual({ dirty: false, temperatureOutOfRange: false });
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
