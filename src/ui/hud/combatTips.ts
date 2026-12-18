import { formatTemplate } from '../hudModel';
import { KO } from '../i18n/ko';
import type { CombatTipDetail } from '../types/combat';

/** Up to two decimals, trailing zeros dropped (0.55 → "0.55", 1.5 → "1.5", 3 → "3"). */
function num(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/** PR-W3-3B layer-2 lines of a two-layer combat tooltip (catalog templates, numbers from the detail model). */
export function combatTipLines(detail: CombatTipDetail): string[] {
  const t = KO.combat.texts;
  switch (detail.kind) {
    case 'muster': {
      // 개편 R5: one [전투 소집] line (the emergency line is gone with ORD-37).
      if (detail.seconds === null) return [t.tipMusterNone, t.tipMusterEvacuate];
      return [formatTemplate(t.tipMusterGo, { swap: num(detail.swapSeconds), s: detail.seconds }), t.tipMusterEvacuate];
    }
    case 'pulse':
      return [
        formatTemplate(t.tipPulse, { cost: detail.cost, r: detail.radius, cd: num(detail.cooldownSeconds) }),
        formatTemplate(t.tipDisrupt, { d: num(detail.disruptSeconds), pct: detail.accuracyPenaltyPct }),
      ];
    case 'ammo': {
      const lines = [formatTemplate(t.tipAmmo, { mult: num(detail.damageMultiplier), pen: detail.penetrationPct })];
      if (detail.disruptSeconds > 0) {
        lines.push(formatTemplate(t.tipDisrupt, { d: num(detail.disruptSeconds), pct: detail.accuracyPenaltyPct }));
      }
      lines.push(detail.stock === null ? t.tipAmmoUnlimited : formatTemplate(t.tipAmmoStock, { n: detail.stock }));
      return lines;
    }
  }
}
