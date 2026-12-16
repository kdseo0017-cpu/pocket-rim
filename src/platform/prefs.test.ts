import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, PREFS_STORAGE_KEY } from './ports';
import type { LocalStorageLike, Prefs } from './ports';
import { WebPrefsAdapter } from './webPrefs';

/** In-memory localStorage double. */
class FakeLocalStorage implements LocalStorageLike {
  readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

const throwing: LocalStorageLike = {
  getItem: () => {
    throw new Error('SecurityError');
  },
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
};

const CUSTOM: Prefs = { version: 1, soundEnabled: false, hapticsEnabled: false, leftHanded: true, autoPause: { raid: false, criticalMorale: true } };

describe('WLD-162 PrefsPort (pocketRim_prefs, src/platform only)', () => {
  it('key and defaults are the WLD-162 values', () => {
    expect(PREFS_STORAGE_KEY).toBe('pocketRim_prefs');
    expect(DEFAULT_PREFS).toEqual({
      version: 1,
      soundEnabled: true,
      hapticsEnabled: true,
      leftHanded: false,
      autoPause: { raid: true, criticalMorale: true },
    });
  });

  it('save writes JSON under pocketRim_prefs and load reads it back', () => {
    const storage = new FakeLocalStorage();
    const prefs = new WebPrefsAdapter(storage);
    prefs.save(CUSTOM);
    expect(JSON.parse(storage.data.get('pocketRim_prefs') ?? 'null')).toEqual(CUSTOM);
    expect([...storage.data.keys()]).toEqual(['pocketRim_prefs']);
    expect(prefs.load()).toEqual(CUSTOM);
    expect(new WebPrefsAdapter(storage).load()).toEqual(CUSTOM);
  });

  it('missing key, no storage, unreadable storage, bad JSON, non-object or another version → defaults (no throw)', () => {
    expect(new WebPrefsAdapter(new FakeLocalStorage()).load()).toEqual(DEFAULT_PREFS);
    expect(new WebPrefsAdapter(null).load()).toEqual(DEFAULT_PREFS);
    expect(new WebPrefsAdapter(throwing).load()).toEqual(DEFAULT_PREFS);
    for (const text of ['{{{', 'null', '[]', '7', '"x"', JSON.stringify({ ...CUSTOM, version: 2 }), JSON.stringify({ ...CUSTOM, version: '1' }), JSON.stringify({ soundEnabled: false })]) {
      const storage = new FakeLocalStorage();
      storage.setItem(PREFS_STORAGE_KEY, text);
      expect(new WebPrefsAdapter(storage).load(), text).toEqual(DEFAULT_PREFS);
    }
  });

  it('a broken field falls back alone; the other fields are kept', () => {
    const cases: readonly [Record<string, unknown>, Prefs][] = [
      [{ ...CUSTOM, soundEnabled: 'no' }, { ...CUSTOM, soundEnabled: true }],
      [{ ...CUSTOM, hapticsEnabled: 0 }, { ...CUSTOM, hapticsEnabled: true }],
      [{ ...CUSTOM, leftHanded: null }, { ...CUSTOM, leftHanded: false }],
      [{ ...CUSTOM, autoPause: { raid: 'x', criticalMorale: false } }, { ...CUSTOM, autoPause: { raid: true, criticalMorale: false } }],
      [{ ...CUSTOM, autoPause: 3 }, { ...CUSTOM, autoPause: { raid: true, criticalMorale: true } }],
      [{ version: 1 }, DEFAULT_PREFS],
      [{ ...CUSTOM, extra: 'ignored' }, CUSTOM],
    ];
    for (const [stored, expected] of cases) {
      const storage = new FakeLocalStorage();
      storage.setItem(PREFS_STORAGE_KEY, JSON.stringify(stored));
      expect(new WebPrefsAdapter(storage).load(), JSON.stringify(stored)).toEqual(expected);
    }
  });

  it('a storage write failure is swallowed; load never returns the DEFAULT_PREFS object itself', () => {
    expect(() => new WebPrefsAdapter(throwing).save(CUSTOM)).not.toThrow();
    expect(() => new WebPrefsAdapter(null).save(CUSTOM)).not.toThrow();
    const loaded = new WebPrefsAdapter(null).load();
    expect(loaded).not.toBe(DEFAULT_PREFS);
    expect(loaded.autoPause).not.toBe(DEFAULT_PREFS.autoPause);
  });

  it('the legacy pref:audioMuted key is never read', () => {
    const storage = new FakeLocalStorage();
    storage.setItem('pref:audioMuted', 'true');
    expect(new WebPrefsAdapter(storage).load().soundEnabled).toBe(true);
  });
});
