/**
 * 개편 R1 one-line colonist health (docs/spec/health.md HLT-40·42·43·52): `HP n` (+ 출혈 중) (+ 중상 이름), or while
 * incapacitated "행동불능 · 출혈 악화 중" / "행동불능 · 회복 중 n%" instead of a negative HP.
 *
 * Pure (ARCH-01 / ARCH-17): no input mutation, no clocks; numbers from `config`, text from the KO catalog.
 */

import { getDownRecoveryProgress } from '../sim/health';
import type { HealthConfig, HealthState } from '../sim/health';
import type { LifeState } from '../sim/world/types';
import { formatTemplate } from './hudModel';
import { KO } from './i18n/ko';

export type HealthLineTone = 'ok' | 'bleeding' | 'down';

export interface HealthLineModel {
  /** The whole line, parts joined with ' · '. */
  readonly text: string;
  /** Bar fill 0..1: active = hp / maxHp, incapacitated = getDownRecoveryProgress (HLT-52). */
  readonly ratio: number;
  /** Bar colour: down (incapacitated) > bleeding (bleed > 0) > ok. */
  readonly tone: HealthLineTone;
}

export function healthLineModel(health: HealthState, life: LifeState, config: HealthConfig): HealthLineModel {
  const bleeding = health.bleedRatePerHour > 0;
  const injury = health.severeInjury === null ? [] : [KO.severeInjuries[health.severeInjury]];
  if (life === 'incapacitated') {
    const progress = getDownRecoveryProgress(health, config);
    const head = bleeding
      ? KO.healthLine.downBleeding
      : formatTemplate(KO.healthLine.downRecovering, { pct: Math.floor(progress * 100) });
    return { text: [head, ...injury].join(' · '), ratio: progress, tone: 'down' };
  }
  const hpText = formatTemplate(KO.healthLine.hp, { hp: Math.ceil(health.hp) });
  const parts = [hpText, ...(bleeding ? [KO.healthLine.bleeding] : []), ...injury];
  return {
    text: parts.join(' · '),
    ratio: Math.min(1, Math.max(0, health.hp / config.maxHp)),
    tone: bleeding ? 'bleeding' : 'ok',
  };
}
