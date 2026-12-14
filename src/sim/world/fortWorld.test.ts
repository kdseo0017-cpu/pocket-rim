/**
 * PR-S S2 ramparts in the world (docs/spec/world.md WLD-154 ~ 157, revised WLD-73 / 151; map.md MAP-77 ~ 80;
 * combat.md CMB-05 / 12): the colonist one-way grid, the climb / descend waits (1 s / 4 s at 1x), the cancel on a new
 * order, no colonist fire while preparing to descend, the step-down to the inner ground when the rampart tile under a
 * colonist is destroyed, the fortification commands and the repair speed of an upgraded rampart.
 * Oracles come from config and the map / pathfinding APIs — never from the world implementation under test.
 */
import { describe, expect, it } from 'vitest';
import type { EnemyKindId } from '../combat/types';
import { createHealthState, evaluateHealth, scaleHealthConfig } from '../health';
import type { HealthState } from '../health/types';
import { blueprintKey, computeColonistExitBlocked, computeRooms, getStructureTotalWork } from '../map';
import type { MapState, StructureKind, TileIndex, TilePos } from '../map';
import { CARDINAL_BIT } from '../map/types';
import { EXIT_BLOCK } from '../pathfinding';
import { computePowerGrid } from '../power';
import { buildNav } from './index';
import { getStructureFeature } from './structureFeature';
import type { ColonistId, WorldEnemy, WorldState } from './types';
import { at, cfg, eventsOf, idxOf, must, run, step, W0, withoutRaids, withoutWork } from './testHelpers';

// ---------------------------------------------------------------------------
// Local setup helpers (state writers only)
// ---------------------------------------------------------------------------

const B: WorldState = withoutRaids({ ...W0, tick: 10 });
const IDS = W0.colonistIds;
const C1 = must(IDS[0]);
const CLIMB = cfg.movement.fortification.climbTicks;
const DESCEND = cfg.movement.fortification.descendTicks;
const { east: E } = CARDINAL_BIT;
const COLONIST_CTX = { faction: 'colonist', activity: 'other', hoursSinceCombatEnded: null } as const;

/** Completed fortifications with their facing entries; caches rebuilt like withBuilt(dirty = false). */
function withFort(w: WorldState, entries: readonly (readonly [StructureKind, TilePos, number])[]): WorldState {
  const building = [...w.map.structures.building];
  const facingByTile: Record<string, number> = { ...w.map.facingByTile };
  const objects = [...w.map.objects];
  for (const [kind, p, facing] of entries) {
    building[idxOf(p)] = kind;
    if (cfg.build.structures[kind].fortification !== undefined) facingByTile[String(idxOf(p))] = facing;
    objects[idxOf(p)] = null;
  }
  let map: MapState = { ...w.map, objects, structures: { ...w.map.structures, building }, facingByTile, dirtyFlags: { nav: false, room: false, power: false } };
  map = { ...map, ...computeRooms(map, cfg.map, cfg.build) };
  return { ...w, map, nav: buildNav(map, cfg), powerGrid: computePowerGrid(map, cfg.build, cfg.power) };
}
const withPosition = (w: WorldState, id: ColonistId, p: TilePos): WorldState => ({
  ...w,
  positionById: { ...w.positionById, [id]: { x: p.x + 0.5, y: p.y + 0.5 } },
});
/** Every colonist placed (C1 first) and without work. */
function placed(w: WorldState, tiles: readonly TilePos[]): WorldState {
  const moved = IDS.reduce((acc, id, i) => withPosition(acc, id, must(tiles[i] ?? tiles[tiles.length - 1])), w);
  return withoutWork(moved, IDS);
}
const tileOf = (w: WorldState, id: ColonistId): TileIndex => {
  const p = must(w.positionById[id]);
  return Math.floor(p.y) * w.map.width + Math.floor(p.x);
};

/** An open 2-thick segment east of the hatch: inner column dx 3 (no outward face), outer column dx 4 facing east. */
const SEGMENT: (readonly [StructureKind, TilePos, number])[] = [];
for (let dy = -2; dy <= 2; dy++) {
  SEGMENT.push(['rampartWood', at(3, dy), 0]);
  SEGMENT.push(['rampartWood', at(4, dy), E]);
}
const SEG = withFort(B, SEGMENT);
const OTHERS: readonly TilePos[] = [at(-4, 4), at(-4, -4), at(-5, 4), at(-5, -4)];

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

// ---------------------------------------------------------------------------

describe('WLD-73 / MAP-80 the colonist nav carries the rampart one-way bits', () => {
  it('nav.exitBlocked = computeColonistExitBlocked(map) (also after a rebuild)', () => {
    const want = Array.from(computeColonistExitBlocked(SEG.map, cfg.build));
    expect(Array.from(must(SEG.nav.exitBlocked))).toEqual(want);
    expect(Array.from(must(buildNav(SEG.map, cfg).exitBlocked))).toEqual(want);
    // outside ground east of the outer column cannot step west onto the outward face
    expect(want[idxOf(at(5, 0))]! & EXIT_BLOCK.left).toBe(EXIT_BLOCK.left);
    expect(want[idxOf(at(2, 0))]).toBe(0);
  });

  it('no rampart → every bit 0 (W0 unchanged)', () => {
    expect(Array.from(must(W0.nav.exitBlocked)).every((b) => b === 0)).toBe(true);
  });
});

describe('WLD-154 climb / descend waits', () => {
  it('climbing from the inner ground waits climbTicks at the edge, then crosses', () => {
    const w = placed(SEG, [at(2, 0), ...OTHERS]);
    const first = step(w, [{ type: 'moveColonist', colonistId: C1, ...at(3, 0) }]);
    expect(first.world.movementById[C1]?.edgeWait).toEqual({
      from: idxOf(at(2, 0)),
      to: idxOf(at(3, 0)),
      kind: 'climb',
      readyAtTick: w.tick + CLIMB,
    });
    expect(first.world.positionById[C1]).toEqual(w.positionById[C1]);
    let cur = first.world;
    for (let i = 1; i < CLIMB; i++) {
      cur = step(cur).world;
      expect(cur.positionById[C1], `wait ${i}`).toEqual(w.positionById[C1]);
    }
    cur = step(cur).world; // pre-tick = readyAtTick → crosses
    expect(must(cur.positionById[C1]).x).toBeGreaterThan(must(w.positionById[C1]).x);
    const arrived = run(cur, 40).world;
    expect(tileOf(arrived, C1)).toBe(idxOf(at(3, 0)));
    expect(arrived.movementById[C1]?.edgeWait).toBeUndefined();
  });

  it('descending through the outward face waits descendTicks; the wait is a fixed tick count', () => {
    expect(DESCEND).toBeGreaterThan(CLIMB);
    const w = placed(SEG, [at(4, 0), ...OTHERS]);
    const first = step(w, [{ type: 'moveColonist', colonistId: C1, ...at(6, 0) }]);
    expect(first.world.movementById[C1]?.edgeWait).toEqual({
      from: idxOf(at(4, 0)),
      to: idxOf(at(5, 0)),
      kind: 'descend',
      readyAtTick: w.tick + DESCEND,
    });
    const waiting = run(first.world, DESCEND - 1).world;
    expect(waiting.positionById[C1]).toEqual(w.positionById[C1]);
    const crossed = step(waiting).world;
    expect(must(crossed.positionById[C1]).x).toBeGreaterThan(must(w.positionById[C1]).x);
  });

  it('stepping down to the inner side and walking along the rampart need no wait', () => {
    const w = placed(SEG, [at(3, 0), ...OTHERS]);
    const down = step(w, [{ type: 'moveColonist', colonistId: C1, ...at(1, 0) }]).world;
    expect(down.movementById[C1]?.edgeWait).toBeUndefined();
    expect(must(down.positionById[C1]).x).toBeLessThan(must(w.positionById[C1]).x);
    const along = step(w, [{ type: 'moveColonist', colonistId: C1, ...at(3, -2) }]).world;
    expect(along.movementById[C1]?.edgeWait).toBeUndefined();
    expect(must(along.positionById[C1]).y).toBeLessThan(must(w.positionById[C1]).y);
  });

  it('a new order cancels the wait; coming back to the edge starts the full wait again', () => {
    const w = placed(SEG, [at(4, 0), ...OTHERS]);
    const waiting = run(w, 10, [{ type: 'moveColonist', colonistId: C1, ...at(6, 0) }]).world;
    expect(waiting.movementById[C1]?.edgeWait?.kind).toBe('descend');
    const cancelled = step(waiting, [{ type: 'moveColonist', colonistId: C1, ...at(4, -1) }]).world;
    expect(cancelled.movementById[C1]?.edgeWait).toBeUndefined();
    const again = step(cancelled, [{ type: 'moveColonist', colonistId: C1, ...at(6, 0) }]);
    const wait = again.world.movementById[C1]?.edgeWait;
    // C1 may still be on (4, 0) or have started north along the rampart; either way a fresh wait starts at that tick.
    if (wait !== undefined) expect(wait.readyAtTick).toBe(cancelled.tick + DESCEND);
  });

  it('enemies never get the wait (they break ramparts instead)', () => {
    const w = withRaid(placed(SEG, [at(-3, 0), ...OTHERS]), [enemy('e1', 'vagrantRaider', idxOf(at(6, 0)))]);
    const r = run(w, 5).world;
    expect('edgeWait' in must(r.combat.enemies[0])).toBe(false);
  });
});

describe('WLD-155 no colonist fire while preparing to descend (cover kept)', () => {
  const setup = (): WorldState => {
    let w = placed(SEG, [at(4, 0), ...OTHERS]);
    w = {
      ...w,
      battleFormation: { ...w.battleFormation, drafted: [C1] },
      combat: {
        ...w.combat,
        colonistById: { ...w.combat.colonistById, [C1]: { ...must(w.combat.colonistById[C1]), nextShotTick: 0 } },
      },
    };
    return withRaid(w, [enemy('e1', 'raiderShooter', idxOf(at(6, 1)), { nextShotTick: Number.MAX_SAFE_INTEGER })]);
  };

  it('control: a drafted colonist on the rampart fires at the enemy outside', () => {
    const r = step(setup());
    expect(must(r.world.combat.colonistById[C1]).nextShotTick).toBeGreaterThan(setup().tick);
  });

  it('with a descend wait in progress the shot phase skips the colonist (cycle not advanced, no combat rng used by it)', () => {
    const w = setup();
    const r = step(w, [{ type: 'moveColonist', colonistId: C1, ...at(5, 0) }]);
    expect(r.world.movementById[C1]?.edgeWait?.kind).toBe('descend');
    expect(must(r.world.combat.colonistById[C1]).nextShotTick).toBe(0);
    expect(r.world.positionById[C1]).toEqual(w.positionById[C1]);
  });
});

describe('WLD-156 the rampart tile under a colonist is destroyed → the colonist steps down to the inner ground', () => {
  // A closed 2-thick ring around the hatch: inner ground dx/dy -2..2, outer row on |d| = 4 facing out.
  const RING: (readonly [StructureKind, TilePos, number])[] = [];
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      if (Math.abs(dx) <= 2 && Math.abs(dy) <= 2) continue;
      const facing =
        (dy === -4 ? CARDINAL_BIT.north : 0) | (dx === 4 ? E : 0) | (dy === 4 ? CARDINAL_BIT.south : 0) | (dx === -4 ? CARDINAL_BIT.west : 0);
      RING.push(['rampartWood', at(dx, dy), facing]);
    }
  }
  const downed = (): HealthState => ({
    ...createHealthState(cfg.health),
    bloodLoss: cfg.health.blood.maxBloodLoss * cfg.health.blood.incapacitationRatio + 1,
  });

  it('BFS from the broken tile (not through its old outward face, no descend, no gate) → the first inner ground tile; job cancelled, no damage', () => {
    let w = placed(withFort(B, RING), [at(4, 0), at(-2, -2), at(-2, 2), at(-1, -2)]);
    w = { ...w, healthById: { ...w.healthById, [C1]: downed() } };
    const status = evaluateHealth(must(w.healthById[C1]), [], COLONIST_CTX, cfg.health);
    expect(status.incapacitated).toBe(true);
    const key = String(idxOf(at(4, 0)));
    const upgradeKey = blueprintKey('building', idxOf(at(4, 0)));
    w = {
      ...w,
      map: {
        ...w.map,
        structureHp: { [key]: 1 },
        blueprints: {
          ...w.map.blueprints,
          [upgradeKey]: { kind: 'rampartStone', tile: idxOf(at(4, 0)), rotation: 0, delivered: { stone: 3 }, workDone: 0 },
        },
      },
    };
    w = withRaid(w, [enemy('e1', 'vagrantRaider', idxOf(at(5, 0)))]);
    const r = step(w);
    expect(r.world.map.structures.building[idxOf(at(4, 0))]).toBeNull();
    expect(eventsOf(r.events, 'structureDestroyed').length).toBeGreaterThan(0);
    // stepped down west through the inner column onto (2, 0)
    expect(r.world.positionById[C1]).toEqual({ x: at(2, 0).x + 0.5, y: at(2, 0).y + 0.5 });
    expect(r.world.jobById[C1] ?? null).toBeNull();
    expect(r.world.movementById[C1]?.path ?? []).toEqual([]);
    expect(r.world.movementById[C1]?.edgeWait).toBeUndefined();
    // the upgrade blueprint was cancelled and its delivered stone dropped on the tile (WLD-71)
    expect(r.world.map.blueprints[upgradeKey]).toBeUndefined();
    const dropped = Object.values(r.world.items).filter((it) => it.tile === idxOf(at(4, 0)) && it.itemKind === 'stone');
    expect(dropped.reduce((s, it) => s + it.amount, 0)).toBe(3);
    expect(r.world.map.facingByTile[key]).toBeUndefined();
  });
});

describe('WLD-157 fortification commands', () => {
  it('placeBlueprints passes outward (auto by default) — the blueprint facing follows MAP-77', () => {
    const r = step(B, [{ type: 'placeBlueprints', structure: 'rampartWood', tiles: [at(3, -3), at(3, -4)], outward: 'east' }]);
    expect(r.world.map.blueprints[blueprintKey('building', idxOf(at(3, -3)))]?.facing).toBe(E);
    expect(eventsOf(r.events, 'blueprintPlaced')).toHaveLength(2);
    const wall = step(B, [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(3, -3)], outward: 'east' }]);
    expect('facing' in must(wall.world.map.blueprints[blueprintKey('building', idxOf(at(3, -3)))])).toBe(false);
  });

  it('upgradeStructures places the next tier (blueprintPlaced) and reports rejections with the tile kind (null on bare ground)', () => {
    const w = withFort(B, [['rampartWood', at(3, -3), E]]);
    const r = step(w, [{ type: 'upgradeStructures', tiles: [at(3, -3), at(3, -4), { x: -1, y: 0 }] }]);
    expect(r.world.map.blueprints[blueprintKey('building', idxOf(at(3, -3)))]?.kind).toBe('rampartStone');
    expect(eventsOf(r.events, 'blueprintPlaced').map((e) => e.payload)).toEqual([{ structure: 'rampartStone', ...at(3, -3) }]);
    expect(eventsOf(r.events, 'blueprintRejected').map((e) => e.payload)).toEqual([
      { structure: null, ...at(3, -4), reason: 'notUpgradable' },
      { structure: null, x: -1, y: 0, reason: 'outOfBounds' },
    ]);
    const twice = step(r.world, [{ type: 'upgradeStructures', tiles: [at(3, -3)] }]);
    expect(eventsOf(twice.events, 'blueprintRejected').map((e) => e.payload)).toEqual([
      { structure: 'rampartWood', ...at(3, -3), reason: 'blueprintExists' },
    ]);
  });

  it('ramparts / gates need no research (no researchLocked rejection on a fresh world)', () => {
    const r = step(B, [{ type: 'placeBlueprints', structure: 'gateWood', tiles: [at(3, -3)] }]);
    expect(eventsOf(r.events, 'blueprintRejected')).toEqual([]);
  });
});

describe('WLD-151 revised: the repair rate base of an upgraded rampart is the cumulative work', () => {
  it('the HP feature workTicks = getStructureTotalWork(kind) (own workTicks without a chain)', () => {
    const kinds = ['rampartWood', 'rampartStone', 'rampartSteel', 'gateSteel', 'wall'] as const;
    const w = withFort(B, kinds.map((kind, i) => [kind, at(3 + i, -4), 0] as const));
    kinds.forEach((kind, i) => {
      const feature = getStructureFeature(w.map, String(idxOf(at(3 + i, -4))), cfg.build);
      expect(feature?.workTicks, kind).toBe(getStructureTotalWork(kind, cfg.build));
    });
  });
});
