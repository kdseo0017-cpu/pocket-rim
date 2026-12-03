import { describe, expect, it } from 'vitest';
import * as mapModule from './index';
import { completeHarvest, createZone, designate } from './index';
import type { MapState, MapZoneSettingsApi, ZoneSettings } from './types';
import { CLEAN, STOCK, W2, bcfg, deepFreeze, makeMap, mcfg } from './testHelpers';

// W2-2 phase-1 contract: setZoneSettings joins the map module in phase 2 (cast keeps typecheck at 0 errors).
const api = mapModule as unknown as MapZoneSettingsApi;

describe('MAP-62 setZoneSettings (W2-2, OQ-126)', () => {
  const created = createZone(W2, STOCK, [{ x: 2, y: 2 }, { x: 3, y: 2 }], mcfg, bcfg);
  const M = deepFreeze(created.map);
  const id = created.zoneId as number;

  it('exported by the map module', () => {
    expect(typeof api.setZoneSettings).toBe('function');
  });

  it('replaces the settings, normalized like createZone; id and tiles kept; input not mutated', () => {
    const settings: ZoneSettings = {
      kind: 'stockpile',
      priority: 'high',
      allowedCategories: ['cookedMeal', 'rawFood', 'rawFood'],
      deniedItems: ['wildBerry', 'rice', 'wildBerry'],
    };
    const next = api.setZoneSettings(M, id, settings);
    expect(next.zonesById[id]).toEqual({
      kind: 'stockpile',
      priority: 'high',
      allowedCategories: ['rawFood', 'cookedMeal'],
      deniedItems: ['rice', 'wildBerry'],
      id,
      tiles: M.zonesById[id]?.tiles,
    });
    expect(M.zonesById[id]).toMatchObject(STOCK);
    expect(next.dirtyFlags).toEqual(M.dirtyFlags);
  });

  it('unknown zone, invalid settings or a different kind -> the same map object', () => {
    expect(api.setZoneSettings(M, 99, STOCK)).toBe(M);
    expect(api.setZoneSettings(M, id, { ...STOCK, priority: 'urgent' } as unknown as ZoneSettings)).toBe(M);
    expect(api.setZoneSettings(M, id, { kind: 'growing', crop: 'rice' })).toBe(M);
  });

  it('growing zone: crop change (null allowed)', () => {
    const soil = createZone(W2, { kind: 'growing', crop: 'rice' }, [{ x: 5, y: 5 }], mcfg, bcfg);
    const gid = soil.zoneId as number;
    expect(api.setZoneSettings(soil.map, gid, { kind: 'growing', crop: 'sweetPotato' }).zonesById[gid]).toMatchObject({
      kind: 'growing',
      crop: 'sweetPotato',
    });
    expect(api.setZoneSettings(soil.map, gid, { kind: 'growing', crop: null }).zonesById[gid]).toMatchObject({ crop: null });
  });
});

describe('MAP-24/26 forage designation (W2-2, FOOD-20)', () => {
  // 6x3: berry bush (1,1), tree (4,1)
  const F: MapState = makeMap(['......', '.B..T.', '......']);
  const bush = 1 * 6 + 1;

  it('forage targets a berry bush only (MAP-24 invalidTarget elsewhere)', () => {
    const r = designate(F, 'forage', [{ x: 1, y: 1 }, { x: 4, y: 1 }, { x: 0, y: 0 }], mcfg);
    expect(r.map.designations[String(bush)]).toMatchObject({ kind: 'forage' });
    expect(r.rejected.map((x) => x.reason)).toEqual(['invalidTarget', 'invalidTarget']);
  });

  it('completeHarvest(forage): designation removed, bush kept, no yields, dirty flags unchanged', () => {
    const d = designate(F, 'forage', [{ x: 1, y: 1 }], mcfg).map;
    const r = completeHarvest(d, bush, mcfg, bcfg);
    expect(r.map.designations[String(bush)]).toBeUndefined();
    expect(r.map.objects[bush]).toBe('berryBush');
    expect(r.yields).toEqual({});
    expect(r.map.dirtyFlags).toEqual(CLEAN);
  });

  it('regression: chop still removes the tree', () => {
    const d = designate(F, 'chop', [{ x: 4, y: 1 }], mcfg).map;
    const r = completeHarvest(d, 1 * 6 + 4, mcfg, bcfg);
    expect(r.map.objects[1 * 6 + 4]).toBeNull();
  });
});

