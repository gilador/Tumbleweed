/**
 * Saving held during a find-schedule run (persistenceHold.ts, shiftStore.ts persistenceEffect).
 *
 * The effect is driven by a fake of Recoil 0.7.7's atom-effect plumbing (no React in these tests;
 * test-stubs/fakeRecoilAtom.ts says what it follows and what it leaves out). Here the test commits.
 */
jest.mock("../../lib/localStorageUtils", () => ({
  saveStateToLocalStorage: jest.fn(async () => undefined),
  computeChecksum: jest.fn(async () => "sum"),
  LOCAL_STORAGE_KEY: "k",
  LAST_LOCAL_SAVE_KEY: "t",
}));

import { DefaultValue } from "recoil";
import { saveStateToLocalStorage } from "../../lib/localStorageUtils";
import { PersistenceHold, latestSave } from "../persistenceHold";
import { holdPersistence, persistenceEffect, type ShiftState } from "../shiftStore";
import type { RosterState } from "../../models";
import { FakeRecoilAtom } from "../../test-stubs/fakeRecoilAtom";

const saved = saveStateToLocalStorage as jest.MockedFunction<typeof saveStateToLocalStorage>;

/** Recoil 0.7.7's atom with the persistence effect (see test-stubs/fakeRecoilAtom.ts). */
class FakeAtom extends FakeRecoilAtom<ShiftState> {
  constructor(initial: ShiftState) {
    super(initial, persistenceEffect);
  }
}

function roster(assignments: (string | null)[][]): RosterState {
  return { id: "r", name: "R", posts: [], hours: [], assignments, manuallyEditedSlots: {}, customCellDisplayNames: {} } as unknown as RosterState;
}

function stateWith(assignments: (string | null)[][], extra: Partial<ShiftState> = {}): ShiftState {
  return {
    rosters: [roster(assignments)],
    activeRosterId: "r",
    userShiftData: [{ user: { id: "a", name: "A" }, constraints: [] }],
    hasInitialized: true,
    selectedShiftCount: null,
    optimizationSignature: null,
    syncStatus: "synced",
    optimizationFailed: false,
    ...extra,
  } as unknown as ShiftState;
}

const day = (n: number): (string | null)[][] => [Array.from({ length: 7 }, (_, d) => (d < n ? `p${d}` : null))];
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  saved.mockClear();
  jest.useRealTimers();
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: () => null, setItem: () => undefined };
  jest.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe("PersistenceHold (pure)", () => {
  it("counts holders: one release never ends another's hold; a release counts once", () => {
    const hold = new PersistenceHold<number>();
    const flushed: number[] = [];
    const a = hold.hold();
    const b = hold.hold();
    expect(hold.note(1, (base) => flushed.push(base))).toBe(true);
    a();
    a(); // twice: still one release
    expect(hold.held).toBe(true);
    expect(hold.note(2, (base) => flushed.push(base))).toBe(true);
    expect(flushed).toEqual([]);
    b();
    expect(hold.held).toBe(false);
    // once, against the value before the first held change
    expect(flushed).toEqual([1]);
    expect(hold.note(3, () => flushed.push(99))).toBe(false);
  });

  it("a release with nothing noted saves nothing", () => {
    const hold = new PersistenceHold<number>();
    const flushed: number[] = [];
    hold.hold()();
    expect(flushed).toEqual([]);
  });

  it("latestSave keeps every field of the current state and only turns the status to syncing", () => {
    const cur = stateWith(day(7), { optimizationSignature: "sig", optimizationFailed: true, syncStatus: "synced" });
    const out = latestSave(cur, stateWith(day(6)))!;
    expect(out.next).toEqual({ ...cur, syncStatus: "syncing" });
    expect(out.data.optimizationSignature).toBe("sig");
    expect(out.data.rosters[0].assignments).toEqual(day(7));
    expect(latestSave(cur, cur)).toBeNull();
  });

  it("with no staff left, the saved slot edits and cell names are cleared without changing the (frozen) state", () => {
    const deepFreeze = <T>(o: T): T => {
      if (o && typeof o === "object" && !Object.isFrozen(o)) {
        Object.freeze(o);
        for (const v of Object.values(o as object)) deepFreeze(v);
      }
      return o;
    };
    const edited = { ...roster(day(2)), manuallyEditedSlots: { "0-1": true }, customCellDisplayNames: { "0-1": "Guest" } } as unknown as RosterState;
    const untouched = { ...roster(day(1)), id: "r2" } as RosterState;
    const cur = deepFreeze(stateWith(day(0), { rosters: [edited, untouched], userShiftData: [] }));
    const base = deepFreeze(stateWith(day(0)));
    const out = latestSave(cur, base)!;
    // the saved output is as before: the edits gone, everything else kept
    expect(out.data.rosters[0]).toEqual({ ...edited, manuallyEditedSlots: {}, customCellDisplayNames: {} });
    expect(out.data.rosters[1]).toBe(untouched);
    expect(out.data.userShiftData).toEqual([]);
    // the state is unchanged; the state put back shows the cleaned rosters
    expect(cur.rosters[0].manuallyEditedSlots).toEqual({ "0-1": true });
    expect(cur.rosters[0].customCellDisplayNames).toEqual({ "0-1": "Guest" });
    expect(out.next).toEqual({ ...cur, rosters: out.data.rosters, syncStatus: "syncing" });
    // saving that cleaned state again changes nothing
    expect(latestSave(deepFreeze(out.next), cur)).toBeNull();
  });
});

describe("persistenceEffect with Recoil 0.7.7's commit timing", () => {
  it("not held: each committed change is saved once, and the save keeps the failure flag", async () => {
    const atom = new FakeAtom(stateWith(day(0)));
    atom.set((s) => ({ ...s, rosters: [roster(day(1))], optimizationFailed: true }));
    atom.commit();
    atom.commit(); // the status flip
    expect(saved).toHaveBeenCalledTimes(1);
    expect(atom.current.syncStatus).toBe("syncing");
    expect(atom.current.optimizationFailed).toBe(true);
    expect(atom.current.rosters[0].assignments).toEqual(day(1));
  });

  it("the run's final write, queued when the hold is released, survives and is the one saved", async () => {
    const atom = new FakeAtom(stateWith(day(0), { syncStatus: "no-optimised" }));
    const release = holdPersistence();
    for (let d = 1; d <= 6; d++) {
      atom.set((s) => ({ ...s, rosters: [roster(day(d))] }));
      atom.commit();
    }
    expect(saved).not.toHaveBeenCalled();
    // the final write (day 7 and the signature) is queued, not committed, when the run releases
    atom.set((s) => ({ ...s, rosters: [roster(day(7))], optimizationSignature: "sig", syncStatus: "synced", optimizationFailed: false }));
    release();
    atom.commit();
    atom.commit();
    expect(atom.current.rosters[0].assignments).toEqual(day(7));
    expect(atom.current.optimizationSignature).toBe("sig");
    expect(atom.current.optimizationFailed).toBe(false);
    expect(saved).toHaveBeenCalledTimes(1);
    const data = saved.mock.calls[0][1] as ShiftState;
    expect(data.rosters[0].assignments).toEqual(day(7));
    expect(data.optimizationSignature).toBe("sig");
    // later: "synced" again, on the same data
    await new Promise((r) => setTimeout(r, 1050));
    atom.commit();
    expect(atom.current.syncStatus).toBe("synced");
    expect(atom.current.rosters[0].assignments).toEqual(day(7));
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it("a restore (stop or failure) queued at release survives, and nothing is saved when it equals the start", () => {
    const start = stateWith(day(0));
    const atom = new FakeAtom(start);
    const release = holdPersistence();
    for (let d = 1; d <= 3; d++) {
      atom.set((s) => ({ ...s, rosters: [roster(day(d))] }));
      atom.commit();
    }
    atom.set((s) => ({ ...s, rosters: start.rosters }));
    release();
    atom.commit();
    expect(atom.current.rosters[0].assignments).toEqual(day(0));
    expect(saved).not.toHaveBeenCalled();
  });

  it("two holds (a remounted run): the first release saves nothing, the last saves once", () => {
    const atom = new FakeAtom(stateWith(day(0)));
    const first = holdPersistence();
    const second = holdPersistence();
    atom.set((s) => ({ ...s, rosters: [roster(day(2))] }));
    atom.commit();
    first();
    atom.commit();
    expect(saved).not.toHaveBeenCalled();
    atom.set((s) => ({ ...s, rosters: [roster(day(3))] }));
    second();
    atom.commit();
    expect(saved).toHaveBeenCalledTimes(1);
    expect((saved.mock.calls[0][1] as ShiftState).rosters[0].assignments).toEqual(day(3));
    expect(atom.current.rosters[0].assignments).toEqual(day(3));
  });

  it("a write queued after a save's status flip is not rolled back", () => {
    const atom = new FakeAtom(stateWith(day(0)));
    atom.set((s) => ({ ...s, rosters: [roster(day(1))] }));
    atom.commit(); // saves day 1, flips the status (queued)
    atom.set((s) => ({ ...s, optimizationSignature: "later" }));
    atom.commit();
    expect(atom.current.optimizationSignature).toBe("later");
    expect(atom.current.rosters[0].assignments).toEqual(day(1));
  });

  it("a reset is saved as the default", async () => {
    const atom = new FakeAtom(stateWith(day(0)));
    atom.set(new DefaultValue() as unknown as ShiftState);
    atom.commit();
    await flush();
    expect(saved).toHaveBeenCalledTimes(1);
  });
});
