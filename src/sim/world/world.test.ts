import { describe, expect, it } from 'vitest';
import { AI_CONFIG } from '../../data/aiConfig';
import { MOVEMENT_CONFIG } from '../../data/movementConfig';
import { ITEM_CONFIG } from '../../data/itemConfig';
import { WORK_CONFIG } from '../../data/workConfig';
import { SIM_CONFIG, WORLD_CONFIG } from '../../data/worldConfig';
import * as aiModule from '../ai';
import type { AiApi, ColonistProfile, SkillTalents } from '../ai/types';
import { createHealthState } from '../health';
import type { BodyPartId } from '../health';
import {
  generateMap,
  getTileSpeed,
  toTilePos,
} from '../map';
import { createRngStreams } from '../rng';
import * as worldModule from './index';
import {
  buildNav,
  createWorld,
  getColonistTile,
  getGameTime,
  getMoveSpeed,
  getWorkSpeed,
  removeColonist,
  serializeWorld,
  spawnColonist,
  stepWorld,
  ticksPerGameDay,
} from './index';
import { HOURLY_BUCKET_IDS, SKILL_IDS, WORK_TYPE_IDS } from './types';
import type { SimCommand, WorldApi, WorldState } from './types';
import {
  ALL_DIRTY,
  CLEAN,
  HATCH,
  SEED,
  TABLES,
  W0,
  WALL_STONE,
  WIDTH,
  at,
  centerOf,
  cfg,
  eventsOf,
  idxOf,
  must,
  run,
  runUntil,
  step,
  tileOfColonist,
  withBuilt,
  withItem,
  withPriorities,
} from './testHelpers';

describe('world module surface', () => {
  it('implements the WorldApi contract', () => {
    const api: WorldApi = worldModule;
    expect(typeof api.stepWorld).toBe('function');
    expect(typeof api.deserializeSave).toBe('function');
    expect(typeof api.isHourlyDue).toBe('function');
    expect(typeof api.depositToStorage).toBe('function');
  });
});

describe('config spec values', () => {
  it('[F] world & work values', () => {
    expect(WORLD_CONFIG.ticksPerGameHour).toBe(375);
    expect(WORLD_CONFIG.ticksPerRealSecond1x).toBe(10);
    expect(WORLD_CONFIG.colonistCount).toBe(3);
    expect(WORLD_CONFIG.speedOptions).toEqual([1, 3, 6, 12]);
    expect(WORK_CONFIG.workTypeOrder).toEqual(WORK_TYPE_IDS);
    expect(WORK_CONFIG.workTypeOrder[0]).toBe('firefighting');
    expect(WORK_CONFIG.designationWork).toEqual({
      mine: { workType: 'construction', skill: 'construction', activity: 'mine' },
      deconstruct: { workType: 'construction', skill: 'construction', activity: 'mine' },
      demolish: { workType: 'construction', skill: 'construction', activity: 'construct' },
      chop: { workType: 'growing', skill: 'plants', activity: 'chop' },
      forage: { workType: 'growing', skill: 'plants', activity: 'forage' },
    });
    expect(WORK_CONFIG.construction).toEqual({ workType: 'construction', skill: 'construction' });
    expect(WORK_CONFIG.hauling).toEqual({ workType: 'hauling' });
    // W2-2 (GDD §2-5): sowing / crop harvest = growing + plants, bills = cooking + cooking.
    expect(WORK_CONFIG.growing).toEqual({ workType: 'growing', skill: 'plants' });
    expect(WORK_CONFIG.cooking).toEqual({ workType: 'cooking', skill: 'cooking' });
  });

  it('WLD-16 calendar (director decision PR-D, 2026-12-02): [F] 24 game hours per day, [T] day 1 starts at 06:00', () => {
    expect(WORLD_CONFIG.hoursPerGameDay).toBe(24);
    expect(WORLD_CONFIG.startHour).toBe(6);
    expect(WORLD_CONFIG.startHour).toBeGreaterThanOrEqual(0);
    expect(WORLD_CONFIG.startHour).toBeLessThan(WORLD_CONFIG.hoursPerGameDay);
  });

  it('[T] initial values (Claude proposal, 2026-11-30)', () => {
    // W2-2 [F] (director 2026-12-03): + 15 preserved meals (NDS-23 emergency food).
    // PR-W3-2A WLD-90 (OQ-325): shelter emergency kit = textile [T 20] + emergency personal smoke [F 3].
    expect(WORLD_CONFIG.startingStorage).toEqual({
      wood: 20,
      stone: 20,
      steel: 20,
      parts: 4,
      textile: 20,
      preservedMeal: 15,
      emergencySmoke: 3,
    });
    expect(WORK_CONFIG.defaultPriority).toBe(3);
    expect(WORK_CONFIG.carryCapacity).toBe(75);
    expect(WORK_CONFIG.minWorkSpeed).toBe(0.1);
    // W2-3: starting skills come from the AI-31/32 generation; the 3~6 range key is gone (WLD-20).
    expect('startingSkillLevel' in WORK_CONFIG).toBe(false);
  });

  it('[F] AI-10 work priority range 0..4 (GDD §2-5: 0 = disabled, 1 = first); the default priority is inside it', () => {
    expect(WORK_CONFIG.priorityRange).toEqual({ min: 0, max: 4 });
    expect(WORK_CONFIG.defaultPriority).toBeGreaterThan(WORK_CONFIG.priorityRange.min);
    expect(WORK_CONFIG.defaultPriority).toBeLessThanOrEqual(WORK_CONFIG.priorityRange.max);
    expect(SIM_CONFIG.ai).toBe(AI_CONFIG);
  });

  it('[T] W2-0 hourly bucket offsets and event log retention (director W2-0 table, 2026-12-02)', () => {
    expect(WORLD_CONFIG.hourlyOffsets).toEqual({ power: 0, temp: 75, food: 150, needsMood: 225, storyteller: 300 });
    expect(Object.keys(WORLD_CONFIG.hourlyOffsets).sort()).toEqual([...HOURLY_BUCKET_IDS].sort());
    const offsets = HOURLY_BUCKET_IDS.map((b) => WORLD_CONFIG.hourlyOffsets[b]);
    expect(new Set(offsets).size).toBe(offsets.length);
    for (const o of offsets) expect(Number.isInteger(o) && o >= 0 && o < WORLD_CONFIG.ticksPerGameHour).toBe(true);
    expect(WORLD_CONFIG.eventLog).toEqual({ maxEntries: 200, maxAgeHours: 24 });
    expect(WORLD_CONFIG.eventLog.maxAgeHours * WORLD_CONFIG.ticksPerGameHour).toBe(9000);
    expect(SIM_CONFIG.item).toBe(ITEM_CONFIG);
  });

  it('OQ-105 / AI-30 work speed table = 0.20 + 0.16 x level (13 entries, levels 0..12 — W2-3 extension)', () => {
    expect(WORK_CONFIG.skillSpeedByLevel.length).toBe(13);
    expect(WORK_CONFIG.skillSpeedByLevel.length).toBe(AI_CONFIG.skill.maxLevel + 1);
    WORK_CONFIG.skillSpeedByLevel.forEach((v, level) => expect(v).toBeCloseTo(0.2 + 0.16 * level, 12));
    expect(WORK_CONFIG.skillSpeedByLevel[5]).toBe(1);
    expect(WORK_CONFIG.skillSpeedByLevel[10]).toBeCloseTo(1.8, 12);
    expect(WORK_CONFIG.skillSpeedByLevel[12]).toBeCloseTo(2.12, 12);
  });
});

describe('WLD-20 world creation', () => {
  it('WLD-20 initial state', () => {
    expect(W0.seed).toBe(SEED);
    expect(W0.tick).toBe(0);
    expect(W0.paused).toBe(false);
    expect(W0.speed).toBe(WORLD_CONFIG.speedOptions[0]);
    expect(W0.colonistIds).toEqual(['c1', 'c2', 'c3']);
    expect(W0.nextColonistSeq).toBe(4);
    for (const id of W0.colonistIds) {
      expect(W0.positionById[id]).toEqual(centerOf(HATCH));
      expect(W0.healthById[id]).toEqual(createHealthState(cfg.health));
      expect(W0.lifeById[id]).toBe('active');
      expect(W0.jobById[id]).toBeNull();
      expect(W0.carryById[id]).toBeNull();
      expect(W0.movementById[id]).toEqual({ path: [] });
      for (const wt of WORK_TYPE_IDS) expect(W0.workPrioritiesById[id]?.[wt]).toBe(WORK_CONFIG.defaultPriority);
    }
    expect(W0.storage).toEqual(WORLD_CONFIG.startingStorage);
    expect(W0.storageFreshness).toEqual({});
    expect(W0.items).toEqual({});
    expect(W0.reservations).toEqual({});
    expect(W0.nextEventSeq).toBe(1);
    expect(W0.eventLog).toEqual([]);
    expect(W0.map.dirtyFlags).toEqual(CLEAN);
    expect(W0.map.rooms).toEqual([]);
    expect(W0.nav).toEqual(buildNav(W0.map, cfg));
    // W2-3 (WLD-20/21, AI-02/33): everyone on the default preset (sparse table), XP 0, nothing worked yet.
    expect(W0.schedulePresetById).toEqual({});
    for (const id of W0.colonistIds) {
      expect(W0.skillXpById[id]).toEqual(Object.fromEntries(SKILL_IDS.map((s) => [s, 0])));
      expect(W0.workedSkillsById[id]).toEqual([]);
      expect(W0.profileById[id]).not.toBeNull();
    }
  });

  it('WLD-20 (W2-3) map, then c1, c2, c3 each = generateColonistProfile on the same mapGen stream (AI-31/32)', () => {
    const aiApi = aiModule as unknown as AiApi; // phase 1: implemented in phase 2
    const streams = createRngStreams(SEED);
    const gen = generateMap(streams.mapGen, cfg.map);
    expect(W0.map.terrain).toEqual(gen.map.terrain);
    expect(W0.map.objects).toEqual(gen.map.objects);
    expect(W0.map.hatchIndex).toBe(gen.map.hatchIndex);
    let rng = gen.rng;
    for (const id of ['c1', 'c2', 'c3']) {
      const g = aiApi.generateColonistProfile(rng, cfg.ai);
      expect(W0.skillsById[id], id).toEqual(g.value.skills);
      expect(W0.skillTalentsById[id], id).toEqual(g.value.talents);
      expect(W0.profileById[id], id).toEqual(g.value.profile);
      rng = g.rng;
    }
    expect(W0.rng.mapGen).toEqual(rng);
    expect(W0.rng.combat).toEqual(streams.combat);
    expect(W0.rng.storyteller).toEqual(streams.storyteller);
    expect(W0.rng.wildlife).toEqual(streams.wildlife);
    expect(W0.rng.social).toEqual(streams.social);
  });

  it('WLD-20 (PR-W3-0) createWorld generates the mountainEast canyon map (layout, canyon meta, colonists at the hatch)', () => {
    // MAP-04 / MAP-19 F: a new world is always the canyon map; the map is the plain generateMap result on mapGen.
    expect(W0.map.layout).toBe('mountainEast');
    expect(W0.map.canyon).not.toBeNull();
    const gen = generateMap(createRngStreams(SEED).mapGen, cfg.map);
    expect(W0.map.canyon).toEqual(gen.map.canyon);
    const canyon = W0.map.canyon;
    if (canyon === null) return;
    expect(canyon.entry).toBe('east');
    expect(canyon.x1).toBe(W0.map.width - 1);
    expect(canyon.entranceTiles.length).toBe(cfg.map.canyon.width);
    // The colonists start on the hatch tile (WLD-20), which lies on the plain west of the canyon.
    for (const id of W0.colonistIds) expect(getColonistTile(W0, id)).toBe(W0.map.hatchIndex);
    expect(toTilePos(W0.map.width, W0.map.hatchIndex).x).toBeLessThan(canyon.x0 - cfg.map.canyon.apron);
    // Every entrance tile is passable in the nav cache (MAP-13 — the only way in from the edge).
    for (const t of canyon.entranceTiles) expect(W0.nav.passable[t], `entrance ${t}`).toBeTruthy();
  });

  it('WLD-20 the seed is stored uint32-normalized and recreates every unconsumed stream', () => {
    for (const seed of [0, 1, 7, -5, 2 ** 32 + 9, 0xffffffff]) {
      const w = createWorld(seed, cfg);
      expect(w.seed).toBe(seed >>> 0);
      expect(Number.isInteger(w.seed) && w.seed >= 0 && w.seed < 2 ** 32).toBe(true);
      const streams = createRngStreams(w.seed);
      expect(streams).toEqual(createRngStreams(seed));
      expect({ ...w.rng, mapGen: streams.mapGen }).toEqual(streams);
    }
  });

  it('WLD-20/80 deterministic per seed; the saved state is plain JSON', () => {
    expect(createWorld(SEED, cfg)).toEqual(W0);
    expect(createWorld(SEED + 1, cfg).map.objects).not.toEqual(W0.map.objects);
    const save = serializeWorld(W0);
    expect(JSON.parse(JSON.stringify(save))).toEqual(save);
  });
});

describe('WLD-21/22 entity helpers', () => {
  it('WLD-21 spawnColonist adds one id to every table', () => {
    const r = spawnColonist(
      W0,
      { position: { x: 3.5, y: 4.5 }, skills: must(W0.skillsById.c1), health: createHealthState(cfg.health) },
      cfg,
    );
    expect(r.colonistId).toBe('c4');
    expect(r.world.colonistIds).toEqual(['c1', 'c2', 'c3', 'c4']);
    expect(r.world.nextColonistSeq).toBe(5);
    expect(r.world.positionById.c4).toEqual({ x: 3.5, y: 4.5 });
    expect(r.world.lifeById.c4).toBe('active');
    expect(r.world.jobById.c4).toBeNull();
    expect(r.world.carryById.c4).toBeNull();
    expect(r.world.movementById.c4).toEqual({ path: [] });
    for (const table of TABLES) expect(r.world[table]).toHaveProperty('c4');
    expect(W0.colonistIds).toEqual(['c1', 'c2', 'c3']);
    // W2-3 defaults: talents all 'none', XP 0, profile null, nothing worked, no schedule entry (= default preset).
    expect(r.world.skillTalentsById.c4).toEqual(Object.fromEntries(SKILL_IDS.map((s) => [s, 'none'])));
    expect(r.world.skillXpById.c4).toEqual(Object.fromEntries(SKILL_IDS.map((s) => [s, 0])));
    expect(r.world.profileById.c4).toBeNull();
    expect(r.world.workedSkillsById.c4).toEqual([]);
    expect(r.world.schedulePresetById).not.toHaveProperty('c4');
  });

  it('WLD-21 (W2-3) spawnColonist takes the talents and the profile of the spawn spec', () => {
    const talents = { ...Object.fromEntries(SKILL_IDS.map((s) => [s, 'none'])), cooking: 'genius', plants: 'passion' } as SkillTalents;
    const profile: ColonistProfile = { bucketId: 'cookPlant', occupationKey: 'headChef', age: 33, flawTraitId: cfg.ai.generation.geniusFlawTraitId };
    const spec = { position: { x: 3.5, y: 4.5 }, skills: must(W0.skillsById.c1), health: createHealthState(cfg.health), talents, profile };
    const r = spawnColonist(W0, spec, cfg);
    expect(r.world.skillTalentsById.c4).toEqual(talents);
    expect(r.world.profileById.c4).toEqual(profile);
    expect(r.world.skillXpById.c4).toEqual(Object.fromEntries(SKILL_IDS.map((s) => [s, 0])));
    expect(spawnColonist(W0, { ...spec, profile: null }, cfg).world.profileById.c4).toBeNull();
  });

  it('WLD-21 removeColonist leaves no ghost data and releases its reservation', () => {
    const w = step(W0, [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0)] }]).world;
    expect(Object.values(w.reservations)).toEqual(['c1']);
    const r = removeColonist(w, 'c1');
    expect(r.colonistIds).toEqual(['c2', 'c3']);
    for (const table of TABLES) expect(r[table]).not.toHaveProperty('c1');
    // Sparse tables lose their entry too (W2-2 foodPolicyById, W2-3 schedulePresetById).
    const sparse = removeColonist({ ...w, schedulePresetById: { c1: 'nightShift', c2: 'conserve' } }, 'c1');
    expect(sparse.schedulePresetById).toEqual({ c2: 'conserve' });
    expect(r.reservations).toEqual({});
    expect(Object.values(r.items).map((i) => [i.itemKind, i.amount, i.freshness])).toEqual([['stone', WALL_STONE, null]]);
    expect(removeColonist(w, 'c99')).toBe(w);
  });

  it('WLD-22 colonist tile = floor of the continuous position', () => {
    expect(getColonistTile(W0, 'c1')).toBe(W0.map.hatchIndex);
  });
});

describe('WLD-30/46 derived speeds (ARCH-11)', () => {
  const full = { sight: 1, consciousness: 1, manipulation: 1, moving: 1 };

  it('WLD-30 move speed = base x (1 - pain) x moving x tile speed', () => {
    expect(getMoveSpeed({ accuracy: 0, moveSpeed: 0 }, full, 1, 'walk', MOVEMENT_CONFIG)).toBe(MOVEMENT_CONFIG.baseTilesPerTick);
    expect(getMoveSpeed({ accuracy: 0.1, moveSpeed: 0.1 }, { ...full, moving: 0.5 }, 1.1, 'walk', MOVEMENT_CONFIG)).toBeCloseTo(
      MOVEMENT_CONFIG.baseTilesPerTick * 0.9 * 0.5 * 1.1,
      12,
    );
  });

  it('WLD-30 (PR-GAIT) gait multiplier: base x gaitMultiplier[gait] x (1 - pain) x moving x tile speed, in that order', () => {
    const g = MOVEMENT_CONFIG.gaitMultiplier;
    const base = MOVEMENT_CONFIG.baseTilesPerTick;
    for (const gait of ['stroll', 'walk', 'run'] as const) {
      expect(getMoveSpeed({ accuracy: 0, moveSpeed: 0 }, full, 1, gait, MOVEMENT_CONFIG)).toBe(base * g[gait]);
      // principle ⑦: injuries slow the same gait (one product, no other rule)
      expect(getMoveSpeed({ accuracy: 0.1, moveSpeed: 0.2 }, { ...full, moving: 0.5 }, 0.7, gait, MOVEMENT_CONFIG)).toBe(
        base * g[gait] * (1 - 0.2) * 0.5 * 0.7,
      );
    }
    const neutral = { ...MOVEMENT_CONFIG, gaitMultiplier: { stroll: 1, walk: 1, run: 1 } };
    expect(getMoveSpeed({ accuracy: 0, moveSpeed: 0 }, full, 1, 'run', neutral)).toBe(base);
  });

  it('WLD-46 work speed = max(min, table[level] x manipulation x consciousness)', () => {
    const t = WORK_CONFIG.skillSpeedByLevel;
    expect(getWorkSpeed(5, full, WORK_CONFIG)).toBe(t[5]);
    expect(getWorkSpeed(10, { ...full, manipulation: 0.5 }, WORK_CONFIG)).toBeCloseTo((t[10] ?? 0) * 0.5, 12);
    expect(getWorkSpeed(8, { ...full, manipulation: 0.5, consciousness: 0.5 }, WORK_CONFIG)).toBeCloseTo((t[8] ?? 0) * 0.25, 12);
    expect(getWorkSpeed(10, { ...full, manipulation: 0 }, WORK_CONFIG)).toBe(WORK_CONFIG.minWorkSpeed);
    // W2-3 13-entry table (AI-30): a genius at level 12 works at 2.12x.
    expect(getWorkSpeed(12, full, WORK_CONFIG)).toBe(t[12]);
    expect(getWorkSpeed(11, full, WORK_CONFIG)).toBe(t[11]);
  });
});


describe('WLD-30~33/52 movement', () => {
  it('WLD-30/31 a move order runs 6 tiles at base x run tiles/tick and arrives on tick ceil(6 / v) (PR-GAIT)', () => {
    // PR-GAIT (WLD-142): a move order is `urgent` → run. Before PR-GAIT: 0.25 tiles/tick, arrival on tick 24.
    const goal = at(6, 0);
    for (let dx = 1; dx <= 6; dx++) expect(getTileSpeed(W0.map, idxOf(at(dx, 0)), MOVEMENT_CONFIG)).toBe(1);
    // a rain-free config (no raid is due in the start world's first ticks), so v is the plain run speed every tick
    const dry = { ...cfg, weather: { ...cfg.weather, rain: { ...cfg.weather.rain, outdoorMoveMultiplier: 1 } } };
    const v = cfg.movement.baseTilesPerTick * cfg.movement.gaitMultiplier.run;
    const arrival = Math.ceil(6 / v - 1e-9);
    const go = (w: WorldState, cmds: readonly SimCommand[] = []): WorldState => stepWorld(w, cmds, dry).world;
    let w = go(W0, [{ type: 'moveColonist', colonistId: 'c1', ...goal }]);
    expect(w.jobById.c1).toEqual({ kind: 'move', reservedKey: null, goal: idxOf(goal) });
    expect(must(w.positionById.c1).x).toBeCloseTo(HATCH.x + 0.5 + v, 12);
    expect(must(w.positionById.c1).y).toBe(HATCH.y + 0.5);
    for (let k = 2; k < arrival; k++) w = go(w);
    expect(must(w.positionById.c1).x).toBeCloseTo(HATCH.x + 0.5 + v * (arrival - 1), 9);
    expect(w.jobById.c1?.kind).toBe('move');
    w = go(w);
    expect(w.positionById.c1).toEqual(centerOf(goal));
    expect(w.jobById.c1).toBeNull();
    expect(w.movementById.c1).toEqual({ path: [] });
  });

  it('WLD-52 moveColonist rejections', () => {
    const rock = W0.map.objects.findIndex((o) => o === 'rockHill');
    const rockPos = toTilePos(WIDTH, rock);
    const enclosed = withBuilt(
      W0,
      'wall',
      [at(2, -1), at(3, -1), at(4, -1), at(2, 0), at(4, 0), at(2, 1), at(3, 1), at(4, 1)],
      false,
    );
    const reasons = (w: WorldState, cmd: SimCommand): unknown => step(w, [cmd]).events[0]?.payload;
    expect(reasons(W0, { type: 'moveColonist', colonistId: 'c9', x: 1, y: 1 })).toEqual({
      command: 'moveColonist',
      reason: 'unknownColonist',
    });
    expect(reasons(W0, { type: 'moveColonist', colonistId: 'c1', x: -1, y: 0 })).toMatchObject({ reason: 'outOfBounds' });
    expect(reasons(W0, { type: 'moveColonist', colonistId: 'c1', ...rockPos })).toMatchObject({ reason: 'impassable' });
    expect(reasons(enclosed, { type: 'moveColonist', colonistId: 'c1', ...at(3, 0) })).toMatchObject({
      reason: 'unreachable',
    });
    const downed = step(W0, [
      { type: 'debugDamageColonist', colonistId: 'c1', part: 'leg', amount: cfg.health.parts.leg.maxHp },
    ]).world;
    expect(reasons(downed, { type: 'moveColonist', colonistId: 'c1', ...at(1, 0) })).toMatchObject({
      reason: 'colonistUnavailable',
    });
    // a non-integer coordinate is not a grid tile
    for (const goal of [{ x: HATCH.x + 0.5, y: HATCH.y }, { x: HATCH.x, y: Number.NaN }]) {
      expect(reasons(W0, { type: 'moveColonist', colonistId: 'c1', ...goal })).toMatchObject({ reason: 'outOfBounds' });
    }
    // stale nav (dirty flags, before the stage-2 rebuild): start and goal both still in no region (-1) -> not connected
    const walled = withBuilt(W0, 'wall', [at(2, 0), at(3, 0)], false);
    const building = [...walled.map.structures.building];
    building[idxOf(at(2, 0))] = null;
    building[idxOf(at(3, 0))] = null;
    const stale: WorldState = {
      ...walled,
      map: { ...walled.map, structures: { ...walled.map.structures, building }, dirtyFlags: ALL_DIRTY },
      positionById: { ...walled.positionById, c1: centerOf(at(2, 0)) },
    };
    expect(stale.nav.regionByTile[idxOf(at(2, 0))]).toBe(-1);
    expect(stale.nav.regionByTile[idxOf(at(3, 0))]).toBe(-1);
    expect(reasons(stale, { type: 'moveColonist', colonistId: 'c1', ...at(3, 0) })).toMatchObject({
      reason: 'unreachable',
    });
  });

  it('WLD-32 re-paths around a wall completed on its route', () => {
    const goal = at(6, 0);
    let w = run(W0, 4, [{ type: 'moveColonist', colonistId: 'c1', ...goal }]).world;
    const wall = at(3, 0);
    w = withBuilt(w, 'wall', [wall], true);
    const r = runUntil(
      w,
      (cur) => {
        expect(tileOfColonist(cur, 'c1')).not.toBe(idxOf(wall));
        return cur.jobById.c1 === null;
      },
      200,
    );
    expect(r.world.positionById.c1).toEqual(centerOf(goal));
  });

  it('WLD-33 completing a wall pushes colonists and items off its tile', () => {
    const t = at(2, 0);
    let w = withPriorities(W0, Object.fromEntries(WORK_TYPE_IDS.map((wt) => [wt, 0])), ['c2', 'c3']);
    w = runUntil(w, (cur) => cur.jobById.c3 === null, 100, [{ type: 'moveColonist', colonistId: 'c3', ...t }]).world;
    expect(tileOfColonist(w, 'c3')).toBe(idxOf(t));
    w = withItem(w, 'steel', 3, idxOf(t));
    const r = runUntil(
      w,
      (_cur, ev) => eventsOf(ev, 'structureCompleted').length > 0,
      3000,
      [{ type: 'placeBlueprints', structure: 'wall', tiles: [t] }],
    );
    const up = { x: t.x, y: t.y - 1 };
    expect(r.world.positionById.c3).toEqual(centerOf(up));
    expect(r.world.jobById.c3).toBeNull();
    expect(Object.values(r.world.items).map((i) => [i.itemKind, i.amount, i.tile])).toEqual([['steel', 3, idxOf(up)]]);
  });
});


describe('WLD-60 bleeding', () => {
  it('WLD-60 untended torso wound bleeds weight x lost HP per game hour (375 ticks)', () => {
    const part: BodyPartId = 'torso';
    // PR-W3-2A WLD-137: nobody tends the wound here (doctor work off) — the untended bleeding is under test.
    const noDoctors = withPriorities(W0, { doctor: 0 });
    let w = step(noDoctors, [{ type: 'debugDamageColonist', colonistId: 'c1', part, amount: 10 }]).world;
    w = run(w, WORLD_CONFIG.ticksPerGameHour - 1).world;
    expect(w.healthById.c1?.bloodLoss).toBeCloseTo(10 * cfg.health.parts.torso.bleedWeight, 6);
    expect(w.healthById.c2).toBe(W0.healthById.c2);
    // Regression (WLD-137): with doctor work on, another colonist tends the wound and the bleeding stops.
    const tended = run(step(W0, [{ type: 'debugDamageColonist', colonistId: 'c1', part, amount: 10 }]).world, WORLD_CONFIG.ticksPerGameHour - 1).world;
    expect(tended.healthById.c1?.bleedingTended).toBe(true);
  });
});


describe('WLD-16 game calendar', () => {
  const tph = WORLD_CONFIG.ticksPerGameHour;
  const day = ticksPerGameDay(WORLD_CONFIG);

  it('WLD-16 one game day = hoursPerGameDay x ticksPerGameHour', () => {
    expect(day).toBe(WORLD_CONFIG.hoursPerGameDay * tph);
  });

  it('WLD-16 tick 0 is day 1 at startHour:00; the day rolls over at 00:00', () => {
    const start = WORLD_CONFIG.startHour;
    expect(getGameTime(0, WORLD_CONFIG)).toEqual({ day: 1, hour: start, minute: 0 });
    expect(getGameTime(tph, WORLD_CONFIG)).toEqual({ day: 1, hour: start + 1, minute: 0 });
    const half = Math.floor(tph / 2);
    expect(getGameTime(half, WORLD_CONFIG)).toEqual({ day: 1, hour: start, minute: Math.floor((half * 60) / tph) });
    const midnight = (WORLD_CONFIG.hoursPerGameDay - start) * tph;
    expect(getGameTime(midnight - 1, WORLD_CONFIG)).toEqual({ day: 1, hour: WORLD_CONFIG.hoursPerGameDay - 1, minute: 59 });
    expect(getGameTime(midnight, WORLD_CONFIG)).toEqual({ day: 2, hour: 0, minute: 0 });
    expect(getGameTime(midnight + day * 2 + tph * 7, WORLD_CONFIG)).toEqual({ day: 4, hour: 7, minute: 0 });
  });

  it('WLD-16 startHour 0 starts at midnight; the formula only shifts by startHour hours', () => {
    const midnightStart = { ...WORLD_CONFIG, startHour: 0 };
    expect(getGameTime(0, midnightStart)).toEqual({ day: 1, hour: 0, minute: 0 });
    expect(getGameTime(day, midnightStart)).toEqual({ day: 2, hour: 0, minute: 0 });
    for (const tick of [0, 1, 187, tph - 1, day - 1, day * 3 + 4321]) {
      expect(getGameTime(tick, WORLD_CONFIG)).toEqual(getGameTime(tick + WORLD_CONFIG.startHour * tph, midnightStart));
    }
  });
});

// ---------------------------------------------------------------------------
// W2-0: hourly buckets, event ids / log, buildings, zones, selective rebuild, typed caches, shelter storage
// ---------------------------------------------------------------------------

