import type { StoragePort } from './ports';

/** In-memory StoragePort (tests, SSR fallback). Values are kept per adapter instance. */
export class MemoryStorageAdapter implements StoragePort {
  readonly #values = new Map<string, string>();

  getItem(key: string): Promise<string | null> {
    return Promise.resolve(this.#values.get(key) ?? null);
  }

  setItem(key: string, value: string): Promise<void> {
    this.#values.set(key, value);
    return Promise.resolve();
  }

  removeItem(key: string): Promise<void> {
    this.#values.delete(key);
    return Promise.resolve();
  }

  listKeys(prefix: string): Promise<readonly string[]> {
    const keys = [...this.#values.keys()].filter((key) => key.startsWith(prefix)).sort();
    return Promise.resolve(keys);
  }
}
