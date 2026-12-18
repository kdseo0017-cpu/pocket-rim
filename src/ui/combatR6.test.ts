/**
 * 개편 R6 UI models — three real spell cards (empPulse / rampartPulse / emergencyReinforce) and [엄폐] card state
 * (1B RED tests).
 */
import { describe, expect, it } from 'vitest';
import { RAID_PRESET_CONFIG } from '../data/raidPresetConfig';
import { VIEW_CONFIG } from '../data/viewConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { writePowerSlots } from '../sim/power';
import { createRaidPresetWorld, stepWorld } from '../sim/world';
import type { WorldState } from '../sim/world/types';
import { heroCommand } from './combatHud';
import { colonistCardModels, SPELL_CARD_PULSES, spellCardForPulse, spellCardModels } from './combatScreen';

const cfg = SIM_CONFIG;
const PRESET = createRaidPresetWorld(cfg, RAID_PRESET_CONFIG);
const MUSTERED = stepWorld(stepWorld(PRESET, [], cfg).world, [heroCommand('muster')], cfg).world;

function withBatteries(world: WorldState, stored: number): WorldState {
  const buildingsById = { ...world.map.buildingsById };
  for (const b of Object.values(buildingsById)) if (b.kind === 'battery') buildingsById[b.id] = writePowerSlots(b, { stored });
  return { ...world, map: { ...world.map, buildingsById } };
}

describe('R6 spell cards', () => {
  it('the three cards fire the real act-1 spells; none is locked or provisional', () => {
    expect(SPELL_CARD_PULSES as unknown as Record<string, string>).toEqual({
      emPulse: 'empPulse',
      barrierPulse: 'rampartPulse',
      emergencyReinforce: 'emergencyReinforce',
    });
    expect(spellCardForPulse('empPulse' as never)).toBe('emPulse');
    expect(spellCardForPulse('rampartPulse' as never)).toBe('barrierPulse');
    expect(spellCardForPulse('emergencyReinforce' as never)).toBe('emergencyReinforce');
    const cards = spellCardModels(MUSTERED, cfg);
    expect(cards.map((c) => c.state)).toEqual(['ready', 'ready', 'ready']);
    expect(cards.map((c) => c.provisional)).toEqual([false, false, false]);
    expect(cards.map((c) => c.cost)).toEqual([
      cfg.combat.spells.empPulse.cost,
      cfg.combat.spells.rampartPulse.cost,
      cfg.combat.spells.emergencyReinforce.cost,
    ]);
  });

  it('empty batteries: all three are insufficientEnergy; cooldown comes from spellReadyAtTick', () => {
    const empty = spellCardModels(withBatteries(MUSTERED, 0), cfg);
    expect(empty.map((c) => c.state)).toEqual(['insufficientEnergy', 'insufficientEnergy', 'insufficientEnergy']);
    const ticks = Math.floor(cfg.combat.spells.rampartPulse.cooldownTicks / 2) + 1;
    const cooling: WorldState = {
      ...withBatteries(MUSTERED, 0),
      combat: {
        ...MUSTERED.combat,
        spellReadyAtTick: { ...MUSTERED.combat.spellReadyAtTick, rampartPulse: MUSTERED.tick + ticks },
      },
    };
    const card = spellCardModels(cooling, cfg).find((c) => c.id === 'barrierPulse');
    expect(card).toMatchObject({ state: 'coolingDown', cooldownSeconds: Math.ceil(ticks / cfg.world.ticksPerRealSecond1x) });
    expect(card?.cooldownLeft).toBeCloseTo(ticks / cfg.combat.spells.rampartPulse.cooldownTicks, 9);
  });
});

describe('R6 cover card state', () => {
  it('the card covered flag follows combat.coveredById', () => {
    const id = MUSTERED.colonistIds[0]!;
    const covered: WorldState = {
      ...MUSTERED,
      combat: { ...MUSTERED.combat, coveredById: { ...MUSTERED.combat.coveredById, [id]: true } },
    };
    expect(colonistCardModels(covered, cfg, VIEW_CONFIG).find((c) => c.id === id)?.covered).toBe(true);
    expect(colonistCardModels(MUSTERED, cfg, VIEW_CONFIG).find((c) => c.id === id)?.covered).toBe(false);
  });
});
