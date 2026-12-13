import { describe, expect, it } from 'vitest';
import { RAID_PRESET_CONFIG } from '../data/raidPresetConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { createRaidPresetWorld, createWorld, stepWorld } from '../sim/world';
import type { WorldState } from '../sim/world/types';
import { combatPhase } from './combatHud';
import { colonistRangeCircle } from './rangeCircle';

const cfg = SIM_CONFIG;
/** A plain start world (peace), the raid preset one step in (warning), and the first combat tick. */
const PEACE = createWorld(1, cfg);
const WARNING = stepWorld(createRaidPresetWorld(cfg, RAID_PRESET_CONFIG), [], cfg).world;
const COMBAT: WorldState = (() => {
  let world = WARNING;
  for (let i = 0; i < 4000 && world.combat.enemies.length === 0; i++) world = stepWorld(world, [], cfg).world;
  return world;
})();

describe('CoC build UI (director 2026-12-13) colonist weapon range circle', () => {
  it('peace: no circle, whoever is selected', () => {
    const id = PEACE.colonistIds[0] as string;
    expect(colonistRangeCircle(PEACE, id, cfg)).toBeNull();
  });

  it('warning / combat: an active colonist gets a white circle of its weapon rangeTiles', () => {
    for (const world of [WARNING, COMBAT]) {
      expect(combatPhase(world)).not.toBe('peace');
      const id = world.colonistIds.find((c) => (world.lifeById[c] ?? 'active') === 'active') as string;
      const weapon = world.combat.colonistById[id]?.weapon;
      expect(weapon).toBeDefined();
      expect(colonistRangeCircle(world, id, cfg)).toEqual({
        at: 'colonist',
        id,
        radius: cfg.combat.weapons[weapon as keyof typeof cfg.combat.weapons].rangeTiles,
      });
    }
  });

  it('no colonist, an unknown id or a downed colonist: no circle', () => {
    const id = WARNING.colonistIds[0] as string;
    expect(colonistRangeCircle(WARNING, null, cfg)).toBeNull();
    expect(colonistRangeCircle(WARNING, 'nobody', cfg)).toBeNull();
    const downed: WorldState = { ...WARNING, lifeById: { ...WARNING.lifeById, [id]: 'incapacitated' } };
    expect(colonistRangeCircle(downed, id, cfg)).toBeNull();
  });
});
