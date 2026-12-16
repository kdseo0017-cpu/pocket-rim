/** CMB-13 / CMB-17 ① — three-band base accuracy, shot blocker, nominal hit chance p (PR-W3-1 1B RED). */
import { describe, expect, it } from 'vitest';
import { computeHitChance, getBaseHitChance, getShotBlocker } from './index';
import type { CombatConfig, HitChanceInput, SmokeArea } from './types';
import { WEAPON_IDS } from './types';
import { cfg, gridFingerprint, hcfg, makeGrid, openGrid, shooter, tileAt } from './testHelpers';

const W = 40;
const t = (x: number, y = 0): number => tileAt(W, x, y);
const d0 = cfg.pointBlankMaxTiles;
const lerp = (a: number, b: number, u: number): number => a + (b - a) * u;
const skill = (level: number): number => (level - cfg.accuracy.skillBaselineLevel) * cfg.accuracy.skillAccuracyPerLevel;

describe('CMB-13 ① getBaseHitChance — three anchors, linear between them', () => {
  it('pointBlank up to D0, near at nearTiles, far at the range end (every weapon reaching past D0)', () => {
    for (const w of WEAPON_IDS) {
      const s = cfg.weapons[w];
      expect(getBaseHitChance(w, 0, cfg), w).toBe(s.accuracy.pointBlank);
      expect(getBaseHitChance(w, Math.min(1, s.rangeTiles), cfg), w).toBe(s.accuracy.pointBlank);
      if (s.rangeTiles <= d0) continue;
      expect(getBaseHitChance(w, d0, cfg), w).toBe(s.accuracy.pointBlank);
      expect(getBaseHitChance(w, s.accuracy.nearTiles, cfg), w).toBeCloseTo(s.accuracy.near, 12);
      expect(getBaseHitChance(w, s.rangeTiles, cfg), w).toBeCloseTo(s.accuracy.far, 12);
    }
  });

  it('linear inside each band (hunting rifle rises 0.375 → 0.75, smg falls 0.75 → 0.45)', () => {
    const rifle = cfg.weapons.huntingRifle.accuracy;
    const midNear = (d0 + rifle.nearTiles) / 2;
    expect(getBaseHitChance('huntingRifle', midNear, cfg)).toBeCloseTo(lerp(rifle.pointBlank, rifle.near, 0.5), 12);
    const q = d0 + (rifle.nearTiles - d0) * 0.25;
    expect(getBaseHitChance('huntingRifle', q, cfg)).toBeCloseTo(lerp(rifle.pointBlank, rifle.near, 0.25), 12);
    const smg = cfg.weapons.smg;
    const midFar = (smg.accuracy.nearTiles + smg.rangeTiles) / 2;
    expect(getBaseHitChance('smg', midFar, cfg)).toBeCloseTo(lerp(smg.accuracy.near, smg.accuracy.far, 0.5), 12);
    const carbine = cfg.weapons.carbine;
    const u = (11.5 - carbine.accuracy.nearTiles) / (carbine.rangeTiles - carbine.accuracy.nearTiles);
    expect(getBaseHitChance('carbine', 11.5, cfg)).toBeCloseTo(lerp(carbine.accuracy.near, carbine.accuracy.far, u), 12);
  });

  it('a weapon whose range is within D0 (emergency strike) is always pointBlank', () => {
    const e = cfg.weapons.emergencyStrike;
    expect(e.rangeTiles).toBeLessThanOrEqual(d0);
    for (const d of [0, 1, Math.SQRT2, e.rangeTiles]) expect(getBaseHitChance('emergencyStrike', d, cfg)).toBe(e.accuracy.pointBlank);
  });

  it('reads the anchors from the config', () => {
    const tuned: CombatConfig = {
      ...cfg,
      weapons: { ...cfg.weapons, pistol: { ...cfg.weapons.pistol, accuracy: { pointBlank: 1, near: 0.5, nearTiles: 4, far: 0.1 } } },
    };
    expect(getBaseHitChance('pistol', 3, tuned)).toBeCloseTo(0.75, 12);
    expect(getBaseHitChance('pistol', tuned.weapons.pistol.rangeTiles, tuned)).toBeCloseTo(0.1, 12);
  });
});

describe('CMB-17 ① getShotBlocker', () => {
  const grid = makeGrid(['.'.repeat(W), '.'.repeat(10) + 'W' + '.'.repeat(W - 11)]);

  it('range is inclusive; beyond → outOfRange (checked before line of sight)', () => {
    const r = cfg.weapons.pistol.rangeTiles;
    expect(getShotBlocker(grid, t(0), t(r), 'pistol', cfg)).toBeNull();
    expect(getShotBlocker(grid, t(0), t(r + 1), 'pistol', cfg)).toBe('outOfRange');
    expect(getShotBlocker(grid, t(0, 1), t(r + 1, 1), 'pistol', cfg)).toBe('outOfRange');
  });

  it('a wall in between → noLineOfSight', () => {
    expect(getShotBlocker(grid, t(0, 1), t(12, 1), 'pistol', cfg)).toBe('noLineOfSight');
    expect(getShotBlocker(grid, t(0, 1), t(9, 1), 'pistol', cfg)).toBeNull();
  });

  it('emergency strike reaches the 8 neighbours only', () => {
    const g = openGrid(W, 3);
    expect(getShotBlocker(g, tileAt(W, 5, 1), tileAt(W, 6, 2), 'emergencyStrike', cfg)).toBeNull();
    expect(getShotBlocker(g, tileAt(W, 5, 1), tileAt(W, 5, 0), 'emergencyStrike', cfg)).toBeNull();
    expect(getShotBlocker(g, tileAt(W, 5, 1), tileAt(W, 7, 1), 'emergencyStrike', cfg)).toBe('outOfRange');
  });
});

describe('CMB-13 computeHitChance — (base + skill − injury) × platform × smoke × disruption, clamped', () => {
  const grid = makeGrid(['.'.repeat(W), '.....P' + '.'.repeat(W - 6)]);
  const near = cfg.weapons.pistol.accuracy.nearTiles;
  const input = (patch: Partial<HitChanceInput> = {}): HitChanceInput => ({
    shooter: shooter({ tile: t(0) }),
    targetTile: t(near),
    grid,
    smokeAreas: [],
    tick: 0,
    ...patch,
  });

  it('baseline level, no modifiers → base(d)', () => {
    expect(computeHitChance(input(), cfg)).toBeCloseTo(cfg.weapons.pistol.accuracy.near, 12);
  });

  it('skill adds %p per level above / below the baseline; the emergency strike ignores it', () => {
    for (const level of [0, 3, 8, 10]) {
      expect(computeHitChance(input({ shooter: shooter({ tile: t(0), shootingLevel: level }) }), cfg), `lv ${level}`).toBeCloseTo(
        cfg.weapons.pistol.accuracy.near + skill(level),
        12,
      );
    }
    const strike = shooter({ tile: t(0), weapon: 'emergencyStrike', shootingLevel: 12 });
    expect(computeHitChance(input({ shooter: strike, targetTile: t(1) }), cfg)).toBe(cfg.weapons.emergencyStrike.accuracy.pointBlank);
  });

  it('multipliers: platform (1 + bonus), smoke, disruption — multiplicative after the skill − injury sum (overhaul R1)', () => {
    const level = 3;
    const base = cfg.weapons.pistol.accuracy.near + skill(level);
    const onPlatform = shooter({ tile: tileAt(W, 5, 1), shootingLevel: level });
    const targetTile = tileAt(W, 5 + near, 1);
    expect(base * (1 + cfg.cover.platformAccuracyBonus)).toBeLessThan(1);
    expect(computeHitChance(input({ shooter: onPlatform, targetTile }), cfg)).toBeCloseTo(
      base * (1 + cfg.cover.platformAccuracyBonus),
      12,
    );
    const smoke: SmokeArea = { center: t(near), radius: 1, expiresAtTick: 10 };
    const injury = hcfg.severeInjury.effect.vision.accuracy;
    const s = shooter({ tile: t(0), shootingLevel: level, injuryAccuracyPenalty: injury, disrupted: true });
    expect(computeHitChance(input({ shooter: s, smokeAreas: [smoke] }), cfg)).toBeCloseTo(
      (base - injury) * (1 - cfg.smoke.intoSmokeAccuracyPenalty) * (1 - cfg.support.disruption.accuracyPenalty),
      12,
    );
    // Smoke expired at tick 10.
    expect(computeHitChance(input({ shooter: s, smokeAreas: [smoke], tick: 10 }), cfg)).toBeCloseTo(
      (base - injury) * (1 - cfg.support.disruption.accuracyPenalty),
      12,
    );
  });

  it('CMB-13 overhaul R1: the vision injury is an additive %p penalty, applied to the emergency strike too', () => {
    const injury = hcfg.severeInjury.effect.vision.accuracy;
    const pistol = shooter({ tile: t(0), shootingLevel: cfg.accuracy.skillBaselineLevel });
    const hurt = shooter({ tile: t(0), shootingLevel: cfg.accuracy.skillBaselineLevel, injuryAccuracyPenalty: injury });
    expect(computeHitChance(input({ shooter: hurt }), cfg)).toBeCloseTo(
      computeHitChance(input({ shooter: pistol }), cfg) - injury,
      12,
    );
    const strike = shooter({ tile: t(0), weapon: 'emergencyStrike' });
    const strikeHurt = shooter({ tile: t(0), weapon: 'emergencyStrike', injuryAccuracyPenalty: injury });
    const strikeIn = { ...input({ shooter: strike }), targetTile: t(1) };
    const strikeHurtIn = { ...input({ shooter: strikeHurt }), targetTile: t(1) };
    expect(computeHitChance(strikeHurtIn, cfg)).toBeCloseTo(
      Math.max(0, computeHitChance(strikeIn, cfg) - injury),
      12,
    );
  });

  it('CMB-13: the injury penalty is clamped like everything else (never below 0)', () => {
    const s = shooter({ tile: t(0), injuryAccuracyPenalty: 5 });
    expect(computeHitChance(input({ shooter: s }), cfg)).toBe(0);
  });

  it('clamped to [0, 1]', () => {
    const lv12 = shooter({ tile: t(0), weapon: 'carbine', shootingLevel: 12 });
    expect(computeHitChance(input({ shooter: lv12, targetTile: t(1) }), cfg)).toBe(1);
    const harsh: CombatConfig = { ...cfg, accuracy: { ...cfg.accuracy, skillAccuracyPerLevel: 0.5 } };
    expect(computeHitChance(input({ shooter: shooter({ tile: t(0), shootingLevel: 0 }) }), harsh)).toBe(0);
  });

  it('0 when the shot is blocked (out of range or no line of sight)', () => {
    const r = cfg.weapons.pistol.rangeTiles;
    expect(computeHitChance(input({ targetTile: t(r + 1) }), cfg)).toBe(0);
    const walled = makeGrid(['..W' + '.'.repeat(W - 3)]);
    expect(computeHitChance(input({ grid: walled }), cfg)).toBe(0);
  });

  it('cover does not change p (cover acts on part weights and damage — CMB-16 / CMB-20)', () => {
    const covered = makeGrid([`${'.'.repeat(near - 1)}B${'.'.repeat(W - near)}`]);
    expect(computeHitChance(input({ grid: covered }), cfg)).toBeCloseTo(computeHitChance(input({ grid: openGrid(W, 1) }), cfg), 12);
  });

  it('never mutates its input', () => {
    const i = input({ smokeAreas: [{ center: t(near), radius: 1, expiresAtTick: 10 }] });
    const before = JSON.stringify({ ...i, grid: gridFingerprint(i.grid) });
    computeHitChance(i, cfg);
    expect(JSON.stringify({ ...i, grid: gridFingerprint(i.grid) })).toBe(before);
  });
});
