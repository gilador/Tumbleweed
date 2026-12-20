/**
 * Routing of the solve between the solver Web Worker and the main thread (shiftSolverClient.ts via
 * shiftOptimizedService.optimizeShift), with a fake Worker. The solve itself is mocked: these tests
 * are about where it runs and that nothing changes on the way.
 */
jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../shiftSolver", () => ({ solveShift: jest.fn() }));

import { trackEvent } from "../../lib/analytics";
import { solveShift, type SolveOutcome } from "../shiftSolver";
import { optimizeAllRosters, optimizeShift } from "../shiftOptimizedService";
import { setSolverWorkerFactoryForTests, type SolverWorkerLike } from "../shiftSolverClient";
import type { SolverRequest, SolverResponse } from "../shiftSolver.worker";
import type { UserShiftData } from "../../models";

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
  reply(res: SolverResponse): void {
    setTimeout(() => this.onmessage?.({ data: res } as MessageEvent<SolverResponse>), 0);
  }
  crash(message = "boom"): void {
    setTimeout(() => this.onerror?.({ message } as ErrorEvent), 0);
  }
}

const userData = [{ user: { id: "u1", name: "A" }, constraints: [[{ postID: "p", hourID: "h", availability: true }]], totalAssignments: 0 }] as UserShiftData[];

const workerOutcome: SolveOutcome = {
  result: { result: [[[true]]], isOptim: true },
  run: { staffCount: 1, constraintCount: 1, durationMs: 12 },
};
const mainOutcome: SolveOutcome = {
  result: { result: [[[false]]], isOptim: false, error: "main thread" },
};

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

const answers: Behaviour = (req, w) => w.reply({ id: req.id, ok: true, outcome: workerOutcome });
const crashes: Behaviour = (_req, w) => w.crash();

beforeEach(() => {
  workers = [];
  mockedSolve.mockReset().mockResolvedValue(mainOutcome);
  mockedTrack.mockReset();
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
  jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  setSolverWorkerFactoryForTests(null);
  delete (globalThis as { Worker?: unknown }).Worker;
  jest.restoreAllMocks();
});

describe("solver routing", () => {
  it("without a Worker the solve runs on the main thread and the worker is never created", async () => {
    delete (globalThis as { Worker?: unknown }).Worker;
    useWorkers(answers);
    const result = await optimizeShift(userData);
    expect(factory).not.toHaveBeenCalled();
    expect(mockedSolve).toHaveBeenCalledWith(userData);
    expect(result).toBe(mainOutcome.result);
  });

  it("passes the worker's result through unchanged and does not solve on the main thread", async () => {
    useWorkers(answers);
    const result = await optimizeShift(userData);
    expect(result).toBe(workerOutcome.result);
    expect(workers[0].received[0].userData).toBe(userData);
    expect(mockedSolve).not.toHaveBeenCalled();
  });

  it("fires optimizer-run on the main thread with the facts the worker returned", async () => {
    useWorkers(answers);
    await optimizeShift(userData);
    expect(mockedTrack).toHaveBeenCalledTimes(1);
    expect(mockedTrack).toHaveBeenCalledWith("optimizer-run", { staffCount: 1, constraintCount: 1, durationMs: 12 });
  });

  it("does not fire optimizer-run when the outcome has no run facts (non-optimal)", async () => {
    useWorkers((req, w) => w.reply({ id: req.id, ok: true, outcome: mainOutcome }));
    await optimizeShift(userData);
    expect(mockedTrack).not.toHaveBeenCalled();
  });

  it("fires the same optimizer-run payload on the main-thread path", async () => {
    delete (globalThis as { Worker?: unknown }).Worker;
    mockedSolve.mockResolvedValue(workerOutcome);
    await optimizeShift(userData);
    expect(mockedTrack).toHaveBeenCalledWith("optimizer-run", workerOutcome.run);
  });

  it("creates the worker once and reuses it", async () => {
    useWorkers(answers);
    await optimizeShift(userData);
    await optimizeShift(userData);
    await Promise.all([optimizeShift(userData), optimizeShift(userData)]);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(new Set(workers[0].received.map((r) => r.id)).size).toBe(4);
  });

  it("a worker error falls back to the main thread and the next call creates a fresh worker", async () => {
    useWorkers(crashes, answers);
    const first = await optimizeShift(userData);
    expect(first).toBe(mainOutcome.result);
    expect(mockedSolve).toHaveBeenCalledTimes(1);
    expect(workers[0].terminated).toBe(true);

    const second = await optimizeShift(userData);
    expect(factory).toHaveBeenCalledTimes(2);
    expect(second).toBe(workerOutcome.result);
    expect(mockedSolve).toHaveBeenCalledTimes(1);
  });

  it("a worker that errors and never answers does not leave any waiting solve pending", async () => {
    const silentThenCrash: Behaviour = (_req, w) => {
      if (w.received.length === 2) w.crash();
    };
    useWorkers(silentThenCrash);
    const both = Promise.all([optimizeShift(userData), optimizeShift(userData)]);
    await expect(both).resolves.toEqual([mainOutcome.result, mainOutcome.result]);
    expect(mockedSolve).toHaveBeenCalledTimes(2);
  });

  it("an answer arriving after the crash is ignored", async () => {
    useWorkers((req, w) => {
      w.crash();
      setTimeout(() => w.onmessage?.({ data: { id: req.id, ok: true, outcome: workerOutcome } } as MessageEvent<SolverResponse>), 5);
    });
    await expect(optimizeShift(userData)).resolves.toBe(mainOutcome.result);
    await new Promise((r) => setTimeout(r, 10));
    expect(mockedTrack).not.toHaveBeenCalled();
  });

  it("an unreadable message from the worker falls back and drops the worker", async () => {
    useWorkers((_req, w) => setTimeout(() => w.onmessageerror?.({} as MessageEvent), 0), answers);
    await expect(optimizeShift(userData)).resolves.toBe(mainOutcome.result);
    expect(workers[0].terminated).toBe(true);
    await optimizeShift(userData);
    expect(factory).toHaveBeenCalledTimes(2);
  });

  it("a worker that cannot be created falls back, and the next call tries again", async () => {
    let calls = 0;
    factory = jest.fn(() => {
      if (calls++ === 0) throw new Error("chunk load failed");
      const w = new FakeWorker(answers);
      workers.push(w);
      return w;
    });
    setSolverWorkerFactoryForTests(factory);
    await expect(optimizeShift(userData)).resolves.toBe(mainOutcome.result);
    await expect(optimizeShift(userData)).resolves.toBe(workerOutcome.result);
    expect(factory).toHaveBeenCalledTimes(2);
  });

  it("an input that cannot be posted falls back but keeps the worker", async () => {
    let first = true;
    useWorkers((req, w) => {
      if (first) {
        first = false;
        throw new Error("DataCloneError");
      }
      answers(req, w);
    });
    await expect(optimizeShift(userData)).resolves.toBe(mainOutcome.result);
    await expect(optimizeShift(userData)).resolves.toBe(workerOutcome.result);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(workers[0].terminated).toBe(false);
  });

  it("a solve error reported by the worker falls back to the main thread", async () => {
    useWorkers((req, w) => w.reply({ id: req.id, ok: false, error: "unexpected" }));
    await expect(optimizeShift(userData)).resolves.toBe(mainOutcome.result);
    expect(mockedSolve).toHaveBeenCalledTimes(1);
  });

  it("HiGHS failing to load inside the worker falls back to the main thread", async () => {
    const loadFailed: SolveOutcome = {
      result: { result: [[[false]]], isOptim: false, errorCode: "engine-unavailable" },
      engineLoadFailed: true,
    };
    useWorkers((req, w) => w.reply({ id: req.id, ok: true, outcome: loadFailed }));
    await expect(optimizeShift(userData)).resolves.toBe(mainOutcome.result);
    expect(mockedSolve).toHaveBeenCalledTimes(1);
    expect(workers[0].terminated).toBe(false);
  });

  it("optimizeAllRosters solves each roster in the worker and reports the run on the main thread", async () => {
    useWorkers(answers);
    const { results, allOptimal } = await optimizeAllRosters([
      { rosterId: "a", userData, posts: [{ id: "p", value: "P" }], hours: [{ id: "h", value: "H" }] },
      { rosterId: "b", userData, posts: [{ id: "p", value: "P" }], hours: [{ id: "h", value: "H" }] },
    ]);
    expect(results.get("a")).toBe(workerOutcome.result);
    expect(results.get("b")).toBe(workerOutcome.result);
    expect(allOptimal).toBe(true);
    expect(mockedSolve).not.toHaveBeenCalled();
    expect(mockedTrack.mock.calls.map((c) => c[0])).toEqual(["optimizer-run", "optimizer-run", "optimizer-run-multi"]);
  });
});
