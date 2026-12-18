/**
 * 개편 R8 WRP-02 / 03 crisis chips, WRP-11 display °C contract (tick + weather only), WRP-14 orbital node one-liner.
 */
import { describe, expect, it } from 'vitest';
import { VIEW_CONFIG } from '../data/viewConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { FOOD_ITEM_IDS } from '../sim/items/types';
import { outdoorTemperature } from '../sim/temp';
import { createWorld } from '../sim/world';
import type { WorldState } from '../sim/world/types';
import { crisisChips } from './alerts';
import { KO } from './i18n/ko';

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
});

describe('개편 R8 WRP-03 power crisis chip', () => {
  it('no chip while nothing is shed (fresh world)', () => {
    expect(crisisChips(withFood(W, 999), cfg, VIEW_CONFIG).map((c) => c.kind)).not.toContain('power');
  });
});

describe('개편 R8 WRP-11 display °C (tick + weather only)', () => {
  it('is a pure function of tick and the weather state (same inputs → same value, other world fields ignored)', () => {
    const a = outdoorTemperature(1234, W.climate.weather, cfg.world, cfg.temp, cfg.weather);
    const b = outdoorTemperature(1234, W.climate.weather, cfg.world, cfg.temp, cfg.weather);
    expect(a).toBe(b);
    expect(Number.isFinite(a)).toBe(true);
  });
});

describe('개편 R8 WRP-14 orbital node act-1 tooltip', () => {
  it('reads "2막 해금: 궤도 에너지 수신기 거점"', () => {
    expect(KO.objects.orbitalBeamNode.tip).toBe('2막 해금: 궤도 에너지 수신기 거점');
  });
});
