/**
 * PR-W3-2A health additions (docs/spec/health.md HLT-03 / 11 / 14 / 27 / 29 / 30 — OQ-313, OQ-318, QoL #6).
 * Every number is derived from HEALTH_CONFIG except the [T] pins in the first describe.
 */
import { describe, expect, it } from 'vitest';
import { HEALTH_CONFIG } from '../../data/healthConfig';
import {
  advanceHealth,
  applyDamage,
  createHealthState,
  getBleedRatePerHour,
  getHoursUntilBleedOut,
  getPainPoints,
  isBleedOutImminent,
  recoverPartHp,
  tendWounds,
} from './index';
import { BODY_PART_IDS, HEALTH_DAMAGE_KINDS } from './types';
import type { BodyPartId, HealthEnvironment, HealthState, HealthTrait } from './types';

const cfg = HEALTH_CONFIG;
const NO_TRAITS: readonly HealthTrait[] = [];
const TOUGH: readonly HealthTrait[] = ['tough'];
const NO_BED: HealthEnvironment = { inBed: false };
const BED: HealthEnvironment = { inBed: true };
const max = (part: BodyPartId): number => cfg.parts[part].maxHp;
const fresh = (): HealthState => createHealthState(cfg);
const hit = (s: HealthState, part: BodyPartId, amount: number, kind?: 'physical' | 'burn', traits = NO_TRAITS): HealthState =>
  applyDamage(s, part, amount, traits, cfg, kind);
const deepFreeze = <T>(o: T): T => {
  if (o !== null && typeof o === 'object') {
    for (const v of Object.values(o)) deepFreeze(v);
    Object.freeze(o);
  }
  return o;
};
/** Recovery per game hour of `part` (HLT-27 formula, bed / buff multipliers applied by the caller). */
const perHour = (part: BodyPartId): number => max(part) * cfg.recovery.partHpRatioPerHour;

describe('PR-W3-2A health config (OQ-334 [T] candidates) — the only place these values are pinned', () => {
  it('recovery 1.5% of max HP per game hour (director 2026-12-09 week-3 interim), bed x2 = 3%; bleed-out imminent within 4 game hours', () => {
    expect(cfg.recovery).toEqual({ partHpRatioPerHour: 0.015, bedRestMultiplier: 2 });
    expect(cfg.stabilize).toEqual({ imminentBleedOutHours: 4 });
  });

  it('HLT-29 damage kinds: physical, burn', () => {
    expect(HEALTH_DAMAGE_KINDS).toEqual(['physical', 'burn']);
  });
});

describe('HLT-03 / HLT-29 damage kind (OQ-318)', () => {
  it("kind defaults to 'physical' and physical damage never writes burnLoss", () => {
    const s = fresh();
    expect(hit(s, 'torso', 30)).toEqual(hit(s, 'torso', 30, 'physical'));
    expect('burnLoss' in hit(s, 'torso', 30, 'physical')).toBe(false);
  });

  it('createHealthState does not write burnLoss (old states compare equal)', () => {
    expect('burnLoss' in fresh()).toBe(false);
  });

  it('burn lowers HP exactly like physical damage (toughness included)', () => {
    const s = fresh();
    for (const traits of [NO_TRAITS, TOUGH]) {
      expect(hit(s, 'torso', 30, 'burn', traits).partHp).toEqual(hit(s, 'torso', 30, 'physical', traits).partHp);
      expect(hit(s, 'arm', 25, 'burn', traits).partHp).toEqual(hit(s, 'arm', 25, 'physical', traits).partHp);
    }
  });

  it('burn records the actual HP decrease as burnLoss (tough reduces it like the HP loss)', () => {
    expect(hit(fresh(), 'torso', 30, 'burn').burnLoss).toEqual({ torso: 30 });
    const tough = hit(fresh(), 'torso', 30, 'burn', TOUGH);
    expect(tough.burnLoss?.torso).toBeCloseTo(max('torso') - tough.partHp.torso, 9);
    expect(tough.burnLoss?.torso).toBeLessThan(30);
  });

  it('burn beyond the remaining HP only records what was lost (0 clamp)', () => {
    const s = hit(hit(fresh(), 'arm', 20, 'burn'), 'arm', max('arm') * 3, 'burn');
    expect(s.partHp.arm).toBe(0);
    expect(s.burnLoss).toEqual({ arm: max('arm') });
  });

  it('burn on a full head (two-hit guarantee): head burn = maxHp − 1, the spill-over is torso burn', () => {
    const amount = max('head') + 10;
    const s = hit(fresh(), 'head', amount, 'burn');
    expect(s.partHp.head).toBe(1);
    const spill = amount - (max('head') - 1);
    expect(s.partHp.torso).toBe(max('torso') - spill);
    expect(s.burnLoss).toEqual({ head: max('head') - 1, torso: spill });
  });

  it('HLT-14 burn keeps the tended state; physical damage reopens it', () => {
    const tended = tendWounds(hit(fresh(), 'torso', 20));
    expect(hit(tended, 'torso', 10, 'burn').bleedingTended).toBe(true);
    expect(hit(tended, 'torso', 10, 'physical').bleedingTended).toBe(false);
  });

  it('physical damage after a burn keeps burnLoss; burn on an untended wound keeps it untended', () => {
    const burned = hit(fresh(), 'torso', 20, 'burn');
    const mixed = hit(burned, 'torso', 10, 'physical');
    expect(mixed.burnLoss).toEqual({ torso: 20 });
    expect(hit(hit(fresh(), 'leg', 10), 'leg', 5, 'burn').bleedingTended).toBe(false);
  });

  it('burn amount <= 0 returns an equal, unchanged state', () => {
    const s = fresh();
    expect(hit(s, 'torso', 0, 'burn')).toEqual(s);
    expect(hit(s, 'torso', -5, 'burn')).toEqual(s);
  });

  it('does not mutate its input', () => {
    const s = deepFreeze(hit(fresh(), 'torso', 10, 'burn'));
    expect(() => hit(s, 'torso', 10, 'burn')).not.toThrow();
  });
});

describe('HLT-11 bleeding excludes burn loss · HLT-08 pain counts every lost HP', () => {
  it('a burn-only wound does not bleed even untended', () => {
    const s = hit(fresh(), 'torso', 40, 'burn');
    expect(s.bleedingTended).toBe(false);
    expect(getBleedRatePerHour(s, cfg)).toBe(0);
  });

  it('mixed wound: only the physical part bleeds', () => {
    const s = hit(hit(fresh(), 'torso', 20, 'burn'), 'torso', 10, 'physical');
    expect(getBleedRatePerHour(s, cfg)).toBeCloseTo(10 * cfg.parts.torso.bleedWeight, 9);
  });

  it('pain is the same for a burn and a physical wound of the same size', () => {
    expect(getPainPoints(hit(fresh(), 'torso', 30, 'burn'), cfg)).toBe(getPainPoints(hit(fresh(), 'torso', 30), cfg));
  });
});

describe('HLT-27 part HP recovery recoverPartHp (OQ-313)', () => {
  const tendedTorso = (lost: number): HealthState => tendWounds(hit(fresh(), 'torso', lost));

  it('a tended wound recovers maxHp × ratio per game hour', () => {
    const s = tendedTorso(50);
    const r = recoverPartHp(s, 1, NO_BED, cfg);
    expect(r.partHp.torso).toBeCloseTo(max('torso') - 50 + perHour('torso'), 9);
    expect(recoverPartHp(s, 0.5, NO_BED, cfg).partHp.torso).toBeCloseTo(max('torso') - 50 + perHour('torso') * 0.5, 9);
  });

  it('bed x bedRestMultiplier and recoveryMultiplier stack as a product', () => {
    const s = tendedTorso(50);
    const gain = (env: HealthEnvironment): number => recoverPartHp(s, 1, env, cfg).partHp.torso - s.partHp.torso;
    expect(gain(BED)).toBeCloseTo(perHour('torso') * cfg.recovery.bedRestMultiplier, 9);
    expect(gain({ inBed: false, recoveryMultiplier: 1.25 })).toBeCloseTo(perHour('torso') * 1.25, 9);
    expect(gain({ inBed: true, recoveryMultiplier: 1.25 })).toBeCloseTo(perHour('torso') * cfg.recovery.bedRestMultiplier * 1.25, 9);
  });

  it('every damaged part recovers by its own max HP; undamaged parts stay full', () => {
    const s = tendWounds(hit(hit(fresh(), 'arm', 10), 'leg', 12));
    const r = recoverPartHp(s, 2, NO_BED, cfg);
    expect(r.partHp.arm).toBeCloseTo(max('arm') - 10 + perHour('arm') * 2, 9);
    expect(r.partHp.leg).toBeCloseTo(max('leg') - 12 + perHour('leg') * 2, 9);
    for (const part of BODY_PART_IDS.filter((p) => p !== 'arm' && p !== 'leg')) expect(r.partHp[part]).toBe(max(part));
  });

  it('caps at max HP exactly (boundary snap)', () => {
    const s = tendedTorso(1);
    const hours = 1 / cfg.recovery.partHpRatioPerHour; // a full max-HP worth of recovery
    expect(recoverPartHp(s, hours, NO_BED, cfg).partHp.torso).toBe(max('torso'));
  });

  it('a part at HP 0 (destroyed / permanent loss) never recovers', () => {
    const s = tendWounds(hit(hit(fresh(), 'arm', max('arm')), 'torso', 30));
    const r = recoverPartHp(s, 10, BED, cfg);
    expect(r.partHp.arm).toBe(0);
    expect(r.partHp.torso).toBeGreaterThan(s.partHp.torso);
  });

  it('no recovery while bleeding, for hours <= 0, or when dead', () => {
    const bleeding = hit(fresh(), 'torso', 30);
    expect(getBleedRatePerHour(bleeding, cfg)).toBeGreaterThan(0);
    expect(recoverPartHp(bleeding, 5, BED, cfg)).toEqual(bleeding);
    const tended = tendedTorso(30);
    expect(recoverPartHp(tended, 0, BED, cfg)).toEqual(tended);
    expect(recoverPartHp(tended, -1, BED, cfg)).toEqual(tended);
    const dead = tendWounds(hit(fresh(), 'torso', max('torso')));
    expect(recoverPartHp(hit(dead, 'arm', 10, 'burn'), 5, BED, cfg)).toEqual(hit(dead, 'arm', 10, 'burn'));
  });

  it('a burn-only wound does not bleed, so it recovers without tending', () => {
    const s = hit(fresh(), 'torso', 30, 'burn');
    expect(recoverPartHp(s, 1, NO_BED, cfg).partHp.torso).toBeCloseTo(max('torso') - 30 + perHour('torso'), 9);
  });

  it('burnLoss shrinks to min(burnLoss, new lost HP) — ordinary loss heals first', () => {
    const s = tendWounds(hit(hit(fresh(), 'torso', 30, 'burn'), 'torso', 20)); // lost 50, burn 30
    const tenHp = 10 / perHour('torso');
    const a = recoverPartHp(s, tenHp, NO_BED, cfg); // lost 40
    expect(a.partHp.torso).toBeCloseTo(max('torso') - 40, 9);
    expect(a.burnLoss?.torso).toBeCloseTo(30, 9);
    const b = recoverPartHp(s, tenHp * 3, NO_BED, cfg); // lost 20
    expect(b.burnLoss?.torso).toBeCloseTo(20, 9);
  });

  it('advanceHealth still never restores part HP (recovery is a separate function)', () => {
    const s = tendedTorso(30);
    expect(advanceHealth(s, 5, BED, cfg).partHp).toEqual(s.partHp);
  });

  it('does not mutate its input', () => {
    const s = deepFreeze(tendedTorso(30));
    expect(() => recoverPartHp(s, 1, BED, cfg)).not.toThrow();
  });
});

describe('HLT-30 bleed-out imminence (QoL #6 Stabilize Here)', () => {
  it('null / false when not bleeding (tended, burn only or unhurt)', () => {
    for (const s of [fresh(), tendWounds(hit(fresh(), 'torso', 50)), hit(fresh(), 'torso', 50, 'burn')]) {
      expect(getHoursUntilBleedOut(s, cfg)).toBeNull();
      expect(isBleedOutImminent(s, cfg)).toBe(false);
    }
  });

  it('hours = (maxBloodLoss − bloodLoss) / bleed rate', () => {
    const s = { ...hit(fresh(), 'torso', 50), bloodLoss: 300 };
    const rate = getBleedRatePerHour(s, cfg);
    expect(getHoursUntilBleedOut(s, cfg)).toBeCloseTo((cfg.blood.maxBloodLoss - 300) / rate, 9);
  });

  it('imminent iff hours <= stabilize.imminentBleedOutHours (boundary inclusive)', () => {
    const wound = hit(fresh(), 'torso', 50);
    const rate = getBleedRatePerHour(wound, cfg);
    const at = (hours: number): HealthState => ({ ...wound, bloodLoss: cfg.blood.maxBloodLoss - rate * hours });
    const limit = cfg.stabilize.imminentBleedOutHours;
    expect(isBleedOutImminent(at(limit * 2), cfg)).toBe(false);
    expect(isBleedOutImminent(at(limit), cfg)).toBe(true);
    expect(isBleedOutImminent(at(limit / 2), cfg)).toBe(true);
  });
});
