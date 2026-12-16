/**
 * 개편 R1 one-line colonist health (docs/spec/health.md HLT-40·42·43·52; operator brief "HP 수치/바 + 출혈 중 + 중상 이름,
 * 다운 시 음수 HP 대신 행동불능 · 출혈 악화 중 / 회복 중 n%"). Expected values derive from config and the KO catalog.
 */
import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../data/worldConfig';
import { createHealthState, getDownRecoveryProgress } from '../sim/health';
import type { HealthState } from '../sim/health';
import { healthLineModel } from './healthLine';
import { formatTemplate } from './hudModel';
import { KO } from './i18n/ko';

const hc = SIM_CONFIG.health;
const base = createHealthState(hc);
const at = (patch: Partial<HealthState>): HealthState => ({ ...base, ...patch });

describe('개편 R1 healthLineModel', () => {
  it('healthy active colonist: "HP n", full green bar', () => {
    expect(healthLineModel(base, 'active', hc)).toEqual({
      text: formatTemplate(KO.healthLine.hp, { hp: hc.maxHp }),
      ratio: 1,
      tone: 'ok',
    });
  });

  it('active + bleeding + severe injury: "HP n · 출혈 중 · 중상" (fractional hp rounds up), ratio = hp / maxHp', () => {
    const hp = hc.maxHp * 0.25 + 0.4;
    const m = healthLineModel(at({ hp, bleedRatePerHour: 3, severeInjury: 'leg' }), 'active', hc);
    expect(m.text).toBe(
      [formatTemplate(KO.healthLine.hp, { hp: Math.ceil(hp) }), KO.healthLine.bleeding, KO.severeInjuries.leg].join(' · '),
    );
    expect(m.ratio).toBeCloseTo(hp / hc.maxHp, 12);
    expect(m.tone).toBe('bleeding');
  });

  it('downed and bleeding: "행동불능 · 출혈 악화 중" (no negative HP), bar = recovery progress', () => {
    const health = at({ hp: hc.minHp / 2, bleedRatePerHour: 6, severeInjury: 'rib' });
    const m = healthLineModel(health, 'incapacitated', hc);
    expect(m.text).toBe(`${KO.healthLine.downBleeding} · ${KO.severeInjuries.rib}`);
    expect(m.text).not.toMatch(/-\d/);
    expect(m.ratio).toBe(getDownRecoveryProgress(health, hc));
    expect(m.tone).toBe('down');
  });

  it('downed, bleeding stopped: "행동불능 · 회복 중 n%" with n = floor(progress × 100)', () => {
    const health = at({ hp: hc.minHp / 2 });
    const progress = getDownRecoveryProgress(health, hc);
    expect(healthLineModel(health, 'incapacitated', hc)).toEqual({
      text: formatTemplate(KO.healthLine.downRecovering, { pct: Math.floor(progress * 100) }),
      ratio: progress,
      tone: 'down',
    });
    expect(healthLineModel(at({ hp: hc.minHp }), 'incapacitated', hc).text).toBe(
      formatTemplate(KO.healthLine.downRecovering, { pct: 0 }),
    );
  });

  it('is pure: the input state is not mutated', () => {
    const health = Object.freeze(at({ hp: 12, bleedRatePerHour: 2, severeInjury: 'deepBurn' }));
    expect(() => healthLineModel(health, 'active', hc)).not.toThrow();
    expect(health.hp).toBe(12);
  });
});
