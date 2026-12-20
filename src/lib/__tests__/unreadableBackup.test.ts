/**
 * A saved roster that cannot be read: the load fails, and a raw copy of it is kept under its own key
 * (never parsed, never deleted) while the original record is left exactly as it was.
 */
const idb = new Map<string, unknown>();
let idbFails = false;
jest.mock("../rosterStore", () => ({
  rosterStoreGet: jest.fn(async (k: string) => {
    if (idbFails) throw new Error("no idb");
    return idb.get(k);
  }),
  rosterStoreSet: jest.fn(async (k: string, v: unknown) => {
    if (idbFails) throw new Error("no idb");
    idb.set(k, v);
  }),
}));

const ls = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => ls.get(k) ?? null,
  setItem: (k: string, v: string) => void ls.set(k, v),
  removeItem: (k: string) => void ls.delete(k),
};

import {
  backupUnreadableRoster,
  loadStateFromLocalStorage,
  LOCAL_STORAGE_KEY,
  UNREADABLE_BACKUP_PREFIX,
  __resetUnreadableBackupForTests,
} from "../localStorageUtils";

beforeEach(() => {
  __resetUnreadableBackupForTests();
  idb.clear();
  ls.clear();
  idbFails = false;
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

const backups = (m: Map<string, unknown>) => [...m.keys()].filter((k) => k.startsWith(UNREADABLE_BACKUP_PREFIX));

describe("an unreadable saved roster", () => {
  it("fails the load, is copied raw to a backup key, and the original record is untouched", async () => {
    const original = { data: "{not json", savedAt: 5 };
    idb.set(LOCAL_STORAGE_KEY, original);
    await expect(loadStateFromLocalStorage(LOCAL_STORAGE_KEY)).rejects.toThrow();
    expect(await backupUnreadableRoster()).toBe("kept");
    expect(idb.get(LOCAL_STORAGE_KEY)).toBe(original);
    const keys = backups(idb);
    expect(keys).toHaveLength(1);
    expect(idb.get(keys[0])).toMatchObject({ indexedDb: original, localStorage: null });
  });

  it("IndexedDB unavailable: the localStorage value is copied to a localStorage backup key", async () => {
    idbFails = true;
    ls.set(LOCAL_STORAGE_KEY, "{broken");
    expect(await backupUnreadableRoster()).toBe("kept");
    expect(ls.get(LOCAL_STORAGE_KEY)).toBe("{broken");
    const keys = backups(ls as Map<string, unknown>);
    expect(keys).toHaveLength(1);
    expect(JSON.parse(ls.get(keys[0])!)).toMatchObject({ localStorage: "{broken" });
  });

  it("neither store can be read: failed (not 'nothing to keep')", async () => {
    idbFails = true;
    const ls0 = (globalThis as { localStorage: Storage }).localStorage.getItem;
    (globalThis as { localStorage: Storage }).localStorage.getItem = () => {
      throw new Error("denied");
    };
    expect(await backupUnreadableRoster()).toBe("failed");
    (globalThis as { localStorage: Storage }).localStorage.getItem = ls0;
  });

  it("IndexedDB cannot be read and localStorage is empty: failed (IndexedDB may hold an uncopied record)", async () => {
    idbFails = true;
    expect(await backupUnreadableRoster()).toBe("failed");
  });

  it("localStorage cannot be read but the IndexedDB record is copied: kept", async () => {
    idb.set(LOCAL_STORAGE_KEY, { data: "{bad", savedAt: 1 });
    const ls0 = (globalThis as { localStorage: Storage }).localStorage.getItem;
    (globalThis as { localStorage: Storage }).localStorage.getItem = () => {
      throw new Error("denied");
    };
    expect(await backupUnreadableRoster()).toBe("kept");
    (globalThis as { localStorage: Storage }).localStorage.getItem = ls0;
    expect(backups(idb)).toHaveLength(1);
  });

  it("localStorage cannot be read and IndexedDB is empty: failed", async () => {
    const ls0 = (globalThis as { localStorage: Storage }).localStorage.getItem;
    (globalThis as { localStorage: Storage }).localStorage.getItem = () => {
      throw new Error("denied");
    };
    expect(await backupUnreadableRoster()).toBe("failed");
    (globalThis as { localStorage: Storage }).localStorage.getItem = ls0;
  });

  it("asked twice for the same load (StrictMode runs the init twice): one copy", async () => {
    idb.set(LOCAL_STORAGE_KEY, { data: "{bad", savedAt: 1 });
    const [a, b] = await Promise.all([backupUnreadableRoster(), backupUnreadableRoster()]);
    expect([a, b]).toEqual(["kept", "kept"]);
    expect(await backupUnreadableRoster()).toBe("kept");
    expect(backups(idb)).toHaveLength(1);
  });

  it("nothing saved: nothing to keep", async () => {
    expect(await backupUnreadableRoster()).toBe("nothing-to-keep");
  });

  it("no room anywhere: failed (then nothing may be saved this session)", async () => {
    idbFails = true;
    ls.set(LOCAL_STORAGE_KEY, "{broken");
    (globalThis as { localStorage: Storage }).localStorage.setItem = () => {
      throw new Error("quota");
    };
    expect(await backupUnreadableRoster()).toBe("failed");
    (globalThis as { localStorage: Storage }).localStorage.setItem = (k: string, v: string) => void ls.set(k, v);
  });
});
