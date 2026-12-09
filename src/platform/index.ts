import { IndexedDbStorageAdapter } from './indexedDbStorage';
import { MemoryStorageAdapter } from './memoryStorage';
import { HOST_CONFIG } from '../data/hostConfig';
import { NoopAudioAdapter } from './noop';
import type { PlatformPorts } from './ports';
import { WebHapticAdapter } from './webHaptic';

export * from './ports';
export { IndexedDbStorageAdapter } from './indexedDbStorage';
export type { IndexedDbStorageOptions } from './indexedDbStorage';
export { MemoryStorageAdapter } from './memoryStorage';
export { NoopAudioAdapter, NoopHapticAdapter } from './noop';
export { requestPersistentStorage } from './persist';
export { WebHapticAdapter } from './webHaptic';
export type { VibrateEnv } from './webHaptic';

/**
 * Web platform composition (ARCH-18): IndexedDB when available, memory storage otherwise; PR-W3-3A haptics through
 * `navigator.vibrate` where the browser has it (a no-op elsewhere).
 */
export function createWebPorts(env: { readonly indexedDB?: IDBFactory } = globalThis): PlatformPorts {
  return {
    storage: env.indexedDB ? new IndexedDbStorageAdapter({ factory: env.indexedDB }) : new MemoryStorageAdapter(),
    audio: new NoopAudioAdapter(),
    haptic: new WebHapticAdapter(HOST_CONFIG.haptics.patternsMs),
  };
}
