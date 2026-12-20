/**
 * Roster state storage: IndexedDB first (via a fake), localStorage legacy/fallback.
 */

const store: Record<string, string> = {};
const localStorageMock = {
  getItem: jest.fn((key: string) => (key in store ? store[key] : null)),
  setItem: jest.fn((key: string, value: string) => {
    store[key] = value;
  }),
  removeItem: jest.fn((key: string) => {
    delete store[key];
  }),
  clear: jest.fn(() => {
    for (const k of Object.keys(store)) delete store[k];
  }),
};
Object.defineProperty(global, "localStorage", { value: localStorageMock });

import {
  LOCAL_STORAGE_KEY,
  ROSTER_FALLBACK_AT_KEY,
  loadStateFromLocalStorage,
  saveStateToLocalStorage,
  readStoredShiftState,
  serializeShiftStateForStorage,
} from "../localStorageUtils";
import { ROSTER_DB_NAME, ROSTER_STORE_NAME, __resetRosterStoreForTests, rosterStoreSet } from "../rosterStore";
import { NewerSavedDataError, schemaBackupKey } from "../../service/stateMigrations";
import { __resetLocalLoadStateForTests, getLocalLoadState } from "../localLoadState";
import { FakeIndexedDB, installFakeIndexedDB, uninstallFakeIndexedDB } from "../../test-stubs/fakeIndexedDB";

function makeState(staff: number, nPosts: number, nHours: number, tag = "") {
  const posts = Array.from({ length: nPosts }, (_, i) => ({ id: `post-${i + 1}`, value: `P${i + 1}` }));
  const hours = Array.from({ length: nHours }, (_, i) => ({ id: `hour-${i + 1}`, value: `H${i + 1}` }));
  const grid = (s: number) =>
    posts.map((p, pi) => hours.map((h, hi) => ({ postID: p.id, hourID: h.id, availability: (s + pi + hi) % 7 !== 0 })));
  return {
    rosters: [{ id: "default-roster", name: tag, posts, hours, assignments: [], cachedWeeklyState: null }],
    activeRosterId: "default-roster",
    userShiftData: Array.from({ length: staff }, (_, s) => ({
      user: { id: `worker-${s + 1}`, name: `W${s + 1}` },
      constraints: grid(s),
      constraintsByRoster: { "default-roster": grid(s) },
      totalAssignments: 0,
    })),
    hasInitialized: true,
    selectedShiftCount: null,
  };
}

const peekRecord = (fake: FakeIndexedDB) =>
  fake.peek(ROSTER_DB_NAME, ROSTER_STORE_NAME, LOCAL_STORAGE_KEY) as { data: string; savedAt: number } | undefined;

let fake: FakeIndexedDB;

beforeEach(async () => {
  await __resetRosterStoreForTests();
  __resetLocalLoadStateForTests();
  localStorageMock.clear();
  jest.clearAllMocks();
  fake = installFakeIndexedDB();
});

afterEach(async () => {
  await __resetRosterStoreForTests();
  uninstallFakeIndexedDB();
});

describe("roster storage via IndexedDB", () => {
  it("save -> load round trip goes through IndexedDB, exact", async () => {
    const state = makeState(3, 2, 4);
    await saveStateToLocalStorage(LOCAL_STORAGE_KEY, state);
    const rec = peekRecord(fake)!;
    expect(rec.data).toBe(serializeShiftStateForStorage(state));
    expect(typeof rec.savedAt).toBe("number");
    expect(store[LOCAL_STORAGE_KEY]).toBeUndefined(); // localStorage not written
    const loaded = await loadStateFromLocalStorage(LOCAL_STORAGE_KEY);
    expect(JSON.stringify(loaded)).toBe(JSON.stringify(state));
  });

  it("migrates a legacy verbose localStorage value into IndexedDB and keeps the backup", async () => {
    const state = makeState(2, 2, 3);
    const legacy = JSON.stringify(state);
    store[LOCAL_STORAGE_KEY] = legacy;
    expect(await loadStateFromLocalStorage(LOCAL_STORAGE_KEY)).toEqual(state);
    expect(peekRecord(fake)!.data).toBe(legacy);
    expect(store[LOCAL_STORAGE_KEY]).toBe(legacy);
    // Second load reads IndexedDB.
    expect(await loadStateFromLocalStorage(LOCAL_STORAGE_KEY)).toEqual(state);
  });

  it("migrates a legacy compact localStorage value", async () => {
    const state = makeState(2, 3, 3);
    const legacy = serializeShiftStateForStorage(state);
    store[LOCAL_STORAGE_KEY] = legacy;
    const loaded = await loadStateFromLocalStorage(LOCAL_STORAGE_KEY);
    expect(JSON.stringify(loaded)).toBe(JSON.stringify(state));
    expect(peekRecord(fake)!.data).toBe(legacy);
  });

  it("IndexedDB wins over a stale legacy localStorage value", async () => {
    const stale = makeState(1, 1, 1, "stale");
    const fresh = makeState(2, 2, 2, "fresh");
    store[LOCAL_STORAGE_KEY] = JSON.stringify(stale);
    await saveStateToLocalStorage(LOCAL_STORAGE_KEY, fresh);
    expect(await loadStateFromLocalStorage(LOCAL_STORAGE_KEY)).toEqual(fresh);
    // A leftover fallback stamp older than the IndexedDB record does not make legacy win either.
    store[ROSTER_FALLBACK_AT_KEY] = "1";
    expect(await loadStateFromLocalStorage(LOCAL_STORAGE_KEY)).toEqual(fresh);
  });

  it("returns null when nothing is stored anywhere", async () => {
    expect(await loadStateFromLocalStorage(LOCAL_STORAGE_KEY)).toBeNull();
    expect(peekRecord(fake)).toBeUndefined();
  });

  it("falls back to localStorage when the IndexedDB write fails, and that newer value wins on load", async () => {
    const older = makeState(1, 2, 2, "older");
    const newer = makeState(2, 2, 2, "newer");
    await saveStateToLocalStorage(LOCAL_STORAGE_KEY, older); // in IndexedDB
    fake.failWrites = true;
    await expect(saveStateToLocalStorage(LOCAL_STORAGE_KEY, newer)).resolves.toBeUndefined();
    expect(store[LOCAL_STORAGE_KEY]).toBe(serializeShiftStateForStorage(newer));
    expect(Number(store[ROSTER_FALLBACK_AT_KEY])).toBeGreaterThan(peekRecord(fake)!.savedAt);
    expect(await loadStateFromLocalStorage(LOCAL_STORAGE_KEY)).toEqual(newer);

    // Once IndexedDB works again, the next save lands there and wins.
    fake.failWrites = false;
    const latest = makeState(3, 2, 2, "latest");
    await saveStateToLocalStorage(LOCAL_STORAGE_KEY, latest);
    expect(await loadStateFromLocalStorage(LOCAL_STORAGE_KEY)).toEqual(latest);
  });

  it("re-copies the newer fallback value into IndexedDB on load", async () => {
    await saveStateToLocalStorage(LOCAL_STORAGE_KEY, makeState(1, 1, 1, "older"));
    fake.failWrites = true;
    const newer = makeState(1, 1, 2, "newer");
    await saveStateToLocalStorage(LOCAL_STORAGE_KEY, newer);
    fake.failWrites = false;
    await loadStateFromLocalStorage(LOCAL_STORAGE_KEY);
    expect(peekRecord(fake)!.data).toBe(serializeShiftStateForStorage(newer));
  });

  it("throws only when both IndexedDB and localStorage fail", async () => {
    fake.failWrites = true;
    localStorageMock.setItem.mockImplementationOnce(() => {
      throw new Error("QuotaExceededError");
    });
    jest.spyOn(console, "error").mockImplementation(() => {});
    await expect(saveStateToLocalStorage(LOCAL_STORAGE_KEY, makeState(1, 1, 1))).rejects.toThrow("QuotaExceededError");
  });

  it("falls back to localStorage when opening IndexedDB fails or is blocked", async () => {
    fake.failOpen = true;
    const a = makeState(1, 2, 2, "a");
    await saveStateToLocalStorage(LOCAL_STORAGE_KEY, a);
    expect(await loadStateFromLocalStorage(LOCAL_STORAGE_KEY)).toEqual(a);

    fake.failOpen = false;
    fake.blockOpen = true;
    const b = makeState(1, 2, 2, "b");
    await saveStateToLocalStorage(LOCAL_STORAGE_KEY, b);
    expect(await loadStateFromLocalStorage(LOCAL_STORAGE_KEY)).toEqual(b);
  });

  it("two rapid saves land in call order even if the first write is slower", async () => {
    const first = makeState(1, 2, 2, "first");
    const second = makeState(1, 2, 2, "second");
    fake.writeDelays = [40, 0];
    const p1 = saveStateToLocalStorage(LOCAL_STORAGE_KEY, first);
    const p2 = saveStateToLocalStorage(LOCAL_STORAGE_KEY, second);
    await Promise.all([p1, p2]);
    expect(peekRecord(fake)!.data).toBe(serializeShiftStateForStorage(second));
    expect(await loadStateFromLocalStorage(LOCAL_STORAGE_KEY)).toEqual(second);
  });

  it("a load issued after a pending save sees that save", async () => {
    const state = makeState(2, 2, 2, "pending");
    fake.writeDelays = [30];
    const save = saveStateToLocalStorage(LOCAL_STORAGE_KEY, state);
    const loaded = await readStoredShiftState();
    expect(loaded).toEqual(state);
    await save;
  });

  it("snapshots the state at call time (later mutation does not leak into the write)", async () => {
    const state: any = makeState(1, 1, 1, "before");
    fake.writeDelays = [20];
    const save = saveStateToLocalStorage(LOCAL_STORAGE_KEY, state);
    state.rosters[0].name = "after";
    await save;
    expect(((await loadStateFromLocalStorage(LOCAL_STORAGE_KEY)) as any).rosters[0].name).toBe("before");
  });

  it("a 50 x 21 x 20 roster saves and loads without error", async () => {
    const state = makeState(50, 21, 20);
    await expect(saveStateToLocalStorage(LOCAL_STORAGE_KEY, state)).resolves.toBeUndefined();
    const loaded = await loadStateFromLocalStorage(LOCAL_STORAGE_KEY);
    expect(JSON.stringify(loaded)).toBe(JSON.stringify(state));
  });

  function legacyShape() {
    return {
      posts: [{ id: "p", value: "P" }],
      hours: [{ id: "h", value: "08:00" }],
      userShiftData: [{ user: { id: "w", name: "W" }, constraints: [], totalAssignments: 0 }],
      hasInitialized: true,
      assignments: [[null]],
      manuallyEditedSlots: {},
      customCellDisplayNames: {},
      startTime: "08:00",
      endTime: "18:00",
      restTime: 8,
      scheduleMode: "24h" as const,
      startDate: null,
      cachedWeeklyState: null,
    };
  }

  it("backs up a legacy record before migration and does not back up a current save", async () => {
    const legacy = legacyShape();
    const raw = JSON.stringify(legacy);
    await rosterStoreSet(LOCAL_STORAGE_KEY, { data: raw, savedAt: 5 });
    expect(await loadStateFromLocalStorage(LOCAL_STORAGE_KEY)).toEqual(legacy);
    expect(fake.peek(ROSTER_DB_NAME, ROSTER_STORE_NAME, schemaBackupKey(LOCAL_STORAGE_KEY))).toEqual({ data: raw, savedAt: 5 });
    expect(peekRecord(fake)!.data).toBe(raw);
    await loadStateFromLocalStorage(LOCAL_STORAGE_KEY);
    expect(fake.peek(ROSTER_DB_NAME, ROSTER_STORE_NAME, schemaBackupKey(LOCAL_STORAGE_KEY))).toEqual({ data: raw, savedAt: 5 });

    await __resetRosterStoreForTests();
    fake = installFakeIndexedDB();
    await saveStateToLocalStorage(LOCAL_STORAGE_KEY, makeState(1, 1, 1, "current"));
    await loadStateFromLocalStorage(LOCAL_STORAGE_KEY);
    expect(fake.peek(ROSTER_DB_NAME, ROSTER_STORE_NAME, schemaBackupKey(LOCAL_STORAGE_KEY))).toBeUndefined();
  });

  it("an older-schema fallback does not replace a newer IndexedDB record", async () => {
    const fresh = makeState(1, 1, 1, "fresh");
    await saveStateToLocalStorage(LOCAL_STORAGE_KEY, fresh);
    const kept = peekRecord(fake)!.data;
    store[LOCAL_STORAGE_KEY] = JSON.stringify(legacyShape());
    store[ROSTER_FALLBACK_AT_KEY] = String(peekRecord(fake)!.savedAt + 10_000);
    expect(await loadStateFromLocalStorage(LOCAL_STORAGE_KEY)).toEqual(fresh);
    expect(peekRecord(fake)!.data).toBe(kept);
  });

  it("a newer schema is not loaded and an older fallback does not replace it", async () => {
    const newer = { ...makeState(1, 1, 1, "idb"), schemaVersion: 2 };
    await saveStateToLocalStorage(LOCAL_STORAGE_KEY, newer);
    const kept = peekRecord(fake)!.data;
    store[LOCAL_STORAGE_KEY] = JSON.stringify(makeState(1, 1, 1, "fallback"));
    store[ROSTER_FALLBACK_AT_KEY] = String(peekRecord(fake)!.savedAt + 10_000);
    await expect(loadStateFromLocalStorage(LOCAL_STORAGE_KEY)).rejects.toBeInstanceOf(NewerSavedDataError);
    expect(peekRecord(fake)!.data).toBe(kept);
  });

  it("does not copy a newer localStorage value into IndexedDB", async () => {
    store[LOCAL_STORAGE_KEY] = JSON.stringify({ ...makeState(1, 1, 1), schemaVersion: 2 });
    await expect(loadStateFromLocalStorage(LOCAL_STORAGE_KEY)).rejects.toBeInstanceOf(NewerSavedDataError);
    expect(peekRecord(fake)).toBeUndefined();
  });

  it("does not overwrite a newer schema another tab stored after this tab loaded", async () => {
    const local = makeState(1, 1, 1, "this-tab");
    await saveStateToLocalStorage(LOCAL_STORAGE_KEY, local);
    expect(await loadStateFromLocalStorage(LOCAL_STORAGE_KEY)).toEqual(local);
    const newerRaw = JSON.stringify({ ...makeState(1, 1, 1, "other-tab"), schemaVersion: 2 });
    await rosterStoreSet(LOCAL_STORAGE_KEY, { data: newerRaw, savedAt: Date.now() + 50_000 });
    await expect(saveStateToLocalStorage(LOCAL_STORAGE_KEY, { ...local, selectedShiftCount: 1 })).rejects.toBeInstanceOf(
      NewerSavedDataError
    );
    expect(peekRecord(fake)!.data).toBe(newerRaw);
    expect(getLocalLoadState()).toBe("newer");
  });

  it("does not overwrite a newer schema held in the localStorage fallback", async () => {
    const newer = JSON.stringify({ ...makeState(1, 1, 1, "fallback"), schemaVersion: 2 });
    store[LOCAL_STORAGE_KEY] = newer;
    fake.failWrites = true;
    await expect(saveStateToLocalStorage(LOCAL_STORAGE_KEY, makeState(1, 1, 1, "edit"))).rejects.toBeInstanceOf(NewerSavedDataError);
    expect(store[LOCAL_STORAGE_KEY]).toBe(newer);
    expect(peekRecord(fake)).toBeUndefined();
    expect(getLocalLoadState()).toBe("newer");
  });

  it("a throwing re-read does not set IndexedDB; an empty store still saves", async () => {
    await saveStateToLocalStorage(LOCAL_STORAGE_KEY, makeState(1, 1, 1, "kept"));
    const kept = peekRecord(fake)!.data;
    const sets = fake.sets;
    fake.failReads = true;
    const edit = makeState(1, 1, 1, "edit");
    await expect(saveStateToLocalStorage(LOCAL_STORAGE_KEY, edit)).resolves.toBeUndefined();
    expect(fake.sets).toBe(sets);
    expect(peekRecord(fake)!.data).toBe(kept);
    expect(store[LOCAL_STORAGE_KEY]).toBe(serializeShiftStateForStorage(edit));

    await __resetRosterStoreForTests();
    localStorageMock.clear();
    fake = installFakeIndexedDB();
    const empty = makeState(1, 1, 1, "empty");
    await saveStateToLocalStorage(LOCAL_STORAGE_KEY, empty);
    expect(fake.sets).toBe(1);
    expect(peekRecord(fake)!.data).toBe(serializeShiftStateForStorage(empty));
    expect(store[LOCAL_STORAGE_KEY]).toBeUndefined();
  });

  it("does not overwrite a stored schemaVersion below 1", async () => {
    const raw = JSON.stringify({ ...makeState(1, 1, 1, "bad"), schemaVersion: 0 });
    await rosterStoreSet(LOCAL_STORAGE_KEY, { data: raw, savedAt: 1 });
    await expect(saveStateToLocalStorage(LOCAL_STORAGE_KEY, makeState(1, 1, 1, "edit"))).rejects.toBeInstanceOf(NewerSavedDataError);
    expect(peekRecord(fake)!.data).toBe(raw);
    await expect(loadStateFromLocalStorage(LOCAL_STORAGE_KEY)).rejects.toBeInstanceOf(NewerSavedDataError);
    expect(peekRecord(fake)!.data).toBe(raw);
  });

  it("other keys still use localStorage only", async () => {
    await saveStateToLocalStorage("other-key", { a: 1 });
    expect(store["other-key"]).toBe('{"a":1}');
    expect(fake.opens).toBe(0);
    expect(await loadStateFromLocalStorage("other-key")).toEqual({ a: 1 });
  });
});

describe("roster storage without IndexedDB", () => {
  beforeEach(async () => {
    await __resetRosterStoreForTests();
    uninstallFakeIndexedDB();
  });

  it("behaves as before: compact in localStorage, verbose out", async () => {
    const state = makeState(2, 2, 2);
    await saveStateToLocalStorage(LOCAL_STORAGE_KEY, state);
    expect(store[LOCAL_STORAGE_KEY]).toBe(serializeShiftStateForStorage(state));
    expect(await loadStateFromLocalStorage(LOCAL_STORAGE_KEY)).toEqual(state);
  });

  it("backs up a legacy localStorage value before it is read", async () => {
    const legacy = {
      posts: [{ id: "p", value: "P" }],
      hours: [{ id: "h", value: "08:00" }],
      userShiftData: [{ user: { id: "w", name: "W" }, constraints: [], totalAssignments: 0 }],
      hasInitialized: true,
      assignments: [[null]],
      manuallyEditedSlots: {},
      customCellDisplayNames: {},
      startTime: "08:00",
      endTime: "18:00",
      restTime: 8,
      scheduleMode: "24h" as const,
      startDate: null,
      cachedWeeklyState: null,
    };
    const raw = JSON.stringify(legacy);
    store[LOCAL_STORAGE_KEY] = raw;
    expect(await loadStateFromLocalStorage(LOCAL_STORAGE_KEY)).toEqual(legacy);
    expect(JSON.parse(store[schemaBackupKey(LOCAL_STORAGE_KEY)])).toEqual({ data: raw, savedAt: 0 });
  });

  it("does not back up a current save when IndexedDB is unavailable", async () => {
    const state = makeState(1, 1, 1, "current");
    await saveStateToLocalStorage(LOCAL_STORAGE_KEY, state);
    await loadStateFromLocalStorage(LOCAL_STORAGE_KEY);
    expect(store[schemaBackupKey(LOCAL_STORAGE_KEY)]).toBeUndefined();
  });
});
