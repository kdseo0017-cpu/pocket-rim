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

export type AudioCueId = 'tap' | 'confirm' | 'reject' | 'alert';

export interface AudioPort {
  play(cue: AudioCueId): void;
  setMuted(muted: boolean): void;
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
