import type { PersistentStorageEnv } from './ports';

/** GDD 6-2: ask `navigator.storage.persist()` once; missing API, rejection or sync throw -> false (never rejects). */
export async function requestPersistentStorage(env: PersistentStorageEnv = globalThis): Promise<boolean> {
  try {
    const result = await env.navigator?.storage?.persist?.();
    return result ?? false;
  } catch {
    return false;
  }
}
