/**
 * 개편 R6 CMB-80~86 — 1막 3종 [기지 지원] spells through PWR-35 (1B RED tests).
 */
import { describe, expect, it } from 'vitest';
import { BUILD_CONFIG } from '../../data/buildConfig';
import { POWER_CONFIG } from '../../data/powerConfig';
import { HEALTH_CONFIG } from '../../data/healthConfig';
import { createHealthState } from '../health';
import type { MapState, StructureKind } from '../map/types';
import { dischargeBatteriesForSupport, writePowerSlots } from '../power';
import { activateSpell } from './index';
import type { AimResolution } from '../assist/types';
import type { CombatPowerDeps, SpellActivationInput, SpellCooldowns, SpellKind, SpellTarget } from './types';
import { battery, blankMap, cfg, mapFingerprint, powerDeps, withBatteries } from './testHelpers';

const W = 20;
const H = 10;
const at = (x: number, y: number): number => y * W + x;
const READY: SpellCooldowns = { empPulse: 0, rampartPulse: 0, emergencyReinforce: 0 };
const reserve = battery.capacity * battery.supportReserveRatio;

function fortMap(): MapState {
  const base = withBatteries(blankMap(W, H), [{ x: 1, y: 0, stored: battery.capacity }]);
  const building = [...base.structures.building];
  const put = (tile: number, kind: StructureKind): void => {
    building[tile] = kind;
  };
  for (let x = 2; x <= 4; x++) put(x, 'wire');
  put(5, 'rampartWood');
  put(6, 'rampartWood');
  put(7, 'rampartWood');
  put(8, 'gateWood');
  return { ...base, structures: { ...base.structures, building } };
}

function target(id: string, x: number, y: number, patch: Partial<SpellTarget> = {}): SpellTarget {
  return {
    id,
    faction: 'enemy',
    alive: true,
    tile: at(x, y),
    tags: ['bio'],
    health: createHealthState(HEALTH_CONFIG),
    healthConfig: HEALTH_CONFIG,
    stunnedUntilTick: 0,
    slowedUntilTick: 0,
    disruptedUntilTick: 0,
    ...patch,
  };
}

const aim = (shape: AimResolution['shape'], patch: Partial<AimResolution> = {}): AimResolution => ({
  shape,
  tile: null,
  targetId: null,
  dir: null,
  segment: null,
  ...patch,
});

const spell = (kind: SpellKind, a: AimResolution, patch: Partial<SpellActivationInput> = {}): SpellActivationInput => ({
  map: fortMap(),
  width: W,
  kind,
  aim: a,
  cooldowns: READY,
  targets: [],
  tick: 200,
  ...patch,
});

const deps: CombatPowerDeps = powerDeps;

describe('CMB-83 common rejection order', () => {
  it('cooldown first, then no powered fortification, then invalid aim, then PWR-35 energy', () => {
    const cooling: SpellCooldowns = { empPulse: 201, rampartPulse: 0, emergencyReinforce: 0 };
    const r1 = activateSpell(spell('empPulse', aim('circleAttack', { tile: at(4, 0) }), { cooldowns: cooling }), deps);
    expect(r1).toMatchObject({ ok: false, reason: 'coolingDown' });
    expect(r1.cooldowns).toBe(cooling);

    const noFort = activateSpell(
      spell('empPulse', aim('circleAttack', { tile: at(4, 0) }), { map: withBatteries(blankMap(W, H), [{ x: 1, y: 0, stored: 1200 }]) }),
      deps,
    );
    expect(noFort).toMatchObject({ ok: false, reason: 'noPoweredFortification' });

    expect(activateSpell(spell('empPulse', aim('circleAttack', { tile: null })), deps)).toMatchObject({ ok: false, reason: 'invalidAim' });
    expect(activateSpell(spell('rampartPulse', aim('rampartSegment', { tile: 5, segment: [] })), deps)).toMatchObject({
      ok: false,
      reason: 'invalidAim',
    });
    expect(activateSpell(spell('rampartPulse', aim('rampartSegment', { tile: 5, segment: [5, 9] })), deps)).toMatchObject({
      ok: false,
      reason: 'invalidAim',
    });
    const fm = fortMap();
    const bid = Number(Object.keys(fm.buildingsById)[0]);
    const lowBattery = writePowerSlots(fm.buildingsById[bid]!, { stored: reserve + 10 });
    const low: MapState = { ...fm, buildingsById: { ...fm.buildingsById, [bid]: lowBattery } };
    expect(activateSpell(spell('empPulse', aim('circleAttack', { tile: at(4, 0) }), { map: low }), deps)).toMatchObject({
      ok: false,
      reason: 'insufficientEnergy',
    });
  });
});

describe('CMB-83 recorded aim validation (review B-5-2) and battery-net platforms (review B-1 / B-8-3)', () => {
  it('rejects a wrong shape, an over-long, duplicated or disconnected segment, and gates for rampartPulse', () => {
    // wrong shape for empPulse / rampartPulse
    expect(activateSpell(spell('empPulse', aim('single', { tile: at(4, 0) })), deps)).toMatchObject({ reason: 'invalidAim' });
    expect(activateSpell(spell('rampartPulse', aim('circleAttack', { tile: 5, segment: [5, 6] })), deps)).toMatchObject({
      reason: 'invalidAim',
    });
    // duplicates
    expect(activateSpell(spell('rampartPulse', aim('rampartSegment', { tile: 5, segment: [5, 5, 6] })), deps)).toMatchObject({
      reason: 'invalidAim',
    });
    // disconnected (5 and 7 without 6)
    expect(activateSpell(spell('rampartPulse', aim('rampartSegment', { tile: 5, segment: [5, 7] })), deps)).toMatchObject({
      reason: 'invalidAim',
    });
    // a gate is never part of a rampartPulse segment (it is for emergencyReinforce)
    expect(activateSpell(spell('rampartPulse', aim('rampartSegment', { tile: 7, segment: [7, 8] })), deps)).toMatchObject({
      reason: 'invalidAim',
    });
    expect(activateSpell(spell('emergencyReinforce', aim('rampartSegment', { tile: 7, segment: [7, 8] })), deps).ok).toBe(true);
  });

  it('rejects a segment longer than the spell segmentLength', () => {
    // A long powered rampart row: battery (1,0) → wire (2..4,0) → ramparts (5..19,0).
    const base = fortMap();
    const building = [...base.structures.building];
    for (let x = 5; x < W; x++) building[at(x, 0)] = 'rampartWood';
    const long: MapState = { ...base, structures: { ...base.structures, building } };
    const max = cfg.spells.rampartPulse.segmentLength;
    const ok = Array.from({ length: max }, (_, k) => at(5 + k, 0));
    const tooLong = Array.from({ length: max + 1 }, (_, k) => at(5 + k, 0));
    expect(activateSpell(spell('rampartPulse', aim('rampartSegment', { tile: 5, segment: ok }), { map: long }), deps).ok).toBe(true);
    expect(activateSpell(spell('rampartPulse', aim('rampartSegment', { tile: 5, segment: tooLong }), { map: long }), deps)).toMatchObject({
      reason: 'invalidAim',
    });
  });

  it('an isolated rampart (its own battery-less net) or a ring cut off by a destroyed wire is no platform', () => {
    // isolated rampart only: no battery net reaches it
    const lone = withBatteries(blankMap(W, H), [{ x: 1, y: 0, stored: 1200 }]);
    const building = [...lone.structures.building];
    building[at(15, 5)] = 'rampartWood';
    const isolated: MapState = { ...lone, structures: { ...lone.structures, building } };
    expect(activateSpell(spell('empPulse', aim('circleAttack', { tile: at(15, 6) }), { map: isolated }), deps)).toMatchObject({
      reason: 'noPoweredFortification',
    });
    // cut the wire: the structure is gone and a debris object is left (debris never conducts)
    const fm = fortMap();
    const cutBuilding = [...fm.structures.building];
    cutBuilding[3] = null;
    const cut: MapState = {
      ...fm,
      objects: fm.objects.map((o, i) => (i === 3 ? ('debris' as const) : o)),
      structures: { ...fm.structures, building: cutBuilding },
    };
    for (const kind of ['empPulse', 'rampartPulse', 'emergencyReinforce'] as const) {
      const a = kind === 'empPulse' ? aim('circleAttack', { tile: at(4, 1) }) : aim('rampartSegment', { tile: 5, segment: [5, 6] });
      expect(activateSpell(spell(kind, a, { map: cut }), deps)).toMatchObject({ ok: false, reason: 'noPoweredFortification' });
    }
  });
});

describe('CMB-80 empPulse', () => {
  it('discharges exactly PWR-35, cools 150 ticks, damages/stuns/disrupts/slows enemies in radius; siege engines only slow', () => {
    const map = fortMap();
    const near = target('e1', 4, 1);
    const outside = target('e2', 9, 1);
    const ally = target('c1', 4, 1, { faction: 'colonist' });
    const siege = target('e3', 3, 0, { tags: ['bio', 'siegeEngine'] });
    const dead = target('e4', 4, 0, { alive: false });
    const input = spell('empPulse', aim('circleAttack', { tile: at(4, 0) }), { map, targets: [near, outside, ally, siege, dead] });
    const out = activateSpell(input, deps);
    if (!out.ok) throw new Error('expected success');
    const expected = dischargeBatteriesForSupport(map, cfg.spells.empPulse.cost, POWER_CONFIG, BUILD_CONFIG);
    if (!expected.ok) throw new Error('oracle discharge');
    expect(out.buildingsById).toEqual(expected.buildingsById);
    expect(out.spent).toBe(cfg.spells.empPulse.cost);
    expect(out.remainingAvailable).toBe(expected.remainingAvailable);
    expect(out.cooldowns).toEqual({ empPulse: 200 + cfg.spells.empPulse.cooldownTicks, rampartPulse: 0, emergencyReinforce: 0 });
    const byId = new Map(out.targets.map((t) => [t.id, t]));
    expect(byId.get('e1')).toMatchObject({
      health: { hp: HEALTH_CONFIG.maxHp - cfg.spells.empPulse.damage },
      stunnedUntilTick: 200 + cfg.spells.empPulse.stunTicks,
      // Q8-2 (review B-5): the slow / disruption start when the stun ends
      slowedUntilTick: 200 + cfg.spells.empPulse.stunTicks + cfg.spells.empPulse.slowTicks,
      disruptedUntilTick: 200 + cfg.spells.empPulse.stunTicks + cfg.spells.empPulse.slowTicks,
    });
    expect(byId.get('e3')).toMatchObject({
      health: { hp: HEALTH_CONFIG.maxHp - cfg.spells.empPulse.damage },
      stunnedUntilTick: 0,
      slowedUntilTick: 200 + cfg.spells.empPulse.slowTicks,
      disruptedUntilTick: 0,
    });
    expect(byId.has('e2')).toBe(false);
    expect(byId.has('c1')).toBe(false);
    expect(byId.has('e4')).toBe(false);
    expect(out.event).toEqual({
      kind: 'baseSupportUsed',
      payload: {
        supportKind: 'empPulse',
        spent: cfg.spells.empPulse.cost,
        remainingAvailable: expected.remainingAvailable,
        centerTile: at(4, 0),
        affectedIds: ['e1', 'e3'],
      },
    });
    expect(out.reinforceFields).toEqual([]);
  });

  it('never mutates the map or targets', () => {
    const map = fortMap();
    const t = target('e1', 4, 1);
    const before = mapFingerprint(map) + JSON.stringify(t);
    activateSpell(spell('empPulse', aim('circleAttack', { tile: at(4, 0) }), { map, targets: [t] }), deps);
    expect(mapFingerprint(map) + JSON.stringify(t)).toBe(before);
  });
});

describe('CMB-81 rampartPulse', () => {
  it('hits enemies within 3 of the segment, knocks back 2 tiles, stuns infantry 20 / siege 45 and slows', () => {
    const map = fortMap();
    const inf = target('inf', 5, 2);
    const siege = target('siege', 6, 2, { tags: ['bio', 'siegeEngine'] });
    const far = target('far', 12, 2);
    const input = spell('rampartPulse', aim('rampartSegment', { tile: 5, segment: [5, 6, 7] }), { map, targets: [inf, siege, far] });
    const out = activateSpell(input, deps);
    if (!out.ok) throw new Error('expected success');
    expect(out.spent).toBe(cfg.spells.rampartPulse.cost);
    expect(out.cooldowns.rampartPulse).toBe(200 + cfg.spells.rampartPulse.cooldownTicks);
    const byId = new Map(out.targets.map((t) => [t.id, t]));
    expect(byId.get('inf')).toMatchObject({
      tile: at(5, 4),
      health: { hp: HEALTH_CONFIG.maxHp - cfg.spells.rampartPulse.damage },
      stunnedUntilTick: 200 + cfg.spells.rampartPulse.infantryStunTicks,
      slowedUntilTick: 200 + cfg.spells.rampartPulse.infantryStunTicks + cfg.spells.rampartPulse.slowTicks,
      disruptedUntilTick: 200 + cfg.spells.rampartPulse.infantryStunTicks + cfg.spells.rampartPulse.slowTicks,
    });
    expect(byId.get('siege')).toMatchObject({
      tile: at(6, 4),
      health: { hp: HEALTH_CONFIG.maxHp - cfg.spells.rampartPulse.damage },
      stunnedUntilTick: 200 + cfg.spells.rampartPulse.siegeStunTicks,
      // the siege slow follows its long stun (it used to expire before the stun did)
      slowedUntilTick: 200 + cfg.spells.rampartPulse.siegeStunTicks + cfg.spells.rampartPulse.slowTicks,
      disruptedUntilTick: 0,
    });
    expect(byId.has('far')).toBe(false);
    expect(out.event).toMatchObject({ kind: 'baseSupportUsed', payload: { supportKind: 'rampartPulse', affectedIds: ['inf', 'siege'] } });
  });
});

describe('CMB-82 emergencyReinforce', () => {
  it('adds a 70-tick force field on the rampart + gate segment (structure damage × 0.35) and keeps existing fields', () => {
    const existing = { tiles: [5], expiresAtTick: 300, structureDamageMultiplier: 0.5 };
    const input = spell('emergencyReinforce', aim('rampartSegment', { tile: 5, segment: [5, 6, 7, 8] }), {
      reinforceFields: [existing],
    });
    const out = activateSpell(input, deps);
    if (!out.ok) throw new Error('expected success');
    expect(out.spent).toBe(cfg.spells.emergencyReinforce.cost);
    expect(out.cooldowns.emergencyReinforce).toBe(200 + cfg.spells.emergencyReinforce.cooldownTicks);
    expect(out.targets).toEqual([]);
    expect(out.reinforceFields).toEqual([
      existing,
      {
        tiles: [5, 6, 7, 8],
        expiresAtTick: 200 + cfg.spells.emergencyReinforce.durationTicks,
        structureDamageMultiplier: cfg.spells.emergencyReinforce.structureDamageMultiplier,
      },
    ]);
    expect(out.event).toMatchObject({
      kind: 'baseSupportUsed',
      payload: { supportKind: 'emergencyReinforce', centerTile: 5, affectedIds: [] },
    });
  });
});
