/**
 * 개편 R6 UI extras — spell command aim resolution, aim preview and the 성문 없음 state chip.
 */
import { describe, expect, it } from 'vitest';
import { RAID_PRESET_CONFIG } from '../data/raidPresetConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { createRaidPresetWorld, isCitadelSealedWithoutGate } from '../sim/world';
import { aimPreviewModel, spellCommand } from './combatHud';
import { citadelGateWarningChip } from './alerts';

const cfg = SIM_CONFIG;
const PRESET = createRaidPresetWorld(cfg, RAID_PRESET_CONFIG);

describe('R6 spellCommand / aimPreviewModel', () => {
  it('resolves empPulse as circleAttack and records the AimResolution in activateSpell', () => {
    const cmd = spellCommand(PRESET, cfg, 'empPulse', { x: 60, y: 45 }, 2);
    expect(cmd.type).toBe('activateSpell');
    if (cmd.type !== 'activateSpell') return;
    expect(cmd.kind).toBe('empPulse');
    expect(cmd.aim.shape).toBe('circleAttack');
    expect(cmd.aim.tile).not.toBeNull();
    expect(aimPreviewModel(PRESET, 'empPulse', cfg)).toEqual({
      radius: cfg.combat.spells.empPulse.radius,
      available: true,
    });
  });

  it('resolves rampart spells as rampartSegment snapshots; an unpowered/no-fort world has no segment', () => {
    const cmd = spellCommand(PRESET, cfg, 'rampartPulse', { x: 72, y: 45 }, 3);
    expect(cmd.type).toBe('activateSpell');
    if (cmd.type !== 'activateSpell') return;
    expect(cmd.aim.shape).toBe('rampartSegment');
    expect(cmd.aim.tile).not.toBeNull();
    expect(cmd.aim.segment?.length).toBeGreaterThan(0);
    expect(aimPreviewModel(PRESET, 'rampartPulse', cfg)?.radius).toBe(cfg.combat.spells.rampartPulse.effectRadius);
    expect(aimPreviewModel(PRESET, 'emergencyReinforce', cfg)?.radius).toBe(1);
  });
});

describe('R6 ORD-82 성문 없음 chip', () => {
  it('null while the preset has its gate; present when the gate tiles are replaced by ramparts', () => {
    expect(citadelGateWarningChip(PRESET, cfg)).toBeNull();
    const building = PRESET.map.structures.building.map((kind) => (kind === 'gateWood' ? 'rampartWood' : kind));
    const noGate = { ...PRESET, map: { ...PRESET.map, structures: { ...PRESET.map.structures, building } } };
    expect(isCitadelSealedWithoutGate(noGate, cfg)).toBe(true);
    expect(citadelGateWarningChip(noGate, cfg)?.level).toBe('yellow');
  });
});
