/**
 * PR-W3-3B UX-08 [전투 준비 시트] muster estimate (CombatWorldApi.estimateMusterTicks): ticks until the slowest colonist
 * of a muster issued now stands on its formation slot — gear swap detour via the nearest locker (WLD-134) for the
 * standard muster, straight to the slot for the emergency muster (ORD-37 skipGearSwap). Oracles = pathfinding +
 * movement config, never the implementation under test.
 */
import { describe, expect, it } from 'vitest';
import { RAID_PRESET_CONFIG } from '../../data/raidPresetConfig';
import { getTileSpeed, toIndex } from '../map';
import type { TileIndex } from '../map/types';
import { findPathToAny } from '../pathfinding';
import { createRaidPresetWorld, estimateMusterTicks } from './index';
import { tileIndexAt } from './jobPrimitives';
import type { ColonistId, WorldState } from './types';
import { cfg, must } from './testHelpers';

const P: WorldState = createRaidPresetWorld(cfg, RAID_PRESET_CONFIG);
const ids = P.colonistIds;
const C1 = must(ids[0]);

/** Σ 1 / (baseTilesPerTick × tile speed) over the entered tiles. */
function pathTicks(w: WorldState, path: readonly TileIndex[]): number {
  return path.reduce((t, i) => t + 1 / (cfg.movement.baseTilesPerTick * getTileSpeed(w.map, i, cfg.movement)), 0);
}

function slotOf(w: WorldState, id: ColonistId): TileIndex {
  const slot = must(w.battleFormation.preset.find((s) => s.colonistId === id)).tile;
  return toIndex(w.map.width, slot.x, slot.y);
}

/** Only `id` keeps its preset slot. */
function only(w: WorldState, id: ColonistId): WorldState {
  return {
    ...w,
    battleFormation: { ...w.battleFormation, preset: w.battleFormation.preset.filter((s) => s.colonistId === id) },
  };
}

function placeAt(w: WorldState, id: ColonistId, tile: TileIndex): WorldState {
  const width = w.map.width;
  return { ...w, positionById: { ...w.positionById, [id]: { x: (tile % width) + 0.5, y: Math.floor(tile / width) + 0.5 } } };
}

describe('PR-W3-3B estimateMusterTicks (UX-08 전투 준비 시트)', () => {
  it('preset (workwear + carbine outfit at the locker): the standard muster takes longer than the emergency one', () => {
    const standard = estimateMusterTicks(P, cfg, false);
    const emergency = estimateMusterTicks(P, cfg, true);
    expect(standard).not.toBeNull();
    expect(emergency).not.toBeNull();
    expect(must(standard)).toBeGreaterThanOrEqual(cfg.combatWorld.gearSwapTicks);
    expect(must(standard)).toBeGreaterThan(must(emergency));
  });

  it('emergency muster = path time to the slot, rounded up (one colonist)', () => {
    const w = only(P, C1);
    const from = tileIndexAt(w.map.width, must(w.positionById[C1]));
    const path = findPathToAny(w.nav, from, [slotOf(w, C1)]);
    expect(path.length).toBeGreaterThan(0);
    expect(estimateMusterTicks(w, cfg, true)).toBe(Math.ceil(pathTicks(w, path)));
  });

  it('the slowest deployment decides (max over colonists)', () => {
    const per = ids.map((id) => estimateMusterTicks(only(P, id), cfg, true));
    expect(estimateMusterTicks(P, cfg, true)).toBe(Math.max(...per.map((t) => t ?? 0)));
  });

  it('a colonist already on its slot: emergency 0; standard still walks to the locker, swaps and walks back', () => {
    const w = placeAt(only(P, C1), C1, slotOf(P, C1));
    expect(estimateMusterTicks(w, cfg, true)).toBe(0);
    const standard = must(estimateMusterTicks(w, cfg, false));
    // the slot is not a locker access tile in the preset, so there is a walk on top of the swap
    expect(standard).toBeGreaterThan(cfg.combatWorld.gearSwapTicks);
  });

  it('no gear swap needed (outfit already worn / no locker): standard = emergency', () => {
    const worn: WorldState = {
      ...P,
      combat: {
        ...P.combat,
        colonistById: Object.fromEntries(
          Object.entries(P.combat.colonistById).map(([id, c]) => [
            id,
            c.combatOutfit === null ? c : { ...c, weapon: c.combatOutfit.weapon, armor: [...c.combatOutfit.armor] },
          ]),
        ),
      },
    };
    expect(estimateMusterTicks(worn, cfg, false)).toBe(estimateMusterTicks(worn, cfg, true));
    const noLocker: WorldState = {
      ...P,
      map: {
        ...P.map,
        buildingsById: Object.fromEntries(
          Object.entries(P.map.buildingsById).filter(([, b]) => !cfg.combatWorld.lockerKinds.includes(b.kind)),
        ),
      },
    };
    expect(estimateMusterTicks(noLocker, cfg, false)).toBe(estimateMusterTicks(noLocker, cfg, true));
  });

  it('null when a muster is active or nobody would deploy (no preset slots / every candidate a patient)', () => {
    expect(estimateMusterTicks({ ...P, battleFormation: { ...P.battleFormation, active: true } }, cfg, false)).toBeNull();
    expect(estimateMusterTicks({ ...P, battleFormation: { ...P.battleFormation, preset: [] } }, cfg, true)).toBeNull();
  });

  it('pure: the world is not mutated', () => {
    const before = JSON.stringify(P);
    estimateMusterTicks(P, cfg, false);
    estimateMusterTicks(P, cfg, true);
    expect(JSON.stringify(P)).toBe(before);
  });
});
