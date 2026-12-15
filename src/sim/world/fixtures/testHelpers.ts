import { expect } from 'vitest';
import { SCHEDULE_PRESET_IDS, SKILL_IDS, SKILL_TALENTS } from '../../ai/types';
import type { ColonistProfile, SkillTalents, SkillXp } from '../../ai/types';
import { createHealthState } from '../../health';
import type { ItemKindId } from '../../items/types';
import {
  completeBlueprint,
  computeRooms,
  createZone,
  placeBuildingBlueprint,
} from '../../map';
import type { MapState, TilePos } from '../../map';
import type { MoodState } from '../../mood/types';
import { RESEARCH_NODE_IDS } from '../../research/types';
import { computePowerGrid } from '../../power';
import { buildNav, spawnColonist } from '../index';
import type { SimEvent, WorldState } from '../types';
import {
  CLEAN,
  HATCH,
  W0,
  at,
  centerOf,
  cfg,
  idxOf,
  must,
  run,
  withBuilt,
  withItem,
} from '../testHelpers';

/**
 * Director budget for one save: serialized JSON <= 200KB for a late-game base on 160x120 (PR-D 2026-12-02: 150KB;
 * raised to 200KB by the 2026-12-03 W2-1 directive §0 for power / climate state).
 */
export const SAVE_BUDGET_BYTES = 200_000;

export const busy = (): WorldState =>
  run(W0, 200, [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0), at(3, 0)] }]).world;

export type JsonRecord = Record<string, unknown>;

/** Plain-JSON deep copy (what a save file read back from disk looks like). */
export const json = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Plain-JSON deep copy viewed as an untyped record. */
export const jsonRecord = <R>(value: unknown): R => JSON.parse(JSON.stringify(value)) as R;

// Independent oracles for the WLD-81 layer formats (test-side expectations, not the implementation).
export const rleOracle = (layer: readonly unknown[]): { values: unknown[]; runs: number[] } => {
  const values: unknown[] = [];
  const runs: number[] = [];
  layer.forEach((v, i) => {
    if (i > 0 && layer[i - 1] === v) runs[runs.length - 1] = (runs[runs.length - 1] ?? 0) + 1;
    else {
      values.push(v);
      runs.push(1);
    }
  });
  return { values, runs };
};

export const sparseOracle = (layer: readonly unknown[]): JsonRecord => {
  const out: JsonRecord = {};
  layer.forEach((v, i) => {
    if (v !== null) out[String(i)] = v;
  });
  return out;
};

/** The saved (v3 / v4) form of a plain (array-layer) map, built from the oracles: every structure layer present. */
export const compactMapOracle = (map: JsonRecord): JsonRecord => {
  const structures = map.structures as Record<string, unknown[]>;
  const out: JsonRecord = {
    ...map,
    terrain: rleOracle(map.terrain as unknown[]),
    objects: rleOracle(map.objects as unknown[]),
    structures: Object.fromEntries(Object.entries(structures).map(([layer, cells]) => [layer, sparseOracle(cells)])),
  };
  delete out.roomIdByTile;
  delete out.rooms;
  delete out.buildingIdByTile;
  return out;
};

/** WLD-87 / WLD-89 world tables that travel as plain JSON (W2-3 autonomous work AI, W2-4 research + mood). */
export const V7_KEYS = ['schedulePresetById', 'skillTalentsById', 'skillXpById', 'profileById', 'workedSkillsById'] as const;
export const V9_KEYS = ['research', 'moodById'] as const;

export const RESOURCE_ORDER: readonly ItemKindId[] = ['wood', 'stone', 'steel', 'parts'];

/** A late-game base on the current map: walls on a 6-tile room grid (doors mid-wall), floors, roofs over a
 *  50x50 square around the hatch (natural objects skipped), 8 colonists and 60 ground items. */
export const lateBase = (): WorldState => {
  let w = W0;
  const building = [...w.map.structures.building];
  const floor = [...w.map.structures.floor];
  const roof = [...w.map.structures.roof];
  const side = 50;
  const x0 = HATCH.x - side / 2;
  const y0 = HATCH.y - side / 2;
  for (let y = y0; y < y0 + side; y++) {
    for (let x = x0; x < x0 + side; x++) {
      const i = idxOf({ x, y });
      if (w.map.objects[i] !== null) continue;
      const rx = (x - x0) % 6;
      const ry = (y - y0) % 6;
      if (rx === 0 || ry === 0) building[i] = rx === 3 || ry === 3 ? 'door' : 'wall';
      else floor[i] = 'floor';
      roof[i] = 'roof';
    }
  }
  const map: MapState = { ...w.map, structures: { ...w.map.structures, building, floor, roof } };
  const withRooms: MapState = { ...map, ...computeRooms(map, cfg.map, cfg.build) };
  w = { ...w, map: withRooms, nav: buildNav(withRooms, cfg), powerGrid: computePowerGrid(withRooms, cfg.build, cfg.power) };
  while (w.colonistIds.length < 8) {
    w = spawnColonist(w, { position: centerOf(HATCH), skills: must(W0.skillsById.c1), health: createHealthState(cfg.health) }, cfg).world;
  }
  for (let k = 0; k < 60; k++) w = withItem(w, RESOURCE_ORDER[k % RESOURCE_ORDER.length] ?? 'wood', 75, idxOf(at(-30 + k, 40)));
  return w;
};

/**
 * A W2-1 worst-case base: the late base + 20 buildings with every power slot (and a target temperature) filled with
 * long floats, 3 zones, a 60-tile wire line, food items, a full 200-event log of milestone kinds, rain and a
 * temperature for every indoor room.
 */
export const w2Base = (): WorldState => {
  let w = lateBase();
  let map = w.map;
  const kinds = ['bed', 'table', 'researchBench', 'electricStove', 'battery', 'lamp', 'heater', 'woodGenerator', 'solarPanel'] as const;
  let placed = 0;
  for (let k = 0; placed < 20 && k < 400; k++) {
    const kind = kinds[k % kinds.length] ?? 'bed';
    const anchor = at(-40 + (k % 27) * 3, 28 + Math.floor(k / 27) * 4);
    const r = placeBuildingBlueprint(map, kind, anchor, 0, cfg.map, cfg.build);
    if (r.placed === null) continue;
    map = completeBlueprint(r.map, r.placed, cfg.build);
    placed++;
  }
  expect(placed).toBe(20);
  const zoneRect = (x0: number, y0: number): TilePos[] =>
    Array.from({ length: 100 }, (_, k) => at(x0 + (k % 10), y0 + Math.floor(k / 10)));
  map = createZone(map, { kind: 'stockpile', priority: 'high', allowedCategories: ['material', 'rawFood'], deniedItems: [] }, zoneRect(30, -10), cfg.map, cfg.build).map;
  map = createZone(map, { kind: 'stockpile', priority: 'normal', allowedCategories: ['cookedMeal'], deniedItems: ['fineMeal'] }, zoneRect(30, 2), cfg.map, cfg.build).map;
  map = createZone(map, { kind: 'growing', crop: 'rice' }, zoneRect(-42, -10), cfg.map, cfg.build).map;
  expect(Object.keys(map.zonesById)).toHaveLength(3);
  const buildingsById = Object.fromEntries(
    Object.entries(map.buildingsById).map(([id, b], k) => [
      id,
      {
        ...b,
        state: {
          fuel: 12.345678901234,
          overdrive: k % 2 === 0,
          autoRefuel: true,
          heat: 0.123456789012,
          stored: 87.65432101234,
          durability: 0.712345678901,
          broken: false,
          repairRequested: false,
          powered: true,
          shed: false,
          restartTick: 1_234_567,
          output: 9.876543210123,
          targetTemp: 21,
        },
      },
    ]),
  );
  map = { ...map, buildingsById, dirtyFlags: CLEAN, ...computeRooms(map, cfg.map, cfg.build) };
  w = { ...w, map, nav: buildNav(map, cfg) };
  w = withBuilt(w, 'wire', Array.from({ length: 60 }, (_, k) => at(-30 + k, 26)), false);
  const roomTemps = Object.fromEntries(
    w.map.rooms.filter((r) => r.indoor).map((r) => [String(r.id), 18.5 + r.id * 0.0123456789012]),
  );
  // Every indoor room of the late base gets a temperature (the count depends on the seed map: natural objects —
  // the 2x2 orbital beam node footprints included — are skipped, leaving those rooms unroofed).
  expect(Object.keys(roomTemps)).toHaveLength(w.map.rooms.filter((r) => r.indoor).length);
  expect(Object.keys(roomTemps).length).toBeGreaterThan(1);
  w = { ...w, climate: { weather: { rain: { untilTick: 1_234_567 }, anomaly: null }, roomTemps } };
  for (let k = 0; k < 30; k++) w = withItem(w, k % 2 === 0 ? 'rice' : 'simpleMeal', k % 2 === 0 ? 75 : 10, idxOf(at(-30 + k, 41)), 1 - k / 97);
  const log: SimEvent[] = Array.from({ length: cfg.world.eventLog.maxEntries }, (_, k): SimEvent => {
    const base = { id: 100_000 + k, tick: 1_000_000 + k * 40 };
    const x = 80 + (k % 20);
    const y = 60 + (k % 9);
    const colonistId = `c${1 + (k % 8)}`;
    switch (k % 4) {
      case 0:
        return { ...base, kind: 'buildingCompleted', causeKey: 'labor', payload: { building: 'electricStove', buildingId: 1000 + k, x, y, colonistId } };
      case 1:
        return { ...base, kind: 'powerShed', causeKey: 'power', payload: { building: 'heater', buildingId: 1000 + k, x, y } };
      case 2:
        return { ...base, kind: 'temperatureIllness', causeKey: 'temp', payload: { colonistId, illness: 'hypothermia', stage: 1 + (k % 3), severity: 0.2500001234 + k / 1000 } };
      default:
        return { ...base, kind: 'roomFormed', causeKey: 'labor', payload: { roomId: k, tileCount: 25, x, y } };
    }
  });
  // W2-2 worst case: long-float needs for 8 colonists, a crop on every growing tile, 10 bills on the stove, 40 regrowing
  // bushes, personal policies, an active override and both haul cooldown records.
  const stove = must(Object.values(w.map.buildingsById).find((b) => b.kind === 'electricStove'));
  const growing = must(Object.values(w.map.zonesById).find((z) => z.kind === 'growing'));
  return {
    ...w,
    eventLog: log,
    nextEventSeq: 100_000 + log.length,
    storageFreshness: { rice: 0.8123456789 },
    storage: { ...w.storage, rice: 140 },
    needsById: Object.fromEntries(
      w.colonistIds.map((id, k) => [
        id,
        {
          hunger: 12.345678901234 + k,
          rest: 45.678901234567,
          recreation: 78.901234567891,
          wellFedUntilTick: 1_234_567,
          lastMealStartTick: 1_230_000 + k,
        },
      ]),
    ),
    healthById: Object.fromEntries(
      w.colonistIds.map((id) => [id, { ...must(w.healthById[id]), malnutrition: 0.123456789012, exhaustion: 0.012345678901 }]),
    ),
    foodPolicyById: Object.fromEntries(w.colonistIds.map((id) => [id, 'ration' as const])),
    rationOverride: { mode: 'survival' },
    cropsByTile: Object.fromEntries(
      growing.tiles.map((t, k) => [String(t), { crop: 'rice' as const, growth: 0.123456789012 + k / 1000, frost: 0.0123456789012 }]),
    ),
    berryRegrowByTile: Object.fromEntries(Array.from({ length: 40 }, (_, k) => [String(idxOf(at(-40 + k, -45))), 1_250_000 + k])),
    billsByBuildingId: {
      [String(stove.id)]: Array.from({ length: must(cfg.food.stoves.electricStove).maxBills }, (_, k) => ({
        id: k + 1,
        recipe: 'fineMeal' as const,
        mode: 'doUntilX' as const,
        target: 99,
        done: k,
      })),
    },
    nextBillSeq: 11,
    stockpileHaul: { lastTick: 1_234_560, lastTickByKind: { wood: 1_234_500, rice: 1_234_560, simpleMeal: 1_234_000 } },
  };
};

/**
 * WLD-87 W2-3 worst case: the W2-2 base plus, for all 8 colonists, every skill at level 12 with long-float XP, mixed
 * talents, the longest bucket / occupation keys with a flaw slot, every skill in the worked list and a schedule entry.
 */
export const w3Base = (): WorldState => {
  const w = w2Base();
  const ids = w.colonistIds;
  const profile: ColonistProfile = {
    bucketId: 'plantConst',
    occupationKey: 'precisionTechnician',
    age: 48,
    flawTraitId: cfg.ai.generation.geniusFlawTraitId,
  };
  return {
    ...w,
    skillsById: Object.fromEntries(ids.map((id) => [id, Object.fromEntries(SKILL_IDS.map((s) => [s, cfg.ai.skill.maxLevel]))])) as WorldState['skillsById'],
    schedulePresetById: Object.fromEntries(ids.map((id, k) => [id, must(SCHEDULE_PRESET_IDS[k % SCHEDULE_PRESET_IDS.length])])),
    skillTalentsById: Object.fromEntries(
      ids.map((id, k) => [id, Object.fromEntries(SKILL_IDS.map((s, i) => [s, must(SKILL_TALENTS[(k + i) % SKILL_TALENTS.length])])) as unknown as SkillTalents]),
    ),
    skillXpById: Object.fromEntries(
      ids.map((id, k) => [id, Object.fromEntries(SKILL_IDS.map((s, i) => [s, 12345.678901234567 + k * 7 + i])) as unknown as SkillXp]),
    ),
    profileById: Object.fromEntries(ids.map((id) => [id, profile])),
    workedSkillsById: Object.fromEntries(ids.map((id) => [id, [...SKILL_IDS]])),
  };
};

/**
 * WLD-89 W2-4 worst case: the W2-3 worst base plus 6 of the 12 research nodes completed and 5 in progress (long-float
 * RP), one active, every colonist (8) at a long-float mood with all 5 memories active (large tick values), two research
 * jobs (bench reservations) and one table meal on its way (stage 'toTable', table and plannedUnits set).
 * Shape-only (save size / round trip): the jobs are written directly, not simulated.
 */
export const w4Base = (): WorldState => {
  const w = w3Base();
  const ids = w.colonistIds;
  const done = RESEARCH_NODE_IDS.slice(0, 6);
  const inProgress = RESEARCH_NODE_IDS.slice(6, 11);
  const bigTick = 9_876_543;
  const memories: MoodState['memoryUntilTick'] = {
    wellRested: bigTick + 1,
    sleptOnFloor: bigTick + 2,
    ateFineMeal: bigTick + 3,
    ateRawFood: bigTick + 4,
    ateWithoutTable: bigTick + 5,
  };
  const benchIds = [90_001, 90_002];
  const jobById: Record<string, WorldState['jobById'][string]> = { ...w.jobById };
  ids.slice(0, 2).forEach((id, k) => {
    const benchId = must(benchIds[k]);
    jobById[id] = { kind: 'research', reservedKey: `bench:${benchId}`, benchId, stage: 'work', sessionTicks: 701 + k };
  });
  const eater = must(ids[2]);
  jobById[eater] = {
    kind: 'eat',
    reservedKey: null,
    source: { kind: 'storage' },
    itemKind: 'fineMeal',
    stage: 'toTable',
    table: { buildingId: 90_003, tile: idxOf(at(5, 5)) },
    plannedUnits: 3,
    progress: 0,
    unitsEaten: 0,
    resumeSleep: false,
    resumeSleepEmergency: false,
  };
  return {
    ...w,
    research: {
      completed: done,
      progressById: Object.fromEntries(inProgress.map((id, k) => [id, 12.345678901234567 + k])),
      activeId: must(inProgress[0]),
    },
    moodById: Object.fromEntries(
      ids.map((id, k) => [id, { mood: 37.123456789012345 + k, criticalLatched: k % 2 === 0, memoryUntilTick: memories }]),
    ),
    jobById,
  };
};
