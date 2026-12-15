import { DEFAULT_PREFS } from './ports';
import type { LocalStorageLike, Prefs, PrefsPort } from './ports';

/**
 * Overhaul R0 WLD-162 web preferences over `localStorage` (key PREFS_STORAGE_KEY). `storage` null = no
 * localStorage (private mode / SSR): load gives the defaults, save does nothing.
 * STUB (overhaul R0 1B): returns the defaults and saves nothing — the body comes in stage 2.
 */
export class WebPrefsAdapter implements PrefsPort {
  constructor(private readonly storage: LocalStorageLike | null) {}

  load(): Prefs {
    void this.storage;
    return { ...DEFAULT_PREFS, autoPause: { ...DEFAULT_PREFS.autoPause } };
  }

  save(_prefs: Prefs): void {}
}
