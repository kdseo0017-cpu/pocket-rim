/**
 * 개편 R7 act-1 UI models (docs/spec/world.md §12-6): relay / caravan chips, the trade sheet model + totals + commands,
 * the relay block of the building sheet.
 */
import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../data/worldConfig';
import { completeBlueprint, placeBuildingBlueprint, toTilePos } from '../sim/map';
import { createWorld } from '../sim/world';
import type { CaravanVisit, WorldState } from '../sim/world/types';
import { act1ChipModels, podCommand, tradeCommand, tradeSheetModel, tradeTotals } from './act1';
import { buildingSheetCommands, buildingSheetModel } from './powerTemp';

const cfg = SIM_CONFIG;
const W = createWorld(11, cfg);
const visit: CaravanVisit = {
  seq: 2,
  arrivedTick: W.tick,
  departTick: W.tick + 12 * cfg.world.ticksPerGameHour,
  stock: { textile: 30 },
  buyPrice: { textile: 3, wood: 2 },
  sellPrice: { textile: 1, wood: 1 },
};

function withRelay(w: WorldState): { world: WorldState; id: number } {
  const hatch = toTilePos(w.map.width, w.map.hatchIndex);
  const placed = placeBuildingBlueprint(w.map, 'oldWorldRelay', { x: hatch.x + 5, y: hatch.y - 6 }, 0, cfg.map, cfg.build);
  const id = placed.map.nextBuildingSeq;
  return { world: { ...w, map: completeBlueprint(placed.map, placed.placed!, cfg.build) }, id };
}

describe('개편 R7 act-1 chips', () => {
  it('no chip in a fresh world; caravan chip while docked (hours left); relay chip while activated (progress %)', () => {
    expect(act1ChipModels(W, cfg)).toEqual([]);
    const docked = { ...W, caravan: { nextVisitTick: null, visit, visitsCompleted: 1 } };
    expect(act1ChipModels(docked, cfg)).toEqual([{ kind: 'caravan', value: 12, buildingId: null }]);
    const r = withRelay(W);
    const target = cfg.storyteller.relay.progressHours * cfg.world.ticksPerGameHour;
    const active = { ...r.world, relay: { activatedTick: 0, progressTicks: target / 4, completedTick: null } };
    expect(act1ChipModels(active, cfg)).toEqual([{ kind: 'relay', value: 25, buildingId: r.id }]);
    const done = { ...active, relay: { ...active.relay, completedTick: 10 } };
    expect(act1ChipModels(done, cfg)).toEqual([]);
  });
});

describe('개편 R7 trade sheet model', () => {
  it('rows follow the base price table with the visit prices / stock and the hatch stock; totals and commands', () => {
    const docked: WorldState = { ...W, credits: 50, caravan: { nextVisitTick: null, visit, visitsCompleted: 1 } };
    const m = tradeSheetModel(docked, cfg);
    expect(m.credits).toBe(50);
    expect(m.caravanSeq).toBe(2);
    expect(m.podAvailable).toBe(false);
    expect(m.rows.map((r) => r.kind)).toEqual(Object.keys(cfg.caravan.basePrice));
    const textile = m.rows.find((r) => r.kind === 'textile')!;
    expect(textile).toMatchObject({ stock: 30, buyPrice: 3, sellPrice: 1, hatch: docked.storage.textile ?? 0 });
    expect(tradeTotals(m, { textile: 4 }, { wood: 3 })).toEqual({ cost: 12, income: 3, after: 50 - 12 + 3 });
    expect(tradeCommand({ textile: 4, wood: 0 }, { wood: 3 })).toEqual({ type: 'tradeCaravan', buy: { textile: 4 }, sell: { wood: 3 } });
    expect(podCommand({ steel: 2, parts: 0 })).toEqual({ type: 'orderEmergencyPod', buy: { steel: 2 } });
    const latched = { ...docked, relay: { activatedTick: 1, progressTicks: 0, completedTick: null } };
    expect(tradeSheetModel(latched, cfg).podAvailable).toBe(true);
    const steel = tradeSheetModel(latched, cfg).rows.find((r) => r.kind === 'steel')!;
    expect(steel.podPrice).toBe(Math.ceil(cfg.caravan.basePrice.steel! * cfg.caravan.pod.markup));
  });
});

describe('개편 R7 building sheet relay block', () => {
  it('idle relay: [가동] maps to activateRelay, no plain on/off; activated: progress share, no [가동]', () => {
    const r = withRelay(W);
    const idle = buildingSheetModel(r.world, r.id, cfg)!;
    expect(idle.relay).toEqual({ activated: false, progress: 0, completed: false, nextWaveSeconds: null });
    expect(idle.canToggle).toBe(false);
    expect(buildingSheetCommands(idle, 'activateRelay', cfg)).toEqual([{ type: 'activateRelay', buildingId: r.id }]);
    expect(buildingSheetCommands(idle, 'toggleEnabled', cfg)).toEqual([]);
    const target = cfg.storyteller.relay.progressHours * cfg.world.ticksPerGameHour;
    const on = { ...r.world, relay: { activatedTick: 0, progressTicks: target / 2, completedTick: null } };
    const active = buildingSheetModel(on, r.id, cfg)!;
    expect(active.relay).toMatchObject({ activated: true, progress: 0.5, completed: false });
    expect(buildingSheetCommands(active, 'activateRelay', cfg)).toEqual([]);
    // R7 독립 검수: a planned relay wave without a radar shows no countdown until the detector alert
    const waved = {
      ...on,
      tick: 100,
      storyteller: {
        ...on.storyteller,
        plannedRaid: {
          raidId: 4,
          arrivalTick: 100 + 12 * cfg.world.ticksPerGameHour,
          detectorWarningTick: 100 + 12 * cfg.world.ticksPerGameHour - 400,
          radarWarningTick: 100,
          enemyKinds: ['raiderShooter' as const],
          budget: 100,
          directions: ['north' as const],
          relayWave: 1,
        },
      },
    };
    expect(buildingSheetModel(waved, r.id, cfg)?.relay?.nextWaveSeconds).toBeNull();
    const imminent = { ...waved, tick: waved.storyteller.plannedRaid.detectorWarningTick };
    expect(buildingSheetModel(imminent, r.id, cfg)?.relay?.nextWaveSeconds).toBe(
      Math.ceil(400 / cfg.world.ticksPerRealSecond1x),
    );
    // other buildings have no relay block
    const anyOther = Object.values(W.map.buildingsById)[0];
    if (anyOther !== undefined) expect(buildingSheetModel(W, anyOther.id, cfg)?.relay).toBeNull();
  });
});
