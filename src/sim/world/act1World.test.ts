/**
 * 개편 R7 world integration (docs/spec/world.md §12, WLD-240~280) — relay latch / progress / act-1 completion, 4-way
 * spawn + 24h sign warning, recruitment, caravan / emergency pod, out-only supply crate, save. 1B RED tests.
 */
import { describe, expect, it } from 'vitest';
import { RAID_PRESET_CONFIG } from '../../data/raidPresetConfig';
import { createHealthState } from '../health';
import { dropItem } from './jobPrimitives';
import { completeBlueprint, placeBuildingBlueprint, toTilePos } from '../map';
import type { BuildingId, TileIndex } from '../map/types';
import { readPowerSlots } from '../power';
import type { PlannedRaid } from '../storyteller/types';
import {
  createRaidPresetWorld,
  createWorld,
  deserializeSave,
  getHatchFrontTile,
  getRaidMainAttackTiles,
  listRaidSpawnTilesForDirection,
  listSupplyCrates,
  serializeWorld,
  stepWorld,
} from './index';
import { relayWavesLaunched } from './relay';
import { getItemStorageRank } from './shelfIndex';
import { addToSupplyCrate, storageRackStacks } from './supply';
import type { SimCommand, SimEvent, WorldEnemy, WorldState } from './types';
import {
  at,
  cfg,
  eventsOf,
  idxOf,
  must,
  step,
  W0,
  withBuildings,
  withBuilt,
  withResearch,
  withSlots,
  withStorage,
  withoutRaids,
} from './testHelpers';

const HOUR = cfg.world.ticksPerGameHour;
const TARGET = cfg.storyteller.relay.progressHours * HOUR;
const dayStart = (day: number): number => ((day - 1) * cfg.world.hoursPerGameDay - cfg.world.startHour) * HOUR;
const BUCKET = cfg.world.hourlyOffsets.storyteller;
const bucketAtOrAfter = (tick: number): number => tick + ((((BUCKET - tick) % HOUR) + HOUR) % HOUR);

const rejected = (events: readonly SimEvent[], command: SimCommand['type']) =>
  eventsOf(events, 'commandRejected')
    .filter((e) => e.payload.command === command)
    .map((e) => e.payload.reason);

/** A completed relay a few tiles east of the hatch (the world latch decides `enabled`). */
function withRelay(w: WorldState, pos = at(4, -6)): { world: WorldState; id: BuildingId } {
  const placed = placeBuildingBlueprint(w.map, 'oldWorldRelay', pos, 0, cfg.map, cfg.build);
  const key = must(placed.placed);
  const id = placed.map.nextBuildingSeq;
  const map = completeBlueprint(placed.map, key, cfg.build);
  return { world: { ...w, map: { ...map, dirtyFlags: { nav: true, room: true, power: true, hvac: true, safeZone: true } } }, id };
}

const relayOf = (w: WorldState, id: BuildingId) => must(w.map.buildingsById[id]);

function enemyAt(id: string, tile: TileIndex): WorldEnemy {
  return {
    id,
    kind: 'raiderShooter',
    raidId: 1,
    tile,
    health: createHealthState(cfg.health),
    aiState: 'approach',
    pressure: { noTargetTicks: 0 },
    advancePath: [],
    moveProgress: 0,
    nextShotTick: 0,
    disruptedUntilTick: 0,
  };
}

describe('WLD-240 / 250 / 260 createWorld act-1 defaults', () => {
  it('relay idle, no join yet, no caravan yet, start credits', () => {
    const w = createWorld(7, cfg);
    expect(w.relay).toEqual({ activatedTick: null, progressTicks: 0, completedTick: null });
    expect(w.recruitment).toEqual({ fixedJoined: false, nextJoinTick: null, closed: false });
    expect(w.caravan).toEqual({ nextVisitTick: null, visit: null, visitsCompleted: 0 });
    expect(w.credits).toBe(cfg.caravan.startCredits);
  });
});

describe('MAP-128 / WLD-241~242 relay [가동] latch', () => {
  it('a completed relay is switched off until activated; activateRelay switches it on once', () => {
    const { world, id } = withRelay(withoutRaids(W0));
    expect(relayOf(world, id).enabled).toBe(false);
    const bad = step(world, [{ type: 'activateRelay', buildingId: 999_999 }]);
    expect(rejected(bad.events, 'activateRelay')).toEqual(['unknownBuilding']);
    const on = step(world, [{ type: 'activateRelay', buildingId: id }]);
    expect(rejected(on.events, 'activateRelay')).toEqual([]);
    expect(relayOf(on.world, id).enabled).toBe(true);
    expect(on.world.relay.activatedTick).toBe(world.tick);
    expect(eventsOf(on.events, 'relayActivated')).toHaveLength(1);
    const again = step(on.world, [{ type: 'activateRelay', buildingId: id }]);
    expect(rejected(again.events, 'activateRelay')).toEqual(['relayAlreadyActive']);
  });

  it('a non-relay building is not activatable', () => {
    const built = withBuildings(withoutRaids(W0), [{ kind: 'battery', pos: at(3, 3) }]);
    const r = step(built.world, [{ type: 'activateRelay', buildingId: must(built.ids[0]) }]);
    expect(rejected(r.events, 'activateRelay')).toEqual(['unknownBuilding']);
  });

  it('before the latch it cannot be switched on by setBuildingEnabled; after it, never off, never demolished', () => {
    const { world, id } = withRelay(withoutRaids(W0));
    const early = step(world, [{ type: 'setBuildingEnabled', buildingId: id, enabled: true }]);
    expect(rejected(early.events, 'setBuildingEnabled')).toEqual(['relayNotActivated']);
    expect(relayOf(early.world, id).enabled).toBe(false);
    const on = step(world, [{ type: 'activateRelay', buildingId: id }]).world;
    const off = step(on, [{ type: 'setBuildingEnabled', buildingId: id, enabled: false }]);
    expect(rejected(off.events, 'setBuildingEnabled')).toEqual(['relayLatched']);
    expect(relayOf(off.world, id).enabled).toBe(true);
    const anchor = toTilePos(on.map.width, relayOf(on, id).anchorTile);
    const demolish = step(on, [{ type: 'designateHarvest', designation: 'demolish', tiles: [anchor] }]);
    expect(rejected(demolish.events, 'designateHarvest')).toEqual(['relayLatched']);
    expect(demolish.world.map.designations[String(relayOf(on, id).anchorTile)]).toBeUndefined();
  });

  it('a relay rebuilt after the latch completes already switched on', () => {
    const latched = { ...withoutRaids(W0), relay: { activatedTick: 10, progressTicks: 100, completedTick: null } };
    const { world, id } = withRelay(latched);
    const after = step(world).world;
    expect(relayOf(after, id).enabled).toBe(true);
  });
});

describe('WLD-243~244 relay progress and the act-1 completion', () => {
  function activePowered(progressTicks: number): { world: WorldState; id: BuildingId } {
    const r = withRelay(withoutRaids(W0));
    let w = step(r.world, [{ type: 'activateRelay', buildingId: r.id }]).world;
    w = withSlots(w, r.id, { powered: true });
    // the scheduled relay waves (1~3파) already launched — WLD-244 wave gate open
    const waves = cfg.storyteller.relay.waves.length;
    w = { ...w, relay: { ...w.relay, progressTicks }, storyteller: { ...w.storyteller, relayWavesComposed: waves } };
    return { world: w, id: r.id };
  }

  it('progress grows 1 per tick only while the relay is powered (no regression)', () => {
    const { world, id } = activePowered(100);
    const a = step(world).world;
    expect(a.relay.progressTicks).toBe(101);
    const unpowered = withSlots(a, id, { powered: false });
    expect(step(unpowered).world.relay.progressTicks).toBe(101);
  });

  it('100 % with no enemy completes act 1 (event once); 100 % with an enemy alive waits', () => {
    const { world } = activePowered(TARGET);
    const fighting: WorldState = {
      ...world,
      combat: { ...world.combat, enemies: [enemyAt('e1', idxOf(at(30, 30)))] },
    };
    expect(step(fighting).world.relay.completedTick).toBeNull();
    const r = step(world);
    expect(r.world.relay.completedTick).toBe(world.tick);
    expect(eventsOf(r.events, 'act1Completed')).toHaveLength(1);
    const later = step(r.world);
    expect(eventsOf(later.events, 'act1Completed')).toHaveLength(0);
    expect(later.world.relay.progressTicks).toBe(TARGET);
  });

  it('R7 검수 B1: 100 % waits until the scheduled waves (1~3파) all launched; a planned extra wave (4파+) does not hold it', () => {
    const { world } = activePowered(TARGET);
    const waves = cfg.storyteller.relay.waves.length;
    const plan = (relayWave: number): PlannedRaid => ({
      raidId: 9,
      arrivalTick: world.tick + 24 * HOUR,
      detectorWarningTick: world.tick + 23 * HOUR,
      radarWarningTick: world.tick,
      enemyKinds: ['raiderShooter'],
      budget: 100,
      directions: ['north'],
      relayWave,
    });
    // wave 3 composed but still planned → launched = 2 → no completion
    const wave3Planned: WorldState = {
      ...world,
      storyteller: { ...world.storyteller, relayWavesComposed: waves, plannedRaid: plan(waves) },
    };
    expect(relayWavesLaunched(wave3Planned)).toBe(waves - 1);
    expect(step(wave3Planned).world.relay.completedTick).toBeNull();
    // only two composed → no completion
    const two: WorldState = { ...world, storyteller: { ...world.storyteller, relayWavesComposed: waves - 1 } };
    expect(step(two).world.relay.completedTick).toBeNull();
    // wave 4 composed and planned (wave 3 launched and repelled) → completes; STY-78 then cancels wave 4
    const wave4Planned: WorldState = {
      ...world,
      storyteller: { ...world.storyteller, relayWavesComposed: waves + 1, plannedRaid: plan(waves + 1) },
    };
    expect(relayWavesLaunched(wave4Planned)).toBe(waves);
    expect(step(wave4Planned).world.relay.completedTick).toBe(world.tick);
    // raids off (dev / audit session): no wave ever comes → the wave gate is skipped
    const raidsOff = { ...cfg, storyteller: { ...cfg.storyteller, raids: { enabled: false } } };
    expect(stepWorld(two, [], raidsOff).world.relay.completedTick).toBe(world.tick);
  });

  it('R7 검수 B1 타임라인: uninterrupted power — waves 1·2·3 all start, act 1 completes only after wave 3, no wave cancelled', () => {
    // short timeline (waves 2 / 4 / 6 h, 100 % at 6 h) with a huge battery: the reviewer's repro, both bucket phases
    const short = {
      ...cfg,
      power: {
        ...cfg.power,
        batteries: { ...cfg.power.batteries, battery: { ...must(cfg.power.batteries.battery), capacity: 1e12, selfDischargePerHour: 0 } },
      },
      storyteller: { ...cfg.storyteller, relay: { ...cfg.storyteller.relay, waveHours: [2, 4, 6], progressHours: 6 } },
    };
    for (const phase of [0, 294]) {
      const r = withRelay(W0);
      const bat = withBuildings(r.world, [{ kind: 'battery', pos: at(6, -6) }]);
      const batId = must(bat.ids[0]);
      let w: WorldState = withSlots(bat.world, batId, { stored: 1e11 });
      w = {
        ...w,
        map: { ...w.map, dirtyFlags: { nav: true, room: true, power: true, hvac: true, safeZone: true } },
        tick: dayStart(20) - 100 + 107 + phase,
        storyteller: { ...w.storyteller, raidsLaunched: 6, lockerReadyTick: 0, nextRaidTick: null, plannedRaid: null },
        recruitment: { fixedJoined: true, nextJoinTick: null, closed: true },
      };
      let res = stepWorld(w, [{ type: 'activateRelay', buildingId: r.id }], short);
      w = res.world;
      const started: number[] = [];
      let completedAt: number | null = null;
      let lastStart = -1;
      for (let i = 0; i < 9 * HOUR && completedAt === null; i++) {
        res = stepWorld(w, [], short);
        w = res.world;
        for (const e of eventsOf(res.events, 'raidStarted')) {
          started.push(e.payload.raidId);
          lastStart = e.tick;
        }
        for (const e of eventsOf(res.events, 'act1Completed')) completedAt = e.tick;
        if (w.combat.enemies.length > 0) {
          w = { ...w, combat: { ...w.combat, enemies: w.combat.enemies.map((en) => ({ ...en, health: { ...en.health, hp: 0 } })) } };
        }
      }
      expect(started).toHaveLength(3);
      expect(completedAt).not.toBeNull();
      expect(must(completedAt)).toBeGreaterThan(lastStart);
      expect(w.relay.progressTicks).toBe(6 * HOUR);
    }
  });

  it('the storyteller gets the relay input: wave 1 is composed at the next bucket after activation', () => {
    const r = withRelay(withoutRaids(W0));
    let w: WorldState = {
      ...r.world,
      tick: bucketAtOrAfter(dayStart(20)) - 1,
      storyteller: { ...r.world.storyteller, raidsLaunched: 6, lockerReadyTick: 0 },
    };
    expect(cfg.storyteller.raids.enabled).toBe(true);
    const on = step(w, [{ type: 'activateRelay', buildingId: r.id }]).world;
    let cur = on;
    for (let i = 0; i < HOUR + 2 && cur.storyteller.plannedRaid === null; i++) cur = step(cur).world;
    expect(cur.storyteller.plannedRaid?.relayWave).toBe(1);
  });
});

describe('WLD-246~249 4-way spawn, main attack tile and the 24h sign warning', () => {
  it('a side list starts at the side middle and stays on that side', () => {
    const { width, height } = W0.map;
    const north = listRaidSpawnTilesForDirection(W0.map, cfg, 'north');
    const east = listRaidSpawnTilesForDirection(W0.map, cfg, 'east');
    expect(north.length).toBeGreaterThan(0);
    for (const t of north) expect(Math.floor(t / width)).toBe(0);
    for (const t of east) expect(t % width).toBe(width - 1);
    const mid = (width - 1) / 2;
    const d0 = Math.abs((north[0]! % width) - mid);
    for (const t of north) expect(Math.abs((t % width) - mid)).toBeGreaterThanOrEqual(d0);
    const south = listRaidSpawnTilesForDirection(W0.map, cfg, 'south');
    for (const t of south) expect(Math.floor(t / width)).toBe(height - 1);
  });

  it('a raid from the east spawns on the east column; two directions alternate', () => {
    const base = withoutRaids(W0);
    const plan = (directions: PlannedRaid['directions']): WorldState => ({
      ...base,
      storyteller: {
        ...base.storyteller,
        raidsLaunched: 2,
        plannedRaid: {
          raidId: 3,
          arrivalTick: base.tick,
          detectorWarningTick: base.tick,
          radarWarningTick: base.tick,
          enemyKinds: ['raiderShooter', 'raiderShooter', 'raiderShooter', 'raiderShooter'],
          budget: 400,
          directions,
          relayWave: null,
        },
      },
    });
    const width = W0.map.width;
    const east = step(plan(['east'])).world;
    expect(east.combat.enemies).toHaveLength(4);
    for (const e of east.combat.enemies) expect(e.tile % width).toBe(width - 1);
    const two = step(plan(['east', 'west'])).world;
    expect(two.combat.enemies.map((e) => e.tile % width)).toEqual([width - 1, 0, width - 1, 0]);
  });

  it('at the sign tick: source "sign" without a radar, "radar" with an operating one', () => {
    // tick 7: not a realtime power step (25-tick), so the fixture's powered radar slot is read as set
    const base = { ...withoutRaids(W0), tick: 7 };
    const plan: PlannedRaid = {
      raidId: 3,
      arrivalTick: base.tick + 24 * HOUR,
      detectorWarningTick: base.tick + 24 * HOUR - 400,
      radarWarningTick: base.tick,
      enemyKinds: ['raiderShooter'],
      budget: 100,
      directions: ['south'],
      relayWave: null,
    };
    const w: WorldState = { ...base, storyteller: { ...base.storyteller, raidsLaunched: 2, plannedRaid: plan } };
    const noRadar = step(w);
    expect(eventsOf(noRadar.events, 'raidWarning').map((e) => e.payload.source)).toEqual(['sign']);
    const radar = withBuildings(w, [{ kind: 'alarmRadar', pos: at(-3, 4) }]);
    const powered = withSlots(radar.world, must(radar.ids[0]), { powered: true });
    expect(eventsOf(step(powered).events, 'raidWarning').map((e) => e.payload.source)).toEqual(['radar']);
    expect(getRaidMainAttackTiles(w, cfg)).toEqual([listRaidSpawnTilesForDirection(w.map, cfg, 'south')[0]]);
  });

  it('the raid preset still comes from the north (its defence faces north)', () => {
    const P = createRaidPresetWorld(cfg, RAID_PRESET_CONFIG);
    expect(P.storyteller.plannedRaid?.directions).toEqual(['north']);
  });
});

describe('WLD-251~256 recruitment', () => {
  const fixedTick = dayStart(cfg.recruitment.fixedJoiner.day) + cfg.recruitment.fixedJoiner.hour * HOUR;

  it('the fixed joiner arrives at day 3 09:00 (first bucket at or after): crafting ★+ Lv4+, no flaw', () => {
    const w = { ...withoutRaids(W0), tick: bucketAtOrAfter(fixedTick) };
    const r = step(w);
    expect(r.world.colonistIds).toHaveLength(w.colonistIds.length + 1);
    const id = r.world.colonistIds[r.world.colonistIds.length - 1]!;
    expect(r.world.skillTalentsById[id]?.crafting).not.toBe('none');
    expect(must(r.world.skillsById[id]).crafting).toBeGreaterThanOrEqual(cfg.recruitment.fixedJoiner.minCraftingLevel);
    expect(r.world.profileById[id]?.flawTraitId ?? null).toBeNull();
    expect(eventsOf(r.events, 'colonistJoined').map((e) => e.payload.kind)).toEqual(['fixed']);
    expect(r.world.recruitment.fixedJoined).toBe(true);
    expect(r.world.recruitment.nextJoinTick).toBeGreaterThan(w.tick);
  });

  it('nobody joins before day 3 09:00 or during a raid', () => {
    const before = { ...withoutRaids(W0), tick: bucketAtOrAfter(fixedTick - HOUR) - HOUR };
    expect(step(before).world.colonistIds).toHaveLength(W0.colonistIds.length);
    const raid: WorldState = {
      ...withoutRaids(W0),
      tick: bucketAtOrAfter(fixedTick),
      combat: {
        ...W0.combat,
        raid: { raidId: 1, startedAtTick: 0, morale: { raidId: 1, initialPower: 95, commanderKillIds: [], retreatTriggered: false }, mopUpTriggered: false },
        enemies: [enemyAt('e1', idxOf(at(40, 30)))],
      },
    };
    expect(step(raid).world.colonistIds).toHaveLength(W0.colonistIds.length);
  });

  it('track C: a due join adds one colonist (a survivor arrives incapacitated); the cap latches closed', () => {
    const w0 = withoutRaids(W0);
    const due: WorldState = {
      ...w0,
      tick: bucketAtOrAfter(dayStart(10)),
      recruitment: { fixedJoined: true, nextJoinTick: 0, closed: false },
    };
    const r = step(due);
    expect(r.world.colonistIds).toHaveLength(w0.colonistIds.length + 1);
    const joined = eventsOf(r.events, 'colonistJoined')[0]!;
    expect(['wanderer', 'survivor']).toContain(joined.payload.kind);
    if (joined.payload.kind === 'survivor') {
      expect(must(r.world.healthById[joined.payload.colonistId]).hp).toBe(cfg.recruitment.survivorHp);
    }
    expect(r.world.recruitment.nextJoinTick).toBeGreaterThan(due.tick);
    // fill to the cap
    let cur = r.world;
    for (let i = 0; i < 10 && !cur.recruitment.closed; i++) {
      cur = step({ ...cur, tick: bucketAtOrAfter(cur.tick + 1), recruitment: { ...cur.recruitment, nextJoinTick: 0 } }).world;
    }
    expect(cur.colonistIds).toHaveLength(cfg.recruitment.cap);
    expect(cur.recruitment).toMatchObject({ closed: true, nextJoinTick: null });
  });
});

describe('WLD-261~266 caravan and emergency pod', () => {
  it('the first visit is scheduled for day 6~7 once day 6 starts', () => {
    const w = { ...withoutRaids(W0), tick: bucketAtOrAfter(dayStart(6)), recruitment: { fixedJoined: true, nextJoinTick: null, closed: true } };
    const r = step(w).world;
    expect(r.caravan.nextVisitTick).not.toBeNull();
    expect(r.caravan.nextVisitTick!).toBeGreaterThanOrEqual(dayStart(6));
    expect(r.caravan.nextVisitTick!).toBeLessThan(dayStart(8));
  });

  it('arrival docks 12h with prices / stock, departure schedules the next visit', () => {
    const w0 = { ...withoutRaids(W0), recruitment: { fixedJoined: true, nextJoinTick: null, closed: true } };
    const w = { ...w0, tick: bucketAtOrAfter(dayStart(7)), caravan: { nextVisitTick: 0, visit: null, visitsCompleted: 0 } };
    const arrived = step(w);
    const visit = must(arrived.world.caravan.visit);
    expect(visit.departTick).toBe(w.tick + cfg.caravan.dockHours * HOUR);
    expect(visit.stock.textile).toBe(cfg.caravan.stock.textile);
    expect(eventsOf(arrived.events, 'caravanArrived')).toHaveLength(1);
    const leaving = step({ ...arrived.world, tick: bucketAtOrAfter(visit.departTick) });
    expect(leaving.world.caravan.visit).toBeNull();
    expect(leaving.world.caravan.visitsCompleted).toBe(1);
    expect(leaving.world.caravan.nextVisitTick).toBeGreaterThan(visit.departTick);
    expect(eventsOf(leaving.events, 'caravanDeparted')).toHaveLength(1);
  });

  it('tradeCaravan: rejects without a caravan; sells from the hatch, buys into the hatch, overflow → hatch-front crate', () => {
    const base = withStorage(withoutRaids(W0), { wood: 40 });
    expect(rejected(step(base, [{ type: 'tradeCaravan', buy: { textile: 1 }, sell: {} }]).events, 'tradeCaravan')).toEqual(['noCaravan']);
    const visit = {
      seq: 1,
      arrivedTick: base.tick,
      departTick: base.tick + 4500,
      stock: { textile: 500, steel: 5 },
      buyPrice: { textile: 1, steel: 5, wood: 2 },
      sellPrice: { textile: 1, steel: 2, wood: 1 },
    };
    const docked: WorldState = { ...base, credits: 1000, caravan: { nextVisitTick: null, visit, visitsCompleted: 0 } };
    const r = step(docked, [{ type: 'tradeCaravan', buy: { textile: 400 }, sell: { wood: 10 } }]);
    expect(rejected(r.events, 'tradeCaravan')).toEqual([]);
    expect(r.world.storage.wood).toBe(30);
    expect(r.world.credits).toBe(1000 - 400 + 10);
    expect(r.world.caravan.visit?.stock.textile).toBe(100);
    const inHatch = r.world.storage.textile ?? 0;
    const crates = listSupplyCrates(r.world);
    const inCrate = crates.reduce((s, c) => s + (c.items.textile ?? 0), 0);
    expect(inHatch + inCrate).toBe((base.storage.textile ?? 0) + 400);
    expect(inCrate).toBeGreaterThan(0);
    expect(crates.map((c) => c.tile)).toEqual([getHatchFrontTile(r.world, cfg)]);
    const drone = eventsOf(r.events, 'caravanDroneDispatched')[0]!;
    expect(drone.payload).toMatchObject({ seq: 1, bought: { textile: 400 }, sold: { wood: 10 }, crateTile: getHatchFrontTile(r.world, cfg) });
  });

  it('orderEmergencyPod: unavailable before the relay latch; afterwards buy-only with markup + fee', () => {
    const base = { ...withoutRaids(W0), credits: 500 };
    expect(rejected(step(base, [{ type: 'orderEmergencyPod', buy: { steel: 2 } }]).events, 'orderEmergencyPod')).toEqual([
      'podUnavailable',
    ]);
    const latched = { ...base, relay: { activatedTick: 5, progressTicks: 0, completedTick: null } };
    const r = step(latched, [{ type: 'orderEmergencyPod', buy: { steel: 2 } }]);
    const cost = 2 * Math.ceil(cfg.caravan.basePrice.steel! * cfg.caravan.pod.markup) + cfg.caravan.pod.fee;
    expect(rejected(r.events, 'orderEmergencyPod')).toEqual([]);
    expect(r.world.credits).toBe(500 - cost);
    expect(r.world.storage.steel).toBe((base.storage.steel ?? 0) + 2);
    expect(eventsOf(r.events, 'emergencyPodDropped')).toHaveLength(1);
  });
});

describe('WLD-270~273 out-only supply crate', () => {
  it('the hatch-front tile is the first standable neighbour in down → right → left → up order', () => {
    const front = getHatchFrontTile(W0, cfg);
    const h = W0.map.hatchIndex;
    const w = W0.map.width;
    expect([h + w, h + 1, h - 1, h - w]).toContain(front);
  });

  it('R7 검수 B3: a rack in front of the hatch is skipped; a crate stack on a rack / freezer tile is never rack stock, cooled or ranked as the rack', () => {
    const front0 = getHatchFrontTile(W0, cfg);
    const racked = withBuilt(W0, 'storageRack', [toTilePos(W0.map.width, front0)], false);
    const front = getHatchFrontTile(racked, cfg);
    expect(front).not.toBe(front0);
    expect(racked.map.structures.building[front] ?? null).toBeNull();
    // overflow of a big trade goes to the new front tile, not onto the rack
    const docked: WorldState = {
      ...racked,
      credits: 1000,
      caravan: {
        nextVisitTick: null,
        visitsCompleted: 0,
        visit: { seq: 1, arrivedTick: racked.tick, departTick: racked.tick + 4500, stock: { textile: 500 }, buyPrice: { textile: 1 }, sellPrice: { textile: 1 } },
      },
    };
    const traded = step(docked, [{ type: 'tradeCaravan', buy: { textile: 400 }, sell: {} }]).world;
    const crates = listSupplyCrates(traded);
    expect(crates.length).toBeGreaterThan(0);
    for (const crate of crates) expect(crate.tile).toBe(front);
    // a loot crate that does land on a rack / freezer tile stays a ground pile
    const rackTile = front0;
    const looted = addToSupplyCrate(racked, 'rice', 10, rackTile, cfg);
    const crateStack = must(Object.values(looted.items).find((i) => i.inCrate === true));
    expect(storageRackStacks(looted, 'rice').filter((i) => i.inCrate === true)).toHaveLength(0);
    expect(getItemStorageRank(looted.map, crateStack, cfg)).toBe(cfg.world.storage.rank.ground.perishable);
    const plain = { ...crateStack, inCrate: undefined };
    expect(getItemStorageRank(looted.map, plain, cfg)).toBeGreaterThan(cfg.world.storage.rank.ground.perishable);
  });

  it('a dead enemy drops its loot as a crate on its tile; crates group by tile; an emptied crate vanishes', () => {
    const base = withoutRaids(W0);
    const tile = idxOf(at(20, 10));
    const dead = { ...enemyAt('e1', tile), health: { ...enemyAt('e1', tile).health, hp: 0 } };
    const w: WorldState = {
      ...base,
      combat: {
        ...base.combat,
        raid: { raidId: 1, startedAtTick: 0, morale: { raidId: 1, initialPower: 95, commanderKillIds: [], retreatTriggered: false }, mopUpTriggered: false },
        enemies: [dead],
      },
    };
    const r = step(w).world;
    const crates = listSupplyCrates(r);
    expect(crates).toHaveLength(1);
    expect(crates[0]!.tile).toBe(tile);
    expect(crates[0]!.items).toEqual(cfg.combatWorld.loot.raiderShooter);
    for (const item of Object.values(r.items)) if (item.tile === tile) expect(item.inCrate).toBe(true);
    // empty the crate: remove its stacks → no crate
    const emptied: WorldState = {
      ...r,
      items: Object.fromEntries(Object.entries(r.items).filter(([, it]) => it.inCrate !== true)),
    };
    expect(listSupplyCrates(emptied)).toEqual([]);
  });

  it('dropItem never makes crate stacks (no deposit into a crate)', () => {
    const w = dropItem(withoutRaids(W0), 'steel', 3, idxOf(at(2, 2)), null);
    for (const item of Object.values(w.items)) expect(item.inCrate).toBeUndefined();
  });
});

describe('WLD-280 act-1 save round trip and validation', () => {
  it('relay / recruitment / caravan / credits / plannedRaid directions / inCrate travel and bad values are rejected', () => {
    const base = withoutRaids(W0);
    let w: WorldState = {
      ...base,
      credits: 77,
      relay: { activatedTick: 100, progressTicks: 2000, completedTick: null },
      recruitment: { fixedJoined: true, nextJoinTick: 90_000, closed: false },
      caravan: {
        nextVisitTick: null,
        visit: { seq: 2, arrivedTick: 10, departTick: 4510, stock: { textile: 30 }, buyPrice: { textile: 3 }, sellPrice: { textile: 1 } },
        visitsCompleted: 1,
      },
      storyteller: {
        ...base.storyteller,
        relayWavesComposed: 1,
        relayCompletionHandled: false,
        plannedRaid: {
          raidId: 1,
          arrivalTick: 9000,
          detectorWarningTick: 8600,
          radarWarningTick: 0,
          enemyKinds: ['raiderShooter'],
          budget: 100,
          directions: ['west', 'north'],
          relayWave: 1,
        },
      },
    };
    w = dropItem(w, 'steel', 2, idxOf(at(5, 5)), null);
    const crateId = Object.keys(w.items).find((k) => w.items[k]?.tile === idxOf(at(5, 5)))!;
    w = { ...w, items: { ...w.items, [crateId]: { ...must(w.items[crateId]), inCrate: true } } };
    const raw = JSON.parse(JSON.stringify(serializeWorld(w)));
    const loaded = deserializeSave(raw, cfg);
    expect(loaded.relay).toEqual(w.relay);
    expect(loaded.recruitment).toEqual(w.recruitment);
    expect(loaded.caravan).toEqual(w.caravan);
    expect(loaded.credits).toBe(77);
    expect(loaded.storyteller).toEqual(w.storyteller);
    expect(loaded.items[crateId]?.inCrate).toBe(true);
    const bad: readonly [string, (r: typeof raw) => void][] = [
      ['negative credits', (r) => (r.world.credits = -1)],
      ['bad relay', (r) => (r.world.relay.progressTicks = 1.5)],
      ['bad direction', (r) => (r.world.storyteller.plannedRaid.directions = ['up'])],
      ['bad inCrate', (r) => (r.world.items[crateId].inCrate = false)],
      ['missing recruitment', (r) => delete r.world.recruitment],
      ['bad caravan price', (r) => (r.world.caravan.visit.buyPrice.textile = -3)],
      // R7 독립 검수 cross checks
      ['completed before activation', (r) => ((r.world.relay.activatedTick = null), (r.world.relay.completedTick = 500))],
      ['completed earlier than activated', (r) => (r.world.relay.completedTick = 50)],
      ['same side twice', (r) => (r.world.storyteller.plannedRaid.directions = ['west', 'west'])],
      ['departs before it arrives', (r) => (r.world.caravan.visit.departTick = 5)],
    ];
    for (const [label, mutate] of bad) {
      const copy = JSON.parse(JSON.stringify(raw));
      mutate(copy);
      expect(() => deserializeSave(copy, cfg), label).toThrow('invalidSave');
    }
  });
});

describe('PWR-90 / 91 relay power', () => {
  it('an activated relay on a supplied net is a ⚡100 consumer with shed priority 1 (kept on in combat power mode)', () => {
    expect(cfg.build.buildings.oldWorldRelay.powerDelta).toBe(-100);
    expect(cfg.power.loadShed.priority.oldWorldRelay).toBe(1);
    // A relay standing alone (no wire to any supply) is never powered by the realtime power step → no progress.
    const r = withRelay(withResearch(withoutRaids(W0), { completed: ['oldWorldRelay'] }), at(30, -30));
    let cur = step(r.world, [{ type: 'activateRelay', buildingId: r.id }]).world;
    for (let i = 0; i < 2 * cfg.world.realtime.ticksPerStep + 1; i++) cur = step(cur).world;
    expect(readPowerSlots(relayOf(cur, r.id), cfg.power).powered).toBe(false);
    expect(cur.relay.progressTicks).toBe(0);
  });
});
