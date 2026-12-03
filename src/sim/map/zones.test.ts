import { describe, expect, it } from 'vitest';
import { ITEM_CATEGORIES, ITEM_KIND_IDS } from '../items/types';
import {
  addZoneTiles,
  createZone,
  deleteZone,
  isValidZoneSettings,
  removeZoneTiles,
} from './index';
import type { ZoneSettings } from './types';
import {
  STOCK,
  W2,
  bcfg,
  ix,
  mcfg,
  withBuilding,
  withStructures,
} from './testHelpers';

describe('MAP-60/61 zones', () => {
  // wall (5,2), table (5,4)-(6,5)
  const Z = withBuilding(withStructures(W2, [['wall', 5, 2]]), 'table', 5, 4);

  it('MAP-60 isValidZoneSettings', () => {
    expect(isValidZoneSettings(STOCK)).toBe(true);
    expect(isValidZoneSettings({ kind: 'stockpile', priority: 'high', allowedCategories: [...ITEM_CATEGORIES], deniedItems: [...ITEM_KIND_IDS] })).toBe(true);
    expect(isValidZoneSettings({ kind: 'growing', crop: 'rice' })).toBe(true);
    expect(isValidZoneSettings({ kind: 'growing', crop: null })).toBe(true);
    for (const bad of [
      null,
      'stockpile',
      { kind: 'farm', crop: null },
      { ...STOCK, priority: 'urgent' },
      { ...STOCK, allowedCategories: ['metal'] },
      { ...STOCK, allowedCategories: 'material' },
      { ...STOCK, deniedItems: ['gold'] },
      { kind: 'growing', crop: 'wildBerry' },
      { kind: 'growing' },
    ]) {
      expect(isValidZoneSettings(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it('MAP-61 createZone: normalized settings, ascending tiles, rejections in order outOfBounds -> impassable -> notSoil -> zoneOccupied', () => {
    const settings: ZoneSettings = {
      kind: 'stockpile',
      priority: 'high',
      allowedCategories: ['rawFood', 'material', 'rawFood'],
      deniedItems: ['wildBerry', 'wood', 'wood'],
    };
    const r = createZone(
      Z,
      settings,
      [{ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 5, y: 2 }, { x: -1, y: 0 }, { x: 9, y: 7 }, { x: 8, y: 6 }, { x: 6, y: 5 }],
      mcfg,
      bcfg,
    );
    expect(r.zoneId).toBe(1);
    expect(r.added).toEqual([1, 0, ix(8, 6)]);
    expect(r.rejected).toEqual([
      { tile: { x: 0, y: 0 }, reason: 'zoneOccupied' },
      { tile: { x: 5, y: 2 }, reason: 'impassable' },
      { tile: { x: -1, y: 0 }, reason: 'outOfBounds' },
      { tile: { x: 9, y: 7 }, reason: 'impassable' },
      { tile: { x: 6, y: 5 }, reason: 'impassable' },
    ]);
    expect(r.map.zonesById).toEqual({
      1: {
        id: 1,
        kind: 'stockpile',
        priority: 'high',
        allowedCategories: ['material', 'rawFood'],
        deniedItems: ['wood', 'wildBerry'],
        tiles: [0, 1, ix(8, 6)],
      },
    });
    expect(r.map.nextZoneSeq).toBe(2);
    expect(r.map.dirtyFlags).toBe(Z.dirtyFlags);
    expect(r.map.structures).toBe(Z.structures);
    expect(r.map.terrain).toBe(Z.terrain);
    expect(JSON.parse(JSON.stringify(r.map.zonesById))).toEqual(r.map.zonesById);
  });

  it('MAP-61 growing zones accept soil only; a tile in another zone is zoneOccupied; nothing accepted => no zone', () => {
    const one = createZone(Z, STOCK, [{ x: 1, y: 0 }, { x: 8, y: 6 }], mcfg, bcfg).map;
    const r = createZone(one, { kind: 'growing', crop: 'rice' }, [{ x: 8, y: 6 }, { x: 2, y: 0 }, { x: 1, y: 0 }, { x: 5, y: 4 }], mcfg, bcfg);
    expect(r.zoneId).toBe(2);
    expect(r.map.zonesById[2]).toEqual({ id: 2, kind: 'growing', crop: 'rice', tiles: [2] });
    expect(r.rejected.map((x) => x.reason)).toEqual(['notSoil', 'zoneOccupied', 'impassable']);
    const none = createZone(one, { kind: 'growing', crop: null }, [{ x: 10, y: 6 }, { x: 99, y: 0 }], mcfg, bcfg);
    expect(none.zoneId).toBeNull();
    expect(none.added).toEqual([]);
    expect(none.map).toBe(one);
  });

  it('MAP-61 addZoneTiles / removeZoneTiles / deleteZone', () => {
    let m = createZone(Z, STOCK, [{ x: 0, y: 0 }, { x: 1, y: 0 }], mcfg, bcfg).map;
    m = createZone(m, { kind: 'growing', crop: null }, [{ x: 2, y: 0 }], mcfg, bcfg).map;

    const add = addZoneTiles(m, 1, [{ x: 3, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 0 }], mcfg, bcfg);
    expect(add.added).toEqual([3]);
    expect(add.rejected.map((x) => x.reason)).toEqual(['zoneOccupied', 'zoneOccupied']);
    expect(add.map.zonesById[1]?.tiles).toEqual([0, 1, 3]);
    expect(addZoneTiles(m, 2, [{ x: 8, y: 6 }], mcfg, bcfg).rejected.map((x) => x.reason)).toEqual(['notSoil']);
    const unknown = addZoneTiles(m, 99, [{ x: 4, y: 0 }], mcfg, bcfg);
    expect(unknown).toEqual({ map: m, added: [], rejected: [] });
    expect(unknown.map).toBe(m);

    const rem = removeZoneTiles(add.map, 1, [{ x: 1, y: 0 }, { x: 7, y: 7 }]);
    expect(rem.removed).toEqual([1]);
    expect(rem.deleted).toBe(false);
    expect(rem.map.zonesById[1]?.tiles).toEqual([0, 3]);
    const last = removeZoneTiles(rem.map, 2, [{ x: 2, y: 0 }]);
    expect(last.deleted).toBe(true);
    expect(last.map.zonesById[2]).toBeUndefined();
    expect(removeZoneTiles(rem.map, 1, [{ x: 9, y: 9 }]).map).toBe(rem.map);
    expect(removeZoneTiles(rem.map, 99, [{ x: 0, y: 0 }])).toEqual({ map: rem.map, removed: [], deleted: false });

    const del = deleteZone(rem.map, 1);
    expect(Object.keys(del.zonesById)).toEqual(['2']);
    expect(deleteZone(del, 1)).toBe(del);
    expect(del.nextZoneSeq).toBe(3); // ids are never reused
  });
});
