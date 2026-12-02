import { IndexedDbStorageAdapter } from './indexedDbStorage';
import { MemoryStorageAdapter } from './memoryStorage';
import { NoopAudioAdapter, NoopHapticAdapter } from './noop';
import type { PlatformPorts } from './ports';

export * from './ports';
export { IndexedDbStorageAdapter } from './indexedDbStorage';
export type { IndexedDbStorageOptions } from './indexedDbStorage';
export { MemoryStorageAdapter } from './memoryStorage';
export { NoopAudioAdapter, NoopHapticAdapter } from './noop';
export { requestPersistentStorage } from './persist';

/** Web platform composition (ARCH-18): IndexedDB when available, memory storage otherwise. */
export function createWebPorts(env: { readonly indexedDB?: IDBFactory } = globalThis): PlatformPorts {
  return {
    storage: env.indexedDB ? new IndexedDbStorageAdapter({ factory: env.indexedDB }) : new MemoryStorageAdapter(),
    audio: new NoopAudioAdapter(),
    haptic: new NoopHapticAdapter(),
  };
}
