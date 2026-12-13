/**
 * PR-W3-3B WLD-135 / CMB-27 EMP rounds in the world: the shared stock `combat.ammoStock` (optional, sparse — a missing
 * field / key reads 0, Save v11 unchanged), `setAmmoKind` → `ammoOutOfStock`, per-cycle consumption with the
 * `combatWorld.fallbackAmmo` fallback / revert, on-hit disruption of hit enemies, and the WLD-140 preset stock.
 * Oracles come from the combat domain API and config, never from the world implementation under test.
 */
import { describe, expect, it } from 'vitest';
import { RAID_PRESET_CONFIG } from '../../data/raidPresetConfig';
import { getAmmoHitDisruptTicks } from '../combat';
import type { AmmoKindId, EnemyKindId, WeaponId } from '../combat/types';
import { AMMO_KIND_IDS } from '../combat/types';
import { createHealthState, scaleHealthConfig } from '../health';
import { isTilePassable } from '../map';
import type { TileIndex } from '../map';
import { createRaidPresetWorld, deserializeSave, readAmmoStock, serializeWorld } from './index';
import type { ColonistCombatState, ColonistId, SimCommand, SimEvent, WorldEnemy, WorldState } from './types';
import { at, cfg, eventsOf, idxOf, must, step, W0 } from './testHelpers';

// ---------------------------------------------------------------------------
// Local state writers (same shapes as combatWorld.test.ts)
// ---------------------------------------------------------------------------

const B: WorldState = { ...W0, tick: 10 };
const C1 = must(W0.colonistIds[0]);
const EMP_TICKS = cfg.combat.ammo.emp.disruptTicks;
const FALLBACK = cfg.combatWorld.fallbackAmmo;

const passable = (w: WorldState, i: TileIndex): boolean => isTilePassable(w.map, i, cfg.map, cfg.build);

/** A straight east-west row near the hatch whose tiles at dx = 1..len are all free (sight-clear). */
function clearRow(w: WorldState, len: number): number {
  for (const dy of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6]) {
    let ok = true;
    for (let dx = 1; dx <= len; dx++) {
      const i = idxOf(at(dx, dy));
      if (w.map.objects[i] !== null || !passable(w, i)) ok = false;
    }
    if (ok) return dy;
  }
  throw new Error('no clear row');
}

function enemy(id: string, kind: EnemyKindId, tile: TileIndex): WorldEnemy {
  return {
    id,
    kind,
    raidId: 1,
    tile,
    // CMB-71: the kind's roster healthScale config (as the world spawns raiders; W2 scales every kind)
    health: createHealthState(
      cfg.combat.enemies[kind].healthScale === 1 ? cfg.health : scaleHealthConfig(cfg.health, cfg.combat.enemies[kind].healthScale),
    ),
    aiState: 'skirmish',
    pressure: { noTargetTicks: 0 },
    advancePath: [],
    moveProgress: 0,
    // the enemy never fires inside these short windows (only the colonist shoots)
    nextShotTick: 1_000_000,
    disruptedUntilTick: 0,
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

function withColonistCombat(w: WorldState, id: ColonistId, patch: Partial<ColonistCombatState>): WorldState {
  return {
    ...w,
    combat: { ...w.combat, colonistById: { ...w.combat.colonistById, [id]: { ...must(w.combat.colonistById[id]), ...patch } } },
  };
}

function withAmmo(w: WorldState, ammoKind: AmmoKindId, ammoStock: WorldState['combat']['ammoStock']): WorldState {
  const combat = { ...w.combat, ammoKind };
  if (ammoStock === undefined) delete (combat as { ammoStock?: unknown }).ammoStock;
  else (combat as { ammoStock?: unknown }).ammoStock = ammoStock;
  return { ...w, combat };
}

/** C1 drafted with `weapon` at dx 1 of a clear row, one raider shooter at dx 5 (in range, sight-clear). */
function duel(weapon: WeaponId, ammoKind: AmmoKindId, ammoStock: WorldState['combat']['ammoStock']): WorldState {
  const dy = clearRow(B, 6);
  let w: WorldState = { ...B, positionById: { ...B.positionById, [C1]: { x: at(1, dy).x + 0.5, y: at(1, dy).y + 0.5 } } };
  w = { ...w, battleFormation: { ...w.battleFormation, drafted: [C1] } };
  w = withColonistCombat(w, C1, { weapon, nextShotTick: 0 });
  w = withRaid(w, [enemy('e1', 'raiderShooter', idxOf(at(5, dy)))]);
  return withAmmo(w, ammoKind, ammoStock);
}

const rejected = (events: readonly SimEvent[], command: SimCommand['type']) =>
  eventsOf(events, 'commandRejected')
    .filter((e) => e.payload.command === command)
    .map((e) => e.payload.reason);

const c1Shots = (events: readonly SimEvent[]) => eventsOf(events, 'shotResolved').filter((e) => e.payload.shooterId === C1);

/** Steps until C1 fires a cycle; returns the step result and the world before it. */
function untilC1Fires(w0: WorldState, limit = 40): { before: WorldState; after: WorldState; events: readonly SimEvent[] } {
  let w = w0;
  for (let i = 0; i < limit; i++) {
    const r = step(w);
    if (c1Shots(r.events).length > 0) return { before: w, after: r.world, events: r.events };
    w = r.world;
  }
  throw new Error('C1 never fired');
}

// ---------------------------------------------------------------------------

describe('WLD-135 / CMB-27 readAmmoStock', () => {
  it('missing field / missing key = 0; a stored count reads back; malformed values read safely', () => {
    expect(W0.combat.ammoStock).toBeUndefined();
    for (const kind of AMMO_KIND_IDS) expect(readAmmoStock(W0.combat, kind), kind).toBe(0);
    expect(readAmmoStock({ ammoStock: {} }, 'emp')).toBe(0);
    expect(readAmmoStock({ ammoStock: { emp: 12 } }, 'emp')).toBe(12);
    expect(readAmmoStock({ ammoStock: { emp: 2.7 } }, 'emp')).toBe(2);
    expect(readAmmoStock({ ammoStock: { emp: -3 } }, 'emp')).toBe(0);
    expect(readAmmoStock({ ammoStock: { emp: Number.NaN } }, 'emp')).toBe(0);
    expect(readAmmoStock({ ammoStock: { emp: '5' as unknown as number } }, 'emp')).toBe(0);
  });
});

describe('WLD-135 setAmmoKind with a stocked kind', () => {
  it('EMP without stock → ammoOutOfStock (unchanged); with stock it is selected; unstocked kinds never need stock', () => {
    const none = step(B, [{ type: 'setAmmoKind', ammo: 'emp' }]);
    expect(rejected(none.events, 'setAmmoKind')).toEqual(['ammoOutOfStock']);
    expect(none.world.combat.ammoKind).toBe('standard');
    const stocked = step(withAmmo(B, 'standard', { emp: 3 }), [{ type: 'setAmmoKind', ammo: 'emp' }]);
    expect(rejected(stocked.events, 'setAmmoKind')).toEqual([]);
    expect(stocked.world.combat.ammoKind).toBe('emp');
    const ap = step(B, [{ type: 'setAmmoKind', ammo: 'armorPiercing' }]);
    expect(rejected(ap.events, 'setAmmoKind')).toEqual([]);
    expect(ap.world.combat.ammoKind).toBe('armorPiercing');
  });

  it('invalidAmmo is still checked first', () => {
    const bad = step(B, [{ type: 'setAmmoKind', ammo: 'plasma' as never }]);
    expect(rejected(bad.events, 'setAmmoKind')).toEqual(['invalidAmmo']);
  });
});

describe('WLD-132 ④ / CMB-27 colonist cycles with EMP rounds', () => {
  it('a cycle consumes shots x ammoPerShot from the stock; a hit enemy is disrupted for disruptTicks', () => {
    const start = duel('carbine', 'emp', { emp: 20 });
    const { before, after, events } = untilC1Fires(start);
    const shots = c1Shots(events);
    const perShot = cfg.combat.weapons.carbine.ammoPerShot;
    expect(readAmmoStock(after.combat, 'emp')).toBe(20 - shots.length * perShot);
    expect(after.combat.ammoKind).toBe('emp');
    const prev = must(before.combat.enemies.find((e) => e.id === 'e1')).disruptedUntilTick;
    const now = after.combat.enemies.find((e) => e.id === 'e1');
    const hit = shots.some((s) => s.payload.hit);
    if (now !== undefined) {
      const tags = cfg.combat.enemies.raiderShooter.tags;
      const expected = hit ? Math.max(prev, before.tick + getAmmoHitDisruptTicks('carbine', 'emp', tags, cfg.combat)) : prev;
      expect(now.disruptedUntilTick).toBe(expected);
      if (hit) expect(now.disruptedUntilTick).toBe(Math.max(prev, before.tick + EMP_TICKS));
    }
  });

  it('standard rounds: the stock is untouched and a hit never disrupts', () => {
    const start = duel('carbine', 'standard', { emp: 20 });
    const { before, after } = untilC1Fires(start);
    expect(readAmmoStock(after.combat, 'emp')).toBe(20);
    const prev = must(before.combat.enemies.find((e) => e.id === 'e1')).disruptedUntilTick;
    const now = after.combat.enemies.find((e) => e.id === 'e1');
    if (now !== undefined) expect(now.disruptedUntilTick).toBe(prev);
  });

  it('the last round: the cycle still fires EMP, the stock is clamped at 0 and the shared ammo reverts to the fallback', () => {
    const start = duel('carbine', 'emp', { emp: 1 });
    const { after } = untilC1Fires(start);
    expect(readAmmoStock(after.combat, 'emp')).toBe(0);
    expect(after.combat.ammoKind).toBe(FALLBACK);
  });

  it('fewer rounds than one shot needs (rifle, 2 per shot, 1 left): the cycle fires the fallback, stock unchanged', () => {
    const perShot = cfg.combat.weapons.huntingRifle.ammoPerShot;
    expect(perShot).toBeGreaterThan(1);
    const start = duel('huntingRifle', 'emp', { emp: perShot - 1 });
    const { before, after, events } = untilC1Fires(start);
    expect(c1Shots(events).length).toBeGreaterThan(0);
    expect(readAmmoStock(after.combat, 'emp')).toBe(perShot - 1);
    const prev = must(before.combat.enemies.find((e) => e.id === 'e1')).disruptedUntilTick;
    const now = after.combat.enemies.find((e) => e.id === 'e1');
    if (now !== undefined) expect(now.disruptedUntilTick).toBe(prev);
  });

  it('an empty stock under a selected stocked kind (e.g. a hand-edited state) reverts at the next shot phase', () => {
    const start = duel('carbine', 'emp', undefined);
    const r = step(start);
    expect(r.world.combat.ammoKind).toBe(FALLBACK);
  });

  it('no raid: nothing is consumed and the selection stays', () => {
    const w = withAmmo(B, 'emp', { emp: 5 });
    const r = step(w);
    expect(readAmmoStock(r.world.combat, 'emp')).toBe(5);
    expect(r.world.combat.ammoKind).toBe('emp');
  });
});

describe('WLD-96 / CMB-27 Save v11 compatibility (no schema / version change)', () => {
  it('a v11 save without ammoStock (every pre-PR-W3-3B save) loads with stock 0 and EMP cannot be selected', () => {
    const raw = JSON.parse(JSON.stringify(serializeWorld(B))) as { world: { combat: Record<string, unknown> } };
    expect('ammoStock' in raw.world.combat).toBe(false);
    const loaded = deserializeSave(raw, cfg);
    expect(readAmmoStock(loaded.combat, 'emp')).toBe(0);
    expect(rejected(step(loaded, [{ type: 'setAmmoKind', ammo: 'emp' }]).events, 'setAmmoKind')).toEqual(['ammoOutOfStock']);
  });

  it('a stored stock round-trips', () => {
    const w = withAmmo(B, 'emp', { emp: 7 });
    const loaded = deserializeSave(JSON.parse(JSON.stringify(serializeWorld(w))), cfg);
    expect(readAmmoStock(loaded.combat, 'emp')).toBe(7);
    expect(loaded.combat.ammoKind).toBe('emp');
  });
});

describe('WLD-140 preset EMP stock (PR-W3-3B)', () => {
  it('the preset carries its stocked ammo (stocked kinds only) and starts on standard rounds', () => {
    for (const kind of Object.keys(RAID_PRESET_CONFIG.ammoStock) as AmmoKindId[]) {
      expect(cfg.combat.ammo[kind].stocked, kind).toBe(true);
    }
    expect(RAID_PRESET_CONFIG.ammoStock.emp ?? 0).toBeGreaterThan(0);
    const w = createRaidPresetWorld(cfg, RAID_PRESET_CONFIG);
    expect(readAmmoStock(w.combat, 'emp')).toBe(RAID_PRESET_CONFIG.ammoStock.emp);
    expect(w.combat.ammoKind).toBe('standard');
    const loaded = deserializeSave(JSON.parse(JSON.stringify(serializeWorld(w))), cfg);
    expect(readAmmoStock(loaded.combat, 'emp')).toBe(RAID_PRESET_CONFIG.ammoStock.emp);
  });
});
