/**
 * 개편 R6 UI extras — spell command aim resolution, aim preview and the 성문 없음 state chip.
 */
import { describe, expect, it } from 'vitest';
import { RAID_PRESET_CONFIG } from '../data/raidPresetConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { createRaidPresetWorld, isCitadelSealedWithoutGate, stepWorld } from '../sim/world';
import { aimPreviewModel, spellCommand } from './combatHud';
import { spellCardModels } from './combatScreen';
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
    // A building-layer change raises the derived-cache flags (MAP-71 / construction), so the cache is not trusted
    // until the next stage-2a rebuild.
    const dirtyFlags = { ...PRESET.map.dirtyFlags, power: true, safeZone: true };
    const noGate = { ...PRESET, map: { ...PRESET.map, dirtyFlags, structures: { ...PRESET.map.structures, building } } };
    expect(isCitadelSealedWithoutGate(noGate, cfg)).toBe(true);
    expect(citadelGateWarningChip(noGate, cfg)?.level).toBe('yellow');
  });

  it('review B-6 (ARCH-09): with clean flags the chip reads the derived WLD-230 cache (no per-render flood fill)', () => {
    expect(PRESET.fortCache).toBeDefined();
    expect(PRESET.fortCache?.citadelSealed).toBe(true);
    // A cache that says "sealed without gate" is returned as-is: the chip did not recompute the map.
    const cached = { ...PRESET, fortCache: { ...PRESET.fortCache!, citadelSealedWithoutGate: true } };
    expect(citadelGateWarningChip(cached, cfg)?.level).toBe('yellow');
  });
});

describe('R6 review B-1 / B-3 / B-7 — preset platform, rampart-only pulse origins, no-platform cards', () => {
  it('the preset ring is wired to the battery net, so it is a spell platform', () => {
    expect(PRESET.fortCache?.poweredTiles.length).toBeGreaterThan(0);
    expect(PRESET.fortCache?.poweredRampartTiles.length).toBeGreaterThan(0);
    const gateTiles = PRESET.map.structures.building.flatMap((k, i) => (k === 'gateWood' ? [i] : []));
    for (const g of gateTiles) expect(PRESET.fortCache?.poweredRampartTiles).not.toContain(g);
  });

  it('rampartPulse tapped on a gate snaps to a rampart segment (never the gate), so the world accepts it', () => {
    const gate = PRESET.map.structures.building.findIndex((k) => k === 'gateWood');
    const w = PRESET.map.width;
    const cmd = spellCommand(PRESET, cfg, 'rampartPulse', { x: gate % w, y: Math.floor(gate / w) }, 3);
    if (cmd.type !== 'activateSpell') throw new Error('expected activateSpell');
    expect(cmd.aim.tile).not.toBeNull();
    expect(cmd.aim.segment?.length).toBeGreaterThan(0);
    for (const t of cmd.aim.segment ?? []) expect(PRESET.map.structures.building[t]).toBe('rampartWood');
    const res = stepWorld(PRESET, [cmd], cfg);
    expect(res.events.some((e) => e.kind === 'commandRejected')).toBe(false);
    expect(res.events.some((e) => e.kind === 'baseSupportUsed')).toBe(true);
  });

  it('no powered rampart / gate: the three cards are noFortPower and the aim preview is unavailable', () => {
    const fortCache = { ...PRESET.fortCache!, poweredTiles: [], poweredRampartTiles: [] };
    const bare = { ...PRESET, fortCache };
    expect(spellCardModels(bare, cfg).map((c) => c.state)).toEqual(['noFortPower', 'noFortPower', 'noFortPower']);
    expect(aimPreviewModel(bare, 'empPulse', cfg)?.available).toBe(false);
    // with the platform the preset cards are ready (enough 🔋)
    expect(spellCardModels(PRESET, cfg).map((c) => c.state)).toEqual(['ready', 'ready', 'ready']);
  });
});
