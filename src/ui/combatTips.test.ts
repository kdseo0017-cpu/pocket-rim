/**
 * PR-W3-3B two-layer tooltip layer 2: the number lines built from the detail models (catalog templates, config numbers).
 */
import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../data/worldConfig';
import { RAID_PRESET_CONFIG } from '../data/raidPresetConfig';
import { createRaidPresetWorld } from '../sim/world';
import { ammoTipDetail, pulseTipDetail } from './combatHud';
import { combatTipLines } from './hud/combatTips';
import { formatTemplate } from './hudModel';
import { KO } from './i18n/ko';

const cfg = SIM_CONFIG;
const t = KO.combat.texts;
const PRESET = createRaidPresetWorld(cfg, RAID_PRESET_CONFIG);

describe('PR-W3-3B combatTipLines', () => {
  it('pulse: cost · radius · cooldown, then the disruption', () => {
    const d = pulseTipDetail('weakPulse', cfg);
    if (d.kind !== 'pulse') throw new Error('pulse');
    expect(combatTipLines(d)).toEqual([
      formatTemplate(t.tipPulse, { cost: d.cost, r: d.radius, cd: d.cooldownSeconds }),
      formatTemplate(t.tipDisrupt, { d: d.disruptSeconds, pct: d.accuracyPenaltyPct }),
    ]);
  });

  it('ammo: multipliers; the disruption line only for an on-hit disrupting kind; stock or unlimited', () => {
    const std = combatTipLines(ammoTipDetail('standard', PRESET, cfg));
    expect(std).toHaveLength(2);
    expect(std[1]).toBe(t.tipAmmoUnlimited);
    const emp = ammoTipDetail('emp', PRESET, cfg);
    if (emp.kind !== 'ammo') throw new Error('ammo');
    const lines = combatTipLines(emp);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(formatTemplate(t.tipAmmo, { mult: emp.damageMultiplier, pen: emp.penetrationPct }));
    expect(lines[1]).toBe(formatTemplate(t.tipDisrupt, { d: emp.disruptSeconds, pct: emp.accuracyPenaltyPct }));
    expect(lines[2]).toBe(formatTemplate(t.tipAmmoStock, { n: RAID_PRESET_CONFIG.ammoStock.emp ?? 0 }));
  });

  it('muster: both estimates (gear swap seconds in the standard line) + evacuation; none → the no-deploy line', () => {
    expect(combatTipLines({ kind: 'muster', swapSeconds: 2, standardSeconds: 25, emergencySeconds: 23 })).toEqual([
      formatTemplate(t.tipMusterStandard, { swap: 2, s: 25 }),
      formatTemplate(t.tipMusterEmergency, { s: 23 }),
      t.tipMusterEvacuate,
    ]);
    expect(combatTipLines({ kind: 'muster', swapSeconds: 2, standardSeconds: null, emergencySeconds: null })).toEqual([
      t.tipMusterNone,
      t.tipMusterEvacuate,
    ]);
  });
});
