import { IndexedDbStorageAdapter } from './indexedDbStorage';
import { MemoryStorageAdapter } from './memoryStorage';
import { HOST_CONFIG } from '../data/hostConfig';
import type { PlatformPorts } from './ports';
import { WebAudioAdapter } from './webAudio';
import { WebHapticAdapter } from './webHaptic';
import { WebPrefsAdapter } from './webPrefs';

export * from './ports';
export { IndexedDbStorageAdapter } from './indexedDbStorage';
export type { IndexedDbStorageOptions } from './indexedDbStorage';
export { MemoryStorageAdapter } from './memoryStorage';
export { NoopAudioAdapter, NoopHapticAdapter } from './noop';
export { requestPersistentStorage } from './persist';
export { WebAudioAdapter } from './webAudio';
export type { AudioContextLike, WebAudioEnv } from './webAudio';
export { WebHapticAdapter } from './webHaptic';
export type { VibrateEnv } from './webHaptic';
export { WebPrefsAdapter } from './webPrefs';

/**
 * Web platform composition (ARCH-18): IndexedDB when available, memory storage otherwise; PR-W3-3A haptics through
 * `navigator.vibrate` where the browser has it (a no-op elsewhere); PR-W3-3B procedural Web Audio SFX (silent until
 * the app calls `audio.unlock()` from a user gesture). Overhaul R0 WLD-162: preferences over `localStorage` when the
 * browser has it (reading the property can throw in some private modes — then no storage, defaults only).
 */
export function createWebPorts(
  env: { readonly indexedDB?: IDBFactory; readonly localStorage?: Storage } = globalThis,
): PlatformPorts {
  let local: Storage | null = null;
  try {
    local = env.localStorage ?? null;
  } catch {
    local = null;
  }
  return {
    prefs: new WebPrefsAdapter(local),
    storage: env.indexedDB ? new IndexedDbStorageAdapter({ factory: env.indexedDB }) : new MemoryStorageAdapter(),
    audio: new WebAudioAdapter(HOST_CONFIG.audio),
    haptic: new WebHapticAdapter(HOST_CONFIG.haptics.patternsMs),
  };
}
