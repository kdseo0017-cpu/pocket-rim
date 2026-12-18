/**
 * 개편 R8 WRP-02 / 03 crisis chips, WRP-11 display °C contract (tick + weather only), WRP-14 orbital node one-liner.
 */
import { describe, expect, it } from 'vitest';
import { VIEW_CONFIG } from '../data/viewConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { FOOD_ITEM_IDS } from '../sim/items/types';
import { RAID_PRESET_CONFIG } from '../data/raidPresetConfig';
import { outdoorTemperature } from '../sim/temp';
import { createRaidPresetWorld, createWorld } from '../sim/world';
import { dropItem } from '../sim/world/jobPrimitives';
import type { WorldState } from '../sim/world/types';
import { crisisChips } from './alerts';
import { KO } from './i18n/ko';
import { tempIndicator } from './powerTemp';
import { beamNodeSheetModel } from './targets';

const cfg = SIM_CONFIG;
const W = createWorld(5, cfg);

function withFood(w: WorldState, total: number): WorldState {
  const storage: Record<string, number> = { ...w.storage };
  for (const k of FOOD_ITEM_IDS) storage[k] = 0;
  storage[FOOD_ITEM_IDS[0]!] = total;
  return { ...w, storage: storage as WorldState['storage'] };
}

describe('개편 R8 WRP-02 food crisis chip', () => {
  it('below colonists × foodCrisisMealsPerColonist meals → a food chip at the hatch; at the threshold → none', () => {
    const need = W.colonistIds.length * VIEW_CONFIG.alerts.foodCrisisMealsPerColonist;
    expect(crisisChips(withFood(W, need - 1), cfg, VIEW_CONFIG).map((c) => c.kind)).toContain('food');
    expect(crisisChips(withFood(W, need), cfg, VIEW_CONFIG).map((c) => c.kind)).not.toContain('food');
    const food = crisisChips(withFood(W, 0), cfg, VIEW_CONFIG).find((c) => c.kind === 'food')!;
    expect(food.lens).toBeNull();
    expect(food.at).toEqual({ x: (W.map.hatchIndex % W.map.width) + 0.5, y: Math.floor(W.map.hatchIndex / W.map.width) + 0.5 });
  });

  it('R8 검수 D1: food on the ground / racks counts too (perishables live on freezer racks — WLD-191)', () => {
    const need = W.colonistIds.length * VIEW_CONFIG.alerts.foodCrisisMealsPerColonist;
    const empty = withFood(W, 0);
    const onRack = dropItem(empty, 'rice', need, W.map.hatchIndex + 3, null);
    expect(crisisChips(onRack, cfg, VIEW_CONFIG).map((c) => c.kind)).not.toContain('food');
    const short = dropItem(empty, 'rice', need - 1, W.map.hatchIndex + 3, null);
    expect(crisisChips(short, cfg, VIEW_CONFIG).map((c) => c.kind)).toContain('food');
  });
});

describe('개편 R8 WRP-03 power crisis chip', () => {
  it('no chip while nothing is shed (fresh world)', () => {
    expect(crisisChips(withFood(W, 999), cfg, VIEW_CONFIG).map((c) => c.kind)).not.toContain('power');
  });

  it('a shed load with no battery charge → a power chip (tap = hatch + power lens); with charge left → none', () => {
    const P = createRaidPresetWorld(cfg, RAID_PRESET_CONFIG);
    const room = Object.values(P.functionalRooms).find((r) => r.indoor && r.lampCount > 0);
    expect(room).toBeDefined();
    const shed: WorldState = { ...P, roomLights: { ...P.roomLights, [room!.roomId]: { powered: false, restartTick: P.tick + 375 } } };
    // the preset batteries still hold charge → the shed alone is not a crisis
    expect(crisisChips(shed, cfg, VIEW_CONFIG).map((c) => c.kind)).not.toContain('power');
    const drained: WorldState = {
      ...shed,
      map: {
        ...shed.map,
        buildingsById: Object.fromEntries(
          Object.entries(shed.map.buildingsById).map(([id, b]) => [id, cfg.power.batteries[b.kind] !== undefined ? { ...b, enabled: false } : b]),
        ) as WorldState['map']['buildingsById'],
      },
    };
    const power = crisisChips(drained, cfg, VIEW_CONFIG).find((c) => c.kind === 'power');
    expect(power?.lens).toBe('power');
  });

  it('WRP-01 order: food before power (the CauseChips stack keeps this order after the gate chip)', () => {
    const P = createRaidPresetWorld(cfg, RAID_PRESET_CONFIG);
    const room = Object.values(P.functionalRooms).find((r) => r.indoor && r.lampCount > 0)!;
    let both: WorldState = { ...withFood(P, 0), roomLights: { ...P.roomLights, [room.roomId]: { powered: false, restartTick: P.tick + 375 } } };
    both = { ...both, items: {} };
    both = {
      ...both,
      map: {
        ...both.map,
        buildingsById: Object.fromEntries(
          Object.entries(both.map.buildingsById).map(([id, b]) => [id, cfg.power.batteries[b.kind] !== undefined ? { ...b, enabled: false } : b]),
        ) as WorldState['map']['buildingsById'],
      },
    };
    expect(crisisChips(both, cfg, VIEW_CONFIG).map((c) => c.kind)).toEqual(['food', 'power']);
  });
});

describe('개편 R8 WRP-11 display °C (tick + weather only)', () => {
  it('the top-left °C is round(outdoorTemperature(tick, weather)) and ignores the rest of the world (hvac, cold, power)', () => {
    const w = { ...W, tick: 1234 };
    const expected = Math.round(outdoorTemperature(1234, W.climate.weather, cfg.world, cfg.temp, cfg.weather));
    expect(tempIndicator(w, cfg).outdoorC).toBe(expected);
    // other world fields (the thermal buffer, the buildings, the colonists) never change the display value
    const other: WorldState = { ...w, thermalBuffer: { ...w.thermalBuffer, values: w.thermalBuffer.values.map(() => 1) }, colonistIds: [] };
    expect(tempIndicator(other, cfg).outdoorC).toBe(expected);
    // and it moves with the clock (a daily curve)
    const later = { ...w, tick: 1234 + 12 * cfg.world.ticksPerGameHour };
    expect(tempIndicator(later, cfg).outdoorC).toBe(
      Math.round(outdoorTemperature(later.tick, W.climate.weather, cfg.world, cfg.temp, cfg.weather)),
    );
  });
});

describe('개편 R8 WRP-14 orbital node act-1 tooltip', () => {
  it('reads "2막 해금: 궤도 에너지 수신기 거점"', () => {
    expect(KO.objects.orbitalBeamNode.tip).toBe('2막 해금: 궤도 에너지 수신기 거점');
  });

  it('R8 검수 D2: tapping a node tile opens its info sheet with the act-1 line; after act 1 no line; elsewhere null', () => {
    const tiles = W.map.objects.flatMap((o, i) => (o === 'orbitalBeamNode' ? [i] : []));
    expect(tiles.length).toBeGreaterThan(0);
    for (const tile of tiles) expect(beamNodeSheetModel(W, tile)).toEqual({ tile, act1: true });
    const done: WorldState = { ...W, relay: { activatedTick: 0, progressTicks: 1, completedTick: 10 } };
    expect(beamNodeSheetModel(done, tiles[0]!)?.act1).toBe(false);
    expect(beamNodeSheetModel(W, W.map.hatchIndex)).toBeNull();
  });
});
