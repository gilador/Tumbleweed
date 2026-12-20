/**
 * Minimal in-memory fake of the IndexedDB surface used by src/lib/rosterStore.ts, for Jest (node
 * has no indexedDB). Supports open (with upgrade), objectStoreNames.contains, createObjectStore,
 * transaction(store, mode).objectStore(store).get/put/delete, and transaction complete/error/abort.
 * Events fire asynchronously like the real thing. Knobs let tests inject failures and delays.
 */

type Handler = ((this: any, ev?: any) => void) | null;

class FakeRequest {
  result: any = undefined;
  error: any = null;
  onsuccess: Handler = null;
  onerror: Handler = null;
}

class FakeOpenRequest extends FakeRequest {
  onupgradeneeded: Handler = null;
  onblocked: Handler = null;
}

interface DbData {
  version: number;
  stores: Map<string, Map<string, unknown>>;
}

const later = (fn: () => void, ms = 0) => setTimeout(fn, ms);
const clone = <T>(v: T): T => (v === undefined ? v : structuredClone(v));

class FakeTransaction {
  oncomplete: Handler = null;
  onerror: Handler = null;
  onabort: Handler = null;
  error: any = null;
  private ops: (() => void)[] = [];
  private hasWrite = false;

  constructor(private factory: FakeIndexedDB, private data: DbData, private storeName: string, readonly mode: string) {
    // Commit after the current task, like a real auto-committing transaction.
    later(() => this.commit(), 0);
  }

  objectStore(name: string) {
    if (name !== this.storeName) throw new Error("NotFoundError");
    const store = this.data.stores.get(name)!;
    const queue = (fn: (req: FakeRequest) => void, write: boolean) => {
      if (write && this.mode !== "readwrite") throw new Error("ReadOnlyError");
      if (write) this.hasWrite = true;
      const req = new FakeRequest();
      this.ops.push(() => fn(req));
      return req;
    };
    return {
      get: (key: string) => queue((req) => (req.result = clone(store.get(key))), false),
      put: (value: unknown, key: string) => {
        this.factory.sets += 1;
        return queue((req) => (store.set(key, clone(value)), (req.result = key)), true);
      },
      delete: (key: string) => queue((req) => (store.delete(key), (req.result = undefined)), true),
    };
  }

  private commit() {
    const delay = this.hasWrite ? this.factory.nextWriteDelay() : 0;
    later(() => {
      if (this.hasWrite && this.factory.failWrites) {
        this.error = new Error("QuotaExceededError");
        this.onerror?.call(this);
        this.onabort?.call(this);
        return;
      }
      if (!this.hasWrite && this.factory.failReads) {
        this.error = new Error("UnknownError");
        this.onerror?.call(this);
        this.onabort?.call(this);
        return;
      }
      for (const op of this.ops) op(); // each op fills its request's result
      this.factory.commits++;
      this.oncomplete?.call(this);
    }, delay);
  }
}

class FakeDatabase {
  onversionchange: Handler = null;
  onclose: Handler = null;
  closed = false;
  constructor(private factory: FakeIndexedDB, private data: DbData) {}

  get objectStoreNames() {
    return { contains: (n: string) => this.data.stores.has(n) };
  }
  createObjectStore(name: string) {
    this.data.stores.set(name, new Map());
    return {};
  }
  transaction(storeName: string, mode = "readonly") {
    if (this.closed) throw new Error("InvalidStateError");
    if (!this.data.stores.has(storeName)) throw new Error("NotFoundError");
    return new FakeTransaction(this.factory, this.data, storeName, mode);
  }
  close() {
    this.closed = true;
  }
}

export class FakeIndexedDB {
  private dbs = new Map<string, DbData>();
  failOpen = false;
  blockOpen = false;
  failWrites = false;
  failReads = false;
  /** How many times `put` was called (a throwing read must not add one). */
  sets = 0;
  /** Delays (ms) applied to successive write commits, consumed in order. */
  writeDelays: number[] = [];
  commits = 0;
  opens = 0;

  nextWriteDelay(): number {
    return this.writeDelays.shift() ?? 0;
  }

  /** Direct access to the stored value, for assertions. */
  peek(dbName: string, store: string, key: string): unknown {
    return clone(this.dbs.get(dbName)?.stores.get(store)?.get(key));
  }

  /** Direct write, for seeding a test. */
  seed(dbName: string, store: string, key: string, value: unknown) {
    let db = this.dbs.get(dbName);
    if (!db) this.dbs.set(dbName, (db = { version: 1, stores: new Map() }));
    if (!db.stores.has(store)) db.stores.set(store, new Map());
    db.stores.get(store)!.set(key, clone(value));
  }

  open(name: string, version = 1) {
    this.opens++;
    const req = new FakeOpenRequest();
    later(() => {
      if (this.blockOpen) return req.onblocked?.call(req);
      if (this.failOpen) {
        req.error = new Error("InvalidStateError");
        return req.onerror?.call(req);
      }
      let data = this.dbs.get(name);
      const needsUpgrade = !data || data.version < version;
      if (!data) this.dbs.set(name, (data = { version, stores: new Map() }));
      const db = new FakeDatabase(this, data);
      req.result = db;
      if (needsUpgrade) {
        data.version = version;
        req.onupgradeneeded?.call(req);
      }
      req.onsuccess?.call(req);
    });
    return req;
  }
}

/** Installs a fresh fake as global `indexedDB`; returns it. */
export function installFakeIndexedDB(): FakeIndexedDB {
  const fake = new FakeIndexedDB();
  (globalThis as any).indexedDB = fake;
  return fake;
}

export function uninstallFakeIndexedDB(): void {
  delete (globalThis as any).indexedDB;
}
