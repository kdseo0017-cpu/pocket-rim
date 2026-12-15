import { DEFAULT_PREFS, PREFS_STORAGE_KEY } from './ports';
import type { LocalStorageLike, Prefs, PrefsPort } from './ports';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function defaults(): Prefs {
  return { ...DEFAULT_PREFS, autoPause: { ...DEFAULT_PREFS.autoPause } };
}

/**
 * Overhaul R0 WLD-162 web preferences over `localStorage` (key PREFS_STORAGE_KEY). `storage` null = no
 * localStorage (private mode / SSR): load gives the defaults, save does nothing. Never throws.
 */
export class WebPrefsAdapter implements PrefsPort {
  constructor(private readonly storage: LocalStorageLike | null) {}

  load(): Prefs {
    if (this.storage === null) return defaults();
    let parsed: unknown;
    try {
      const text = this.storage.getItem(PREFS_STORAGE_KEY);
      if (text === null) return defaults();
      parsed = JSON.parse(text);
    } catch {
      return defaults();
    }
    if (!isRecord(parsed) || parsed.version !== DEFAULT_PREFS.version) return defaults();
    const pause = isRecord(parsed.autoPause) ? parsed.autoPause : {};
    return {
      version: DEFAULT_PREFS.version,
      soundEnabled: bool(parsed.soundEnabled, DEFAULT_PREFS.soundEnabled),
      hapticsEnabled: bool(parsed.hapticsEnabled, DEFAULT_PREFS.hapticsEnabled),
      leftHanded: bool(parsed.leftHanded, DEFAULT_PREFS.leftHanded),
      autoPause: {
        raid: bool(pause.raid, DEFAULT_PREFS.autoPause.raid),
        criticalMorale: bool(pause.criticalMorale, DEFAULT_PREFS.autoPause.criticalMorale),
      },
    };
  }

  save(prefs: Prefs): void {
    if (this.storage === null) return;
    try {
      this.storage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // best effort (quota / private mode)
    }
  }
}
