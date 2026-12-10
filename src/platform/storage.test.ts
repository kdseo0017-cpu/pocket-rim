import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { createWebPorts, requestPersistentStorage } from './index';
import { WebAudioAdapter } from './webAudio';
import { WebHapticAdapter } from './webHaptic';
import { IndexedDbStorageAdapter } from './indexedDbStorage';
import { MemoryStorageAdapter } from './memoryStorage';
import { NoopAudioAdapter, NoopHapticAdapter } from './noop';
import { STORAGE_UNAVAILABLE } from './ports';
import type { StoragePort } from './ports';

let dbSeq = 0;
const factories: ReadonlyArray<readonly [string, () => StoragePort]> = [
  ['MemoryStorageAdapter', () => new MemoryStorageAdapter()],
  ['IndexedDbStorageAdapter', () => new IndexedDbStorageAdapter({ dbName: `test-${++dbSeq}`, factory: new IDBFactory() })],
];

describe.each(factories)('ARCH-18 StoragePort contract: %s', (_name, make) => {
  it('missing key -> null', async () => {
    expect(await make().getItem('nope')).toBeNull();
  });

  it('set / get / overwrite / remove', async () => {
    const s = make();
    await s.setItem('save:a', '{"x":1}');
    expect(await s.getItem('save:a')).toBe('{"x":1}');
    await s.setItem('save:a', '{"x":2}');
    expect(await s.getItem('save:a')).toBe('{"x":2}');
    await s.removeItem('save:a');
    expect(await s.getItem('save:a')).toBeNull();
    await expect(s.removeItem('save:a')).resolves.toBeUndefined();
  });

  it('listKeys returns only keys with the prefix, sorted ascending', async () => {
    const s = make();
    await s.setItem('save:manual-1', '1');
    await s.setItem('other', '2');
    await s.setItem('save:auto-0', '3');
    await s.setItem('save:auto-2', '4');
    expect(await s.listKeys('save:')).toEqual(['save:auto-0', 'save:auto-2', 'save:manual-1']);
    expect(await s.listKeys('zzz')).toEqual([]);
  });

  it('stores large JSON text unchanged', async () => {
    const s = make();
    const big = JSON.stringify({ tiles: Array.from({ length: 56 * 56 }, (_, i) => (i % 7 === 0 ? null : 'soil')) });
    await s.setItem('big', big);
    expect(await s.getItem('big')).toBe(big);
  });
});

describe('IndexedDbStorageAdapter', () => {
  it('persists across adapter instances on the same database', async () => {
    const factory = new IDBFactory();
    const a = new IndexedDbStorageAdapter({ dbName: 'persist', factory });
    await a.setItem('k', 'v');
    const b = new IndexedDbStorageAdapter({ dbName: 'persist', factory });
    expect(await b.getItem('k')).toBe('v');
  });

  it('without an IndexedDB factory every call rejects with storageUnavailable', async () => {
    const s = new IndexedDbStorageAdapter({ dbName: 'x', factory: null });
    await expect(s.getItem('k')).rejects.toThrow(STORAGE_UNAVAILABLE);
    await expect(s.setItem('k', 'v')).rejects.toThrow(STORAGE_UNAVAILABLE);
    await expect(s.removeItem('k')).rejects.toThrow(STORAGE_UNAVAILABLE);
    await expect(s.listKeys('')).rejects.toThrow(STORAGE_UNAVAILABLE);
  });
});

describe('ARCH-18 platform ports', () => {
  it('no-op audio / haptic adapters accept every call', () => {
    const audio = new NoopAudioAdapter();
    const haptic = new NoopHapticAdapter();
    expect(() => {
      audio.setMuted(true);
      audio.play('tap');
      audio.play('alert');
      haptic.pulse('confirm');
      haptic.pulse('reject');
    }).not.toThrow();
  });

  it('GDD 6-2 requestPersistentStorage asks navigator.storage.persist() once and never fails', async () => {
    let calls = 0;
    const granted = { navigator: { storage: { persist: () => (calls++, Promise.resolve(true)) } } };
    await expect(requestPersistentStorage(granted)).resolves.toBe(true);
    expect(calls).toBe(1);
    const denied = { navigator: { storage: { persist: () => Promise.resolve(false) } } };
    await expect(requestPersistentStorage(denied)).resolves.toBe(false);
    // Missing API pieces and failures are harmless: false, no throw, no rejection.
    await expect(requestPersistentStorage({})).resolves.toBe(false);
    await expect(requestPersistentStorage({ navigator: {} })).resolves.toBe(false);
    await expect(requestPersistentStorage({ navigator: { storage: {} } })).resolves.toBe(false);
    const rejects = { navigator: { storage: { persist: () => Promise.reject(new Error('no')) } } };
    await expect(requestPersistentStorage(rejects)).resolves.toBe(false);
    const throws = {
      navigator: {
        storage: {
          persist: (): Promise<boolean> => {
            throw new Error('sync');
          },
        },
      },
    };
    await expect(requestPersistentStorage(throws)).resolves.toBe(false);
  });

  it('createWebPorts uses IndexedDB when available, memory storage otherwise', () => {
    const withIdb = createWebPorts({ indexedDB: new IDBFactory() });
    expect(withIdb.storage).toBeInstanceOf(IndexedDbStorageAdapter);
    const without = createWebPorts({});
    expect(without.storage).toBeInstanceOf(MemoryStorageAdapter);
    // PR-W3-3B: procedural Web Audio SFX (silent until the app unlocks it from a user gesture).
    expect(without.audio).toBeInstanceOf(WebAudioAdapter);
    // PR-W3-3A: the web haptic port is navigator.vibrate-backed (a no-op where the browser has none).
    expect(without.haptic).toBeInstanceOf(WebHapticAdapter);
  });
});
