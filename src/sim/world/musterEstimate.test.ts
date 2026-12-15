/**
 * PR-W3-3B UX-08 [전투 준비 시트] muster estimate (CombatWorldApi.estimateMusterTicks): ticks until the slowest colonist
 * of a muster issued now stands on its formation slot — gear swap detour via the nearest locker (WLD-134) for the
 * standard muster, straight to the slot for the emergency muster (ORD-37 skipGearSwap). Oracles = pathfinding +
 * movement config, never the implementation under test.
 */
import { describe, expect, it } from 'vitest';
import { RAID_PRESET_CONFIG } from '../../data/raidPresetConfig';
import { classifyFortEdge, getTileSpeed, toIndex } from '../map';
import type { TileIndex } from '../map/types';
import { findPathToAny } from '../pathfinding';
import { createRaidPresetWorld, estimateMusterTicks, stepWorld } from './index';
import { tileIndexAt } from './jobPrimitives';
import type { ColonistId, SimConfig, WorldState } from './types';
import { cfg, must } from './testHelpers';

const P: WorldState = createRaidPresetWorld(cfg, RAID_PRESET_CONFIG);
const ids = P.colonistIds;
const C1 = must(ids[0]);

/** PR-S S2 (WLD-141 1B interpretation): the WLD-154 waits of the climb / descend edges (MAP-79) along `from` → path. */
function edgeWaitTicks(w: WorldState, from: TileIndex, path: readonly TileIndex[], config: SimConfig = cfg): number {
  let ticks = 0;
  let previous = from;
  for (const tile of path) {
    const edge = classifyFortEdge(w.map, previous, tile, config.build);
    if (edge === 'climb') ticks += config.movement.fortification.climbTicks;
    if (edge === 'descend') ticks += config.movement.fortification.descendTicks;
    previous = tile;
  }
  return ticks;
}

/**
 * Σ 1 / (baseTilesPerTick × gaitMultiplier.run × tile speed) over the entered tiles — muster legs are `move` jobs, which
 * always run (WLD-141 / WLD-142, PR-GAIT) — plus the rampart edge waits (PR-S S2).
 */
function pathTicks(w: WorldState, from: TileIndex, path: readonly TileIndex[], config: SimConfig = cfg): number {
  const m = config.movement;
  const walk = path.reduce((t, i) => t + 1 / (m.baseTilesPerTick * m.gaitMultiplier.run * getTileSpeed(w.map, i, m)), 0);
  return walk + edgeWaitTicks(w, from, path, config);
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
    expect(estimateMusterTicks(w, cfg, true)).toBe(Math.ceil(pathTicks(w, from, path)));
    // PR-S S2 regression: the preset slot is on the rampart's outer row, so the route climbs exactly once.
    expect(edgeWaitTicks(w, from, path)).toBe(cfg.movement.fortification.climbTicks);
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

  it('PR-GAIT WLD-141: the run multiplier divides the path time; neutral multipliers give the pre-PR estimate', () => {
    const w = only(P, C1);
    const from = tileIndexAt(w.map.width, must(w.positionById[C1]));
    const path = findPathToAny(w.nav, from, [slotOf(w, C1)]);
    const neutral: SimConfig = { ...cfg, movement: { ...cfg.movement, gaitMultiplier: { stroll: 1, walk: 1, run: 1 } } };
    const preGait =
      path.reduce((t, i) => t + 1 / (cfg.movement.baseTilesPerTick * getTileSpeed(w.map, i, cfg.movement)), 0) +
      edgeWaitTicks(w, from, path);
    expect(estimateMusterTicks(w, neutral, true)).toBe(Math.ceil(preGait));
    expect(estimateMusterTicks(w, cfg, true)).toBe(Math.ceil(pathTicks(w, from, path, cfg)));
    expect(must(estimateMusterTicks(w, cfg, true))).toBeLessThan(Math.ceil(preGait));
    // the gear swap stay is not movement: standard − emergency differs from the neutral case only by walking time
    expect(must(estimateMusterTicks(w, cfg, false))).toBeGreaterThanOrEqual(cfg.combatWorld.gearSwapTicks);
  });

  it('PR-GAIT M4 (OQ-335 required item 2): on a dry day the ETA matches the actual muster within 2% (not +30% long)', () => {
    const dry: SimConfig = { ...cfg, weather: { ...cfg.weather, rain: { ...cfg.weather.rain, outdoorMoveMultiplier: 1 } } };
    const slots = P.battleFormation.preset.map((s) => ({ id: s.colonistId, tile: toIndex(P.map.width, s.tile.x, s.tile.y) }));
    const formed = (w: WorldState): boolean =>
      slots.every(
        (s) =>
          tileIndexAt(w.map.width, must(w.positionById[s.id])) === s.tile &&
          (w.movementById[s.id]?.path.length ?? 0) === 0 &&
          (w.jobById[s.id] ?? null) === null,
      );
    for (const skipGearSwap of [true, false]) {
      const estimate = must(estimateMusterTicks(P, dry, skipGearSwap));
      let w = stepWorld(P, [{ type: 'musterBattleFormation', skipGearSwap, evacuateNonCombatants: true }], dry).world;
      let actual = 1;
      while (!formed(w) && actual < 5000) {
        w = stepWorld(w, [], dry).world;
        actual += 1;
      }
      expect(formed(w)).toBe(true);
      expect(Math.abs(estimate - actual), `skipGearSwap ${String(skipGearSwap)}: ${estimate} vs ${actual}`).toBeLessThanOrEqual(
        Math.ceil(actual * 0.02),
      );
    }
  });

  it('pure: the world is not mutated', () => {
    const before = JSON.stringify(P);
    estimateMusterTicks(P, cfg, false);
    estimateMusterTicks(P, cfg, true);
    expect(JSON.stringify(P)).toBe(before);
  });
});
