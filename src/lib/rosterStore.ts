/**
 * Tiny promise wrapper over IndexedDB for the roster state: one database ("tumbleweed"), one object
 * store ("kv"), string keys. No library.
 *
 * Every failure (no `indexedDB`, open error/blocked/timeout, request or transaction error, abort,
 * quota) rejects with a RosterStoreUnavailableError so the caller can fall back to localStorage.
 * Writes resolve only on transaction `complete` (durable and atomic), never on request success.
 */

import { isDemo } from "./demoMode";

export const ROSTER_DB_NAME = "tumbleweed";
export const ROSTER_DB_VERSION = 1;
export const ROSTER_STORE_NAME = "kv";

const OPEN_TIMEOUT_MS = 5000;

export class RosterStoreUnavailableError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = "RosterStoreUnavailableError";
  }
}

let dbPromise: Promise<IDBDatabase> | null = null;

function getIndexedDB(): IDBFactory | undefined {
  if (isDemo) return undefined;
  try {
    return typeof indexedDB === "undefined" ? undefined : indexedDB;
  } catch {
    return undefined; // some browsers throw on access when storage is disabled
  }
}

/** True when the browser exposes IndexedDB at all (it may still fail to open). */
export function isRosterStoreSupported(): boolean {
  return getIndexedDB() !== undefined;
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const factory = getIndexedDB();
  if (!factory) return Promise.reject(new RosterStoreUnavailableError("indexedDB is not available"));

  const p = new Promise<IDBDatabase>((resolve, reject) => {
    let settled = false;
    const fail = (msg: string, cause?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new RosterStoreUnavailableError(msg, cause));
    };
    const timer = setTimeout(() => fail("indexedDB open timed out"), OPEN_TIMEOUT_MS);

    let req: IDBOpenDBRequest;
    try {
      req = factory.open(ROSTER_DB_NAME, ROSTER_DB_VERSION);
    } catch (err) {
      fail("indexedDB open threw", err);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(ROSTER_STORE_NAME)) db.createObjectStore(ROSTER_STORE_NAME);
    };
    req.onsuccess = () => {
      const db = req.result;
      if (settled) {
        db.close();
        return;
      }
      settled = true;
      clearTimeout(timer);
      // Another tab wants to upgrade/delete the database: step aside so it is not blocked, and
      // reopen lazily on the next call.
      db.onversionchange = () => {
        db.close();
        if (dbPromise === p) dbPromise = null;
      };
      db.onclose = () => {
        if (dbPromise === p) dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => fail("indexedDB open failed", req.error);
    // Another tab holds an older version open and did not close: do not hang, fall back.
    req.onblocked = () => fail("indexedDB open blocked by another tab");
  });
  dbPromise = p;
  // A failed open must not be cached forever (e.g. a transient block); retry next time.
  p.catch(() => {
    if (dbPromise === p) dbPromise = null;
  });
  return p;
}

function run<T>(
  mode: IDBTransactionMode,
  body: (store: IDBObjectStore) => IDBRequest | void
): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        let tx: IDBTransaction;
        let request: IDBRequest | void;
        try {
          tx = db.transaction(ROSTER_STORE_NAME, mode);
          request = body(tx.objectStore(ROSTER_STORE_NAME));
        } catch (err) {
          // e.g. InvalidStateError when the connection was closed by versionchange
          if (dbPromise) dbPromise = null;
          reject(new RosterStoreUnavailableError("indexedDB transaction could not start", err));
          return;
        }
        tx.oncomplete = () => resolve(request ? (request.result as T) : undefined);
        tx.onerror = () => reject(new RosterStoreUnavailableError("indexedDB transaction failed", tx.error));
        tx.onabort = () => reject(new RosterStoreUnavailableError("indexedDB transaction aborted", tx.error));
      })
  );
}

/** Reads a value; resolves undefined when the key is absent. */
export function rosterStoreGet<T>(key: string): Promise<T | undefined> {
  return run<T>("readonly", (store) => store.get(key));
}

/** Writes a value; resolves after the transaction has committed. */
export function rosterStoreSet(key: string, value: unknown): Promise<void> {
  return run<void>("readwrite", (store) => {
    store.put(value, key);
  }).then(() => undefined);
}

/** Deletes a value; resolves after the transaction has committed. */
export function rosterStoreDelete(key: string): Promise<void> {
  return run<void>("readwrite", (store) => {
    store.delete(key);
  }).then(() => undefined);
}

/** Test hook: forget the cached connection (closing it). */
export async function __resetRosterStoreForTests(): Promise<void> {
  const p = dbPromise;
  dbPromise = null;
  if (p) {
    try {
      (await p).close();
    } catch {
      /* ignore */
    }
  }
}
