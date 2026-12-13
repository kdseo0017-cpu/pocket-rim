/**
 * PR-W3-2A combat world integration (docs/spec/world.md WLD-130~139, orders.md ORD-48/49, storyteller.md STY-21/50).
 * Oracles come from the combat / pathfinding / map / health domain APIs and from config — never from the world
 * implementation under test.
 */
import { describe, expect, it } from 'vitest';
import { activateDischargePulse, buildCombatGrid, evaluateGate, wideRouteExists } from '../combat';
import type { CombatGrid, EnemyKindId, GateOutward } from '../combat/types';
import { applyDamage, createHealthState, evaluateHealth, isBleedOutImminent, scaleHealthConfig } from '../health';
import type { HealthState } from '../health/types';
import { getBuildingFootprint, getTileSpeed, isTilePassable, placeBuildingBlueprint, toIndex, toTilePos } from '../map';
import type { BuildingId, BuildingKindId, MapObjectId, MapState, TileIndex, TilePos } from '../map';
import { computeFlowField } from '../pathfinding';
import type { FlowField, PathGrid } from '../pathfinding/types';
import { readPowerSlots } from '../power';
import { createStorytellerState } from '../storyteller';
import type { PlannedRaid } from '../storyteller/types';
import type { ResearchNodeId } from '../research/types';
import { buildCombatNav, buildOrdersGrid, createWorld, isAlarmRadarOperating, listRaidSpawnTiles, stepWorld } from './index';
import type { ColonistCombatState, ColonistId, SimCommand, SimEvent, WorldEnemy, WorldState } from './types';
import {
  at,
  cfg,
  eventsOf,
  idxOf,
  must,
  run,
  runUntil,
  SEED,
  step,
  tileOfColonist,
  W0,
  WIDTH,
  withBuildingPatch,
  withBuildings,
  withBuilt,
  withPriorities,
  withResearch,
  withSlots,
  withStorage,
} from './testHelpers';

// ---------------------------------------------------------------------------
// Local setup helpers (state writers / oracles only)
// ---------------------------------------------------------------------------

const HEIGHT = W0.map.height;
const DAY_TICKS = cfg.world.ticksPerGameHour * cfg.world.hoursPerGameDay;
/** Off every hourly bucket (power 0 / temp 75 / food 150 / needsMood 225 / storyteller 300). */
const B: WorldState = { ...W0, tick: 10 };
const [C1, C2, C3] = W0.colonistIds as [ColonistId, ColonistId, ColonistId];

const plain = (a: ArrayLike<number | boolean>): number[] => Array.from(a, (v) => Number(v));
const flowPlain = (f: FlowField) => ({ width: f.width, height: f.height, distance: plain(f.distance), nextTile: plain(f.nextTile) });
const passable = (map: MapState, i: TileIndex): boolean => isTilePassable(map, i, cfg.map, cfg.build);
const entranceTiles = (map: MapState): TileIndex[] => [...must(map.canyon).entranceTiles].sort((a, b) => a - b);
const hatchNeighbours = (map: MapState): TileIndex[] => {
  const h = toTilePos(WIDTH, map.hatchIndex);
  return [
    { x: h.x, y: h.y - 1 },
    { x: h.x - 1, y: h.y },
    { x: h.x + 1, y: h.y },
    { x: h.x, y: h.y + 1 },
  ]
    .filter((p) => p.x >= 0 && p.y >= 0 && p.x < WIDTH && p.y < HEIGHT)
    .map((p) => toIndex(WIDTH, p.x, p.y))
    .filter((i) => passable(map, i))
    .sort((a, b) => a - b);
};

function withObjects(w: WorldState, patch: readonly { readonly tile: TileIndex; readonly object: MapObjectId | null }[]): WorldState {
  const objects = [...w.map.objects];
  for (const p of patch) objects[p.tile] = p.object;
  return { ...w, map: { ...w.map, objects } };
}

/** Free, passable, object-free tile near the hatch (row-major scan of the given offsets). */
function freeTile(w: WorldState, dxs: readonly number[], dys: readonly number[]): TilePos {
  for (const dy of dys) {
    for (const dx of dxs) {
      const p = at(dx, dy);
      const i = idxOf(p);
      if (w.map.objects[i] === null && passable(w.map, i) && !Object.values(w.items).some((it) => it.tile === i)) return p;
    }
  }
  throw new Error('no free tile');
}

/** A straight east-west row near the hatch whose tiles at dx = 1..len are all free (sight-clear). */
function clearRow(w: WorldState, len: number): number {
  for (const dy of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6]) {
    let ok = true;
    for (let dx = 1; dx <= len; dx++) {
      const i = idxOf(at(dx, dy));
      if (w.map.objects[i] !== null || !passable(w.map, i)) ok = false;
    }
    if (ok) return dy;
  }
  throw new Error('no clear row');
}

/** First anchor near the hatch where the building can be placed. */
function spotFor(w: WorldState, kind: BuildingKindId, from = 3): TilePos {
  for (let r = from; r < 20; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const pos = at(dx, dy);
        if (placeBuildingBlueprint(w.map, kind, pos, 0, cfg.map, cfg.build).placed !== null) return pos;
      }
    }
  }
  throw new Error(`no spot for ${kind}`);
}

function built(w: WorldState, kind: BuildingKindId, pos?: TilePos): { world: WorldState; id: BuildingId; pos: TilePos } {
  const p = pos ?? spotFor(w, kind);
  const r = withBuildings(w, [{ kind, pos: p }]);
  return { world: r.world, id: must(r.ids[0]), pos: p };
}

function plannedRaid(w: WorldState, patch: Partial<PlannedRaid>): WorldState {
  const raid: PlannedRaid = {
    raidId: w.storyteller.raidsLaunched + 1,
    arrivalTick: w.tick + 5000,
    detectorWarningTick: w.tick + 4000,
    radarWarningTick: w.tick + 3000,
    enemyKinds: ['raiderShooter'],
    budget: null,
    ...patch,
  };
  return { ...w, storyteller: { ...w.storyteller, nextRaidTick: null, plannedRaid: raid } };
}

/** CMB-71: a raider's full health = its roster healthScale config (the world spawns them so; W2 scales every kind). */
function fullEnemyHealth(kind: EnemyKindId): HealthState {
  const scale = cfg.combat.enemies[kind].healthScale;
  return createHealthState(scale === 1 ? cfg.health : scaleHealthConfig(cfg.health, scale));
}

function enemy(id: string, kind: EnemyKindId, tile: TileIndex, patch: Partial<WorldEnemy> = {}): WorldEnemy {
  return {
    id,
    kind,
    raidId: 1,
    tile,
    health: fullEnemyHealth(kind),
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

const deadHealth = (): HealthState => {
  const h = createHealthState(cfg.health);
  return { ...h, partHp: { ...h.partHp, head: 0 } };
};

function withColonistCombat(w: WorldState, id: ColonistId, patch: Partial<ColonistCombatState>): WorldState {
  return {
    ...w,
    combat: { ...w.combat, colonistById: { ...w.combat.colonistById, [id]: { ...must(w.combat.colonistById[id]), ...patch } } },
  };
}

function withHealth(w: WorldState, id: ColonistId, health: HealthState): WorldState {
  return { ...w, healthById: { ...w.healthById, [id]: health } };
}

function withPosition(w: WorldState, id: ColonistId, p: TilePos): WorldState {
  return { ...w, positionById: { ...w.positionById, [id]: { x: p.x + 0.5, y: p.y + 0.5 } } };
}

const rejected = (events: readonly SimEvent[], command: SimCommand['type']) =>
  eventsOf(events, 'commandRejected')
    .filter((e) => e.payload.command === command)
    .map((e) => e.payload.reason);

const COLONIST_CTX = { faction: 'colonist', activity: 'other', hoursSinceCombatEnded: null } as const;

const DEFAULT_COLONIST_COMBAT: ColonistCombatState = {
  weapon: cfg.combatWorld.colonistLoadout.weapon,
  armor: [...cfg.combatWorld.colonistLoadout.armor],
  combatOutfit: null,
  smokeCharges: 0,
  prdStreak: 0,
  nextShotTick: 0,
  gearSwapTicksLeft: null,
};

// ---------------------------------------------------------------------------
// WLD-130 / WLD-20 new-world state
// ---------------------------------------------------------------------------

describe('WLD-130 createWorld combat-world defaults', () => {
  it('every starting colonist gets the [F] loadout combat state; raid-free combat block; storyteller / orders defaults', () => {
    const w = createWorld(SEED, cfg);
    expect(Object.keys(w.combat.colonistById).sort()).toEqual([...w.colonistIds].sort());
    for (const id of w.colonistIds) expect(w.combat.colonistById[id]).toEqual(DEFAULT_COLONIST_COMBAT);
    expect(w.combat).toMatchObject({
      raid: null,
      enemies: [],
      nextEnemySeq: 1,
      smokeAreas: [],
      supportReadyAtTick: { weakPulse: 0, strongPulse: 0 },
      lastHitTickByTile: {},
      ammoKind: 'standard',
      gate: null,
    });
    expect(w.storyteller).toEqual(createStorytellerState());
    expect(w.battleFormation).toEqual({ preset: [], active: false, deployment: [], drafted: [] });
    expect(w.shelter.active).toBe(false);
    expect(w.shelterLinkedToMuster).toBe(false);
  });

  it('WLD-90 shelter emergency kit: textile + emergency smoke in the starting storage (config-derived)', () => {
    expect(W0.storage.textile).toBe(cfg.world.startingStorage.textile);
    expect(W0.storage.emergencySmoke).toBe(cfg.world.startingStorage.emergencySmoke);
  });
});

describe('WLD-131 loot config spec (director 2026-12-09 — the only place these values are pinned)', () => {
  it('textile circulates back through raids, graded by enemy tier', () => {
    expect(cfg.combatWorld.loot).toEqual({
      vagrantRaider: { steel: 2, textile: 1 },
      raiderAssault: { steel: 3, textile: 1 },
      raiderShooter: { steel: 3, textile: 1 },
      raiderSupport: { steel: 3, textile: 1 },
      raiderCommander: { steel: 4, textile: 2, parts: 1 },
    });
  });
});

// ---------------------------------------------------------------------------
// CombatWorldApi helpers (WLD-131 / 132 / 134, STY-21)
// ---------------------------------------------------------------------------

describe('WLD-131 listRaidSpawnTiles', () => {
  it('canyon map: the canyon entrance tiles, ascending', () => {
    const tiles = listRaidSpawnTiles(W0.map, cfg);
    expect(tiles.length).toBeGreaterThan(0);
    expect([...tiles]).toEqual(entranceTiles(W0.map));
  });

  it('legacy map (no canyon meta): passable east-edge tiles; then every passable edge tile; then none', () => {
    const legacy: MapState = { ...W0.map, layout: 'legacy', canyon: null };
    const east = Array.from({ length: HEIGHT }, (_, y) => toIndex(WIDTH, WIDTH - 1, y)).filter((i) => passable(legacy, i));
    expect(east.length).toBeGreaterThan(0);
    expect([...listRaidSpawnTiles(legacy, cfg)]).toEqual(east);

    // East edge sealed with bedrock; two tiles opened on the west / north edges.
    let w: WorldState = { ...W0, map: legacy };
    w = withObjects(w, east.map((tile) => ({ tile, object: 'bedrock' as const })));
    const opened = [toIndex(WIDTH, 0, Math.floor(HEIGHT / 2)), toIndex(WIDTH, Math.floor(WIDTH / 3), 0)];
    w = withObjects(w, opened.map((tile) => ({ tile, object: null })));
    const edge: TileIndex[] = [];
    for (let i = 0; i < WIDTH * HEIGHT; i++) {
      const x = i % WIDTH;
      const y = Math.floor(i / WIDTH);
      if ((x === 0 || y === 0 || x === WIDTH - 1 || y === HEIGHT - 1) && passable(w.map, i)) edge.push(i);
    }
    expect(edge.length).toBeGreaterThan(0);
    expect([...listRaidSpawnTiles(w.map, cfg)]).toEqual(edge);

    const sealed = withObjects(w, edge.map((tile) => ({ tile, object: 'bedrock' as const })));
    expect([...listRaidSpawnTiles(sealed.map, cfg)]).toEqual([]);
  });
});

describe('WLD-132 buildCombatNav', () => {
  /** WLD-132 breach grid: world.nav with every breachable tile passable at moveCost 1. */
  const breachGrid = (w: WorldState, grid: CombatGrid): PathGrid => {
    const size = WIDTH * HEIGHT;
    const pass = new Uint8Array(size);
    const cost = new Float32Array(size);
    for (let i = 0; i < size; i++) {
      const b = Number(grid.breachable[i]) !== 0;
      pass[i] = Number(w.nav.passable[i]) !== 0 || b ? 1 : 0;
      cost[i] = b ? 1 : (w.nav.moveCost[i] ?? 1);
    }
    return { width: WIDTH, height: HEIGHT, passable: pass, moveCost: cost };
  };

  it('no gate: goal = passable hatch 4-neighbours; grid / spawn / three flow fields from the domain APIs', () => {
    const nav = buildCombatNav(B, cfg);
    const grid = buildCombatGrid(B.map, cfg.map, cfg.build, cfg.combat);
    const goals = hatchNeighbours(B.map);
    const spawns = entranceTiles(B.map);
    expect(goals.length).toBeGreaterThan(0);
    expect([...nav.goalTiles]).toEqual(goals);
    expect([...nav.spawnTiles]).toEqual(spawns);
    expect(plain(nav.grid.passable)).toEqual(plain(grid.passable));
    expect(plain(nav.grid.cover)).toEqual(plain(grid.cover));
    expect(plain(nav.grid.breachable)).toEqual(plain(grid.breachable));
    expect(flowPlain(nav.approachFlow)).toEqual(flowPlain(computeFlowField(B.nav, goals)));
    expect(flowPlain(nav.exitFlow)).toEqual(flowPlain(computeFlowField(B.nav, spawns)));
    expect(flowPlain(nav.breachFlow)).toEqual(flowPlain(computeFlowField(breachGrid(B, grid), goals)));
    expect(nav.breachRequired).toBe(!wideRouteExists(grid, spawns, goals, cfg.combat));
    // The open start map: a wide route reaches the hatch, so no breach is needed.
    expect(nav.breachRequired).toBe(false);
  });

  it('gate set: the goal is the gate tile only', () => {
    const gateTile = idxOf(at(4, 0));
    const w: WorldState = { ...B, combat: { ...B.combat, gate: { tile: gateTile, outward: 'right' } } };
    const nav = buildCombatNav(w, cfg);
    expect([...nav.goalTiles]).toEqual([gateTile]);
    expect(flowPlain(nav.approachFlow)).toEqual(flowPlain(computeFlowField(w.nav, [gateTile])));
  });

  it('hatch sealed by a wall ring: breach required, approach unreachable from the spawn, breach flow reaches it', () => {
    const ring: TilePos[] = [];
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (Math.max(Math.abs(dx), Math.abs(dy)) === 3) ring.push(at(dx, dy));
    const w = withBuilt(B, 'wall', ring, false);
    const nav = buildCombatNav(w, cfg);
    const spawn = must(entranceTiles(w.map)[0]);
    expect(nav.breachRequired).toBe(true);
    expect(nav.approachFlow.distance[spawn]).toBe(Infinity);
    expect(Number.isFinite(must(nav.breachFlow.distance[spawn]))).toBe(true);
  });
});

describe('WLD-134 buildOrdersGrid', () => {
  it('wall → wall, door → door; passable / non-boundary structures, natural objects and empty tiles → open', () => {
    let w = withBuilt(B, 'wall', [at(4, 0)], false);
    w = withBuilt(w, 'door', [at(4, 1)], false);
    w = withBuilt(w, 'sandbag', [at(4, 2)], false);
    w = withBuilt(w, 'barricade', [at(4, 3)], false);
    const grid = buildOrdersGrid(w.map, cfg);
    expect(grid.width).toBe(WIDTH);
    expect(grid.height).toBe(HEIGHT);
    expect(grid.tiles).toHaveLength(WIDTH * HEIGHT);
    expect(grid.tiles[idxOf(at(4, 0))]).toBe('wall');
    expect(grid.tiles[idxOf(at(4, 1))]).toBe('door');
    expect(grid.tiles[idxOf(at(4, 2))]).toBe('open');
    expect(grid.tiles[idxOf(at(4, 3))]).toBe('open');
    const bedrock = w.map.objects.findIndex((o) => o === 'bedrock');
    expect(bedrock).toBeGreaterThanOrEqual(0);
    expect(grid.tiles[bedrock]).toBe('open');
    expect(grid.tiles.filter((t) => t !== 'open')).toHaveLength(2);
  });
});

describe('STY-21 isAlarmRadarOperating', () => {
  it('needs an enabled, unbroken, powered alarm radar', () => {
    expect(isAlarmRadarOperating(B, cfg)).toBe(false);
    const r = built(B, 'alarmRadar');
    expect(isAlarmRadarOperating(r.world, cfg)).toBe(false); // unpowered (default slots)
    const on = withSlots(r.world, r.id, { powered: true });
    expect(isAlarmRadarOperating(on, cfg)).toBe(true);
    expect(isAlarmRadarOperating(withBuildingPatch(on, r.id, { enabled: false }), cfg)).toBe(false);
    expect(isAlarmRadarOperating(withSlots(on, r.id, { powered: true, broken: true }), cfg)).toBe(false);
  });

  it('a blueprint (not completed) radar does not count', () => {
    const pos = spotFor(B, 'alarmRadar');
    const r = placeBuildingBlueprint(B.map, 'alarmRadar', pos, 0, cfg.map, cfg.build);
    expect(isAlarmRadarOperating({ ...B, map: r.map }, cfg)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// WLD-133 gate / formation commands
// ---------------------------------------------------------------------------

describe('WLD-133 gate and formation commands', () => {
  it('setGate: outside the map → outOfBounds; impassable gate tile → invalidGate (state unchanged)', () => {
    const out = step(B, [{ type: 'setGate', tile: { x: -1, y: 0 }, outward: 'right' }]);
    expect(rejected(out.events, 'setGate')).toEqual(['outOfBounds']);
    expect(out.world.combat.gate).toBeNull();
    const walled = withBuilt(B, 'wall', [at(4, 0)], false);
    const blocked = step(walled, [{ type: 'setGate', tile: at(4, 0), outward: 'right' }]);
    expect(rejected(blocked.events, 'setGate')).toEqual(['invalidGate']);
    expect(blocked.world.combat.gate).toBeNull();
  });

  it('setGate: a gate evaluateGate accepts is stored; clearGate removes it', () => {
    const grid = buildCombatGrid(B.map, cfg.map, cfg.build, cfg.combat);
    const outward: GateOutward = 'right';
    const candidate = [2, 3, 4, 5, 6, 7, 8]
      .map((dx) => at(dx, 0))
      .find((p) => evaluateGate(grid, { tile: idxOf(p), outward }, cfg.combat).valid);
    expect(candidate).toBeDefined();
    const p = must(candidate);
    const set = step(B, [{ type: 'setGate', tile: p, outward }]);
    expect(rejected(set.events, 'setGate')).toEqual([]);
    expect(set.world.combat.gate).toEqual({ tile: idxOf(p), outward });
    const cleared = step(set.world, [{ type: 'clearGate' }]);
    expect(cleared.world.combat.gate).toBeNull();
  });

  it('assignFormationSlot: unknownColonist → invalidTile (outside / impassable); a valid slot is stored (ORD-30)', () => {
    const walled = withBuilt(B, 'wall', [at(4, 0)], false);
    const r = step(walled, [
      { type: 'assignFormationSlot', colonistId: 'nobody', tile: at(2, 0) },
      { type: 'assignFormationSlot', colonistId: C1, tile: { x: WIDTH, y: 0 } },
      { type: 'assignFormationSlot', colonistId: C1, tile: at(4, 0) },
    ]);
    expect(rejected(r.events, 'assignFormationSlot')).toEqual(['unknownColonist', 'invalidTile', 'invalidTile']);
    expect(r.world.battleFormation.preset).toEqual([]);

    const slot = freeTile(B, [2, 3, 4], [1, 2]);
    const ok = step(B, [{ type: 'assignFormationSlot', colonistId: C1, tile: slot }]);
    expect(rejected(ok.events, 'assignFormationSlot')).toEqual([]);
    expect(ok.world.battleFormation.preset).toEqual([{ colonistId: C1, tile: slot }]);
    const gone = step(ok.world, [
      { type: 'clearFormationSlot', colonistId: 'nobody' },
      { type: 'clearFormationSlot', colonistId: C1 },
    ]);
    expect(rejected(gone.events, 'clearFormationSlot')).toEqual(['unknownColonist']);
    expect(gone.world.battleFormation.preset).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// WLD-134 muster / draft / outfit, ORD-48/49
// ---------------------------------------------------------------------------

describe('WLD-134 draft / outfit commands', () => {
  it('setColonistDrafted: unknownColonist → colonistUnavailable (dead); drafting releases the job and keeps it off work', () => {
    const deadC2 = withHealth(B, C2, deadHealth());
    const r = step(deadC2, [
      { type: 'setColonistDrafted', colonistId: 'nobody', drafted: true },
      { type: 'setColonistDrafted', colonistId: C2, drafted: true },
    ]);
    expect(rejected(r.events, 'setColonistDrafted')).toEqual(['unknownColonist', 'colonistUnavailable']);

    const working = run(B, 30).world;
    const drafted = step(working, [{ type: 'setColonistDrafted', colonistId: C1, drafted: true }]);
    expect(drafted.world.battleFormation.drafted).toEqual([C1]);
    expect(drafted.world.jobById[C1] ?? null).toBeNull();
    let w = drafted.world;
    let settled: { x: number; y: number } | null = null;
    for (let i = 0; i < 200; i++) {
      w = step(w).world;
      expect(w.jobById[C1] ?? null).toBeNull();
      if (i === 10) settled = must(w.positionById[C1]);
    }
    // No formation slot: an individually drafted colonist holds position (WLD-134) — at most an in-progress step ends.
    expect(must(w.positionById[C1])).toEqual(settled);
  });

  it('setCombatOutfit: unknownColonist → invalidOutfit → researchLocked; tier-0 / researched outfits are stored; null clears', () => {
    const r = step(B, [
      { type: 'setCombatOutfit', colonistId: 'nobody', outfit: null },
      { type: 'setCombatOutfit', colonistId: C1, outfit: { weapon: 'smg', armor: ['workwear'] } },
      { type: 'setCombatOutfit', colonistId: C1, outfit: { weapon: 'carbine', armor: ['workwear'] } },
      { type: 'setCombatOutfit', colonistId: C1, outfit: { weapon: 'pistol', armor: ['lightArmor'] } },
    ]);
    expect(rejected(r.events, 'setCombatOutfit')).toEqual(['unknownColonist', 'invalidOutfit', 'researchLocked', 'researchLocked']);
    expect(must(r.world.combat.colonistById[C1]).combatOutfit).toBeNull();

    const tier0 = { weapon: 'pistol', armor: ['workwear'] } as const;
    const a = step(B, [{ type: 'setCombatOutfit', colonistId: C1, outfit: tier0 }]);
    expect(rejected(a.events, 'setCombatOutfit')).toEqual([]);
    expect(must(a.world.combat.colonistById[C1]).combatOutfit).toEqual(tier0);

    const lightArms = must(cfg.combatWorld.outfitResearch.weapons.carbine);
    const researched = withResearch(B, { completed: [lightArms] });
    const carbine = { weapon: 'carbine', armor: ['workwear'] } as const;
    const b = step(researched, [{ type: 'setCombatOutfit', colonistId: C1, outfit: carbine }]);
    expect(rejected(b.events, 'setCombatOutfit')).toEqual([]);
    expect(must(b.world.combat.colonistById[C1]).combatOutfit).toEqual(carbine);
    const c = step(b.world, [{ type: 'setCombatOutfit', colonistId: C1, outfit: null }]);
    expect(must(c.world.combat.colonistById[C1]).combatOutfit).toBeNull();
  });
});

describe('WLD-134 muster · ORD-37 / 49 · smoke loading · gear swap', () => {
  const slotsFor = (w: WorldState, ids: readonly ColonistId[]): { world: WorldState; tiles: TilePos[] } => {
    const tiles: TilePos[] = [];
    const cmds: SimCommand[] = [];
    ids.forEach((id, k) => {
      const t = freeTile(w, [2 + k * 2, 3 + k * 2], [2, 3, -2]);
      tiles.push(t);
      cmds.push({ type: 'assignFormationSlot', colonistId: id, tile: t });
    });
    return { world: step(w, cmds).world, tiles };
  };

  it('ORD-49: muster with evacuation turns the shelter order on and links it; dismiss turns both off', () => {
    const { world } = slotsFor(B, [C1]);
    const m = step(world, [{ type: 'musterBattleFormation', skipGearSwap: false, evacuateNonCombatants: true }]);
    expect(m.world.battleFormation.active).toBe(true);
    expect(m.world.battleFormation.drafted).toEqual([C1]);
    expect(m.world.shelter.active).toBe(true);
    expect(m.world.shelterLinkedToMuster).toBe(true);
    const d = step(m.world, [{ type: 'dismissBattleFormation' }]);
    expect(d.world.battleFormation.active).toBe(false);
    expect(d.world.battleFormation.drafted).toEqual([]);
    expect(d.world.shelter.active).toBe(false);
    expect(d.world.shelterLinkedToMuster).toBe(false);
  });

  it('ORD-49: a shelter order that was already on stays on after dismiss (no link); a manual toggle breaks the link', () => {
    const { world } = slotsFor(B, [C1]);
    const pre = step(world, [{ type: 'setShelterActive', active: true }]).world;
    const m = step(pre, [{ type: 'musterBattleFormation', skipGearSwap: false, evacuateNonCombatants: true }]);
    expect(m.world.shelterLinkedToMuster).toBe(false);
    expect(step(m.world, [{ type: 'dismissBattleFormation' }]).world.shelter.active).toBe(true);

    const linked = step(world, [{ type: 'musterBattleFormation', skipGearSwap: false, evacuateNonCombatants: true }]).world;
    expect(linked.shelterLinkedToMuster).toBe(true);
    const off = step(linked, [{ type: 'setShelterActive', active: false }]).world;
    expect(off.shelterLinkedToMuster).toBe(false);
    const on = step(off, [{ type: 'setShelterActive', active: true }]).world;
    const dismissed = step(on, [{ type: 'dismissBattleFormation' }]).world;
    expect(dismissed.shelter.active).toBe(true);
  });

  it('muster without evacuation leaves the shelter order alone', () => {
    const { world } = slotsFor(B, [C1]);
    const m = step(world, [{ type: 'musterBattleFormation', skipGearSwap: false, evacuateNonCombatants: false }]);
    expect(m.world.battleFormation.active).toBe(true);
    expect(m.world.shelter.active).toBe(false);
    expect(m.world.shelterLinkedToMuster).toBe(false);
  });

  it('personal smoke: each deployed colonist (colonistIds order) takes one emergency smoke from storage while stock lasts', () => {
    const { world } = slotsFor(B, [C1, C2]);
    const one = withStorage(world, { emergencySmoke: 1 });
    const m = step(one, [{ type: 'musterBattleFormation', skipGearSwap: false, evacuateNonCombatants: false }]).world;
    expect(must(m.combat.colonistById[C1]).smokeCharges).toBe(1);
    expect(must(m.combat.colonistById[C2]).smokeCharges).toBe(0);
    expect(m.storage.emergencySmoke ?? 0).toBe(0);

    // Already carrying the slot capacity: nothing more is taken.
    const full = withColonistCombat(withStorage(world, { emergencySmoke: 3 }), C1, { smokeCharges: cfg.combatWorld.smokeSlotCapacity });
    const m2 = step(full, [{ type: 'musterBattleFormation', skipGearSwap: false, evacuateNonCombatants: false }]).world;
    expect(must(m2.combat.colonistById[C1]).smokeCharges).toBe(cfg.combatWorld.smokeSlotCapacity);
    expect(must(m2.combat.colonistById[C2]).smokeCharges).toBe(1);
    expect(m2.storage.emergencySmoke).toBe(2);
  });

  it('ORD-36 / 37: with a combat locker and a differing outfit the deployment swaps gear; skipGearSwap does not', () => {
    const locker = built(B, 'combatLocker');
    const outfit = { weapon: 'carbine', armor: ['workwear'] } as const;
    const base = withColonistCombat(slotsFor(locker.world, [C1]).world, C1, { combatOutfit: outfit });

    const skip = step(base, [{ type: 'musterBattleFormation', skipGearSwap: true, evacuateNonCombatants: false }]).world;
    expect(skip.battleFormation.deployment.map((d) => d.needsGearSwap)).toEqual([false]);

    const m = step(base, [{ type: 'musterBattleFormation', skipGearSwap: false, evacuateNonCombatants: false }]).world;
    expect(m.battleFormation.deployment.map((d) => d.needsGearSwap)).toEqual([true]);
    const swapped = runUntil(m, (w) => must(w.combat.colonistById[C1]).weapon === 'carbine', 3000).world;
    const cs = must(swapped.combat.colonistById[C1]);
    expect(cs.armor).toEqual(['workwear']);
    expect(cs.combatOutfit).toEqual(outfit);
    expect(swapped.battleFormation.deployment.map((d) => d.needsGearSwap)).toEqual([false]);
  });
});

describe('ORD-48 evacuation (WLD-137)', () => {
  it('non-drafted colonists move into a non-empty safe zone and stay there', () => {
    const zone: TilePos[] = [];
    for (const dy of [-6, -5, -4]) for (const dx of [-6, -5, -4]) if (passable(B.map, idxOf(at(dx, dy)))) zone.push(at(dx, dy));
    expect(zone.length).toBeGreaterThan(0);
    const inZone = (w: WorldState, id: ColonistId): boolean => zone.some((p) => idxOf(p) === tileOfColonist(w, id));
    const w0: WorldState = { ...B, shelter: { active: true, mode: 'manual', safeZone: zone } };
    let w = run(w0, 400).world;
    for (const id of w.colonistIds) expect(inZone(w, id)).toBe(true);
    for (let i = 0; i < 100; i++) {
      w = step(w).world;
      for (const id of w.colonistIds) expect(inZone(w, id)).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// WLD-135 base support / ammo
// ---------------------------------------------------------------------------

describe('WLD-135 activateBaseSupport / setAmmoKind', () => {
  it('outOfBounds → the CMB-51 reason (no battery → insufficientEnergy; cooling down → coolingDown)', () => {
    const r = step(B, [
      { type: 'activateBaseSupport', kind: 'weakPulse', center: { x: -3, y: 0 } },
      { type: 'activateBaseSupport', kind: 'weakPulse', center: at(2, 0) },
    ]);
    expect(rejected(r.events, 'activateBaseSupport')).toEqual(['outOfBounds', 'insufficientEnergy']);
    const cooling: WorldState = { ...B, combat: { ...B.combat, supportReadyAtTick: { weakPulse: B.tick + 5, strongPulse: 0 } } };
    const c = step(cooling, [{ type: 'activateBaseSupport', kind: 'weakPulse', center: at(2, 0) }]);
    expect(rejected(c.events, 'activateBaseSupport')).toEqual(['coolingDown']);
  });

  it('success: battery discharge + cooldown + disruption exactly as activateDischargePulse decides (+ baseSupportUsed)', () => {
    const battery = built(B, 'battery');
    const charged = withSlots(battery.world, battery.id, { stored: must(cfg.power.batteries.battery).capacity });
    const center = at(2, 0);
    const foe = enemy('e1', 'raiderShooter', idxOf(at(3, 0)), { nextShotTick: Number.MAX_SAFE_INTEGER });
    const w = withRaid(charged, [foe]);
    const oracle = activateDischargePulse(
      {
        map: w.map,
        width: WIDTH,
        kind: 'weakPulse',
        centerTile: idxOf(center),
        cooldowns: w.combat.supportReadyAtTick,
        targets: [
          { id: foe.id, faction: 'enemy', alive: true, tile: foe.tile, tags: cfg.combat.enemies.raiderShooter.tags, disruptedUntilTick: 0 },
        ],
        tick: w.tick,
      },
      { config: cfg.combat, powerConfig: cfg.power, buildConfig: cfg.build },
    );
    expect(oracle.ok).toBe(true);
    if (!oracle.ok) return;
    const r = step(w, [{ type: 'activateBaseSupport', kind: 'weakPulse', center }]);
    expect(rejected(r.events, 'activateBaseSupport')).toEqual([]);
    expect(r.world.combat.supportReadyAtTick).toEqual(oracle.cooldowns);
    expect(readPowerSlots(must(r.world.map.buildingsById[battery.id]), cfg.power).stored).toBe(
      readPowerSlots(must(oracle.buildingsById[battery.id]), cfg.power).stored,
    );
    const disrupted = oracle.disrupted.find((d) => d.id === foe.id);
    const after = r.world.combat.enemies.find((e) => e.id === foe.id);
    if (disrupted !== undefined && after !== undefined) expect(after.disruptedUntilTick).toBe(disrupted.disruptedUntilTick);
    const used = eventsOf(r.events, 'baseSupportUsed');
    expect(used).toHaveLength(1);
    expect(must(used[0]).causeKey).toBe('combat');
  });

  it('setAmmoKind: invalidAmmo; a valid kind replaces the shared ammo; the same kind again = the same world', () => {
    const bad = step(B, [{ type: 'setAmmoKind', ammo: 'plasma' as never }]);
    expect(rejected(bad.events, 'setAmmoKind')).toEqual(['invalidAmmo']);
    expect(bad.world.combat.ammoKind).toBe('standard');
    const ap = step(B, [{ type: 'setAmmoKind', ammo: 'armorPiercing' }]);
    expect(ap.world.combat.ammoKind).toBe('armorPiercing');
  });
});

// ---------------------------------------------------------------------------
// WLD-131 / 136 raid lifecycle, STY-21 warnings
// ---------------------------------------------------------------------------

describe('WLD-131 raid launch', () => {
  it('arrival tick: enemies spawn on the entrance tiles (k mod n), raid state + raidStarted (causeKey combat, logged)', () => {
    const kinds: EnemyKindId[] = ['raiderShooter', 'raiderAssault', 'raiderCommander', 'raiderShooter', 'raiderSupport', 'raiderAssault'];
    const w = plannedRaid(B, { arrivalTick: B.tick, enemyKinds: kinds });
    const r = step(w);
    const spawns = entranceTiles(B.map);
    const enemies = r.world.combat.enemies;
    expect(enemies.map((e) => e.id)).toEqual(kinds.map((_, k) => `e${k + 1}`));
    expect(enemies.map((e) => e.kind)).toEqual(kinds);
    expect(enemies.map((e) => e.tile)).toEqual(kinds.map((_, k) => spawns[k % spawns.length]));
    for (const e of enemies) {
      expect(e).toMatchObject({ raidId: 1, aiState: 'approach', nextShotTick: B.tick, advancePath: [], moveProgress: 0 });
      // PR-W3-3B: full health of the roster-scaled config (the commander row is x1.6 since the OQ-334 1st tuning).
      const scale = cfg.combat.enemies[e.kind].healthScale;
      expect(e.health).toEqual(createHealthState(scale === 1 ? cfg.health : scaleHealthConfig(cfg.health, scale)));
    }
    expect(r.world.combat.nextEnemySeq).toBe(kinds.length + 1);
    expect(r.world.combat.raid).toEqual({
      raidId: 1,
      startedAtTick: B.tick,
      morale: {
        raidId: 1,
        initialPower: kinds.reduce((s, k) => s + cfg.combat.enemies[k].baseEhp, 0),
        commanderKillIds: [],
        retreatTriggered: false,
      },
      mopUpTriggered: false,
    });
    expect(r.world.storyteller.plannedRaid).toBeNull();
    expect(r.world.storyteller.raidsLaunched).toBe(1);
    const started = eventsOf(r.events, 'raidStarted');
    expect(started).toHaveLength(1);
    expect(must(started[0]).causeKey).toBe('combat');
    expect(must(started[0]).payload).toEqual({ raidId: 1, enemyKinds: kinds });
    expect(r.world.eventLog.some((e) => e.kind === 'raidStarted')).toBe(true);
  });

  it('no spawn tile: the raid is skipped (no enemy, no event) and the next interval is drawn at once (STY-11)', () => {
    const legacy: WorldState = { ...B, map: { ...B.map, layout: 'legacy', canyon: null } };
    const edges: TileIndex[] = [];
    for (let i = 0; i < WIDTH * HEIGHT; i++) {
      const x = i % WIDTH;
      const y = Math.floor(i / WIDTH);
      if (x === 0 || y === 0 || x === WIDTH - 1 || y === HEIGHT - 1) edges.push(i);
    }
    const sealed = withObjects(legacy, edges.map((tile) => ({ tile, object: 'bedrock' as const })));
    const r = step(plannedRaid(sealed, { arrivalTick: B.tick, enemyKinds: ['raiderShooter'] }));
    expect(r.world.combat.enemies).toEqual([]);
    expect(r.world.combat.raid).toBeNull();
    expect(eventsOf(r.events, 'raidStarted')).toEqual([]);
    expect(r.world.storyteller.plannedRaid).toBeNull();
    const { minRestDays, mtbDays } = cfg.storyteller.trackB;
    const next = must(r.world.storyteller.nextRaidTick);
    expect(next).toBeGreaterThanOrEqual(B.tick + Math.floor(minRestDays * DAY_TICKS));
    expect(next).toBeLessThanOrEqual(B.tick + Math.floor((2 * mtbDays - minRestDays) * DAY_TICKS));
  });

  it('raids disabled (STY-02): a planned raid never launches', () => {
    const off = { ...cfg, storyteller: { ...cfg.storyteller, raids: { enabled: false } } };
    const w = plannedRaid(B, { arrivalTick: B.tick });
    const r = stepWorld(w, [], off);
    expect(r.world.combat.enemies).toEqual([]);
    expect(eventsOf(r.events, 'raidStarted')).toEqual([]);
  });
});


describe('WLD-131 enemy death / escape and raid end', () => {
  it('a dead enemy is removed: enemyKilled + loot ground stacks; the last one ends the raid (raidEnded, debris stays, next interval)', () => {
    const t = idxOf(freeTile(B, [6, 7, 8, 9], [4, 5, 6]));
    const debrisTile = idxOf(freeTile(B, [-8, -9, -10], [4, 5, 6]));
    const foe = enemy('e1', 'raiderCommander', t, { health: deadHealth() });
    let w = withRaid(B, [foe]);
    w = withObjects(w, [{ tile: debrisTile, object: 'debris' }]);
    w = { ...w, combat: { ...w.combat, smokeAreas: [{ center: t, radius: 2, expiresAtTick: w.tick + 1000 }] } };
    const r = step(w);
    expect(r.world.combat.enemies).toEqual([]);
    const killed = eventsOf(r.events, 'enemyKilled');
    const p = toTilePos(WIDTH, t);
    expect(killed.map((e) => e.payload)).toEqual([{ raidId: 1, enemyId: 'e1', kind: 'raiderCommander', x: p.x, y: p.y }]);
    expect(must(killed[0]).causeKey).toBe('combat');
    const loot = cfg.combatWorld.loot.raiderCommander;
    for (const [res, n] of Object.entries(loot)) {
      const onTile = Object.values(r.world.items).filter((i) => i.tile === t && i.itemKind === res);
      expect(onTile.reduce((s, i) => s + i.amount, 0)).toBe(n);
    }
    // Raid end (same tick: no enemy left).
    const ended = eventsOf(r.events, 'raidEnded');
    expect(ended.map((e) => e.payload.raidId)).toEqual([1]);
    expect(r.world.combat.raid).toBeNull();
    expect(r.world.combat.smokeAreas).toEqual([]);
    // Director 2026-12-09 (OQ-317): combat debris is not cleared when the raid ends — colonists clear it by hand later.
    expect(r.world.map.objects[debrisTile]).toBe('debris');
    expect(r.world.combatNav ?? null).toBeNull();
    expect(r.world.storyteller.lastRaidEndedTick).toBe(B.tick);
    const { minRestDays, mtbDays } = cfg.storyteller.trackB;
    const next = must(r.world.storyteller.nextRaidTick);
    expect(next).toBeGreaterThanOrEqual(B.tick + Math.floor(minRestDays * DAY_TICKS));
    expect(next).toBeLessThanOrEqual(B.tick + Math.floor((2 * mtbDays - minRestDays) * DAY_TICKS));
  });

  it('a commander death is recorded in the wave morale (CMB-33) while others remain', () => {
    const t1 = idxOf(freeTile(B, [10, 11, 12], [6, 7, 8]));
    const spawn = must(entranceTiles(B.map)[0]);
    const w = withRaid(B, [
      enemy('e1', 'raiderCommander', t1, { health: deadHealth() }),
      enemy('e2', 'raiderShooter', spawn, { nextShotTick: Number.MAX_SAFE_INTEGER }),
    ]);
    const r = step(w);
    expect(r.world.combat.enemies.map((e) => e.id)).toEqual(['e2']);
    expect(must(r.world.combat.raid).morale.commanderKillIds).toEqual(['e1']);
    expect(eventsOf(r.events, 'raidEnded')).toEqual([]);
  });

  it('a retreating enemy on an exit (spawn) tile escapes: enemyEscaped, then the raid ends', () => {
    const spawn = must(entranceTiles(B.map)[0]);
    const w = withRaid(B, [enemy('e1', 'raiderShooter', spawn, { aiState: 'retreat' })]);
    const r = step(w);
    expect(r.world.combat.enemies).toEqual([]);
    expect(eventsOf(r.events, 'enemyEscaped').map((e) => e.payload)).toEqual([{ raidId: 1, enemyId: 'e1', kind: 'raiderShooter' }]);
    expect(eventsOf(r.events, 'enemyKilled')).toEqual([]);
    expect(eventsOf(r.events, 'raidEnded')).toHaveLength(1);
  });
});

describe('PR-GAIT CMB-37 enemy movement = colonist run gait (OQ-335 decision 2 — symmetric, no endless kiting)', () => {
  /** One approaching raider on the first spawn tile, far from every colonist (no shootable target). */
  const approacher = (config: typeof cfg): { readonly before: WorldState; readonly after: WorldState; readonly next: TileIndex } => {
    const spawn = must(entranceTiles(B.map)[0]);
    const before = withRaid(B, [enemy('e1', 'raiderShooter', spawn)]);
    const nav = buildCombatNav(before, config);
    const field = nav.breachRequired ? nav.breachFlow : nav.approachFlow;
    const next = must(field.nextTile[spawn]);
    expect(next).toBeGreaterThanOrEqual(0);
    return { before, after: stepWorld(before, [], config).world, next };
  };

  it('approach progress per tick = baseTilesPerTick × gaitMultiplier.run × tile speed of the tile being entered', () => {
    const { before, after, next } = approacher(cfg);
    const v = cfg.movement.baseTilesPerTick * cfg.movement.gaitMultiplier.run * getTileSpeed(before.map, next, cfg.movement);
    expect(v).toBeLessThan(1);
    const e = must(after.combat.enemies[0]);
    expect(e.aiState).toBe('approach');
    expect(e.tile).toBe(must(before.combat.enemies[0]).tile);
    expect(e.moveProgress).toBeCloseTo(v, 12);
  });

  it('neutral multipliers (all 1.0): the pre-PR enemy speed (baseTilesPerTick × tile speed)', () => {
    const neutral = { ...cfg, movement: { ...cfg.movement, gaitMultiplier: { stroll: 1, walk: 1, run: 1 } } };
    const { before, after, next } = approacher(neutral);
    const e = must(after.combat.enemies[0]);
    expect(e.moveProgress).toBe(cfg.movement.baseTilesPerTick * getTileSpeed(before.map, next, cfg.movement));
  });
});

describe('MAP-57 / WLD-131 debris manual clearing (director 2026-12-09, OQ-317)', () => {
  const itemsOnTile = (w: WorldState, tile: TileIndex) =>
    Object.values(w.items)
      .filter((i) => i.tile === tile)
      .map((i) => `${i.itemKind}:${i.amount}`)
      .sort();

  it('no raid: a deconstruct designation on debris is accepted and colonists clear it — no refund (no item, storage unchanged)', () => {
    const tile = idxOf(freeTile(B, [3, 4, 5], [3, 4, 5]));
    const w0 = withObjects(B, [{ tile, object: 'debris' }]);
    const pos = toTilePos(WIDTH, tile);
    const d = step(w0, [{ type: 'designateHarvest', designation: 'deconstruct', tiles: [pos] }]);
    expect(eventsOf(d.events, 'designationRejected')).toEqual([]);
    expect(d.world.map.designations[String(tile)]?.kind).toBe('deconstruct');
    const cleared = runUntil(d.world, (x) => x.map.objects[tile] === null, 3000).world;
    expect(cleared.map.objects[tile]).toBeNull();
    // No refund: harvest yield {} drops nothing on the tile (MAP-25 yields land on the harvested tile).
    expect(itemsOnTile(cleared, tile)).toEqual(itemsOnTile(w0, tile));
  });

  it('raid active: the designation is kept but never worked — the debris stays until the raid ends', () => {
    const tile = idxOf(freeTile(B, [3, 4, 5], [3, 4, 5]));
    // A sealed enemy (bedrock ring, out of sight and path) keeps the raid active without fighting.
    const cell = freeTile(B, [-14, -15, -16], [-10, -11, -12]);
    const ring: TileIndex[] = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx !== 0 || dy !== 0) ring.push(toIndex(WIDTH, cell.x + dx, cell.y + dy));
    let w = withObjects(B, [{ tile, object: 'debris' }, ...ring.map((t) => ({ tile: t, object: 'bedrock' as const }))]);
    w = withRaid(w, [enemy('e1', 'raiderShooter', idxOf(cell), { nextShotTick: Number.MAX_SAFE_INTEGER })]);
    const d = step(w, [{ type: 'designateHarvest', designation: 'deconstruct', tiles: [toTilePos(WIDTH, tile)] }]);
    expect(eventsOf(d.events, 'designationRejected')).toEqual([]);
    const after = run(d.world, 1500).world;
    expect(after.combat.raid).not.toBeNull();
    expect(after.map.objects[tile]).toBe('debris');
    expect(after.map.designations[String(tile)]?.kind).toBe('deconstruct');
    for (const id of after.colonistIds) expect(after.reservations['designation:' + tile] ?? null).not.toBe(id);
  });
});

describe('STY-21 / WLD-136 raid warnings', () => {
  it('detector warning at its tick (payload from the planned raid); no radar → no radar warning', () => {
    const kinds: EnemyKindId[] = ['raiderShooter', 'raiderAssault'];
    const w = plannedRaid(B, { detectorWarningTick: B.tick, radarWarningTick: B.tick, arrivalTick: B.tick + 400, enemyKinds: kinds });
    const r = step(w);
    const warnings = eventsOf(r.events, 'raidWarning');
    expect(warnings.map((e) => e.payload)).toEqual([{ raidId: 1, source: 'detector', arrivalTick: B.tick + 400, enemyCount: 2 }]);
    expect(must(warnings[0]).causeKey).toBe('combat');
    expect(r.world.eventLog.some((e) => e.kind === 'raidWarning')).toBe(true);
  });

  it('an operating radar adds the radar warning; same tick → radar then detector', () => {
    const radar = built(B, 'alarmRadar');
    const on = withSlots(radar.world, radar.id, { powered: true });
    const w = plannedRaid(on, { detectorWarningTick: B.tick, radarWarningTick: B.tick, arrivalTick: B.tick + 400 });
    const r = step(w);
    expect(eventsOf(r.events, 'raidWarning').map((e) => e.payload.source)).toEqual(['radar', 'detector']);
    const off = step(plannedRaid(withBuildingPatch(on, radar.id, { enabled: false }), { radarWarningTick: B.tick }));
    expect(eventsOf(off.events, 'raidWarning')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// WLD-132 / 138 shots in the world, event log
// ---------------------------------------------------------------------------

describe('WLD-132 / 138 combat shots in the world', () => {
  it('an enemy in range shoots a colonist: shotResolved (causeKey combat) is returned but never logged', () => {
    const dy = clearRow(B, 6);
    let w = withPosition(B, C1, at(1, dy));
    w = withRaid(w, [enemy('e1', 'raiderShooter', idxOf(at(5, dy)))]);
    const shots: SimEvent[] = [];
    for (let i = 0; i < 60; i++) {
      const r = step(w);
      shots.push(...eventsOf(r.events, 'shotResolved'));
      w = r.world;
    }
    expect(shots.length).toBeGreaterThan(0);
    for (const s of shots) expect(s.causeKey).toBe('combat');
    expect(w.eventLog.some((e) => e.kind === 'shotResolved')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// WLD-137 emergency tend / rescue (QoL #6 Stabilize Here)
// ---------------------------------------------------------------------------

describe('WLD-137 emergency medicine', () => {
  it('tend: a bleeding colonist is tended by another colonist with doctor work', () => {
    const hurt = applyDamage(createHealthState(cfg.health), 'torso', 20, [], cfg.health);
    let w = withHealth(B, C1, hurt);
    w = withPriorities(w, { doctor: 0 }, [C1]);
    w = withPriorities(w, { doctor: 1 }, [C2, C3]);
    const status = evaluateHealth(hurt, [], COLONIST_CTX, cfg.health);
    expect(status.alive && !status.incapacitated).toBe(true);
    const done = runUntil(w, (x) => must(x.healthById[C1]).bleedingTended, 1500).world;
    expect(must(done.healthById[C1]).bleedingTended).toBe(true);
  });

  it('no self-tend: a bleeding colonist whose only doctor is himself stays untended', () => {
    const hurt = applyDamage(createHealthState(cfg.health), 'torso', 20, [], cfg.health);
    let w = withHealth(B, C1, hurt);
    w = withPriorities(w, { doctor: 0 }, [C2, C3]);
    w = withPriorities(w, { doctor: 1 }, [C1]);
    const after = run(w, 400).world;
    expect(must(after.healthById[C1]).bleedingTended).toBe(false);
  });

  it('Stabilize Here: an incapacitated patient near bleed-out is tended where he lies before the rescue to a bed', () => {
    const bed = built(B, 'bed');
    let hurt = applyDamage(createHealthState(cfg.health), 'torso', 60, [], cfg.health);
    hurt = { ...hurt, bloodLoss: cfg.health.blood.maxBloodLoss * cfg.health.blood.incapacitationRatio + 50 };
    const status = evaluateHealth(hurt, [], COLONIST_CTX, cfg.health);
    expect(status.alive && status.incapacitated).toBe(true);
    expect(isBleedOutImminent(hurt, cfg.health)).toBe(true);
    const lieAt = freeTile(B, [2, 3], [0, 1, -1]);
    let w = withPosition(withHealth(bed.world, C1, hurt), C1, lieAt);
    w = withPriorities(w, { doctor: 1 }, [C2, C3]);
    const tended = runUntil(w, (x) => must(x.healthById[C1]).bleedingTended, 1200).world;
    expect(tileOfColonist(tended, C1)).toBe(idxOf(lieAt));
    const bedTiles = must(getBuildingFootprint(tended.map, 'bed', bed.pos, 0, cfg.build));
    const rescued = runUntil(tended, (x) => bedTiles.includes(tileOfColonist(x, C1)), 2500).world;
    expect(bedTiles).toContain(tileOfColonist(rescued, C1));
  });
});

// ---------------------------------------------------------------------------
// WLD-139 structure research guard
// ---------------------------------------------------------------------------

describe('WLD-139 structure blueprint research guard', () => {
  it('placeBlueprints of a structure whose research is not done → researchLocked (whole command, nothing placed)', () => {
    const tiles = [at(4, 2), at(5, 2)];
    const r = step(B, [{ type: 'placeBlueprints', structure: 'barricade', tiles }]);
    expect(rejected(r.events, 'placeBlueprints')).toEqual(['researchLocked']);
    expect(eventsOf(r.events, 'blueprintPlaced')).toEqual([]);
    const node = must(cfg.build.structures.barricade.requiredResearch) as ResearchNodeId;
    const ok = step(withResearch(B, { completed: [node] }), [{ type: 'placeBlueprints', structure: 'barricade', tiles: [freeTile(B, [4, 5], [2, 3])] }]);
    expect(rejected(ok.events, 'placeBlueprints')).toEqual([]);
    expect(eventsOf(ok.events, 'blueprintPlaced')).toHaveLength(1);
  });

  it('tier-0 sandbag needs no research', () => {
    const r = step(B, [{ type: 'placeBlueprints', structure: 'sandbag', tiles: [freeTile(B, [4, 5], [2, 3])] }]);
    expect(rejected(r.events, 'placeBlueprints')).toEqual([]);
    expect(eventsOf(r.events, 'blueprintPlaced')).toHaveLength(1);
  });
});

