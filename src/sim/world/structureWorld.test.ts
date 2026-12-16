/**
 * PR-R structure health in the world (docs/spec/world.md WLD-150~153, WLD-52 / 41 / 42 / 70 / 138; combat.md
 * CMB-46~48; map.md MAP-70~74 / PTH-09~11): the enemy structure attack in stage ③, destruction into debris and the
 * same-tick ghost cleanup, the event promotion, the automatic structure repair job, the roof collapse in the dirty
 * recompute, a sealed base broken into deterministically, and the one-way region reach of the move command.
 * Oracles come from config, the domain APIs (health / pathfinding / map tables) and the spec — never from the world
 * implementation under test.
 */
import { describe, expect, it } from 'vitest';
import type { EnemyKindId } from '../combat/types';
import { createHealthState, scaleHealthConfig } from '../health';
import type { HealthState } from '../health/types';
import { toTilePos } from '../map';
import type { BuildingId, TileIndex, TilePos } from '../map';
import { computeRegionGraph, computeRegions, EXIT_BLOCK } from '../pathfinding';
import { buildCombatNav, getWorkSpeed, listRaidSpawnTiles } from './index';
import type { ColonistId, SimEvent, WorkPriorities, WorldEnemy, WorldState } from './types';
import { WORK_TYPE_IDS } from './types';
import {
  at,
  cfg,
  eventsOf,
  expectReservationInvariant,
  HATCH,
  idxOf,
  must,
  ringOf,
  run,
  runUntil,
  step,
  W0,
  WIDTH,
  withBuildings,
  withBuilt,
  withoutRaids,
  withoutWork,
  withPriorities,
} from './testHelpers';

// ---------------------------------------------------------------------------
// Local setup helpers (state writers only)
// ---------------------------------------------------------------------------

/** Off every hourly bucket (power 0 / temp 75 / food 150 / needsMood 225 / storyteller 300). */
const B: WorldState = { ...W0, tick: 10 };
const [C1, C2] = W0.colonistIds as [ColonistId, ColonistId];
const HEIGHT = W0.map.height;

function enemy(id: string, kind: EnemyKindId, tile: TileIndex, patch: Partial<WorldEnemy> = {}): WorldEnemy {
  const scale = cfg.combat.enemies[kind].healthScale;
  const health: HealthState = createHealthState(scale === 1 ? cfg.health : scaleHealthConfig(cfg.health, scale));
  return {
    id,
    kind,
    raidId: 1,
    tile,
    health,
    aiState: 'approach',
    pressure: { noTargetTicks: 0 },
    advancePath: [],
    moveProgress: 0,
    nextShotTick: 0,
    disruptedUntilTick: 0,
    ...patch,
  };
}

/** An active raid 1 (already launched) with the given enemies. */
function withRaid(w: WorldState, enemies: readonly WorldEnemy[]): WorldState {
  const initialPower = enemies.reduce((s, e) => s + cfg.combat.enemies[e.kind].baseEhp, 0);
  return {
    ...w,
    storyteller: { ...w.storyteller, raidsLaunched: 1, nextRaidTick: null, plannedRaid: null },
    combat: {
      ...w.combat,
      raid: {
        raidId: 1,
        startedAtTick: w.tick,
        morale: { raidId: 1, initialPower, commanderKillIds: [], retreatTriggered: false },
        mopUpTriggered: false,
      },
      enemies,
      nextEnemySeq: enemies.length + 1,
    },
  };
}

const withHp = (w: WorldState, hp: Record<string, number>): WorldState => ({ ...w, map: { ...w.map, structureHp: { ...w.map.structureHp, ...hp } } });
const withPosition = (w: WorldState, id: ColonistId, p: TilePos): WorldState => ({
  ...w,
  positionById: { ...w.positionById, [id]: { x: p.x + 0.5, y: p.y + 0.5 } },
});
const enemyOf = (w: WorldState, id: string): WorldEnemy => must(w.combat.enemies.find((e) => e.id === id));
const footprintOf = (w: WorldState, id: BuildingId): TileIndex[] =>
  Array.from(w.map.buildingIdByTile).flatMap((b, i) => (b === id ? [i] : []));
const hasKind = (events: readonly SimEvent[], kind: string): boolean => events.some((e) => (e.kind as string) === kind);

/** The 7x7 wall ring around the hatch (radius 3, every tile walled — the base is sealed). */
const RING = ringOf(-3, -3, 3, 3);
const RING_SET = new Set(RING.map(idxOf));
const NORTH = at(0, -3);
const OUT = at(0, -4);
const SEALED = withBuilt(B, 'wall', RING, false);
const WALL_HP = cfg.build.structures.wall.maxHp ?? Number.NaN;
const inRing = (t: TileIndex): boolean => {
  const p = toTilePos(WIDTH, t);
  return Math.abs(p.x - HATCH.x) <= 2 && Math.abs(p.y - HATCH.y) <= 2;
};
const VAGRANT = cfg.combat.weapons[cfg.combat.enemies.vagrantRaider.weapon];
const CYCLE_DAMAGE = VAGRANT.shotsPerCycle * VAGRANT.structureDamage;

/**
 * Every colonist far south of the ring with no work (2단계 fixture fix): out of the raider's weapon range (the only
 * enemy kind in these tests) from the ring, so no colonist is a shootable target and the CMB-37 2 "shooting first" rule cannot pre-empt the structure
 * attack (CMB-47) or the walk through the gap. Doors and stoves do not block sight (blocksSight 0), and a broken
 * wall opens it — with the colonists at the hatch the enemy would skirmish instead (asserted below as a regression).
 */
const AWAY = [at(-1, 17), at(0, 17), at(1, 17)];
function colonistsAway(w: WorldState): WorldState {
  expect(Math.min(...AWAY.map((p) => p.y - (HATCH.y + 1)))).toBeGreaterThan(VAGRANT.rangeTiles);
  expect(w.colonistIds.length).toBeLessThanOrEqual(AWAY.length);
  const placed = w.colonistIds.reduce((acc, id, i) => withPosition(acc, id, must(AWAY[i])), w);
  return withoutWork(placed, placed.colonistIds);
}

// ---------------------------------------------------------------------------

describe('CMB-47 / WLD-150 enemy structure attack in stage ③', () => {
  it('the next tile is a wall: the enemy stays and hits it once per cycle — structureHp, hit record, nextShotTick, structureAttacked (not logged), no combat rng', () => {
    const w = withRaid(SEALED, [enemy('e1', 'vagrantRaider', idxOf(OUT))]);
    const r = step(w);
    const key = String(idxOf(NORTH));
    expect(r.world.map.structureHp).toEqual({ [key]: WALL_HP - CYCLE_DAMAGE });
    expect(r.world.map.structures.building[idxOf(NORTH)]).toBe('wall');
    const e = enemyOf(r.world, 'e1');
    expect(e.tile).toBe(idxOf(OUT));
    expect(e.nextShotTick).toBe(w.tick + VAGRANT.cycleTicks);
    expect(r.world.combat.lastHitTickByTile[key]).toBe(w.tick);
    const attacked = eventsOf(r.events, 'structureAttacked');
    expect(attacked.map((x) => [x.causeKey, x.payload])).toEqual([
      ['combat', { enemyId: 'e1', tile: idxOf(NORTH), damage: CYCLE_DAMAGE, hpLeft: WALL_HP - CYCLE_DAMAGE }],
    ]);
    expect(r.world.eventLog.some((x) => x.kind === 'structureAttacked')).toBe(false);
    expect(r.world.rng.combat).toEqual(w.rng.combat);
    // Between cycles: nothing happens (no move, no hit).
    const r2 = step(r.world);
    expect(eventsOf(r2.events, 'structureAttacked')).toEqual([]);
    expect(r2.world.map.structureHp).toEqual(r.world.map.structureHp);
    expect(enemyOf(r2.world, 'e1').tile).toBe(idxOf(OUT));
  });

  it('a destroying hit: structureAttacked (hpLeft 0) then structureDestroyed (logged); debris; the enemy enters only on a later tick; caches clean at the tick end', () => {
    const wall = idxOf(NORTH);
    const w = withRaid(withHp(colonistsAway(SEALED), { [String(wall)]: 1 }), [enemy('e1', 'vagrantRaider', idxOf(OUT))]);
    const r = step(w);
    const kinds = r.events.filter((x) => x.kind === 'structureAttacked' || x.kind === 'structureDestroyed');
    expect(kinds.map((x) => [x.kind, x.causeKey, x.payload])).toEqual([
      ['structureAttacked', 'combat', { enemyId: 'e1', tile: wall, damage: 1, hpLeft: 0 }],
      ['structureDestroyed', 'combat', { enemyId: 'e1', kind: 'wall', tiles: [wall] }],
    ]);
    expect(r.world.eventLog.some((x) => x.kind === 'structureDestroyed')).toBe(true);
    expect(r.world.map.structures.building[wall]).toBeNull();
    expect(r.world.map.objects[wall]).toBe('debris');
    expect(r.world.map.structureHp).toEqual({});
    expect(enemyOf(r.world, 'e1').tile).toBe(idxOf(OUT));
    expect(r.world.map.dirtyFlags).toEqual({ nav: false, room: false, power: false, hvac: false, safeZone: false });
    expect(r.world.nav.passable[wall]).toBe(1);
    expect(hasKind(r.events, 'breachDetonated')).toBe(false);
    // The enemy walks through the gap afterwards (CMB-37 movement over the rebuilt enemy flow).
    const entered = runUntil(r.world, (x) => x.combat.enemies.some((e) => e.id === 'e1' && e.tile === wall), 200);
    expect(enemyOf(entered.world, 'e1').tile).toBe(wall);
    // Regression (CMB-37 2 — shooting before the structure attack / the walk): with the colonists at the hatch, the
    // opened gap shows them and the enemy skirmishes on the next tick instead of walking in.
    const seen = step(step(withRaid(withHp(SEALED, { [String(wall)]: 1 }), [enemy('e1', 'vagrantRaider', idxOf(OUT))])).world);
    expect(enemyOf(seen.world, 'e1').aiState).toBe('skirmish');
    expect(enemyOf(seen.world, 'e1').tile).toBe(idxOf(OUT));
  });

  it('WLD-150 a colonist standing on a door broken by an enemy is not pushed (same position as without the hit)', () => {
    const door = idxOf(NORTH);
    let w = withBuilt(withBuilt(B, 'wall', RING.filter((p) => idxOf(p) !== door), false), 'door', [NORTH], false);
    w = withoutWork(withPosition(w, C1, NORTH), w.colonistIds);
    // 2단계 fixture fix: a retreating enemy inside the ring (CMB-37 — retreat never shoots, so C1 on the door cannot
    // pre-empt the attack as a shootable target) whose exit flow crosses the door (the cheapest crossing, CMB-46).
    const inside = idxOf(at(0, -2));
    const retreating = (patch: Partial<WorldEnemy> = {}): WorldEnemy => enemy('e1', 'vagrantRaider', inside, { aiState: 'retreat', ...patch });
    const hit = withRaid(withHp(w, { [String(door)]: 1 }), [retreating()]);
    const idle = withRaid(w, [retreating({ nextShotTick: Number.MAX_SAFE_INTEGER })]);
    expect(buildCombatNav(hit, cfg).exitFlow.nextTile[inside]).toBe(door);
    const a = step(hit);
    const b = step(idle);
    expect(eventsOf(a.events, 'structureDestroyed').map((x) => x.payload.tiles)).toEqual([[door]]);
    expect(a.world.map.objects[door]).toBe('debris');
    expect(a.world.positionById[C1]).toEqual(b.world.positionById[C1]);
  });

  it('WLD-150 same-tick ghost cleanup: a destroyed stove loses its bills and every job on it (structure repair included); reservations released', () => {
    // An electric stove set into the north side of the sealed ring (the cheapest crossing — CMB-46).
    const placed = withBuildings(withBuilt(B, 'wall', [], false), [{ kind: 'electricStove', pos: NORTH }]);
    const stoveId = must(placed.ids[0]);
    const stoveTiles = footprintOf(placed.world, stoveId);
    let w = withBuilt(placed.world, 'wall', RING.filter((p) => !stoveTiles.includes(idxOf(p))), false);
    const anchor = must(w.map.buildingsById[stoveId]).anchorTile;
    const key = String(anchor);
    w = withHp(colonistsAway(w), { [key]: 1 });
    w = withRaid(w, [enemy('e1', 'vagrantRaider', idxOf(OUT), { nextShotTick: B.tick + 1 })]);
    // C2 holds a structure repair job on the stove (no progress during a raid, WLD-151).
    w = {
      ...w,
      jobById: { ...w.jobById, [C2]: { kind: 'repairStructure', reservedKey: `structureRepair:${key}`, key, stage: 'travel' } },
      reservations: { ...w.reservations, [`structureRepair:${key}`]: C2 },
    };
    const first = step(w, [{ type: 'addBill', buildingId: stoveId, recipe: 'simpleMeal', mode: 'doX', target: 1 }]);
    expect(first.world.billsByBuildingId[String(stoveId)]?.length).toBe(1);
    expect(first.world.jobById[C2]?.kind).toBe('repairStructure');
    const r = step(first.world);
    expect(eventsOf(r.events, 'structureDestroyed').map((x) => x.payload)).toEqual([
      { enemyId: 'e1', kind: 'electricStove', tiles: [...stoveTiles].sort((a, b) => a - b) },
    ]);
    expect(r.world.map.buildingsById[stoveId]).toBeUndefined();
    for (const t of stoveTiles) expect(r.world.map.objects[t]).toBe('debris');
    expect(r.world.billsByBuildingId[String(stoveId)]).toBeUndefined();
    for (const id of r.world.colonistIds) {
      const job = r.world.jobById[id];
      expect(job?.kind === 'repairStructure' && job.key === key, id).toBe(false);
    }
    expect(r.world.reservations[`structureRepair:${key}`]).toBeUndefined();
    expectReservationInvariant(r.world);
  });
});

describe('CMB-46 / CMB-47 a sealed base in the world (determinism, door vs wall, detour)', () => {
  const three = (w: WorldState): WorldState =>
    withRaid(w, [enemy('e1', 'vagrantRaider', idxOf(OUT)), enemy('e2', 'vagrantRaider', idxOf(OUT)), enemy('e3', 'vagrantRaider', idxOf(OUT))]);
  const brokenIn = (x: WorldState): boolean =>
    RING.some((p) => x.map.objects[idxOf(p)] === 'debris') && x.combat.enemies.some((e) => inRing(e.tile) || RING_SET.has(e.tile));

  it('walls only: the enemies chip the ring down and come in; only targeted attacks changed HP (CMB-48); no breachDetonated', () => {
    const r = runUntil(three(SEALED), (x) => brokenIn(x), 1500);
    const destroyed = eventsOf(r.events, 'structureDestroyed');
    expect(destroyed.length).toBeGreaterThan(0);
    expect(must(destroyed[0]).payload.tiles).toEqual([idxOf(NORTH)]);
    // Every HP change comes from a structureAttacked event (the sum of its damage).
    const sums = new Map<number, number>();
    for (const e of eventsOf(r.events, 'structureAttacked')) sums.set(e.payload.tile, (sums.get(e.payload.tile) ?? 0) + e.payload.damage);
    for (const [k, hp] of Object.entries(r.world.map.structureHp)) expect(WALL_HP - hp, k).toBeCloseTo(sums.get(Number(k)) ?? 0, 6);
    expect(hasKind(r.events, 'breachDetonated')).toBe(false);
  });

  it('the same seed twice gives the same world and the same events (determinism)', () => {
    const a = run(three(SEALED), 400);
    const b = run(three(SEALED), 400);
    expect(b.world).toEqual(a.world);
    expect(b.events).toEqual(a.events);
    expect(Object.keys(a.world.map.structureHp).length + eventsOf(a.events, 'structureDestroyed').length).toBeGreaterThan(0);
  });

  it('door vs wall: the approach flow from the raid spawn crosses the ring through the weaker door, never a wall', () => {
    const door = idxOf(NORTH);
    const w = withBuilt(withBuilt(B, 'wall', RING.filter((p) => idxOf(p) !== door), false), 'door', [NORTH], false);
    const nav = buildCombatNav(w, cfg);
    const spawn = must(listRaidSpawnTiles(w.map, cfg)[0]);
    const path: TileIndex[] = [];
    for (let t = spawn, guard = 0; guard < WIDTH * HEIGHT; guard++) {
      const next = must(nav.approachFlow.nextTile[t]);
      if (next < 0) break;
      path.push(next);
      t = next;
    }
    expect(path.filter((t) => RING_SET.has(t))).toEqual([door]);
  });

  it('an open gap: the enemy walks round through it and never attacks a wall (detour cheaper than breaking)', () => {
    const gap = idxOf(at(3, 0));
    const w = withRaid(withBuilt(B, 'wall', RING.filter((p) => idxOf(p) !== gap), false), [
      enemy('e1', 'vagrantRaider', idxOf(OUT), { nextShotTick: 0 }),
    ]);
    const r = runUntil(w, (x) => x.combat.enemies.some((e) => e.tile === gap), 600);
    expect(eventsOf(r.events, 'structureAttacked')).toEqual([]);
    expect(r.world.map.structureHp).toEqual({});
  });
});

describe('WLD-151 automatic structure repair (construction work, no material)', () => {
  const site = at(4, 0);
  const key = String(idxOf(site));
  /** A wall at (4, 0) at half HP, calm storyteller, only construction work enabled. */
  const damaged = (): WorldState => {
    const w = withHp(withBuilt(withoutRaids(B), 'wall', [site], false), { [key]: WALL_HP / 2 });
    const onlyConstruction = Object.fromEntries(WORK_TYPE_IDS.map((t) => [t, t === cfg.work.construction.workType ? 1 : 0]));
    return withPriorities(w, onlyConstruction as Partial<WorkPriorities>);
  };

  it('a damaged wall becomes a repairStructure job (structureRepair:<key>), HP rises by speed × maxHp ÷ workTicks × speedRatio per work tick, full HP ends it; storage untouched', () => {
    const w = damaged();
    const taken = runUntil(w, (x) => x.colonistIds.some((id) => x.jobById[id]?.kind === 'repairStructure'), 400);
    const id = must(taken.world.colonistIds.find((c) => taken.world.jobById[c]?.kind === 'repairStructure'));
    expect(taken.world.jobById[id]).toMatchObject({ kind: 'repairStructure', key, reservedKey: `structureRepair:${key}` });
    expect(taken.world.reservations[`structureRepair:${key}`]).toBe(id);
    const working = runUntil(taken.world, (x) => {
      const j = x.jobById[id];
      return j?.kind === 'repairStructure' && j.stage === 'work';
    }, 600).world;
    const one = step(working).world;
    const two = step(one).world;
    const speed = getWorkSpeed(must(one.skillsById[id]).construction, 0, cfg.work); // overhaul R1: no severe injury → no penalty
    const perTick = (speed * WALL_HP * cfg.build.structureRepair.speedRatio) / cfg.build.structures.wall.workTicks;
    const hpOf = (x: WorldState): number => x.map.structureHp[key] ?? WALL_HP;
    expect(hpOf(two) - hpOf(one)).toBeCloseTo(perTick, 6);
    const done = runUntil(two, (x) => x.map.structureHp[key] === undefined, 4000).world;
    expect(done.jobById[id]?.kind === 'repairStructure').toBe(false);
    expect(done.reservations[`structureRepair:${key}`]).toBeUndefined();
    expect(done.storage).toEqual(w.storage);
  });

  it('during a raid: no candidate, and a job already held makes no progress', () => {
    const spawn = must(listRaidSpawnTiles(W0.map, cfg)[0]);
    const raid = (w: WorldState): WorldState => withRaid(w, [enemy('e1', 'vagrantRaider', spawn, { nextShotTick: Number.MAX_SAFE_INTEGER })]);
    const r = run(raid(damaged()), 60);
    expect(r.world.colonistIds.some((id) => r.world.jobById[id]?.kind === 'repairStructure')).toBe(false);
    expect(r.world.map.structureHp[key]).toBe(WALL_HP / 2);
    const held = runUntil(damaged(), (x) => {
      const id = x.colonistIds.find((c) => x.jobById[c]?.kind === 'repairStructure');
      const j = id === undefined ? null : x.jobById[id];
      return j?.kind === 'repairStructure' && j.stage === 'work';
    }, 1000).world;
    const before = held.map.structureHp[key];
    const during = run(raid(held), 30).world;
    expect(during.map.structureHp[key]).toBe(before);
  });

  it('repair lock (CMB-44): no candidate until the lock ends, then the job is taken', () => {
    const lockTicks = cfg.combat.repairLock.ticks;
    const w = { ...damaged(), combat: { ...damaged().combat, lastHitTickByTile: { [key]: B.tick } } };
    const locked = run(w, Math.max(1, lockTicks - 2)).world;
    expect(locked.colonistIds.some((id) => locked.jobById[id]?.kind === 'repairStructure')).toBe(false);
    const taken = runUntil(locked, (x) => x.colonistIds.some((id) => x.jobById[id]?.kind === 'repairStructure'), lockTicks + 400);
    expect(taken.world.tick).toBeGreaterThanOrEqual(B.tick + lockTicks);
  });

  it('WLD-42 order: a build on the same tile comes before the structure repair (harvest → deliver → build → repairStructure → haul)', () => {
    // A roof blueprint over the damaged wall: same target tile, same distance — build wins (roof costs nothing).
    const w0 = damaged();
    const roofKey = `roof:${idxOf(site)}`;
    const w: WorldState = {
      ...w0,
      map: { ...w0.map, blueprints: { [roofKey]: { kind: 'roof', tile: idxOf(site), rotation: 0, delivered: {}, workDone: 0 } } },
    };
    // WLD-43: c1 is assigned first and sees both candidates on the same tile.
    const r = runUntil(w, (x) => (x.jobById[C1] ?? null) !== null, 400);
    expect(r.world.jobById[C1]?.kind).toBe('build');
  });
});

describe('WLD-152 roof collapse in the dirty recompute', () => {
  it('an enemy breaks the only support of a roof tile: that roof vanishes the same tick (roofCollapsed, labor, logged); roofs still supported stay', () => {
    const R = cfg.build.roofSupport.rangeTiles;
    // (0, -3 - R) is within R of NORTH only (every other ring wall is farther than R).
    const lonely = at(0, -3 - R);
    const kept = at(0, -2);
    const rockNear = W0.map.objects.some((o, i) => {
      if (o === null || cfg.map.objects[o].roofSupport !== true) return false;
      const p = toTilePos(WIDTH, i);
      return (p.x - lonely.x) ** 2 + (p.y - lonely.y) ** 2 <= R * R;
    });
    expect(rockNear).toBe(false); // fixture precondition: no natural support near the lonely roof
    const roofed = withBuilt(SEALED, 'roof', [lonely, kept], false);
    const w = withRaid(withHp(roofed, { [String(idxOf(NORTH))]: 1 }), [enemy('e1', 'vagrantRaider', idxOf(OUT))]);
    const r = step(w);
    const collapsed = eventsOf(r.events, 'roofCollapsed');
    expect(collapsed.map((x) => [x.causeKey, x.payload])).toEqual([['labor', { tiles: [idxOf(lonely)] }]]);
    expect(r.world.eventLog.some((x) => x.kind === 'roofCollapsed')).toBe(true);
    expect(r.world.map.structures.roof[idxOf(lonely)]).toBeNull();
    expect(r.world.map.structures.roof[idxOf(kept)]).toBe('roof');
    expect(r.world.map.dirtyFlags).toEqual({ nav: false, room: false, power: false, hvac: false, safeZone: false });
    // Nobody is hurt by a collapse.
    expect(r.world.healthById).toEqual(w.healthById);
  });

  it('no support lost → no roofCollapsed event', () => {
    const roofed = withBuilt(SEALED, 'roof', [at(0, -2)], false);
    const r = step(withRaid(roofed, [enemy('e1', 'vagrantRaider', idxOf(OUT))]));
    expect(eventsOf(r.events, 'roofCollapsed')).toEqual([]);
  });
});

describe('WLD-52 / WLD-41 / WLD-153 one-way reach (a crafted exitBlocked nav — S2 fills it in game)', () => {
  // A 5x5 wall ring east of the hatch with a gap on its west side; the inner tile next to the gap cannot be left
  // toward the gap: outside → inside is possible, inside → outside is not.
  const ring = ringOf(2, -2, 6, 2);
  const gap = at(2, 0);
  const inner = at(3, 0);
  const outside = at(1, 0);
  const built = withBuilt(withoutRaids(B), 'wall', ring.filter((p) => idxOf(p) !== idxOf(gap)), false);
  const exitBlocked = new Uint8Array(WIDTH * HEIGHT);
  exitBlocked[idxOf(inner)] = EXIT_BLOCK.left;
  const navGrid = { ...built.nav, exitBlocked };
  const regionByTile = computeRegions(navGrid);
  const ONE_WAY: WorldState = { ...built, nav: { ...navGrid, regionByTile, regionGraph: computeRegionGraph(navGrid, regionByTile) } };

  it('moveColonist: accepted toward a region reachable one way (no way back needed), rejected the other way (unreachable)', () => {
    const out = withoutWork(withPosition(ONE_WAY, C1, outside), ONE_WAY.colonistIds);
    const inward = step(out, [{ type: 'moveColonist', colonistId: C1, x: at(4, 0).x, y: at(4, 0).y }]);
    expect(eventsOf(inward.events, 'commandRejected')).toEqual([]);
    expect(inward.world.jobById[C1]?.kind).toBe('move');
    const inside = withoutWork(withPosition(ONE_WAY, C1, at(4, 0)), ONE_WAY.colonistIds);
    const outward = step(inside, [{ type: 'moveColonist', colonistId: C1, x: outside.x, y: outside.y }]);
    expect(eventsOf(outward.events, 'commandRejected').map((x) => x.payload.reason)).toEqual(['unreachable']);
  });

  it('a job reachable only one way is not a candidate (same region = can go AND come back)', () => {
    // A roof blueprint inside the one-way pocket (no material — a pure build candidate); everyone works outside.
    let w: WorldState = {
      ...ONE_WAY,
      map: {
        ...ONE_WAY.map,
        blueprints: { [`roof:${idxOf(at(4, 0))}`]: { kind: 'roof', tile: idxOf(at(4, 0)), rotation: 0, delivered: {}, workDone: 0 } },
      },
    };
    for (const id of w.colonistIds) w = withPosition(w, id, at(-1, 0));
    const r = run(w, 40);
    for (const id of r.world.colonistIds) expect(r.world.jobById[id]?.kind === 'build', id).toBe(false);
    expect(r.world.map.structures.roof[idxOf(at(4, 0))]).toBeNull();
  });

  it('without exitBlocked the same pocket is one region with the outside (regression: labels unchanged)', () => {
    expect(built.nav.regionByTile[idxOf(inner)]).toBe(built.nav.regionByTile[idxOf(outside)]);
    expect(ONE_WAY.nav.regionByTile[idxOf(inner)]).not.toBe(ONE_WAY.nav.regionByTile[idxOf(outside)]);
  });
});
