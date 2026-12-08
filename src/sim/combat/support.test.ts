/** CMB-50~53 — discharge pulses through PWR-35, equipment disruption, personal smoke auto-reflex (PR-W3-1 1B RED). */
import { describe, expect, it } from 'vitest';
import { BUILD_CONFIG } from '../../data/buildConfig';
import { POWER_CONFIG } from '../../data/powerConfig';
import type { MapState } from '../map/types';
import { dischargeBatteriesForSupport, getSupportAvailableEnergy } from '../power';
import { activateDischargePulse, applyDisruption, createSmokeArea, shouldAutoDeploySmoke } from './index';
import type { AutoSmokeInput, CombatPowerDeps, PulseActivationInput, PulseTarget, SupportCooldowns } from './types';
import { battery, blankMap, cfg, mapFingerprint, powerDeps, tileAt, withBatteries } from './testHelpers';

const W = 12;
const H = 10;
const at = (x: number, y: number): number => tileAt(W, x, y);
const READY: SupportCooldowns = { weakPulse: 0, strongPulse: 0 };
const weak = cfg.support.pulses.weakPulse;
const strong = cfg.support.pulses.strongPulse;
const reserve = battery.capacity * battery.supportReserveRatio;

const bank = (stored: readonly number[]): MapState =>
  withBatteries(
    blankMap(W, H),
    stored.map((s, k) => ({ x: 1 + 2 * k, y: 0, stored: s })),
  );

const foe = (id: string, x: number, y: number, patch: Partial<PulseTarget> = {}): PulseTarget => ({
  id,
  faction: 'enemy',
  alive: true,
  tile: at(x, y),
  tags: ['bio'],
  disruptedUntilTick: 0,
  ...patch,
});

const pulse = (map: MapState, patch: Partial<PulseActivationInput> = {}): PulseActivationInput => ({
  map,
  width: W,
  kind: 'weakPulse',
  centerTile: at(6, 5),
  cooldowns: READY,
  targets: [],
  tick: 200,
  ...patch,
});

describe('CMB-51 activateDischargePulse — cooldown → PWR-35 discharge → disruption', () => {
  it('success: exactly PWR-35 discharge, own cooldown, enemies alive in radius (input order), baseSupportUsed', () => {
    const map = bank([battery.capacity]);
    const r = weak.radius;
    const targets: PulseTarget[] = [
      foe('e1', 6, 5),
      foe('c1', 6, 5, { faction: 'colonist' }),
      foe('e2', 7, 5, { alive: false }),
      foe('e3', 6 + r, 5),
      foe('e4', 6 + r, 6),
      foe('e5', 5, 5, { tags: ['machine'] }),
      foe('e6', 6, 4, { disruptedUntilTick: 1000 }),
    ];
    const out = activateDischargePulse(pulse(map, { targets }), powerDeps);
    const expected = dischargeBatteriesForSupport(map, weak.cost, POWER_CONFIG, BUILD_CONFIG);
    if (!expected.ok || !out.ok) throw new Error('expected a successful discharge');
    const until = 200 + cfg.support.disruption.durationTicks;
    expect(out.buildingsById).toEqual(expected.buildingsById);
    expect(out.spent).toBe(weak.cost);
    expect(out.remainingAvailable).toBe(expected.remainingAvailable);
    expect(out.cooldowns).toEqual({ weakPulse: 200 + weak.cooldownTicks, strongPulse: 0 });
    expect(out.disrupted).toEqual([
      { id: 'e1', disruptedUntilTick: until },
      { id: 'e3', disruptedUntilTick: until },
      { id: 'e6', disruptedUntilTick: 1000 },
    ]);
    expect(out.event).toEqual({
      kind: 'baseSupportUsed',
      payload: {
        supportKind: 'weakPulse',
        spent: weak.cost,
        remainingAvailable: expected.remainingAvailable,
        centerTile: at(6, 5),
        affectedIds: ['e1', 'e3', 'e5', 'e6'],
      },
    });
    expect(getSupportAvailableEnergy({ ...map, buildingsById: out.buildingsById }, POWER_CONFIG, BUILD_CONFIG)).toBeCloseTo(
      battery.capacity - reserve - weak.cost,
      9,
    );
  });

  it('the strong pulse reaches its own radius', () => {
    const map = bank([battery.capacity]);
    expect(5 + strong.radius).toBeLessThan(W);
    const targets = [foe('near', 5 + strong.radius, 4), foe('far', 5 + strong.radius, 5)];
    const out = activateDischargePulse(pulse(map, { kind: 'strongPulse', centerTile: at(5, 4), targets }), powerDeps);
    if (!out.ok) throw new Error('expected success');
    expect(out.disrupted.map((d) => d.id)).toEqual(['near']);
    expect(out.cooldowns).toEqual({ weakPulse: 0, strongPulse: 200 + strong.cooldownTicks });
  });

  it('cooldown is checked first (even with no energy) and is per kind; tick == readyAt is ready', () => {
    const empty = bank([]);
    const cooling: SupportCooldowns = { weakPulse: 201, strongPulse: 0 };
    const out = activateDischargePulse(pulse(empty, { cooldowns: cooling }), powerDeps);
    expect(out).toEqual({ ok: false, reason: 'coolingDown', buildingsById: empty.buildingsById, cooldowns: cooling });
    if (out.ok) throw new Error('expected a rejection');
    expect(out.buildingsById).toBe(empty.buildingsById);
    expect(out.cooldowns).toBe(cooling);
    const full = bank([battery.capacity]);
    expect(activateDischargePulse(pulse(full, { cooldowns: cooling, kind: 'strongPulse' }), powerDeps).ok).toBe(true);
    expect(activateDischargePulse(pulse(full, { cooldowns: { weakPulse: 200, strongPulse: 0 } }), powerDeps).ok).toBe(true);
  });

  it('PWR-35 rejections pass through unchanged (insufficientEnergy / invalidAmount)', () => {
    const low = bank([reserve + weak.cost - 1]);
    const out = activateDischargePulse(pulse(low, { targets: [foe('e1', 6, 5)] }), powerDeps);
    expect(out).toEqual({ ok: false, reason: 'insufficientEnergy', buildingsById: low.buildingsById, cooldowns: READY });
    const free: CombatPowerDeps = {
      ...powerDeps,
      config: { ...cfg, support: { ...cfg.support, pulses: { ...cfg.support.pulses, weakPulse: { ...weak, cost: 0 } } } },
    };
    expect(activateDischargePulse(pulse(bank([battery.capacity]), {}), free)).toMatchObject({ ok: false, reason: 'invalidAmount' });
  });

  it('a full battery pays strong + weak, then cooldowns and the 20% reserve stop further pulses', () => {
    let map = bank([battery.capacity]);
    const first = activateDischargePulse(pulse(map, { kind: 'strongPulse' }), powerDeps);
    if (!first.ok) throw new Error('strong');
    map = { ...map, buildingsById: first.buildingsById };
    const second = activateDischargePulse(pulse(map, { cooldowns: first.cooldowns, tick: 201 }), powerDeps);
    if (!second.ok) throw new Error('weak');
    map = { ...map, buildingsById: second.buildingsById };
    expect(second.remainingAvailable).toBeCloseTo(battery.capacity - reserve - strong.cost - weak.cost, 9);
    expect(activateDischargePulse(pulse(map, { cooldowns: second.cooldowns, tick: 202 }), powerDeps)).toMatchObject({
      ok: false,
      reason: 'coolingDown',
    });
    const later = 201 + weak.cooldownTicks;
    expect(activateDischargePulse(pulse(map, { cooldowns: second.cooldowns, tick: later }), powerDeps)).toMatchObject({
      ok: false,
      reason: 'insufficientEnergy',
    });
  });

  it('never mutates the map or the targets', () => {
    const map = bank([battery.capacity, battery.capacity / 2]);
    const targets = [foe('e1', 6, 5)];
    const before = mapFingerprint(map) + JSON.stringify(targets);
    activateDischargePulse(pulse(map, { targets }), powerDeps);
    expect(mapFingerprint(map) + JSON.stringify(targets)).toBe(before);
  });
});

describe('CMB-52 applyDisruption', () => {
  it('max(old, tick + durationTicks) — refreshed, never stacked', () => {
    const d = cfg.support.disruption.durationTicks;
    expect(applyDisruption(0, 10, cfg)).toBe(10 + d);
    expect(applyDisruption(10 + d + 5, 10, cfg)).toBe(10 + d + 5);
    expect(applyDisruption(20, 15, cfg)).toBe(15 + d);
  });
});

describe('CMB-53 personal smoke auto-reflex', () => {
  const smokeInput = (patch: Partial<AutoSmokeInput> = {}): AutoSmokeInput => ({
    hitThisTick: true,
    incapacitated: false,
    smokeCharges: 1,
    autoReflexEnabled: true,
    tile: at(3, 3),
    width: W,
    smokeAreas: [],
    tick: 50,
    ...patch,
  });

  it('deploys only when hit, able, stocked, not already in active smoke and enabled', () => {
    expect(shouldAutoDeploySmoke(smokeInput())).toBe(true);
    expect(shouldAutoDeploySmoke(smokeInput({ hitThisTick: false }))).toBe(false);
    expect(shouldAutoDeploySmoke(smokeInput({ incapacitated: true }))).toBe(false);
    expect(shouldAutoDeploySmoke(smokeInput({ smokeCharges: 0 }))).toBe(false);
    expect(shouldAutoDeploySmoke(smokeInput({ autoReflexEnabled: false }))).toBe(false);
    const area = createSmokeArea(at(4, 3), 20, cfg);
    expect(shouldAutoDeploySmoke(smokeInput({ smokeAreas: [area] }))).toBe(false);
    expect(shouldAutoDeploySmoke(smokeInput({ smokeAreas: [area], tick: area.expiresAtTick }))).toBe(true);
  });

  it('createSmokeArea: centred on the tile, personalSmoke radius and duration', () => {
    expect(createSmokeArea(at(3, 3), 50, cfg)).toEqual({
      center: at(3, 3),
      radius: cfg.personalSmoke.radius,
      expiresAtTick: 50 + cfg.personalSmoke.durationTicks,
    });
  });
});
