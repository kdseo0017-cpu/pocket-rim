/**
 * PR-S S2 save v13 (docs/spec/world.md WLD-98; ARCH-13 revised 2026-12-14): the fortification fields travel as plain
 * JSON, any other schema version is `saveVersionMismatch` (no conversion), and deserializeSave validates the
 * fortification state (MAP-76 invariant) with `invalidSave`.
 */
import { describe, expect, it } from 'vitest';
import { RAID_PRESET_CONFIG } from '../../data/raidPresetConfig';
import type { MapState, StructureKind, TilePos } from '../map';
import { CARDINAL_BIT } from '../map/types';
import { createRaidPresetWorld, deserializeSave, migrateSave, serializeWorld } from './index';
import { CURRENT_SCHEMA_VERSION } from './types';
import type { WorldState } from './types';
import { at, cfg, idxOf, must, W0 } from './testHelpers';
import { SAVE_BUDGET_BYTES } from './fixtures/testHelpers';

const { north: N, east: E } = CARDINAL_BIT;
const C1 = must(W0.colonistIds[0]);

function withFortMap(w: WorldState, entries: readonly (readonly [StructureKind, TilePos, number])[]): WorldState {
  const building = [...w.map.structures.building];
  const facingByTile: Record<string, number> = { ...w.map.facingByTile };
  for (const [kind, p, facing] of entries) {
    building[idxOf(p)] = kind;
    facingByTile[String(idxOf(p))] = facing;
  }
  const map: MapState = { ...w.map, structures: { ...w.map.structures, building }, facingByTile };
  return { ...w, map };
}

/** A world with completed ramparts + a gate, a fortification blueprint with facing and a colonist edge wait. */
const FORT: WorldState = (() => {
  let w = withFortMap(W0, [
    ['rampartWood', at(3, 0), 0],
    ['rampartWood', at(4, 0), E],
    ['gateWood', at(3, 2), E],
  ]);
  const bpTile = idxOf(at(4, -1));
  w = {
    ...w,
    map: {
      ...w.map,
      blueprints: { ...w.map.blueprints, [`building:${bpTile}`]: { kind: 'rampartWood', tile: bpTile, rotation: 0, delivered: {}, workDone: 0, facing: N | E } },
    },
    movementById: {
      ...w.movementById,
      [C1]: { path: [idxOf(at(5, 0))], edgeWait: { from: idxOf(at(4, 0)), to: idxOf(at(5, 0)), kind: 'descend', readyAtTick: 77 } },
    },
  };
  return w;
})();

type Json = Record<string, unknown>;
const saved = (w: WorldState): Json & { world: Json & { map: Json; movementById: Json } } =>
  JSON.parse(JSON.stringify(serializeWorld(w))) as Json & { world: Json & { map: Json; movementById: Json } };

describe('WLD-98 save v13', () => {
  it('CURRENT_SCHEMA_VERSION is 13 and serializeWorld writes it', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(13);
    expect(serializeWorld(W0).schemaVersion).toBe(13);
  });

  it('facingByTile, blueprint facing and edgeWait survive the JSON round trip', () => {
    const raw = saved(FORT);
    expect(raw.world.map.facingByTile).toEqual(FORT.map.facingByTile);
    const back = deserializeSave(raw, cfg);
    expect(back.map.facingByTile).toEqual(FORT.map.facingByTile);
    expect(back.map.blueprints).toEqual(FORT.map.blueprints);
    expect(back.movementById[C1]).toEqual(FORT.movementById[C1]);
    expect(serializeWorld(back)).toEqual(serializeWorld(FORT));
  });

  it('any other version → saveVersionMismatch (12 and 14 alike), before any content check', () => {
    for (const version of [12, 14]) {
      const raw = { ...saved(FORT), schemaVersion: version };
      expect(() => migrateSave(raw), `v${version}`).toThrow('saveVersionMismatch');
      expect(() => deserializeSave(raw, cfg), `v${version}`).toThrow('saveVersionMismatch');
    }
  });

  it('fortification checks → invalidSave', () => {
    const n = W0.map.width * W0.map.height;
    const rampart = String(idxOf(at(4, 0)));
    const gate = String(idxOf(at(3, 2)));
    const plain = String(idxOf(at(-3, -3)));
    const withFacing = (patch: unknown): unknown => {
      const raw = saved(FORT);
      return { ...raw, world: { ...raw.world, map: { ...raw.world.map, facingByTile: patch } } };
    };
    const facingCases: unknown[] = [
      null,
      [],
      { ...FORT.map.facingByTile, [rampart]: 16 },
      { ...FORT.map.facingByTile, [rampart]: -1 },
      { ...FORT.map.facingByTile, [rampart]: 1.5 },
      { ...FORT.map.facingByTile, [rampart]: '2' },
      { ...FORT.map.facingByTile, [gate]: N | E }, // a gate has exactly one bit
      { ...FORT.map.facingByTile, [gate]: 0 },
      { ...FORT.map.facingByTile, [plain]: 0 }, // no fortification on that tile
      { ...FORT.map.facingByTile, [String(n)]: 0 }, // off the grid
      { ...FORT.map.facingByTile, abc: 0 },
      { ...FORT.map.facingByTile, '01': 0 },
      (() => {
        const copy: Record<string, number> = { ...FORT.map.facingByTile };
        delete copy[rampart]; // a fortification tile without its entry
        return copy;
      })(),
    ];
    for (const facing of facingCases) {
      expect(() => deserializeSave(withFacing(facing), cfg), JSON.stringify(facing).slice(0, 60)).toThrow('invalidSave');
    }
    const bpKey = `building:${idxOf(at(4, -1))}`;
    for (const facing of [16, -1, 0.5, 'n', null]) {
      const raw = saved(FORT);
      const map = raw.world.map as Json & { blueprints: Json };
      const bp = { ...(map.blueprints[bpKey] as Json), facing };
      const bad = { ...raw, world: { ...raw.world, map: { ...map, blueprints: { ...map.blueprints, [bpKey]: bp } } } };
      expect(() => deserializeSave(bad, cfg), `bp facing ${String(facing)}`).toThrow('invalidSave');
    }
    const wait = must(FORT.movementById[C1]?.edgeWait);
    for (const edgeWait of [
      { ...wait, kind: 'jump' },
      { ...wait, from: n },
      { ...wait, to: -1 },
      { ...wait, readyAtTick: 1.5 },
      { ...wait, readyAtTick: null },
      null,
    ]) {
      const raw = saved(FORT);
      const bad = {
        ...raw,
        world: { ...raw.world, movementById: { ...raw.world.movementById, [C1]: { path: [idxOf(at(5, 0))], edgeWait } } },
      };
      expect(() => deserializeSave(bad, cfg), JSON.stringify(edgeWait)).toThrow('invalidSave');
    }
  });

  it('the S2 raid preset (a full 2-tile ring) stays within the 200KB budget', () => {
    const text = JSON.stringify(serializeWorld(createRaidPresetWorld(cfg, RAID_PRESET_CONFIG)));
    expect(text.length).toBeLessThanOrEqual(SAVE_BUDGET_BYTES);
  });
});
