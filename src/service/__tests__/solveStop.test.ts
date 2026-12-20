/**
 * The user's stop of a running calculation: the worker client's cancel (shiftSolverClient.ts with an
 * AbortSignal), and how optimizeAllRosters reports a stopped daily and weekly run
 * (shiftOptimizedService.ts). The solve itself is mocked; these tests are about the plumbing only.
 */
jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../../lib/waitForPaint", () => ({ waitForPaint: jest.fn(() => Promise.resolve()) }));
jest.mock("../shiftSolver", () => ({ solveShift: jest.fn() }));

import { trackEvent } from "../../lib/analytics";
import { solveShift, type SolveOutcome } from "../shiftSolver";
import { optimizeAllRosters } from "../shiftOptimizedService";
import { setSolverWorkerFactoryForTests, solveInWorker, type SolverWorkerLike } from "../shiftSolverClient";
import { DayByDayWrites } from "../dayByDayWrites";
import type { SolverRequest, SolverResponse } from "../shiftSolver.worker";
import type { RosterState, UniqueString, UserShiftData } from "../../models";
import type { ShiftState } from "../../stores/shiftStore";

const mockedSolve = solveShift as jest.MockedFunction<typeof solveShift>;
const mockedTrack = trackEvent as jest.MockedFunction<typeof trackEvent>;

type Behaviour = (req: SolverRequest, worker: FakeWorker) => void;

class FakeWorker implements SolverWorkerLike {
  onmessage: ((ev: MessageEvent<SolverResponse>) => void) | null = null;
  onerror: ((ev: ErrorEvent) => void) | null = null;
  onmessageerror: ((ev: MessageEvent) => void) | null = null;
  received: SolverRequest[] = [];
  terminated = false;
  constructor(private behaviour: Behaviour) {}
  postMessage(message: SolverRequest): void {
    this.received.push(message);
    this.behaviour(message, this);
  }
  terminate(): void {
    this.terminated = true;
  }
  /** Delivers a reply even after terminate (as a late message would arrive). */
  deliver(res: SolverResponse): void {
    this.onmessage?.({ data: res } as MessageEvent<SolverResponse>);
  }
}

const userData = [{ user: { id: "u1", name: "A" }, constraints: [[{ postID: "p", hourID: "h", availability: true }]], totalAssignments: 0 }] as UserShiftData[];
const workerOutcome: SolveOutcome = { result: { result: [[[true]]], isOptim: true }, run: { staffCount: 1, constraintCount: 1, durationMs: 1 } };
const mainOutcome: SolveOutcome = { result: { result: [[[false]]], isOptim: false, error: "main thread" } };

let workers: FakeWorker[];
let factory: jest.Mock;

function useWorkers(...behaviours: Behaviour[]): void {
  let n = 0;
  factory = jest.fn(() => {
    const w = new FakeWorker(behaviours[Math.min(n++, behaviours.length - 1)]);
    workers.push(w);
    return w;
  });
  setSolverWorkerFactoryForTests(factory);
}

const silent: Behaviour = () => {};
const answers: Behaviour = (req, w) => setTimeout(() => w.deliver({ id: req.id, ok: true, outcome: workerOutcome }), 0);
const tick = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  workers = [];
  mockedSolve.mockReset().mockResolvedValue(mainOutcome);
  mockedTrack.mockReset();
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
  jest.spyOn(console, "warn").mockImplementation(() => {});
  jest.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  setSolverWorkerFactoryForTests(null);
  delete (globalThis as { Worker?: unknown }).Worker;
  jest.restoreAllMocks();
});

describe("cancel in the worker client", () => {
  it("a stop while the worker solves resolves the solve as cancelled and terminates the worker", async () => {
    useWorkers(silent);
    const stop = new AbortController();
    const solving = solveInWorker(userData, undefined, stop.signal);
    await tick();
    expect(workers[0].received).toHaveLength(1);
    stop.abort();
    await expect(solving).resolves.toBe("cancelled");
    expect(workers[0].terminated).toBe(true);
    expect(mockedSolve).not.toHaveBeenCalled();
  });

  it("the next solve creates a fresh worker, and a late reply from the stopped one is ignored", async () => {
    useWorkers(silent, answers);
    const stop = new AbortController();
    const solving = solveInWorker(userData, undefined, stop.signal);
    await tick();
    const stoppedId = workers[0].received[0].id;
    stop.abort();
    await solving;

    const next = solveInWorker(userData);
    // the stopped worker answers late: nobody is waiting for it any more
    workers[0].deliver({ id: stoppedId, ok: true, outcome: mainOutcome });
    await expect(next).resolves.toBe(workerOutcome);
    expect(factory).toHaveBeenCalledTimes(2);
  });

  it("an already stopped signal never creates a worker nor solves", async () => {
    useWorkers(answers);
    const stop = new AbortController();
    stop.abort();
    await expect(solveInWorker(userData, undefined, stop.signal)).resolves.toBe("cancelled");
    expect(factory).not.toHaveBeenCalled();
  });

  it("a stop without a Worker (main thread) is still cancelled, never a fallback", async () => {
    delete (globalThis as { Worker?: unknown }).Worker;
    const stop = new AbortController();
    stop.abort();
    await expect(solveInWorker(userData, undefined, stop.signal)).resolves.toBe("cancelled");
  });

  it("another solve waiting on the terminated worker falls back to the main thread, as after a crash", async () => {
    useWorkers(silent);
    const stop = new AbortController();
    const mine = solveInWorker(userData, undefined, stop.signal);
    const other = solveInWorker(userData);
    await tick();
    stop.abort();
    await expect(mine).resolves.toBe("cancelled");
    await expect(other).resolves.toBeNull();
  });

  it("a solve that ended before the stop is unaffected and the worker stays", async () => {
    useWorkers(answers);
    const stop = new AbortController();
    await expect(solveInWorker(userData, undefined, stop.signal)).resolves.toBe(workerOutcome);
    stop.abort();
    expect(workers[0].terminated).toBe(false);
  });
});

describe("a stopped run (optimizeAllRosters)", () => {
  const dailyInput = { rosterId: "d", userData, posts: [{ id: "p", value: "P" }], hours: [{ id: "h", value: "08:00" }] };

  it("daily: reports cancelled, solves nothing on the main thread and reports no run", async () => {
    useWorkers(silent);
    const stop = new AbortController();
    const run = optimizeAllRosters([dailyInput], { signal: stop.signal });
    await tick();
    stop.abort();
    const result = await run;
    expect(result.cancelled).toBe(true);
    expect(result.results.size).toBe(0);
    expect(mockedSolve).not.toHaveBeenCalled();
    expect(mockedTrack).not.toHaveBeenCalled();
  });

  it("daily on the main thread: the solve runs to its end, then the run reports cancelled", async () => {
    delete (globalThis as { Worker?: unknown }).Worker;
    const stop = new AbortController();
    mockedSolve.mockImplementation(async () => {
      stop.abort(); // pressed while the main-thread solve ran
      return { result: { result: [[[true]]], isOptim: true } };
    });
    const result = await optimizeAllRosters([dailyInput], { signal: stop.signal });
    expect(mockedSolve).toHaveBeenCalledTimes(1);
    expect(result.cancelled).toBe(true);
    expect(result.results.size).toBe(0);
  });

  it("an unstopped run is unchanged by the signal", async () => {
    useWorkers(answers);
    const stop = new AbortController();
    const result = await optimizeAllRosters([dailyInput], { signal: stop.signal });
    expect(result.cancelled).toBeUndefined();
    expect(result.results.get("d")).toBe(workerOutcome.result);
  });

  describe("weekly, stopped on its second day", () => {
    const DAYS = 7;
    const PEOPLE = 2;
    const hours: UniqueString[] = Array.from({ length: DAYS }, (_, d) => ({ id: `h${d}`, value: `${d}·08:00` }));
    const people = Array.from({ length: PEOPLE }, (_, u) => ({
      user: { id: `id${u}`, name: `N${u}` },
      constraints: [hours.map((h) => ({ postID: "p0", hourID: h.id, availability: true }))],
      totalAssignments: 0,
    })) as unknown as UserShiftData[];
    const before = [[null, null, "kept", null, null, null, null]] as (string | null)[][];
    const startState = {
      rosters: [{ id: "w", name: "W", posts: [{ id: "p0", value: "A" }], hours, assignments: before, customCellDisplayNames: {} } as unknown as RosterState],
      activeRosterId: "w",
      userShiftData: people,
      syncStatus: "no-optimised",
      optimizationSignature: null,
      optimizationFailed: false,
    } as unknown as ShiftState;

    it("reports cancelled after writing only the first day, and the written day is restored", async () => {
      // day 1 answers, day 2 never does (the user stops it)
      const firstDayOnly: Behaviour = (req, w) => {
        if (w.received.length === 1) setTimeout(() => w.deliver({ id: req.id, ok: true, outcome: { result: { result: [[[true, false]]], isOptim: true } } }), 0);
      };
      useWorkers(firstDayOnly);
      const stop = new AbortController();
      const writes = new DayByDayWrites(startState);
      let state = startState;
      const solvedDays: Array<[number, number]> = [];
      const run = optimizeAllRosters(
        [{ rosterId: "w", userData: people, posts: [{ id: "p0", value: "A" }], hours }],
        {
          onDayStart: (_r, day) => {
            if (day === 1) setTimeout(() => stop.abort(), 0);
          },
          onDaysSolved: (rosterId, start, end, part) => {
            solvedDays.push([start, end]);
            state = writes.writeDays(state, rosterId, start, end, part);
          },
          isCancelled: () => writes.stale,
          signal: stop.signal,
        }
      );
      const result = await run;
      expect(result.cancelled).toBe(true);
      expect(solvedDays).toEqual([[0, 1]]);
      expect(state.rosters[0].assignments[0][0]).toBe("id0");
      expect(workers[0].terminated).toBe(true);
      expect(mockedSolve).not.toHaveBeenCalled();
      expect(mockedTrack).not.toHaveBeenCalled();

      // what the hook does on a user stop: the run's days go back
      expect(writes.wrote("w")).toBe(true);
      const restored = writes.restore(state, "w");
      expect(restored.rosters[0].assignments).toBe(before);
      expect(restored.syncStatus).toBe("no-optimised");
      expect(restored.optimizationFailed).toBe(false);
    });
  });
});
