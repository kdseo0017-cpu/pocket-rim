/**
 * Platform ports (ARCH-18). Storage, audio and haptics live behind these thin interfaces so the web
 * implementations (IndexedDB, no-op audio / haptics) can later be swapped 1:1 for native adapters
 * (Capacitor). Nothing outside src/platform may call IndexedDB, Web Audio or navigator.vibrate directly.
 */

/** Async string key-value store. Values are JSON text produced by the save layer (ARCH-13). */
export interface StoragePort {
  /** Stored value for `key`, or null when absent. */
  getItem(key: string): Promise<string | null>;
  /** Creates or replaces the value for `key`. */
  setItem(key: string, value: string): Promise<void>;
  /** Removes `key` (absent key: no error). */
  removeItem(key: string): Promise<void>;
  /** Every stored key starting with `prefix`, sorted ascending (code-unit order). */
  listKeys(prefix: string): Promise<readonly string[]>;
}

/**
 * UI cues (tap / confirm / reject / alert) and PR-W3-3B combat cues: ally / enemy shot, hit impact, enemy down,
 * contact breach, weak / strong EMP pulse, raid alarm, victory (raid repelled). Recipes: HostConfig.audio.cues.
 */
export type AudioCueId =
  | 'tap'
  | 'confirm'
  | 'reject'
  | 'alert'
  | 'allyShot'
  | 'enemyShot'
  | 'impact'
  | 'kill'
  | 'breach'
  | 'empWeak'
  | 'empStrong'
  | 'raidAlarm'
  | 'victory';
export const AUDIO_CUE_IDS: readonly AudioCueId[] = [
  'tap',
  'confirm',
  'reject',
  'alert',
  'allyShot',
  'enemyShot',
  'impact',
  'kill',
  'breach',
  'empWeak',
  'empStrong',
  'raidAlarm',
  'victory',
];

export interface AudioPort {
  /** Plays the cue (best effort): nothing before `unlock`, while muted, or when the output is unavailable. */
  play(cue: AudioCueId): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  /**
   * Call from inside a user gesture handler (pointerdown / keydown): creates or resumes the audio output — browsers
   * (iOS Safari, Chrome autoplay policy) only allow sound to start from a gesture. Repeated calls are cheap.
   */
  unlock(): void;
}

/** PR-W3-3A adds the combat juice cues (render/juice.ts JuiceHaptic): light / heavy impact, raid end, raid warning. */
export type HapticPatternId = 'tap' | 'confirm' | 'reject' | 'impactLight' | 'impactHeavy' | 'success' | 'warning';
export const HAPTIC_PATTERN_IDS: readonly HapticPatternId[] = [
  'tap',
  'confirm',
  'reject',
  'impactLight',
  'impactHeavy',
  'success',
  'warning',
];

export interface HapticPort {
  pulse(pattern: HapticPatternId): void;
}

export interface PlatformPorts {
  readonly storage: StoragePort;
  readonly audio: AudioPort;
  readonly haptic: HapticPort;
  /** Overhaul R0 WLD-162: player preferences (web: localStorage `pocketRim_prefs`). */
  readonly prefs: PrefsPort;
}

/** Message of every Error a StoragePort implementation rejects with. */
export const STORAGE_UNAVAILABLE = 'storageUnavailable';

/**
 * GDD 6-2: the part of the browser environment `requestPersistentStorage(env = globalThis)` reads (injected for tests).
 * `requestPersistentStorage` calls `env.navigator.storage.persist()` once and resolves to its result; a missing API,
 * a rejection or a synchronous throw resolves to false (never rejects) — the app keeps working on best-effort storage.
 */
export interface PersistentStorageEnv {
  readonly navigator?: { readonly storage?: { readonly persist?: () => Promise<boolean> } };
}

// ---------------------------------------------------------------------------
// Overhaul R0 WLD-162: player preferences (never part of a save; survive every save reset / delete / import)
// ---------------------------------------------------------------------------

/** WLD-162 localStorage key of the web preferences (read / written only inside src/platform). */
export const PREFS_STORAGE_KEY = 'pocketRim_prefs';

export interface Prefs {
  readonly version: 1;
  readonly soundEnabled: boolean;
  readonly hapticsEnabled: boolean;
  readonly leftHanded: boolean;
  readonly autoPause: { readonly raid: boolean; readonly criticalMorale: boolean };
}

/** WLD-162 defaults: every missing / broken field falls back to its value here. */
export const DEFAULT_PREFS: Prefs = {
  version: 1,
  soundEnabled: true,
  hapticsEnabled: true,
  leftHanded: false,
  autoPause: { raid: true, criticalMorale: true },
};

/**
 * WLD-162 synchronous preferences store. Never throws:
 * - `load()`: the stored value when it is a JSON object with `version === 1`, each of the four booleans and the two
 *   `autoPause` booleans taken from it when it is a boolean, else that field's DEFAULT_PREFS value (a non-object
 *   `autoPause` → both defaults); a missing key, unreadable storage, invalid JSON, a non-object or another `version`
 *   → DEFAULT_PREFS. Always a fresh object (never the DEFAULT_PREFS reference).
 * - `save(prefs)`: writes `JSON.stringify(prefs)` under PREFS_STORAGE_KEY; a storage failure is swallowed.
 */
export interface PrefsPort {
  load(): Prefs;
  save(prefs: Prefs): void;
}

/** WLD-162 the slice of `window.localStorage` the web adapter uses (injected for tests). */
export interface LocalStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
