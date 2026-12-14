import { describe, expect, it } from 'vitest';
import { HOST_CONFIG } from '../data/hostConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { MemoryStorageAdapter } from '../platform/memoryStorage';
import type { StoragePort } from '../platform/ports';
import { STORAGE_UNAVAILABLE } from '../platform/ports';
import { createWorld, serializeWorld, stepWorld } from '../sim/world';
import { CURRENT_SCHEMA_VERSION } from '../sim/world/types';
import type { WorldState } from '../sim/world/types';
import { createSaveSlots } from './saveSlots';
import { exportFileName, exportSaveJson, importSaveJson } from './transfer';
import { SaveError } from './types';
import type { SaveErrorKey, SlotRef } from './types';

const AUTO = HOST_CONFIG.saves.autoSlotCount;
const MANUAL = HOST_CONFIG.saves.manualSlotCount;
const W0 = createWorld(31, SIM_CONFIG);

function worldAt(tick: number): WorldState {
  return { ...W0, tick };
}

function setup(storage: StoragePort = new MemoryStorageAdapter(), now = () => 1_700_000_000_000) {
  return { storage, slots: createSaveSlots({ storage, autoSlotCount: AUTO, manualSlotCount: MANUAL, now }) };
}

async function expectSaveError(promise: Promise<unknown>, key: SaveErrorKey): Promise<void> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(SaveError);
  expect((error as SaveError).key).toBe(key);
}

function expectSaveErrorSync(fn: () => unknown, key: SaveErrorKey): void {
  let caught: unknown = null;
  try {
    fn();
  } catch (e) {
    caught = e;
  }
  expect(caught).toBeInstanceOf(SaveError);
  expect((caught as SaveError).key).toBe(key);
}

describe('ARCH-13/18 save slots: 3 rolling auto + 2 manual', () => {
  it('week-1 slot counts', () => {
    expect(AUTO).toBe(3);
    expect(MANUAL).toBe(2);
  });

  it('list: auto slots then manual slots, all empty at first', async () => {
    const { slots } = setup();
    expect(await slots.list()).toEqual([
      ...Array.from({ length: AUTO }, (_, index) => ({ kind: 'auto', index, meta: null, corrupt: false })),
      ...Array.from({ length: MANUAL }, (_, index) => ({ kind: 'manual', index, meta: null, corrupt: false })),
    ]);
  });

  it('saveAuto fills empty auto slots in order, then overwrites the oldest (smallest seq)', async () => {
    const { slots } = setup();
    const metas = [];
    for (let i = 0; i < AUTO + 2; i++) metas.push(await slots.saveAuto(worldAt(100 + i)));
    expect(metas.map((m) => [m.index, m.seq, m.tick])).toEqual([
      [0, 1, 100],
      [1, 2, 101],
      [2, 3, 102],
      [0, 4, 103],
      [1, 5, 104],
    ]);
    const list = await slots.list();
    expect(list.filter((s) => s.kind === 'auto').map((s) => s.meta?.tick)).toEqual([103, 104, 102]);
  });

  it('meta records tick, seq, wall clock and schema version; seq is global across kinds', async () => {
    const { slots } = setup(new MemoryStorageAdapter(), () => 42);
    await slots.saveAuto(worldAt(5));
    const meta = await slots.saveManual(1, worldAt(9));
    expect(meta).toEqual({ kind: 'manual', index: 1, tick: 9, seq: 2, savedAtMs: 42, schemaVersion: CURRENT_SCHEMA_VERSION });
  });

  it('saveManual rejects indices outside the manual range', async () => {
    const { slots } = setup();
    await expect(slots.saveManual(MANUAL, W0)).rejects.toBeInstanceOf(RangeError);
    await expect(slots.saveManual(-1, W0)).rejects.toBeInstanceOf(RangeError);
  });

  it('load round-trips the world through serializeWorld / deserializeSave', async () => {
    const { slots } = setup();
    const played = stepWorld(W0, [{ type: 'debugAddResource', resource: 'steel', amount: 3 }], SIM_CONFIG).world;
    await slots.saveManual(0, played);
    const loaded = await slots.load({ kind: 'manual', index: 0 });
    expect(loaded).toEqual(played);
  });

  it('uses the documented storage keys and JSON value shape', async () => {
    const { storage, slots } = setup();
    await slots.saveAuto(W0);
    await slots.saveManual(1, W0);
    expect(await storage.listKeys('save:')).toEqual(['save:auto-0', 'save:manual-1']);
    const stored = JSON.parse((await storage.getItem('save:auto-0')) ?? 'null');
    expect(stored.save).toEqual(JSON.parse(JSON.stringify(serializeWorld(W0))));
    expect(stored.meta.kind).toBe('auto');
  });

  it('load of an empty slot -> SaveError slotEmpty; remove empties a slot', async () => {
    const { slots } = setup();
    await expectSaveError(slots.load({ kind: 'auto', index: 0 }), 'slotEmpty');
    await slots.saveAuto(W0);
    await slots.remove({ kind: 'auto', index: 0 });
    await expectSaveError(slots.load({ kind: 'auto', index: 0 }), 'slotEmpty');
  });

  it('corrupt values: listed as corrupt, load -> invalidSave, reused first by saveAuto', async () => {
    const { storage, slots } = setup();
    await slots.saveAuto(worldAt(1));
    await slots.saveAuto(worldAt(2));
    await slots.saveAuto(worldAt(3));
    await storage.setItem('save:auto-1', 'not json at all');
    const list = await slots.list();
    expect(list[1]).toEqual({ kind: 'auto', index: 1, meta: null, corrupt: true });
    await expectSaveError(slots.load({ kind: 'auto', index: 1 }), 'invalidSave');
    const meta = await slots.saveAuto(worldAt(4));
    expect(meta.index).toBe(1);
  });

  it('PR-S S2 WLD-98: an older or newer schema version -> saveVersionMismatch (no conversion)', async () => {
    for (const version of [CURRENT_SCHEMA_VERSION - 1, CURRENT_SCHEMA_VERSION + 1]) {
      const { storage, slots } = setup();
      const ref: SlotRef = { kind: 'manual', index: 0 };
      await slots.saveManual(0, W0);
      const stored = JSON.parse((await storage.getItem('save:manual-0')) ?? 'null');
      await storage.setItem('save:manual-0', JSON.stringify({ ...stored, save: { ...stored.save, schemaVersion: version } }));
      await expectSaveError(slots.load(ref), 'saveVersionMismatch');
    }
  });

  it('storage failures surface as SaveError storageUnavailable', async () => {
    const broken: StoragePort = {
      getItem: () => Promise.reject(new Error(STORAGE_UNAVAILABLE)),
      setItem: () => Promise.reject(new Error(STORAGE_UNAVAILABLE)),
      removeItem: () => Promise.reject(new Error(STORAGE_UNAVAILABLE)),
      listKeys: () => Promise.reject(new Error(STORAGE_UNAVAILABLE)),
    };
    const { slots } = setup(broken);
    await expectSaveError(slots.load({ kind: 'auto', index: 0 }), 'storageUnavailable');
    await expectSaveError(slots.saveManual(0, W0), 'storageUnavailable');
    await expectSaveError(slots.saveAuto(W0), 'storageUnavailable');
  });
});

describe('ARCH-13 JSON export / import', () => {
  it('export = JSON of serializeWorld; import restores the same world', () => {
    const text = exportSaveJson(W0);
    expect(JSON.parse(text)).toEqual(JSON.parse(JSON.stringify(serializeWorld(W0))));
    expect(importSaveJson(text)).toEqual(W0);
  });

  it('import errors map to i18n keys', () => {
    expectSaveErrorSync(() => importSaveJson('{{{'), 'invalidSave');
    expectSaveErrorSync(() => importSaveJson('[]'), 'invalidSave');
    expectSaveErrorSync(() => importSaveJson('null'), 'invalidSave');
    // PR-S S2 WLD-98: the version is checked before the content — an old envelope is a mismatch even without a world.
    expectSaveErrorSync(() => importSaveJson('{"schemaVersion":1}'), 'saveVersionMismatch');
    expectSaveErrorSync(() => importSaveJson(JSON.stringify({ schemaVersion: CURRENT_SCHEMA_VERSION })), 'invalidSave');
    for (const version of [CURRENT_SCHEMA_VERSION - 1, CURRENT_SCHEMA_VERSION + 1]) {
      expectSaveErrorSync(() => importSaveJson(JSON.stringify({ schemaVersion: version, world: {} })), 'saveVersionMismatch');
    }
  });

  it('export file name carries the tick', () => {
    expect(exportFileName(worldAt(1234))).toBe('pocket-rim-t1234.json');
  });
});
