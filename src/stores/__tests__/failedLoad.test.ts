/**
 * A saved roster that cannot be read is never overwritten by the fallback shown in its place
 * (hooks/useShiftManagerInitialization, lib/localLoadState, the persistence effect in shiftStore.ts).
 * The review's probe: the fallback (hasInitialized false -> true) was saved over the record.
 */
jest.mock("../../lib/localStorageUtils", () => ({
  saveStateToLocalStorage: jest.fn(async () => undefined),
  computeChecksum: jest.fn(async () => "sum"),
  LOCAL_STORAGE_KEY: "k",
  LAST_LOCAL_SAVE_KEY: "t",
}));

import { readFileSync } from "fs";
import { resolve } from "path";
import { saveStateToLocalStorage } from "../../lib/localStorageUtils";
import { buildDefaultShiftData, fallbackAfterFailedLoad } from "../../service/defaultShiftState";
import { generateDynamicHours } from "../../service/shiftManagerUtils";
import { defaultPosts, MINIMUM_REST_TIME, OPERATION_END_TIME, OPERATION_START_TIME } from "../../constants/shiftManagerConstants";
import { latestSave } from "../persistenceHold";
import { holdPersistence, initialLoadState, persistenceEffect, type ShiftState } from "../shiftStore";
import {
  __resetLocalLoadStateForTests,
  localDataSyncable,
  localSaveAllowed,
  noteUnreadableBackup,
  setLocalLoadState,
} from "../../lib/localLoadState";
import { FakeRecoilAtom } from "../../test-stubs/fakeRecoilAtom";
import { localLoadNoticeKeys } from "../../components/localLoadNoticeKeys";

const saved = saveStateToLocalStorage as jest.MockedFunction<typeof saveStateToLocalStorage>;

/** What the init's catch block puts in place (no staff, a fallback roster, initialised). */
const fallback = (s: ShiftState): ShiftState => ({ ...s, hasInitialized: true, syncStatus: "out-of-sync" });
const edit = (s: ShiftState): ShiftState => ({ ...s, rosters: s.rosters.map((r) => ({ ...r, name: "Edited" })) });

beforeEach(() => {
  saved.mockClear();
  __resetLocalLoadStateForTests();
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: () => null, setItem: () => undefined };
  jest.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe("after a failed load", () => {
  it("the bug: without the gate, the fallback IS a save (hasInitialized false -> true)", () => {
    const before = { ...initialLoadState, syncStatus: "syncing" as const };
    expect(latestSave(fallback(before), before)).not.toBeNull();
  });

  it("newer saved data is not saved over, and is not synced", () => {
    const atom = new FakeRecoilAtom<ShiftState>({ ...initialLoadState, syncStatus: "syncing" }, persistenceEffect);
    setLocalLoadState("newer");
    atom.set(fallback);
    atom.commit();
    atom.set(edit);
    atom.commit();
    expect(saved).not.toHaveBeenCalled();
    expect(localSaveAllowed()).toBe(false);
    expect(localDataSyncable("newer")).toBe(false);
  });

  it("the fallback is not saved; nothing is saved before the copy of the unreadable record exists", () => {
    const atom = new FakeRecoilAtom<ShiftState>({ ...initialLoadState, syncStatus: "syncing" }, persistenceEffect);
    setLocalLoadState("failed");
    atom.set(fallback);
    atom.commit();
    atom.set(edit);
    atom.commit();
    expect(saved).not.toHaveBeenCalled();
    expect(localSaveAllowed()).toBe(false);
    expect(localDataSyncable("failed")).toBe(false); // Drive sync stays off
  });

  it("once the copy is kept, the user's next real edit is saved (the whole state then)", () => {
    const atom = new FakeRecoilAtom<ShiftState>({ ...initialLoadState, syncStatus: "syncing" }, persistenceEffect);
    setLocalLoadState("failed");
    atom.set(fallback);
    atom.commit();
    noteUnreadableBackup("kept");
    expect(saved).not.toHaveBeenCalled(); // the copy alone writes nothing
    atom.set(edit);
    atom.commit();
    expect(saved).toHaveBeenCalledTimes(1);
    expect((saved.mock.calls[0][1] as ShiftState).rosters[0].name).toBe("Edited");
  });

  it("edits made before the copy was kept are saved once, right after it is kept", () => {
    const atom = new FakeRecoilAtom<ShiftState>({ ...initialLoadState, syncStatus: "syncing" }, persistenceEffect);
    setLocalLoadState("failed");
    atom.set(fallback);
    atom.commit();
    atom.set(edit);
    atom.commit();
    expect(saved).not.toHaveBeenCalled();
    noteUnreadableBackup("kept");
    atom.commit();
    atom.commit();
    expect(saved).toHaveBeenCalledTimes(1);
    expect((saved.mock.calls[0][1] as ShiftState).rosters[0].name).toBe("Edited");
    noteUnreadableBackup("kept"); // told again: no second save
    atom.commit();
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it("nothing changed since the fallback (nothing-to-keep): no catch-up save", () => {
    const atom = new FakeRecoilAtom<ShiftState>({ ...initialLoadState, syncStatus: "syncing" }, persistenceEffect);
    setLocalLoadState("failed");
    atom.set(fallback);
    atom.commit();
    noteUnreadableBackup("nothing-to-keep");
    atom.commit();
    expect(saved).not.toHaveBeenCalled();
  });

  it("a held flush does not save once local saves are no longer allowed", () => {
    const atom = new FakeRecoilAtom<ShiftState>({ ...initialLoadState, syncStatus: "syncing" }, persistenceEffect);
    const release = holdPersistence();
    atom.set(edit);
    atom.commit();
    setLocalLoadState("newer");
    release();
    atom.commit();
    expect(saved).not.toHaveBeenCalled();
    expect(atom.current.syncStatus).toBe("idle");
  });

  it("a find-schedule run holding saving when the copy is kept: the catch-up save happens at its release", () => {
    const atom = new FakeRecoilAtom<ShiftState>({ ...initialLoadState, syncStatus: "syncing" }, persistenceEffect);
    setLocalLoadState("failed");
    atom.set(fallback);
    atom.commit();
    atom.set(edit);
    atom.commit();
    const release = holdPersistence();
    noteUnreadableBackup("kept");
    atom.commit();
    expect(saved).not.toHaveBeenCalled();
    release();
    atom.commit();
    atom.commit();
    expect(saved).toHaveBeenCalledTimes(1);
    expect((saved.mock.calls[0][1] as ShiftState).rosters[0].name).toBe("Edited");
  });

  it("the copy could not be kept: nothing is saved for the whole session (no catch-up either)", () => {
    const atom = new FakeRecoilAtom<ShiftState>({ ...initialLoadState, syncStatus: "syncing" }, persistenceEffect);
    setLocalLoadState("failed");
    atom.set(fallback);
    atom.commit();
    atom.set(edit);
    atom.commit();
    noteUnreadableBackup("failed");
    atom.commit();
    expect(saved).not.toHaveBeenCalled();
  });

  it("the copy could not be kept: nothing is saved for the whole session", () => {
    const atom = new FakeRecoilAtom<ShiftState>({ ...initialLoadState, syncStatus: "syncing" }, persistenceEffect);
    setLocalLoadState("failed");
    noteUnreadableBackup("failed");
    atom.set(fallback);
    atom.commit();
    atom.set(edit);
    atom.commit();
    expect(saved).not.toHaveBeenCalled();
  });

  it("a normal load saves as before", () => {
    const atom = new FakeRecoilAtom<ShiftState>({ ...initialLoadState, syncStatus: "syncing" }, persistenceEffect);
    setLocalLoadState("loaded");
    atom.set(fallback);
    atom.commit();
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it("the fallback is the fresh-install default roster (posts, shifts, two people), with no local store id", () => {
    const hours = generateDynamicHours(OPERATION_START_TIME, OPERATION_END_TIME, defaultPosts.length, 2, MINIMUM_REST_TIME);
    const placeholder = { ...initialLoadState, syncStatus: "syncing" as const, localDataId: "stray" } as ShiftState;
    const shown = fallbackAfterFailedLoad(placeholder, hours);
    const fresh = buildDefaultShiftData(hours);
    expect(shown.rosters).toEqual(fresh.rosters);
    expect(shown.rosters[0].posts.length).toBeGreaterThan(0);
    expect(shown.rosters[0].hours.length).toBeGreaterThan(0);
    expect(shown.userShiftData).toHaveLength(2);
    expect(shown.activeRosterId).toBe(fresh.activeRosterId);
    expect(shown.hasInitialized).toBe(true);
    expect("localDataId" in shown).toBe(false); // Drive sync needs one: never runs on the fallback
    const init = readFileSync(resolve(__dirname, "../../hooks/useShiftManagerInitialization.ts"), "utf-8");
    expect(init).toContain("setRecoilState((prev) => fallbackAfterFailedLoad(prev, fallbackHours));");
  });

  it("the user is told once the copy is decided: kept (and Drive unchanged), or not kept", () => {
    expect(localLoadNoticeKeys("loaded", "none")).toBeNull();
    expect(localLoadNoticeKeys("failed", "none")).toBeNull(); // still copying
    expect(localLoadNoticeKeys("failed", "kept")).toEqual({ titleKey: "localLoadFailedTitle", descKey: "localLoadFailedKeptDesc" });
    expect(localLoadNoticeKeys("failed", "nothing-to-keep")!.descKey).toBe("localLoadFailedKeptDesc");
    expect(localLoadNoticeKeys("failed", "failed")!.descKey).toBe("localLoadFailedNotKeptDesc");
  });
});
