/** CMB-31~35 — remaining eHP, wave morale / retreat, commander kills, auto mop-up, raid outcome (PR-W3-1 1B RED). */
import { describe, expect, it } from 'vitest';
import { applyDamage, createHealthState, getPainPoints, scaleHealthConfig } from '../health';
import {
  createWaveMorale,
  decideRaidOutcome,
  evaluateWaveMorale,
  getRemainingEhp,
  recordCommanderKill,
  shouldAutoMopUp,
} from './index';
import type { EnemyKindId, WaveMoraleState } from './types';
import { cfg, hcfg } from './testHelpers';

const ehp = cfg.enemies.raiderAssault.baseEhp;
const extreme = hcfg.pain.thresholds.extreme;

describe('CMB-31 getRemainingEhp — baseEhp × (1 − pain / extreme), 0 when dead', () => {
  it('full health → baseEhp; dead → 0', () => {
    const full = createHealthState(hcfg);
    expect(getRemainingEhp(full, true, ehp, hcfg)).toBe(ehp);
    expect(getRemainingEhp(full, false, ehp, hcfg)).toBe(0);
  });

  it('pain progress lowers it linearly and it never goes below 0', () => {
    const hurt = applyDamage(createHealthState(hcfg), 'arm', 20, [], hcfg);
    const pain = getPainPoints(hurt, hcfg);
    expect(pain).toBeGreaterThan(0);
    expect(pain).toBeLessThan(extreme);
    expect(getRemainingEhp(hurt, true, ehp, hcfg)).toBeCloseTo(ehp * (1 - pain / extreme), 12);
    let wrecked = createHealthState(hcfg);
    for (const part of ['arm', 'leg', 'torso'] as const) wrecked = applyDamage(wrecked, part, hcfg.parts[part].maxHp - 1, [], hcfg);
    expect(getPainPoints(wrecked, hcfg)).toBeGreaterThan(extreme);
    expect(getRemainingEhp(wrecked, true, ehp, hcfg)).toBe(0);
  });

  it('a scaled enemy uses its own (scaled) thresholds', () => {
    const heavy = scaleHealthConfig(hcfg, hcfg.enemyScaling.heavyRaider);
    const hurt = applyDamage(createHealthState(heavy), 'arm', 20, [], heavy);
    const pain = getPainPoints(hurt, heavy);
    expect(getRemainingEhp(hurt, true, ehp, heavy)).toBeCloseTo(ehp * (1 - pain / heavy.pain.thresholds.extreme), 12);
    expect(getRemainingEhp(hurt, true, ehp, heavy)).toBeGreaterThan(getRemainingEhp(applyDamage(createHealthState(hcfg), 'arm', 20, [], hcfg), true, ehp, hcfg));
  });
});

describe('CMB-32 createWaveMorale / evaluateWaveMorale', () => {
  const kinds: readonly EnemyKindId[] = ['raiderAssault', 'raiderShooter', 'raiderSupport', 'raiderCommander'];
  const initial = kinds.reduce((sum, k) => sum + cfg.enemies[k].baseEhp, 0);
  const morale = createWaveMorale(4, kinds, cfg);

  it('initial power = Σ baseEhp, no kills, not retreating', () => {
    expect(morale).toEqual({ raidId: 4, initialPower: initial, commanderKillIds: [], retreatTriggered: false });
    expect(createWaveMorale(1, [], cfg).initialPower).toBe(0);
  });

  it('casualty loss = 1 − power / initial; retreat at >= retreatMoraleLoss', () => {
    const fresh = evaluateWaveMorale(morale, initial, cfg);
    expect(fresh).toEqual({ morale, casualtyLoss: 0, commanderLoss: 0, moraleLoss: 0, shouldRetreat: false });
    const atLine = evaluateWaveMorale(morale, initial * (1 - cfg.morale.retreatMoraleLoss), cfg);
    expect(atLine.casualtyLoss).toBeCloseTo(cfg.morale.retreatMoraleLoss, 12);
    expect(atLine.shouldRetreat).toBe(true);
    expect(atLine.morale).toEqual({ ...morale, retreatTriggered: true });
    const above = evaluateWaveMorale(morale, initial * (1 - cfg.morale.retreatMoraleLoss) + 1, cfg);
    expect(above.shouldRetreat).toBe(false);
    expect(above.morale).toEqual(morale);
  });

  it('each killed commander adds commanderKillMoraleLoss (%p) in the same evaluation; capped at 1', () => {
    const killed: WaveMoraleState = { ...morale, commanderKillIds: ['cmd'] };
    // Casualties alone stay below the line; with the commander they pass it in one evaluation (combat.md §4-3).
    const power = initial * (1 - (cfg.morale.retreatMoraleLoss - cfg.morale.commanderKillMoraleLoss)) - 1;
    const casualty = 1 - power / initial;
    const out = evaluateWaveMorale(killed, power, cfg);
    expect(out.casualtyLoss).toBeCloseTo(casualty, 12);
    expect(out.commanderLoss).toBe(cfg.morale.commanderKillMoraleLoss);
    expect(out.moraleLoss).toBeCloseTo(casualty + cfg.morale.commanderKillMoraleLoss, 12);
    expect(out.shouldRetreat).toBe(true);
    expect(evaluateWaveMorale(morale, power, cfg).shouldRetreat).toBe(false);
    const two: WaveMoraleState = { ...morale, commanderKillIds: ['a', 'b'] };
    expect(evaluateWaveMorale(two, 0, cfg).moraleLoss).toBe(1);
    expect(evaluateWaveMorale(two, initial, cfg).commanderLoss).toBeCloseTo(2 * cfg.morale.commanderKillMoraleLoss, 12);
  });

  it('retreat is sticky; zero initial power gives no casualty loss', () => {
    const retreating: WaveMoraleState = { ...morale, retreatTriggered: true };
    const out = evaluateWaveMorale(retreating, initial, cfg);
    expect(out.shouldRetreat).toBe(false);
    expect(out.morale.retreatTriggered).toBe(true);
    const empty = createWaveMorale(2, [], cfg);
    expect(evaluateWaveMorale(empty, 0, cfg).casualtyLoss).toBe(0);
  });

  it('never mutates the morale state', () => {
    const before = JSON.stringify(morale);
    evaluateWaveMorale(morale, 0, cfg);
    expect(JSON.stringify(morale)).toBe(before);
  });
});

describe('CMB-33 recordCommanderKill', () => {
  const morale = createWaveMorale(9, ['raiderCommander', 'raiderAssault'], cfg);

  it('records a commander once and emits commanderKilled', () => {
    const first = recordCommanderKill(morale, 'cmd-1', 'raiderCommander', cfg);
    expect(first.morale).toEqual({ ...morale, commanderKillIds: ['cmd-1'] });
    expect(first.event).toEqual({
      kind: 'commanderKilled',
      payload: { raidId: 9, enemyId: 'cmd-1', moraleLossAdded: cfg.morale.commanderKillMoraleLoss },
    });
    const again = recordCommanderKill(first.morale, 'cmd-1', 'raiderCommander', cfg);
    expect(again.morale).toEqual(first.morale);
    expect(again.event).toBeNull();
    const second = recordCommanderKill(first.morale, 'cmd-2', 'raiderCommander', cfg);
    expect(second.morale.commanderKillIds).toEqual(['cmd-1', 'cmd-2']);
  });

  it('non-commander kinds change nothing (decided by the roster flag)', () => {
    const out = recordCommanderKill(morale, 'a-1', 'raiderAssault', cfg);
    expect(out.morale).toEqual(morale);
    expect(out.event).toBeNull();
    const flipped = { ...cfg, enemies: { ...cfg.enemies, raiderAssault: { ...cfg.enemies.raiderAssault, commander: true } } };
    expect(recordCommanderKill(morale, 'a-1', 'raiderAssault', flipped).morale.commanderKillIds).toEqual(['a-1']);
    expect(JSON.stringify(morale)).toBe(JSON.stringify(createWaveMorale(9, ['raiderCommander', 'raiderAssault'], cfg)));
  });
});

describe('CMB-34 shouldAutoMopUp', () => {
  const line = (n: number): number => n * cfg.morale.colonistBaseEhp * cfg.morale.mopUpPowerRatio;

  it('strictly below actionable × colonistBaseEhp × ratio; never with 0 actionable colonists', () => {
    expect(shouldAutoMopUp(line(3) - 0.001, 3, cfg)).toBe(true);
    expect(shouldAutoMopUp(line(3), 3, cfg)).toBe(false);
    expect(shouldAutoMopUp(0, 0, cfg)).toBe(false);
    expect(shouldAutoMopUp(0, 1, cfg)).toBe(true);
  });
});

describe('CMB-35 decideRaidOutcome', () => {
  const morale = createWaveMorale(12, ['raiderShooter'], cfg);

  it('retreated > moppedUp > repelled, with a raidEnded draft', () => {
    const retreated = { ...morale, retreatTriggered: true };
    expect(decideRaidOutcome(retreated, true)).toEqual({
      outcome: 'retreated',
      event: { kind: 'raidEnded', payload: { raidId: 12, outcome: 'retreated' } },
    });
    expect(decideRaidOutcome(morale, true)).toEqual({
      outcome: 'moppedUp',
      event: { kind: 'raidEnded', payload: { raidId: 12, outcome: 'moppedUp' } },
    });
    expect(decideRaidOutcome(morale, false).outcome).toBe('repelled');
  });
});
