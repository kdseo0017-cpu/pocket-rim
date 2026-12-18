/**
 * PR-W3-3B UX-08 [전투 준비 시트] muster estimate (CombatWorldApi.estimateMusterTicks): ticks until the slowest colonist
 * of a muster issued now stands on its formation slot. 개편 R5 WLD-209: every non-geared deployment swaps at the nearest
 * locker (the emergency path is gone); with the effective power switch and a completed power panel the swap waits for
 * the lever estimate. Oracles = pathfinding + movement config, never the implementation under test.
 */
import { describe, expect, it } from 'vitest';
import { RAID_PRESET_CONFIG } from '../../data/raidPresetConfig';
import { classifyFortEdge, getTileSpeed, toIndex } from '../map';
import type { TileIndex } from '../map/types';
import { findPathToAny } from '../pathfinding';
import { createRaidPresetWorld, estimateMusterTicks, stepWorld } from './index';
import { tileIndexAt } from './jobPrimitives';
import type { BuildingId } from '../map/types';
import type { ColonistId, SimConfig, WorldState } from './types';
import { accessTilesOf, cfg, must, withBuildings } from './testHelpers';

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

const LOCKER_ID: BuildingId = Number(
  must(Object.values(P.map.buildingsById).find((b) => cfg.combatWorld.lockerKinds.includes(b.kind))).id,
);
const LOCKER_ACCESS = accessTilesOf(P, LOCKER_ID);

/** Every colonist already wears its locker gear (ORD-70 geared => no swap). */
const allGeared = (w: WorldState): WorldState => ({
  ...w,
  combat: { ...w.combat, gearedById: Object.fromEntries(w.colonistIds.map((id) => [id, true])) },
});

/** Oracle legs of one colonist: from → nearest locker access tile (path) → slot. */
function legs(w: WorldState, id: ColonistId): { toLocker: number; atLocker: TileIndex; toSlot: number } {
  const from = tileIndexAt(w.map.width, must(w.positionById[id]));
  const access = accessTilesOf(w, LOCKER_ID);
  const toLockerPath = access.includes(from) ? [] : findPathToAny(w.nav, from, access);
  const atLocker = toLockerPath[toLockerPath.length - 1] ?? from;
  const slot = slotOf(w, id);
  const toSlotPath = atLocker === slot ? [] : findPathToAny(w.nav, atLocker, [slot]);
  return { toLocker: pathTicks(w, from, toLockerPath), atLocker, toSlot: pathTicks(w, atLocker, toSlotPath) };
}

describe('PR-W3-3B / 개편 R5 WLD-209 estimateMusterTicks (UX-08 전투 준비 시트)', () => {
  it('WLD-209 one colonist = ceil(path to the nearest locker access tile + gearSwapTicks + path to the slot)', () => {
    const w = only(P, C1);
    const l = legs(w, C1);
    expect(LOCKER_ACCESS.length).toBeGreaterThan(0);
    expect(estimateMusterTicks(w, cfg, false)).toBe(Math.ceil(l.toLocker + cfg.combatWorld.gearSwapTicks + l.toSlot));
  });

  it('WLD-209 the slowest deployment decides (max over colonists)', () => {
    const per = ids.map((id) => estimateMusterTicks(only(P, id), cfg, false));
    expect(estimateMusterTicks(P, cfg, false)).toBe(Math.max(...per.map((t) => t ?? 0)));
  });

  it('WLD-209 a colonist already on its slot still walks to the locker, swaps and walks back', () => {
    const w = placeAt(only(P, C1), C1, slotOf(P, C1));
    expect(must(estimateMusterTicks(w, cfg, false))).toBeGreaterThan(cfg.combatWorld.gearSwapTicks);
  });

  it('WLD-209 / ORD-70 an already geared colonist goes straight to its slot (no swap)', () => {
    const w = allGeared(only(P, C1));
    const from = tileIndexAt(w.map.width, must(w.positionById[C1]));
    const path = findPathToAny(w.nav, from, [slotOf(w, C1)]);
    expect(path.length).toBeGreaterThan(0);
    expect(estimateMusterTicks(w, cfg, false)).toBe(Math.ceil(pathTicks(w, from, path)));
    // PR-S S2 regression: the preset slot is on the rampart's outer row, so the route climbs exactly once.
    expect(edgeWaitTicks(w, from, path)).toBe(cfg.movement.fortification.climbTicks);
  });

  it('WLD-209 null without a completed combat locker', () => {
    const noLocker: WorldState = {
      ...P,
      map: {
        ...P.map,
        buildingsById: Object.fromEntries(
          Object.entries(P.map.buildingsById).filter(([, b]) => !cfg.combatWorld.lockerKinds.includes(b.kind)),
        ),
      },
    };
    expect(estimateMusterTicks(noLocker, cfg, false)).toBeNull();
    expect(estimateMusterTicks(noLocker, cfg, true)).toBeNull();
  });

  it('null when a muster is active or nobody would deploy (no preset slots / every candidate a patient)', () => {
    expect(estimateMusterTicks({ ...P, battleFormation: { ...P.battleFormation, active: true } }, cfg, false)).toBeNull();
    expect(estimateMusterTicks({ ...P, battleFormation: { ...P.battleFormation, preset: [] } }, cfg, true)).toBeNull();
  });

  it('WLD-209 no completed power panel (the preset): the switch flag changes nothing (no lever)', () => {
    expect(Object.values(P.map.buildingsById).some((b) => cfg.combatWorld.powerPanelKinds.includes(b.kind))).toBe(false);
    expect(estimateMusterTicks(P, cfg, true)).toBe(estimateMusterTicks(P, cfg, false));
  });

  describe('WLD-209 lever estimate (completed power panel, effective switch, combatPowerMode false)', () => {
    /** One deployer (C1); the other colonists are non-combatants; a power panel far from the hatch. */
    const withPanel = (): { world: WorldState; panelId: BuildingId } => {
      const base = only(P, C1);
      for (const [dx, dy] of [[-9, -8], [9, -8], [-9, 8], [9, 8], [-7, -7], [7, 7], [-6, 6], [6, -6]] as const) {
        const hatch = { x: base.map.hatchIndex % base.map.width, y: Math.floor(base.map.hatchIndex / base.map.width) };
        try {
          const r = withBuildings(base, [{ kind: 'powerPanel', pos: { x: hatch.x + dx, y: hatch.y + dy } }]);
          const panelId = must(r.ids[0]);
          if (accessTilesOf(r.world, panelId).length > 0) return { world: r.world, panelId };
        } catch {
          // occupied spot: try the next one
        }
      }
      throw new Error('setup: no power panel spot');
    };
    /** WLD-202 muster operator: the non-combatant (not deployed) with the shortest path to the panel access tiles. */
    const leverDone = (w: WorldState, panelId: BuildingId): number => {
      const access = accessTilesOf(w, panelId);
      let best: { len: number; ticks: number } | null = null;
      for (const id of w.colonistIds) {
        if (id === C1) continue;
        const from = tileIndexAt(w.map.width, must(w.positionById[id]));
        const path = access.includes(from) ? [] : findPathToAny(w.nav, from, access);
        if (!access.includes(from) && path.length === 0) continue;
        if (best === null || path.length < best.len) best = { len: path.length, ticks: pathTicks(w, from, path) };
      }
      return must(best).ticks + cfg.combatWorld.leverTicks;
    };

    it('WLD-209 ceil(max(arrival at the locker, operator run + leverTicks) + gearSwapTicks + path to the slot)', () => {
      const { world, panelId } = withPanel();
      const l = legs(world, C1);
      const lever = leverDone(world, panelId);
      expect(estimateMusterTicks(world, cfg, true)).toBe(
        Math.ceil(Math.max(l.toLocker, lever) + cfg.combatWorld.gearSwapTicks + l.toSlot),
      );
    });

    it('WLD-209 switch off at tier 1, or combatPowerMode already on → no lever term', () => {
      const { world } = withPanel();
      const l = legs(world, C1);
      const plainEta = Math.ceil(l.toLocker + cfg.combatWorld.gearSwapTicks + l.toSlot);
      expect(estimateMusterTicks(world, cfg, false)).toBe(plainEta);
      const on: WorldState = { ...world, combat: { ...world.combat, combatPowerMode: true } };
      expect(estimateMusterTicks(on, cfg, true)).toBe(plainEta);
    });

    it('WLD-209 a tier-2 locker forces the switch (effective switch = flag ∨ tier >= 2)', () => {
      const { world, panelId } = withPanel();
      const locker = must(world.map.buildingsById[LOCKER_ID]);
      const t2: WorldState = {
        ...world,
        map: {
          ...world.map,
          buildingsById: { ...world.map.buildingsById, [LOCKER_ID]: { ...locker, state: { ...locker.state, tier: 2 } } },
        },
      };
      const l = legs(t2, C1);
      expect(estimateMusterTicks(t2, cfg, false)).toBe(
        Math.ceil(Math.max(l.toLocker, leverDone(t2, panelId)) + cfg.combatWorld.gearSwapTicks + l.toSlot),
      );
    });
  });

  it('PR-GAIT WLD-141: the run multiplier divides the path time; neutral multipliers give the pre-PR estimate', () => {
    const w = allGeared(only(P, C1));
    const from = tileIndexAt(w.map.width, must(w.positionById[C1]));
    const path = findPathToAny(w.nav, from, [slotOf(w, C1)]);
    const neutral: SimConfig = { ...cfg, movement: { ...cfg.movement, gaitMultiplier: { stroll: 1, walk: 1, run: 1 } } };
    const preGait =
      path.reduce((t, i) => t + 1 / (cfg.movement.baseTilesPerTick * getTileSpeed(w.map, i, cfg.movement)), 0) +
      edgeWaitTicks(w, from, path);
    expect(estimateMusterTicks(w, neutral, false)).toBe(Math.ceil(preGait));
    expect(estimateMusterTicks(w, cfg, false)).toBe(Math.ceil(pathTicks(w, from, path, cfg)));
    expect(must(estimateMusterTicks(w, cfg, false))).toBeLessThan(Math.ceil(preGait));
  });

  it('PR-GAIT M4 (OQ-335 required item 2) / WLD-209: on a dry day the ETA matches the actual muster within 2%', () => {
    const dry: SimConfig = cfg;
    const slots = P.battleFormation.preset.map((s) => ({ id: s.colonistId, tile: toIndex(P.map.width, s.tile.x, s.tile.y) }));
    const formed = (w: WorldState): boolean =>
      slots.every(
        (s) =>
          tileIndexAt(w.map.width, must(w.positionById[s.id])) === s.tile &&
          (w.movementById[s.id]?.path.length ?? 0) === 0 &&
          (w.jobById[s.id] ?? null) === null,
      );
    const estimate = must(estimateMusterTicks(P, dry, false));
    let w = stepWorld(P, [{ type: 'musterBattleFormation', combatPowerSwitch: false, evacuateNonCombatants: true }], dry).world;
    let actual = 1;
    while (!formed(w) && actual < 5000) {
      w = stepWorld(w, [], dry).world;
      actual += 1;
    }
    expect(formed(w)).toBe(true);
    expect(Math.abs(estimate - actual), `${estimate} vs ${actual}`).toBeLessThanOrEqual(Math.ceil(actual * 0.02));
  });

  it('pure: the world is not mutated', () => {
    const before = JSON.stringify(P);
    estimateMusterTicks(P, cfg, false);
    estimateMusterTicks(P, cfg, true);
    expect(JSON.stringify(P)).toBe(before);
  });
});
