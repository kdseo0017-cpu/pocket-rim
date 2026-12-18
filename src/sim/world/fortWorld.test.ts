/**
 * PR-S S2 ramparts in the world (docs/spec/world.md WLD-154 ~ 157, revised WLD-73 / 151; map.md MAP-77 ~ 80;
 * combat.md CMB-05 / 12): the colonist one-way grid, the climb / descend waits (1 s / 1 s at 1x — revamp spec Q8-1,
 * 2026-12-14 correction: no jumping down to the outside, the gate is the only way out), the cancel on a new order, no
 * colonist fire while preparing to climb or descend (2026-12-15 correction 2, revamp spec v1.0.1 Q8-1), a colonist left in place (no damage, job kept) when the rampart tile under
 * it is destroyed, the fortification commands (steel tier after baseDefense) and the repair speed of an upgraded rampart.
 * Oracles come from config and the map / pathfinding APIs — never from the world implementation under test.
 */
import { describe, expect, it } from 'vitest';
import type { EnemyKindId } from '../combat/types';
import { createHealthState, scaleHealthConfig } from '../health';
import type { HealthState } from '../health/types';
import { blueprintKey, classifyFortEdge, computeColonistExitBlocked, computeRooms, getStructureTotalWork, getTileSpeed, isTilePassable } from '../map';
import type { FortEdge, MapState, StructureKind, TileIndex, TilePos } from '../map';
import { CARDINAL_BIT } from '../map/types';
import { EXIT_BLOCK } from '../pathfinding';
import { computePowerGrid } from '../power';
import { RAID_PRESET_CONFIG } from '../../data/raidPresetConfig';
import { buildNav, createRaidPresetWorld } from './index';
import { clearEdgeWaitsOnBrokenRampart } from './fortWorld';
import { getStructureFeature } from './structureFeature';
import type { ColonistId, WorldEnemy, WorldState } from './types';
import { at, cfg, eventsOf, idxOf, must, run, step, W0, withResearch, withoutRaids, withoutWork } from './testHelpers';

// ---------------------------------------------------------------------------
// Local setup helpers (state writers only)
// ---------------------------------------------------------------------------

const B: WorldState = withoutRaids({ ...W0, tick: 10 });
const IDS = W0.colonistIds;
const C1 = must(IDS[0]);
const CLIMB = cfg.movement.fortification.climbTicks;
const DESCEND = cfg.movement.fortification.descendTicks;
const { east: E } = CARDINAL_BIT;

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
  let map: MapState = { ...w.map, objects, structures: { ...w.map.structures, building }, facingByTile, dirtyFlags: { nav: false, room: false, power: false, hvac: false, safeZone: false } };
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
  it('개편 R8 WRP-42: buildNav passable / moveCost equal isTilePassable / 1 ÷ getTileSpeed on every tile (raid preset)', () => {
    const P = createRaidPresetWorld(cfg, RAID_PRESET_CONFIG);
    const nav = buildNav(P.map, cfg);
    for (let i = 0; i < P.map.width * P.map.height; i++) {
      expect(nav.passable[i], `passable ${i}`).toBe(isTilePassable(P.map, i, cfg.map, cfg.build) ? 1 : 0);
      expect(nav.moveCost[i], `moveCost ${i}`).toBe(Math.fround(1 / getTileSpeed(P.map, i, cfg.movement)));
    }
  });

  it('개편 R8 WRP-42: the optimised exit bits equal classifyFortEdge(...) === blocked on every side (raid preset ring)', () => {
    const P = createRaidPresetWorld(cfg, RAID_PRESET_CONFIG);
    const { width, height } = P.map;
    const got = computeColonistExitBlocked(P.map, cfg.build);
    const sides: readonly [number, number, number][] = [
      [0, -1, EXIT_BLOCK.up],
      [1, 0, EXIT_BLOCK.right],
      [0, 1, EXIT_BLOCK.down],
      [-1, 0, EXIT_BLOCK.left],
    ];
    let blockedSides = 0;
    for (let i = 0; i < width * height; i++) {
      const x = i % width;
      const y = (i - x) / width;
      let want = 0;
      for (const [dx, dy, bit] of sides) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        if (classifyFortEdge(P.map, i, ny * width + nx, cfg.build) === 'blocked') want |= bit;
      }
      if (want !== 0) blockedSides++;
      expect(got[i], `tile ${i}`).toBe(want);
    }
    expect(blockedSides).toBeGreaterThan(0);
  });

  it('nav.exitBlocked = computeColonistExitBlocked(map) (also after a rebuild)', () => {
    const want = Array.from(computeColonistExitBlocked(SEG.map, cfg.build));
    expect(Array.from(must(SEG.nav.exitBlocked))).toEqual(want);
    expect(Array.from(must(buildNav(SEG.map, cfg).exitBlocked))).toEqual(want);
    // outside ground east of the outer column cannot step west onto the outward face, and the outer column cannot step
    // east down to the outside ground (2026-12-14 correction — blocked both ways)
    expect(want[idxOf(at(5, 0))]! & EXIT_BLOCK.left).toBe(EXIT_BLOCK.left);
    expect(want[idxOf(at(4, 0))]! & EXIT_BLOCK.right).toBe(EXIT_BLOCK.right);
    expect(want[idxOf(at(2, 0))]).toBe(0);
    expect(want[idxOf(at(3, 0))]).toBe(0);
  });

  it('no rampart → every bit 0 (W0 unchanged)', () => {
    expect(Array.from(must(W0.nav.exitBlocked)).every((b) => b === 0)).toBe(true);
  });
});

describe('WLD-154 config [T] (revamp spec Q8-1 — "등반/하강 정확히 10틱(1.0초) 통일")', () => {
  it('climb 10 ticks · descend 10 ticks (1 s each at 1x)', () => {
    expect(cfg.movement.fortification).toEqual({ climbTicks: 10, descendTicks: 10 });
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

  it('descending to the inner ground waits descendTicks at the edge, then crosses (fixed tick count)', () => {
    const w = placed(SEG, [at(3, 0), ...OTHERS]);
    const first = step(w, [{ type: 'moveColonist', colonistId: C1, ...at(1, 0) }]);
    expect(first.world.movementById[C1]?.edgeWait).toEqual({
      from: idxOf(at(3, 0)),
      to: idxOf(at(2, 0)),
      kind: 'descend',
      readyAtTick: w.tick + DESCEND,
    });
    expect(first.world.positionById[C1]).toEqual(w.positionById[C1]);
    const waiting = run(first.world, DESCEND - 1).world;
    expect(waiting.positionById[C1]).toEqual(w.positionById[C1]);
    const crossed = step(waiting).world;
    expect(must(crossed.positionById[C1]).x).toBeLessThan(must(w.positionById[C1]).x);
    const arrived = run(crossed, 40).world;
    expect(tileOf(arrived, C1)).toBe(idxOf(at(1, 0)));
    expect(arrived.movementById[C1]?.edgeWait).toBeUndefined();
  });

  it('walking along the rampart needs no wait', () => {
    const w = placed(SEG, [at(3, 0), ...OTHERS]);
    const along = step(w, [{ type: 'moveColonist', colonistId: C1, ...at(3, -2) }]).world;
    expect(along.movementById[C1]?.edgeWait).toBeUndefined();
    expect(must(along.positionById[C1]).y).toBeLessThan(must(w.positionById[C1]).y);
  });

  it('no jump down to the outside: from the outer column an order outward walks round the segment end (never the outward face)', () => {
    const w = placed(SEG, [at(4, 0), ...OTHERS]);
    const r = step(w, [{ type: 'moveColonist', colonistId: C1, ...at(6, 0) }]);
    const path = must(r.world.movementById[C1]).path;
    expect(path.length).toBeGreaterThan(0);
    const from = idxOf(at(4, 0));
    const edges = path.map((t, k) => classifyFortEdge(r.world.map, k === 0 ? from : must(path[k - 1]), t, cfg.build));
    expect(edges).not.toContain('blocked');
    expect(path).not.toContain(idxOf(at(5, 0)));
    expect(r.world.movementById[C1]?.edgeWait?.kind).not.toBe('descend');
    const arrived = run(r.world, 400).world;
    expect(tileOf(arrived, C1)).toBe(idxOf(at(6, 0)));
  });

  it('a new order cancels the wait; coming back to the edge starts the full wait again', () => {
    const w = placed(SEG, [at(3, 0), ...OTHERS]);
    const waiting = run(w, Math.max(1, DESCEND - 3), [{ type: 'moveColonist', colonistId: C1, ...at(1, 0) }]).world;
    expect(waiting.movementById[C1]?.edgeWait?.kind).toBe('descend');
    const cancelled = step(waiting, [{ type: 'moveColonist', colonistId: C1, ...at(3, -1) }]).world;
    expect(cancelled.movementById[C1]?.edgeWait).toBeUndefined();
    const again = step(cancelled, [{ type: 'moveColonist', colonistId: C1, ...at(1, 0) }]);
    const wait = again.world.movementById[C1]?.edgeWait;
    // C1 may still be on (3, 0) or have started north along the rampart; either way a fresh wait starts at that tick.
    if (wait !== undefined) expect(wait.readyAtTick).toBe(cancelled.tick + DESCEND);
  });

  it('enemies never get the wait (they break ramparts instead)', () => {
    const w = withRaid(placed(SEG, [at(-3, 0), ...OTHERS]), [enemy('e1', 'vagrantRaider', idxOf(at(6, 0)))]);
    const r = run(w, 5).world;
    expect('edgeWait' in must(r.combat.enemies[0])).toBe(false);
  });
});

describe('WLD-155 no colonist fire while preparing to climb or descend (descend keeps the rampart cover)', () => {
  // C1 on the outer column's north end (4, -2): its north face is not outward, so (4, -2) → (4, -3) is a descend.
  const setup = (): WorldState => {
    let w = placed(SEG, [at(4, -2), ...OTHERS]);
    w = {
      ...w,
      battleFormation: { ...w.battleFormation, drafted: [C1] },
      combat: {
        ...w.combat,
        colonistById: { ...w.combat.colonistById, [C1]: { ...must(w.combat.colonistById[C1]), nextShotTick: 0 } },
      },
    };
    return withRaid(w, [enemy('e1', 'raiderShooter', idxOf(at(6, -1)), { nextShotTick: Number.MAX_SAFE_INTEGER })]);
  };

  it('control: a drafted colonist on the rampart fires at the enemy outside', () => {
    const r = step(setup());
    expect(must(r.world.combat.colonistById[C1]).nextShotTick).toBeGreaterThan(setup().tick);
  });

  it('with a descend wait in progress the shot phase skips the colonist (cycle not advanced, no combat rng used by it)', () => {
    const w = setup();
    const r = step(w, [{ type: 'moveColonist', colonistId: C1, ...at(4, -3) }]);
    expect(r.world.movementById[C1]?.edgeWait?.kind).toBe('descend');
    expect(must(r.world.combat.colonistById[C1]).nextShotTick).toBe(0);
    expect(r.world.positionById[C1]).toEqual(w.positionById[C1]);
  });

  // 2026-12-15 correction 2 (revamp spec v1.0.1 Q8-1 "준비 시간 동안 사격 멈춤"): the climb wait stops fire too.
  // C1 drafted on the ground north of the segment end (3, -3); (3, -3) → (3, -2) is a climb onto the inner column. The
  // enemy straight north at (3, -6) is in sight from both tiles (no rampart on the line) and never shoots back.
  const climbSetup = (): WorldState => {
    let w = placed(SEG, [at(3, -3), ...OTHERS]);
    w = {
      ...w,
      battleFormation: { ...w.battleFormation, drafted: [C1] },
      combat: {
        ...w.combat,
        colonistById: { ...w.combat.colonistById, [C1]: { ...must(w.combat.colonistById[C1]), nextShotTick: 0 } },
      },
    };
    return withRaid(w, [enemy('e1', 'raiderShooter', idxOf(at(3, -6)), { nextShotTick: Number.MAX_SAFE_INTEGER })]);
  };

  it('control: the same colonist on the ground fires at the enemy when it is not waiting', () => {
    const w = climbSetup();
    const r = step(w);
    expect(classifyFortEdge(w.map, idxOf(at(3, -3)), idxOf(at(3, -2)), cfg.build)).toBe('climb');
    expect(must(r.world.combat.colonistById[C1]).nextShotTick).toBeGreaterThan(w.tick);
  });

  it('with a climb wait in progress the shot phase skips the colonist for the whole wait (cycle not advanced)', () => {
    const w = climbSetup();
    let cur = step(w, [{ type: 'moveColonist', colonistId: C1, ...at(3, -2) }]).world;
    expect(cur.movementById[C1]?.edgeWait).toMatchObject({ from: idxOf(at(3, -3)), to: idxOf(at(3, -2)), kind: 'climb' });
    expect(must(cur.combat.colonistById[C1]).nextShotTick).toBe(0);
    for (let i = 1; i < CLIMB; i++) {
      cur = step(cur).world;
      expect(cur.movementById[C1]?.edgeWait?.kind, `wait ${i}`).toBe('climb');
      expect(must(cur.combat.colonistById[C1]).nextShotTick, `wait ${i}`).toBe(0);
      expect(cur.positionById[C1], `wait ${i}`).toEqual(w.positionById[C1]);
    }
  });

  it('once the climb is done and the colonist stands on the rampart, it fires again', () => {
    const w = climbSetup();
    let cur = run(w, CLIMB, [{ type: 'moveColonist', colonistId: C1, ...at(3, -2) }]).world;
    expect(must(cur.combat.colonistById[C1]).nextShotTick).toBe(0);
    for (let i = 0; i < 40 && tileOf(cur, C1) !== idxOf(at(3, -2)); i++) cur = step(cur).world;
    expect(tileOf(cur, C1)).toBe(idxOf(at(3, -2)));
    expect(cur.movementById[C1]?.edgeWait).toBeUndefined();
    cur = run(cur, 2).world;
    expect(must(cur.combat.colonistById[C1]).nextShotTick).toBeGreaterThan(w.tick + CLIMB);
  });
});

describe('WLD-154 / MAP-79 a rampart finished or removed on a route already planned (independent review 2026-12-15)', () => {
  const { north: N, west: Wb } = CARDINAL_BIT;
  const OTHERS_IN: readonly TilePos[] = [at(-2, -2), at(-2, 2), at(-1, -2)];
  /** A closed 1-thick ring on |d| = 4 facing out; `gate` swaps its west face (-4, 0..1) for a 2×2 wood gate. */
  const ring = (gate: boolean): (readonly [StructureKind, TilePos, number])[] => {
    const out: (readonly [StructureKind, TilePos, number])[] = [];
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        if (Math.abs(dx) <= 3 && Math.abs(dy) <= 3) continue;
        if (gate && dx === -4 && (dy === 0 || dy === 1)) continue;
        const facing = (dy === -4 ? N : 0) | (dx === 4 ? E : 0) | (dy === 4 ? CARDINAL_BIT.south : 0) | (dx === -4 ? Wb : 0);
        out.push(['rampartWood', at(dx, dy), facing]);
      }
    }
    if (gate) for (const p of [at(-5, 0), at(-4, 0), at(-5, 1), at(-4, 1)]) out.push(['gateWood', p, Wb]);
    return out;
  };
  /** The map after a demolition finished (structure and facing gone), caches rebuilt like withFort. */
  const withoutFort = (w: WorldState, tiles: readonly TilePos[]): WorldState => {
    const building = [...w.map.structures.building];
    const facingByTile: Record<string, number> = { ...w.map.facingByTile };
    for (const p of tiles) {
      building[idxOf(p)] = null;
      delete facingByTile[String(idxOf(p))];
    }
    let map: MapState = { ...w.map, structures: { ...w.map.structures, building }, facingByTile, dirtyFlags: { nav: false, room: false, power: false, hvac: false, safeZone: false } };
    map = { ...map, ...computeRooms(map, cfg.map, cfg.build) };
    return { ...w, map, nav: buildNav(map, cfg), powerGrid: computePowerGrid(map, cfg.build, cfg.power) };
  };
  /** Steps up to `ticks` (stops when C1's job ends); every tile change of C1 is classified on that tick's map. */
  const walk = (w: WorldState, ticks: number): { world: WorldState; edges: FortEdge[]; tiles: Set<TileIndex> } => {
    let cur = w;
    const edges: FortEdge[] = [];
    const tiles = new Set<TileIndex>([tileOf(w, C1)]);
    for (let i = 0; i < ticks && cur.jobById[C1] != null; i++) {
      const before = tileOf(cur, C1);
      cur = step(cur).world;
      const after = tileOf(cur, C1);
      if (after !== before) edges.push(classifyFortEdge(cur.map, before, after, cfg.build));
      tiles.add(after);
    }
    return { world: cur, edges, tiles };
  };

  it('① outside → inside: a ring finished across the route re-plans through the gate (never over the outward face)', () => {
    const w0 = placed(B, [at(7, 0), ...OTHERS_IN]);
    const ordered = step(w0, [{ type: 'moveColonist', colonistId: C1, ...at(1, 0) }]).world;
    expect(must(ordered.movementById[C1]).path).toContain(idxOf(at(4, 0))); // planned straight west, no ring yet
    const w = withFort(ordered, ring(true)); // the ring completes on the planned route (caches rebuilt — stage 6)
    expect(classifyFortEdge(w.map, idxOf(at(5, 0)), idxOf(at(4, 0)), cfg.build)).toBe('blocked');
    const r = walk(w, 600);
    expect(r.edges).not.toContain('blocked');
    expect(tileOf(r.world, C1)).toBe(idxOf(at(1, 0)));
    expect([at(-4, 0), at(-4, 1)].some((p) => r.tiles.has(idxOf(p)))).toBe(true); // in through the gate
  });

  it('① as a completion leaves it (stale nav + dirty flag): the next tick rebuilds the nav before moving, so the re-plan is the gate route (not the same blocked one)', () => {
    const w0 = placed(B, [at(7, 0), ...OTHERS_IN]);
    const ordered = step(w0, [{ type: 'moveColonist', colonistId: C1, ...at(1, 0) }]).world;
    const built = withFort(ordered, ring(true));
    const w: WorldState = { ...built, nav: ordered.nav, map: { ...built.map, dirtyFlags: { nav: true, room: true, power: true, hvac: true, safeZone: true } } };
    const r = run(w, 30).world;
    expect(Array.from(must(r.nav.exitBlocked))).toEqual(Array.from(computeColonistExitBlocked(r.map, cfg.build)));
    const path = must(r.movementById[C1]).path;
    expect([at(-4, 0), at(-4, 1)].some((p) => path.includes(idxOf(p)))).toBe(true);
    expect(walk(w, 600).edges).not.toContain('blocked');
  });

  it('① without a gate the re-plan finds no route: the move is cancelled outside (no climb over the outward face)', () => {
    const w0 = placed(B, [at(7, 0), ...OTHERS_IN]);
    const ordered = step(w0, [{ type: 'moveColonist', colonistId: C1, ...at(1, 0) }]).world;
    const w = withFort(ordered, ring(false));
    const r = walk(w, 120);
    expect(r.edges).not.toContain('blocked');
    expect(r.world.jobById[C1] ?? null).toBeNull();
    expect(must(r.world.positionById[C1]).x).toBeGreaterThanOrEqual(at(5, 0).x); // still outside the ring
  });

  it('② rampart → outside: the segment extended across the route during a descend wait — no jump down the new outward face', () => {
    // C1 on the outer column's north end (4, -2) descends north to (4, -3) on its way to (4, -5) outside.
    const w0 = placed(SEG, [at(4, -2), ...OTHERS]);
    const ordered = step(w0, [{ type: 'moveColonist', colonistId: C1, ...at(4, -5) }]).world;
    expect(ordered.movementById[C1]?.edgeWait).toMatchObject({ from: idxOf(at(4, -2)), to: idxOf(at(4, -3)), kind: 'descend' });
    const w = withFort(ordered, [
      ['rampartWood', at(3, -3), N],
      ['rampartWood', at(4, -3), N | E],
    ]);
    expect(classifyFortEdge(w.map, idxOf(at(4, -2)), idxOf(at(4, -3)), cfg.build)).toBe('level');
    expect(classifyFortEdge(w.map, idxOf(at(4, -3)), idxOf(at(4, -4)), cfg.build)).toBe('blocked');
    const r = walk(w, 600);
    expect(r.edges).not.toContain('blocked');
    expect(tileOf(r.world, C1)).toBe(idxOf(at(4, -5)));
  });

  it('③ the rampart of a climb wait is demolished: the wait ends that tick and the drafted colonist fires again', () => {
    // C1 drafted on the ground (3, -3) waits to climb onto the inner column (3, -2); the enemy north at (3, -6) is in sight.
    let w = placed(SEG, [at(3, -3), ...OTHERS]);
    w = {
      ...w,
      battleFormation: { ...w.battleFormation, drafted: [C1] },
      combat: {
        ...w.combat,
        colonistById: { ...w.combat.colonistById, [C1]: { ...must(w.combat.colonistById[C1]), nextShotTick: 0 } },
      },
    };
    w = withRaid(w, [enemy('e1', 'raiderShooter', idxOf(at(3, -6)), { nextShotTick: Number.MAX_SAFE_INTEGER })]);
    const waiting = step(w, [{ type: 'moveColonist', colonistId: C1, ...at(3, -2) }]).world;
    expect(waiting.movementById[C1]?.edgeWait?.kind).toBe('climb');
    const demolished = withoutFort(waiting, [at(3, -2)]);
    expect(classifyFortEdge(demolished.map, idxOf(at(3, -3)), idxOf(at(3, -2)), cfg.build)).toBe('level');
    const r = step(demolished).world;
    expect(tileOf(r, C1)).toBe(idxOf(at(3, -3))); // still inside the wait's from tile this tick
    expect(r.movementById[C1]?.edgeWait).toBeUndefined();
    expect(must(r.combat.colonistById[C1]).nextShotTick).toBeGreaterThan(demolished.tick);
  });
});

describe('WLD-156 the rampart tile under a colonist is destroyed → the colonist stays where it is (revamp spec Q8-1)', () => {
  // A closed 1-thick ring around the hatch (the sim does not enforce the 2-thick shape): ground inside |d| <= 3, ring on
  // |d| = 4 facing out — so a ring tile has both an outward face (enemy side) and an inner face (descend to the inside).
  const RING: (readonly [StructureKind, TilePos, number])[] = [];
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      if (Math.abs(dx) <= 3 && Math.abs(dy) <= 3) continue;
      const facing =
        (dy === -4 ? CARDINAL_BIT.north : 0) | (dx === 4 ? E : 0) | (dy === 4 ? CARDINAL_BIT.south : 0) | (dx === -4 ? CARDINAL_BIT.west : 0);
      RING.push(['rampartWood', at(dx, dy), facing]);
    }
  }
  const C2 = must(IDS[1]);
  /** Overhaul R1: a colonist down at hp 0 (no bleed). */
  const downed = (): HealthState => ({ ...createHealthState(cfg.health), hp: 0 });

  it('the colonist on the broken tile stays on it (no step-down / teleport) and is not hurt; the upgrade blueprint is refunded', () => {
    // C1 down on the ring tile (4, 0) so the raider breaks the tile instead of shooting C1 (CMB target choice).
    let w = placed(withFort(B, RING), [at(4, 0), at(-2, -2), at(-2, 2), at(-1, -2)]);
    w = { ...w, healthById: { ...w.healthById, [C1]: downed() } };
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
    // not moved to the inner ground (3, 0) — exactly where it was, on the debris; no new injury
    expect(r.world.positionById[C1]).toEqual(w.positionById[C1]);
    // overhaul R1: not hurt — hp never falls (floor recovery may add a little), no injury tag
    expect(must(r.world.healthById[C1]).hp).toBeGreaterThanOrEqual(must(w.healthById[C1]).hp);
    expect(must(r.world.healthById[C1]).severeInjury).toBe(must(w.healthById[C1]).severeInjury);
    // the upgrade blueprint was cancelled and its delivered stone dropped on the tile (WLD-71)
    expect(r.world.map.blueprints[upgradeKey]).toBeUndefined();
    const dropped = Object.values(r.world.items).filter((it) => it.tile === idxOf(at(4, 0)) && it.itemKind === 'stone');
    expect(dropped.reduce((sum, it) => sum + it.amount, 0)).toBe(3);
    expect(r.world.map.facingByTile[key]).toBeUndefined();
  });

  it('a climb wait onto the broken tile is dropped; the colonist keeps its job and walks on at once (ground ↔ ground now)', () => {
    // C2 on the inner ground (3, 0) waits to climb east onto the ring tile (4, 0); the raider outside on (5, 0) breaks
    // (4, 0) (the rampart blocks its sight to C2 — CMB-05 rampart blocksSight).
    let w = placed(withFort(B, RING), [at(-2, -2), at(3, 0), at(-2, 2), at(-1, -2)]);
    w = step(w, [{ type: 'moveColonist', colonistId: C2, ...at(4, 0) }]).world;
    expect(w.movementById[C2]?.edgeWait).toMatchObject({ from: idxOf(at(3, 0)), to: idxOf(at(4, 0)), kind: 'climb' });
    const before = w;
    w = { ...w, map: { ...w.map, structureHp: { [String(idxOf(at(4, 0)))]: 1 } } };
    w = withRaid(w, [enemy('e1', 'vagrantRaider', idxOf(at(5, 0)))]);
    const r = step(w);
    expect(r.world.map.structures.building[idxOf(at(4, 0))]).toBeNull();
    expect(r.world.movementById[C2]?.edgeWait).toBeUndefined();
    expect(must(r.world.positionById[C2]).x).toBeGreaterThan(must(before.positionById[C2]).x);
    expect(r.world.jobById[C2]?.kind).toBe(before.jobById[C2]?.kind);
    expect(must(r.world.healthById[C2]).hp).toBe(must(before.healthById[C2]).hp);
  });

  it('clearEdgeWaitsOnBrokenRampart: drops waits whose from or to is the broken tile, keeps paths and other waits; non-ramparts change nothing', () => {
    const w = placed(withFort(B, RING), [at(4, 0), at(3, 1), at(-2, 2), at(-1, -2)]);
    const C3 = must(IDS[2]);
    const t0 = idxOf(at(4, 0));
    const withWaits: WorldState = {
      ...w,
      movementById: {
        ...w.movementById,
        [C1]: { path: [idxOf(at(3, 0)), idxOf(at(2, 0))], edgeWait: { from: t0, to: idxOf(at(3, 0)), kind: 'descend', readyAtTick: w.tick + DESCEND } },
        [C2]: { path: [t0], edgeWait: { from: idxOf(at(3, 0)), to: t0, kind: 'climb', readyAtTick: w.tick + CLIMB } },
        [C3]: { path: [idxOf(at(-3, 2))], edgeWait: { from: idxOf(at(-4, 2)), to: idxOf(at(-3, 2)), kind: 'descend', readyAtTick: w.tick + DESCEND } },
      },
    };
    const out = clearEdgeWaitsOnBrokenRampart(withWaits, { key: String(t0), kind: 'rampartWood', tiles: [t0] }, cfg);
    expect(out.movementById[C1]).toEqual({ path: [idxOf(at(3, 0)), idxOf(at(2, 0))] });
    expect(out.movementById[C2]).toEqual({ path: [t0] });
    expect(out.movementById[C3]).toBe(withWaits.movementById[C3]);
    expect(out.positionById).toBe(withWaits.positionById);
    expect(out.jobById).toBe(withWaits.jobById);
    expect(clearEdgeWaitsOnBrokenRampart(withWaits, { key: String(t0), kind: 'gateWood', tiles: [t0] }, cfg)).toBe(withWaits);
    expect(clearEdgeWaitsOnBrokenRampart(withWaits, { key: String(t0), kind: 'wall', tiles: [t0] }, cfg)).toBe(withWaits);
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

  it('wood ramparts / gates need no research (no researchLocked rejection on a fresh world)', () => {
    const r = step(B, [{ type: 'placeBlueprints', structure: 'gateWood', tiles: [at(3, -3)] }]);
    expect(eventsOf(r.events, 'blueprintRejected')).toEqual([]);
    const stone = step(withFort(B, [['rampartWood', at(3, -3), E]]), [{ type: 'upgradeStructures', tiles: [at(3, -3)] }]);
    expect(eventsOf(stone.events, 'blueprintPlaced').map((e) => e.payload)).toEqual([{ structure: 'rampartStone', ...at(3, -3) }]);
  });

  it('the steel-tier upgrade blueprint is research-gated (baseDefense — revamp spec Q10, 2026-12-14 correction)', () => {
    expect(cfg.build.structures.rampartSteel.requiredResearch).toBe('baseDefense');
    const w = withFort(B, [
      ['rampartStone', at(3, -3), E],
      ['gateStone', at(3, -4), E],
    ]);
    const locked = step(w, [{ type: 'upgradeStructures', tiles: [at(3, -3), at(3, -4)] }]);
    expect(locked.world.map.blueprints[blueprintKey('building', idxOf(at(3, -3)))]).toBeUndefined();
    expect(locked.world.map.blueprints[blueprintKey('building', idxOf(at(3, -4)))]).toBeUndefined();
    expect(eventsOf(locked.events, 'blueprintPlaced')).toEqual([]);
    const rejected = eventsOf(locked.events, 'commandRejected').map((e) => e.payload);
    expect(rejected).toEqual([expect.objectContaining({ command: 'upgradeStructures', reason: 'researchLocked' })]);
    const done = withResearch(w, { completed: [...w.research.completed, 'baseDefense'] });
    const open = step(done, [{ type: 'upgradeStructures', tiles: [at(3, -3), at(3, -4)] }]);
    expect(eventsOf(open.events, 'blueprintPlaced').map((e) => e.payload)).toEqual([
      { structure: 'rampartSteel', ...at(3, -3) },
      { structure: 'gateSteel', ...at(3, -4) },
    ]);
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
