/**
 * Persistent storage is asked once, after the first save the user made
 * (lib/persistentStorage, the persistence effect in stores/shiftStore.ts).
 * A load and a Drive pull save too; those states are marked and must not ask.
 */
jest.mock("../localStorageUtils", () => ({
  saveStateToLocalStorage: jest.fn(async () => undefined),
  computeChecksum: jest.fn(async () => "sum"),
  LOCAL_STORAGE_KEY: "k",
  LAST_LOCAL_SAVE_KEY: "t",
}));

import { readFileSync } from "fs";
import { resolve } from "path";
import { saveStateToLocalStorage } from "../localStorageUtils";
import {
  __resetPersistentStorageForTests,
  markNonUserWrite,
  STORAGE_PERSIST_KEY,
} from "../persistentStorage";
import { __resetLocalLoadStateForTests, setLocalLoadState } from "../localLoadState";
import { initialLoadState, persistenceEffect, type ShiftState } from "../../stores/shiftStore";
import { FakeRecoilAtom } from "../../test-stubs/fakeRecoilAtom";

const saved = saveStateToLocalStorage as jest.MockedFunction<typeof saveStateToLocalStorage>;

const ls = new Map<string, string>();
const localStorageMock = {
  getItem: (key: string) => ls.get(key) ?? null,
  setItem: (key: string, value: string) => void ls.set(key, value),
  removeItem: (key: string) => void ls.delete(key),
};

const storagePersist = jest.fn(async () => true);

const named =
  (name: string, nonUser = false) =>
  (s: ShiftState): ShiftState => {
    const next = { ...s, rosters: s.rosters.map((r) => ({ ...r, name })) };
    return nonUser ? markNonUserWrite(next) : next;
  };

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

function atom() {
  return new FakeRecoilAtom<ShiftState>({ ...initialLoadState, syncStatus: "syncing" }, persistenceEffect);
}

beforeEach(() => {
  saved.mockClear();
  storagePersist.mockReset();
  storagePersist.mockResolvedValue(true);
  ls.clear();
  __resetLocalLoadStateForTests();
  __resetPersistentStorageForTests();
  setLocalLoadState("loaded");
  (globalThis as { localStorage?: unknown }).localStorage = localStorageMock;
  Object.defineProperty(globalThis, "navigator", {
    value: { storage: { persist: storagePersist } },
    configurable: true,
  });
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("navigator.storage.persist", () => {
  it("is not called for a load or a Drive pull, then once for the first user edit, and the record blocks a reload", async () => {
    const roster = atom();
    roster.commit();
    await flush();
    expect(storagePersist).not.toHaveBeenCalled();

    roster.set(named("Hydrated", true));
    roster.commit();
    await flush();
    expect(saved).toHaveBeenCalledTimes(1);
    expect(storagePersist).not.toHaveBeenCalled();

    roster.set(named("From Drive", true));
    roster.commit();
    await flush();
    expect(saved).toHaveBeenCalledTimes(2);
    expect(storagePersist).not.toHaveBeenCalled();

    roster.set(named("Edited"));
    roster.commit();
    await flush();
    expect(storagePersist).toHaveBeenCalledTimes(1);
    expect(ls.get(STORAGE_PERSIST_KEY)).toBe("true");

    roster.set(named("Edited again"));
    roster.commit();
    await flush();
    expect(storagePersist).toHaveBeenCalledTimes(1);

    __resetPersistentStorageForTests();
    roster.set(named("Edited after reload"));
    roster.commit();
    await flush();
    expect(storagePersist).toHaveBeenCalledTimes(1);
  });

  it("records a denial and does not ask again", async () => {
    storagePersist.mockResolvedValue(false);
    const roster = atom();
    roster.set(named("Edited"));
    roster.commit();
    await flush();
    expect(storagePersist).toHaveBeenCalledTimes(1);
    expect(ls.get(STORAGE_PERSIST_KEY)).toBe("false");

    __resetPersistentStorageForTests();
    roster.set(named("Edited again"));
    roster.commit();
    await flush();
    expect(storagePersist).toHaveBeenCalledTimes(1);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("a rejection or a missing API does not throw", async () => {
    storagePersist.mockRejectedValueOnce(new Error("no"));
    const roster = atom();
    roster.set(named("Edited"));
    roster.commit();
    await flush();
    expect(storagePersist).toHaveBeenCalledTimes(1);
    expect(ls.has(STORAGE_PERSIST_KEY)).toBe(false);
    expect(console.error).not.toHaveBeenCalled();

    __resetPersistentStorageForTests();
    ls.clear();
    Object.defineProperty(globalThis, "navigator", { value: { storage: {} }, configurable: true });
    const fresh = atom();
    fresh.set(named("Edited"));
    fresh.commit();
    await flush();
    expect(storagePersist).toHaveBeenCalledTimes(1);
    expect(ls.has(STORAGE_PERSIST_KEY)).toBe(false);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("the load and the Drive pull mark the state they put in place", () => {
    const init = readFileSync(resolve(__dirname, "../../hooks/useShiftManagerInitialization.ts"), "utf-8");
    const drive = readFileSync(resolve(__dirname, "../../hooks/useDrivePersistence.ts"), "utf-8");
    expect(init.match(/markNonUserWrite\(/g)).toHaveLength(2);
    expect(drive).toContain("markNonUserWrite(nextState)");
    expect(drive).toContain("const nextState: ShiftState = { ...prev, ...next, ...hydrated, hasInitialized: true };");
  });
});
