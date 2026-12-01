import { STORAGE_UNAVAILABLE } from './ports';
import type { StoragePort } from './ports';

export interface IndexedDbStorageOptions {
  readonly dbName?: string;
  readonly storeName?: string;
  /** Default: `globalThis.indexedDB`. `null` = no IndexedDB available. */
  readonly factory?: IDBFactory | null;
}

const DEFAULT_DB_NAME = 'pocket-rim';
const DEFAULT_STORE_NAME = 'kv';
const DB_VERSION = 1;

function unavailable(): Error {
  return new Error(STORAGE_UNAVAILABLE);
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(unavailable());
  });
}

function transactionComplete(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(unavailable());
    transaction.onabort = () => reject(unavailable());
  });
}

/**
 * StoragePort backed by IndexedDB (ARCH-18). The database is opened lazily on first use and the open
 * promise is cached. Every failure rejects with `Error(STORAGE_UNAVAILABLE)`.
 */
export class IndexedDbStorageAdapter implements StoragePort {
  readonly #dbName: string;
  readonly #storeName: string;
  readonly #factory: IDBFactory | null;
  #db: Promise<IDBDatabase> | null = null;

  constructor(options: IndexedDbStorageOptions = {}) {
    this.#dbName = options.dbName ?? DEFAULT_DB_NAME;
    this.#storeName = options.storeName ?? DEFAULT_STORE_NAME;
    this.#factory = options.factory === undefined ? (globalThis.indexedDB ?? null) : options.factory;
  }

  getItem(key: string): Promise<string | null> {
    return this.#run(async (db) => {
      const store = db.transaction(this.#storeName, 'readonly').objectStore(this.#storeName);
      const value: unknown = await requestResult(store.get(key));
      return typeof value === 'string' ? value : null;
    });
  }

  setItem(key: string, value: string): Promise<void> {
    return this.#run(async (db) => {
      const transaction = db.transaction(this.#storeName, 'readwrite');
      const completed = transactionComplete(transaction);
      transaction.objectStore(this.#storeName).put(value, key);
      await completed;
    });
  }

  removeItem(key: string): Promise<void> {
    return this.#run(async (db) => {
      const transaction = db.transaction(this.#storeName, 'readwrite');
      const completed = transactionComplete(transaction);
      transaction.objectStore(this.#storeName).delete(key);
      await completed;
    });
  }

  listKeys(prefix: string): Promise<readonly string[]> {
    return this.#run(async (db) => {
      const store = db.transaction(this.#storeName, 'readonly').objectStore(this.#storeName);
      const keys = await requestResult(store.getAllKeys());
      return keys.filter((key): key is string => typeof key === 'string' && key.startsWith(prefix)).sort();
    });
  }

  async #run<T>(operation: (db: IDBDatabase) => Promise<T>): Promise<T> {
    try {
      return await operation(await this.#database());
    } catch {
      throw unavailable();
    }
  }

  #database(): Promise<IDBDatabase> {
    this.#db ??= this.#open();
    return this.#db;
  }

  #open(): Promise<IDBDatabase> {
    const factory = this.#factory;
    if (factory === null) return Promise.reject(unavailable());

    return new Promise((resolve, reject) => {
      let request: IDBOpenDBRequest;
      try {
        request = factory.open(this.#dbName, DB_VERSION);
      } catch {
        reject(unavailable());
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(this.#storeName)) db.createObjectStore(this.#storeName);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(unavailable());
    });
  }
}
