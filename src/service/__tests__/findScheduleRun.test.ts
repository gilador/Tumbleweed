/**
 * One find-schedule run end to end, without React (findScheduleRun.ts): the real multi-roster and
 * day-by-day drivers (shiftOptimizedService.ts, rollingSolve.ts) with a fake part solver, the real
 * persistence effect and hold (stores/shiftStore.ts) on a fake Recoil 0.7.7 atom that commits each
 * write on the next macrotask (test-stubs/fakeRecoilAtom.ts), so the run's final write is still
 * pending when the run releases the hold, as in the browser.
 */
jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../../lib/waitForPaint", () => ({ waitForPaint: jest.fn(() => new Promise((r) => setTimeout(r, 0))) }));
jest.mock("../shiftSolver", () => ({ solveShift: jest.fn() }));
jest.mock("../../lib/localStorageUtils", () => ({
  saveStateToLocalStorage: jest.fn(async () => undefined),
  computeChecksum: jest.fn(async () => "sum"),
  LOCAL_STORAGE_KEY: "k",
  LAST_LOCAL_SAVE_KEY: "t",
}));

import { solveShift, type OptimizedShiftResult, type SolveOptions } from "../shiftSolver";
import { optimizeAllRosters } from "../shiftOptimizedService";
import { runFindSchedule, type FindScheduleOutcome } from "../findScheduleRun";
import { rosterRuleViolations } from "../rosterRules";
import { switchRosterState } from "../rosterTransitions";
import { normalizeSavedSignature } from "../optimizationSignature";
import { optimizationSignatureOf } from "../../chat/layoutWarning";
import { saveStateToLocalStorage } from "../../lib/localStorageUtils";
import { holdPersistence, persistenceEffect, updateRosterById, type ShiftState } from "../../stores/shiftStore";
import { FakeRecoilAtom } from "../../test-stubs/fakeRecoilAtom";
import type { Constraint, RosterState, UniqueString, UserShiftData } from "../../models";

const mockedSolve = solveShift as jest.MockedFunction<typeof solveShift>;
const saved = saveStateToLocalStorage as jest.MockedFunction<typeof saveStateToLocalStorage>;

const POSTS = 2;
const PEOPLE = 6;

function hoursOf(perDay: number, weekly: boolean): UniqueString[] {
  const n = weekly ? perDay * 7 : perDay;
  return Array.from({ length: n }, (_, h) => ({
    id: `h${h}`,
    value: weekly ? `${Math.floor(h / perDay)}·${String(8 + (h % perDay) * 4).padStart(2, "0")}:00` : `${String(8 + h * 4).padStart(2, "0")}:00`,
  }));
}

function rosterOf(id: string, perDay: number, weekly: boolean, fill: string | null = null): RosterState {
  const hours = hoursOf(perDay, weekly);
  return {
    id,
    name: id,
    posts: Array.from({ length: POSTS }, (_, p) => ({ id: `${id}-p${p}`, value: `P${p}` })),
    hours,
    assignments: Array.from({ length: POSTS }, (_, p) => hours.map((_, h) => (p === 0 && h === 3 ? "kept" : fill))),
    manuallyEditedSlots: {},
    customCellDisplayNames: { "0-5": "" },
    scheduleMode: weekly ? "7d" : "24h",
    startTime: "08:00",
    endTime: "16:00",
    startDate: null,
    cachedWeeklyState: null,
  } as unknown as RosterState;
}

function staffFor(rosters: RosterState[]): UserShiftData[] {
  return Array.from({ length: PEOPLE }, (_, u) => {
    const byRoster: { [id: string]: Constraint[][] } = {};
    for (const r of rosters) {
      byRoster[r.id] = r.posts.map((p) => r.hours.map((h) => ({ postID: p.id, hourID: h.id, availability: true })));
    }
    return { user: { id: `u${u}`, name: `U${u}` }, constraints: byRoster[rosters[0].id], constraintsByRoster: byRoster, totalAssignments: 0 };
  }) as unknown as UserShiftData[];
}

function startState(rosters: RosterState[], active = rosters[0].id): ShiftState {
  return {
    rosters,
    activeRosterId: active,
    userShiftData: staffFor(rosters),
    hasInitialized: true,
    selectedShiftCount: null,
    optimizationSignature: null,
    syncStatus: "no-optimised",
    optimizationFailed: false,
  } as unknown as ShiftState;
}

/** A valid pick for every post and shift (availability, one post per shift, no neighbouring shifts); `careless`: ignores availability. */
function greedy(userData: UserShiftData[], careless = false): OptimizedShiftResult {
  const people = userData.length;
  const posts = userData[0].constraints.length;
  const shifts = userData[0].constraints[0].length;
  const result = Array.from({ length: posts }, () => Array.from({ length: shifts }, () => Array(people).fill(false)));
  let prev = new Set<number>();
  for (let h = 0; h < shifts; h++) {
    const used = new Set<number>();
    for (let p = 0; p < posts; p++) {
      const u = userData.findIndex((x, i) => (careless || x.constraints[p][h].availability) && !used.has(i) && (careless || !prev.has(i)));
      if (u < 0) return { result: [], isOptim: false, solverStatus: "Infeasible" };
      used.add(u);
      result[p][h][u] = true;
    }
    prev = used;
  }
  return { result, isOptim: true };
}

type Solver = (userData: UserShiftData[], options: SolveOptions | undefined, call: number) => Promise<OptimizedShiftResult> | OptimizedShiftResult;
function useSolver(solver: Solver) {
  let call = 0;
  mockedSolve.mockImplementation(async (userData, options) => ({ result: await solver(userData, options, ++call) }));
}

interface Harness {
  atom: FakeRecoilAtom<ShiftState>;
  stop: AbortController;
  toasts: Array<[kind: string, message: string]>;
  run(): Promise<FindScheduleOutcome>;
}

function harness(start: ShiftState, rosterId = start.activeRosterId, waitForPaint?: () => Promise<void>): Harness {
  const atom = new FakeRecoilAtom<ShiftState>(start, persistenceEffect, true);
  const stop = new AbortController();
  const toasts: Array<[string, string]> = [];
  return {
    atom,
    stop,
    toasts,
    run: () =>
      runFindSchedule({
        state: start,
        rosterId,
        update: atom.set,
        optimize: optimizeAllRosters,
        holdPersistence,
        waitForPaint: waitForPaint ?? (() => new Promise((r) => setTimeout(r, 0))),
        setProgress: () => {},
        stop,
        t: (key) => key,
        showSuccess: (m) => toasts.push(["success", m]),
        showError: (m) => toasts.push(["error", m]),
        showInfo: (m) => toasts.push(["info", m]),
        staffingProblemMessage: () => "staffing",
        formatDuration: () => "1s",
      }),
  };
}

/** Lets the pending commits land. */
const settle = () => new Promise((r) => setTimeout(r, 5));

const cellsOf = (s: ShiftState, id: string) => s.rosters.find((r) => r.id === id)!.assignments;
const roster = (s: ShiftState, id: string) => s.rosters.find((r) => r.id === id)!;
/** The roster's cells as a solver result (posts x shifts x people). */
function asResult(s: ShiftState, id: string): boolean[][][] {
  const ids = s.userShiftData.map((u) => u.user.id);
  return cellsOf(s, id).map((row) => row.map((cell) => ids.map((x) => x === cell)));
}
function solverInput(s: ShiftState, id: string): UserShiftData[] {
  return s.userShiftData.map((u) => ({ ...u, constraints: u.constraintsByRoster![id] }));
}
const successes = (h: Harness) => h.toasts.filter(([k]) => k === "success");

beforeEach(() => {
  mockedSolve.mockReset();
  saved.mockClear();
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: () => null, setItem: () => undefined };
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe("a weekly roster solved day by day", () => {
  it("success: all 7 days, the signature and one save holding all of it, then one success message", async () => {
    const start = startState([rosterOf("w", 2, true)]);
    useSolver((u) => greedy(u));
    const h = harness(start);
    expect(await h.run()).toBe("success");
    await settle();
    const s = h.atom.current;
    expect(mockedSolve).toHaveBeenCalledTimes(7); // one solve a day
    expect(cellsOf(s, "w").flat().every((c) => c !== null && c !== "kept")).toBe(true);
    expect(rosterRuleViolations(solverInput(s, "w"), asResult(s, "w"))).toEqual([]);
    expect(s.optimizationFailed).toBe(false);
    // a reload of the solved roster reads as "already optimal"
    expect(normalizeSavedSignature(s.optimizationSignature, "w")).toBe(optimizationSignatureOf(s));
    // the save flips the status to syncing, then synced (as every save)
    expect(s.syncStatus).toBe("syncing");
    expect(saved).toHaveBeenCalledTimes(1);
    const data = saved.mock.calls[0][1] as ShiftState;
    expect(roster(data, "w").assignments).toEqual(cellsOf(s, "w"));
    expect(data.optimizationSignature).toBe(s.optimizationSignature);
    expect(successes(h)).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 1050));
    expect(h.atom.current.syncStatus).toBe("synced");
    expect(h.atom.current.optimizationSignature).toBe(s.optimizationSignature);
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it("stopped on day 3: the roster as it was before the run, no success, nothing saved", async () => {
    const start = startState([rosterOf("w", 2, true)]);
    const h = harness(start);
    useSolver((u, _o, call) => {
      if (call === 3) h.stop.abort(); // a main-thread solve runs to its end, then the run stops
      return greedy(u);
    });
    expect(await h.run()).toBe("stopped");
    await settle();
    expect(h.atom.current).toEqual(start);
    expect(h.toasts).toEqual([["info", "scheduleSearchStopped"]]);
    expect(saved).not.toHaveBeenCalled();
  });

  it("the week fails: the roster as it was, the failure shown, no signature", async () => {
    const start = startState([rosterOf("w", 2, true)]);
    useSolver((u, _o, call) => (call <= 2 ? greedy(u) : { result: [], isOptim: false, solverStatus: "Time limit reached" }));
    const h = harness(start);
    expect(await h.run()).toBe("failed");
    await settle();
    expect(cellsOf(h.atom.current, "w")).toEqual(cellsOf(start, "w"));
    expect(roster(h.atom.current, "w").customCellDisplayNames).toEqual({ "0-5": "" });
    expect(h.atom.current.optimizationSignature).toBeNull();
    expect(h.atom.current.optimizationFailed).toBe(true);
    expect(successes(h)).toEqual([]);
    expect(h.toasts).toEqual([["error", "staffing"]]);
  });

  it("an exception on day 3: the roster as it was (not blank), the error shown, saving released", async () => {
    const start = startState([rosterOf("w", 2, true)]);
    useSolver((u, _o, call) => {
      if (call === 3) throw new Error("boom");
      return greedy(u);
    });
    const h = harness(start);
    expect(await h.run()).toBe("error");
    await settle();
    expect(h.atom.current).toEqual(start);
    expect(h.toasts).toEqual([["error", "optimizationError"]]);
    expect(saved).not.toHaveBeenCalled();
    // the hold was released: the next change is saved at once
    h.atom.set((s) => ({ ...s, selectedShiftCount: 3 }));
    await settle();
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it("a stop pressed before the run's first wait ended: nothing solved, nothing changed, the stopped message", async () => {
    const start = startState([rosterOf("w", 2, true)]);
    useSolver((u) => greedy(u));
    let h: Harness;
    // eslint-disable-next-line prefer-const
    h = harness(start, "w", () => {
      h.stop.abort(); // pressed while the busy button is first drawn
      return new Promise((r) => setTimeout(r, 0));
    });
    expect(await h.run()).toBe("stopped");
    await settle();
    expect(mockedSolve).not.toHaveBeenCalled();
    expect(h.atom.current).toBe(start);
    expect(h.toasts).toEqual([["info", "scheduleSearchStopped"]]);
  });

  it("an unrelated replacement of the state mid-run (a fresh load of the same data, another roster's edit) does not stop it", async () => {
    const start = startState([rosterOf("w", 2, true), rosterOf("o", 2, true)]);
    const h = harness(start);
    useSolver((u, _o, call) => {
      if (call === 2) h.atom.set((s) => JSON.parse(JSON.stringify(s)));
      if (call === 4) h.atom.set((s) => updateRosterById(s, "o", (r) => ({ ...r, assignments: r.assignments.map((row) => row.map(() => "u1")) })));
      return greedy(u);
    });
    expect(await h.run()).toBe("success");
    await settle();
    expect(cellsOf(h.atom.current, "w").flat().every((c) => c !== null && c !== "kept")).toBe(true);
    expect(cellsOf(h.atom.current, "o").flat().every((c) => c === "u1")).toBe(true);
  });

  it("a real edit mid-run: the user's cell stays, the run's other days go back, the roster-changed message, no signature", async () => {
    const start = startState([rosterOf("w", 2, true)]);
    const h = harness(start);
    useSolver((u, _o, call) => {
      // during day 3: the user puts u5 on post 1, shift 0 (a day already written)
      if (call === 3) h.atom.set((s) => updateRosterById(s, "w", (r) => ({ ...r, assignments: r.assignments.map((row, p) => row.map((c, x) => (p === 1 && x === 0 ? "u5" : c))) })));
      return greedy(u);
    });
    expect(await h.run()).toBe("roster-changed");
    await settle();
    const expected = cellsOf(start, "w").map((row, p) => row.map((c, x) => (p === 1 && x === 0 ? "u5" : c)));
    expect(cellsOf(h.atom.current, "w")).toEqual(expected);
    expect(roster(h.atom.current, "w").customCellDisplayNames).toEqual({ "0-5": "" });
    expect(h.atom.current.optimizationSignature).toBeNull();
    expect(h.toasts).toEqual([["info", "scheduleSearchRosterChanged"]]);
    expect(mockedSolve).toHaveBeenCalledTimes(3); // nothing more is solved
  });

  it("a qualification edit mid-run: the edit stays, the run's days go back, the roster-changed message, no signature", async () => {
    const start = startState([rosterOf("w", 2, true)]);
    const h = harness(start);
    useSolver((u, _o, call) => {
      if (call === 3) h.atom.set((s) => ({ ...s, userShiftData: s.userShiftData.map((x, i) => (i === 1 ? { ...x, user: { ...x.user, qualificationIds: ["q-driver"] } } : x)) }));
      return greedy(u);
    });
    expect(await h.run()).toBe("roster-changed");
    await settle();
    expect(cellsOf(h.atom.current, "w")).toEqual(cellsOf(start, "w"));
    expect(h.atom.current.userShiftData[1].user.qualificationIds).toEqual(["q-driver"]);
    expect(h.atom.current.optimizationSignature).toBeNull();
    expect(h.toasts).toEqual([["info", "scheduleSearchRosterChanged"]]);
  });

  it("switching to another roster tab mid-run: the signature is the solved roster's, and it reads optimal there", async () => {
    const other = rosterOf("o", 2, false, "u1");
    const start = startState([rosterOf("w", 2, true), other]);
    const h = harness(start);
    useSolver((u, _o, call) => {
      if (call === 2) h.atom.set((s) => ({ ...s, activeRosterId: "o" }));
      return greedy(u);
    });
    expect(await h.run()).toBe("success");
    await settle();
    const s = h.atom.current;
    expect(s.activeRosterId).toBe("o");
    // the open roster's signature is left alone; the solved roster's is parked on it
    expect(s.optimizationSignature).toBeNull();
    expect(roster(s, "o").optimizationSignature).toBeUndefined();
    // built from the solved roster alone (not the open one): back on it, it reads optimal
    const back = { ...s, activeRosterId: "w" };
    expect(normalizeSavedSignature(roster(s, "w").optimizationSignature, "w")).toBe(optimizationSignatureOf(back));
    expect(cellsOf(s, "w").flat().every((c) => c !== null && c !== "kept")).toBe(true);
    expect(cellsOf(s, "o")).toBe(other.assignments);
  });

  it("switching tabs mid-run (the app's switch): the signature is parked on the solved roster, the open one's kept, and switching back reads optimal", async () => {
    const other = { ...rosterOf("o", 2, false, "u1"), optimizationSignature: "o-own" } as RosterState;
    const start = startState([rosterOf("w", 2, true), other]);
    const h = harness(start);
    useSolver((u, _o, call) => {
      if (call === 2) h.atom.set((s) => switchRosterState(s, "o"));
      return greedy(u);
    });
    expect(await h.run()).toBe("success");
    await settle();
    const s = h.atom.current;
    expect(s.activeRosterId).toBe("o");
    // the open roster's own signature stays the global one; the solved roster's is parked on it
    expect(s.optimizationSignature).toBe("o-own");
    expect(s.syncStatus).not.toBe("synced");
    const parked = roster(s, "w").optimizationSignature;
    expect(parked).toBeTruthy();
    // the solved roster holds the solver's result in every cell
    expect(cellsOf(s, "w").flat().every((c) => c !== null && c !== "kept")).toBe(true);
    expect(rosterRuleViolations(solverInput(s, "w"), asResult(s, "w"))).toEqual([]);
    expect(cellsOf(s, "o")).toBe(other.assignments);
    // the save carries it too
    const data = saved.mock.calls[saved.mock.calls.length - 1][1] as ShiftState;
    expect(roster(data, "w").optimizationSignature).toBe(parked);
    expect(data.optimizationSignature).toBe("o-own");
    // back on the solved roster: its signature is the global one and it reads as already optimal
    const back = switchRosterState(s, "w");
    expect(back.optimizationSignature).toBe(parked);
    expect(normalizeSavedSignature(back.optimizationSignature, "w")).toBe(optimizationSignatureOf(back));
    expect(roster(back, "o").optimizationSignature).toBe("o-own");
  });

  it("a week that fails after a tab switch clears the solved roster's own signature, not the open one's", async () => {
    const other = { ...rosterOf("o", 2, false, "u1"), optimizationSignature: "o-own" } as RosterState;
    const start = { ...startState([rosterOf("w", 2, true), other]), optimizationSignature: "w-old", syncStatus: "synced" } as ShiftState;
    const h = harness(start);
    useSolver((u, _o, call) => {
      if (call === 2) h.atom.set((s) => switchRosterState(s, "o"));
      return call <= 2 ? greedy(u) : { result: [], isOptim: false, solverStatus: "Time limit reached" };
    });
    expect(await h.run()).toBe("failed");
    await settle();
    const s = h.atom.current;
    expect(s.optimizationSignature).toBe("o-own");
    expect(roster(s, "w").optimizationSignature).toBeNull();
    expect(cellsOf(s, "w")).toEqual(cellsOf(start, "w"));
    expect(s.optimizationFailed).toBe(true);
  });

  it("a week whose days break the rules together is not a success: the whole week is solved instead", async () => {
    // one shift a day; the careless day solver ignores the carried "not after yesterday's shift"
    const start = startState([rosterOf("w", 1, true)]);
    useSolver((u, options) => greedy(u, !!options));
    const h = harness(start);
    expect(await h.run()).toBe("success");
    await settle();
    expect(mockedSolve).toHaveBeenCalledTimes(8); // 7 days, then the whole week
    expect(mockedSolve.mock.calls[7]).toHaveLength(1); // the whole-week model
    expect(console.warn).toHaveBeenCalledWith(expect.stringMatching(/breaks the roster rules \(\d+ violations\)/));
    expect(rosterRuleViolations(solverInput(h.atom.current, "w"), asResult(h.atom.current, "w"))).toEqual([]);
  });
});

describe("a daily roster", () => {
  it("is solved once and written at the end, with the signature", async () => {
    const start = startState([rosterOf("d", 3, false)]);
    useSolver((u) => greedy(u));
    const h = harness(start);
    expect(await h.run()).toBe("success");
    await settle();
    expect(mockedSolve).toHaveBeenCalledTimes(1);
    expect(cellsOf(h.atom.current, "d").flat().every((c) => c && c.startsWith("u"))).toBe(true);
    expect(normalizeSavedSignature(h.atom.current.optimizationSignature, "d")).toBe(optimizationSignatureOf(h.atom.current));
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it("a solve that throws leaves the roster exactly as it was", async () => {
    const start = startState([rosterOf("d", 3, false)]);
    useSolver(() => {
      throw new Error("boom");
    });
    const h = harness(start);
    expect(await h.run()).toBe("error");
    await settle();
    expect(h.atom.current).toBe(start);
    expect(h.toasts).toEqual([["error", "optimizationError"]]);
  });

  it("an edit while it solves is kept: the result is not applied over it", async () => {
    const start = startState([rosterOf("d", 3, false)]);
    const h = harness(start);
    useSolver((u) => {
      h.atom.set((s) => updateRosterById(s, "d", (r) => ({ ...r, assignments: r.assignments.map((row) => row.map(() => "u0")) })));
      return greedy(u);
    });
    expect(await h.run()).toBe("roster-changed");
    await settle();
    expect(cellsOf(h.atom.current, "d").flat().every((c) => c === "u0")).toBe(true);
    expect(h.atom.current.optimizationSignature).toBeNull();
    expect(successes(h)).toEqual([]);
  });
});
