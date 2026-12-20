/**
 * Main-thread side of the solver Web Worker (shiftSolver.worker.ts). `solveInWorker` resolves to
 * the worker's SolveOutcome, or to null whenever the caller should run the same solve on the main
 * thread instead: no Worker in this environment, the worker could not be created or loaded, it
 * crashed or sent something unreadable, the input could not be posted, or HiGHS failed to load
 * inside it. It never rejects and never leaves a request pending after the worker failed.
 *
 * Lifecycle: one worker, created on the first solve and reused (HiGHS loads once per worker).
 * Requests carry an id; the worker answers them in arrival order, as one thread did before. A
 * failed worker is terminated and dropped, every request waiting on it resolves to null, and the
 * next solve creates a fresh worker (the counterpart of resetHighs after a solver abort).
 *
 * Stop: a solve given an AbortSignal resolves to "cancelled" once the signal aborts (the user
 * stopped the calculation). A solve cannot be interrupted inside the worker, so an abort while it
 * is in the worker terminates that worker: its own request resolves to "cancelled" (the caller must
 * NOT run it on the main thread), any other request waiting on that worker resolves to null as after
 * a crash, a reply arriving later is ignored, and the next solve creates a fresh worker.
 */
import type { UserShiftData } from "@/models";
import type { SolveOptions, SolveOutcome } from "./shiftSolver";
import type { SolverRequest, SolverResponse } from "./shiftSolver.worker";

/** The part of the DOM Worker this module uses (tests pass a fake). */
export interface SolverWorkerLike {
  postMessage(message: SolverRequest): void;
  terminate(): void;
  onmessage: ((ev: MessageEvent<SolverResponse>) => void) | null;
  onerror: ((ev: ErrorEvent) => void) | null;
  onmessageerror: ((ev: MessageEvent) => void) | null;
}

export type SolverWorkerFactory = () => SolverWorkerLike | Promise<SolverWorkerLike>;

const defaultFactory: SolverWorkerFactory = async () => {
  const { createShiftSolverWorker } = await import("./shiftSolverWorkerFactory");
  return createShiftSolverWorker() as unknown as SolverWorkerLike;
};

/** The worker's outcome; null: solve on the main thread instead; "cancelled": stopped by its signal, do not solve. */
export type WorkerSolveResult = SolveOutcome | null | "cancelled";

interface LiveWorker {
  worker: SolverWorkerLike;
  pending: Map<number, (outcome: SolveOutcome | null) => void>;
}

let factory: SolverWorkerFactory = defaultFactory;
let starting: Promise<LiveWorker> | null = null;
let current: LiveWorker | null = null;
let nextId = 1;

function drop(live: LiveWorker): void {
  if (current === live) {
    current = null;
    starting = null;
  }
  try {
    live.worker.terminate();
  } catch {
    // already gone
  }
  const waiting = [...live.pending.values()];
  live.pending.clear();
  for (const settle of waiting) settle(null);
}

function start(): Promise<LiveWorker> {
  const attempt = (async () => {
    const worker = await factory();
    const live: LiveWorker = { worker, pending: new Map() };
    const fail = (why: string, detail?: unknown) => {
      console.warn(`Solver worker failed (${why}); solving on the main thread instead.`, detail ?? "");
      drop(live);
    };
    worker.onmessage = (ev) => {
      const msg = ev.data;
      const settle = live.pending.get(msg.id);
      if (!settle) return;
      live.pending.delete(msg.id);
      if (msg.ok) {
        settle(msg.outcome);
      } else {
        console.warn("Solver worker could not solve; solving on the main thread instead.", msg.error);
        settle(null);
      }
    };
    worker.onerror = (ev) => fail("error", ev?.message);
    worker.onmessageerror = () => fail("unreadable message");
    current = live;
    return live;
  })();
  starting = attempt;
  attempt.catch(() => {
    if (starting === attempt) starting = null;
  });
  return attempt;
}

/**
 * The worker's outcome for this roster, or null: run the solve on the main thread, or "cancelled":
 * `signal` aborted (before or during the solve), so nothing is to be solved anywhere.
 */
export async function solveInWorker(
  userData: UserShiftData[],
  options?: SolveOptions,
  signal?: AbortSignal
): Promise<WorkerSolveResult> {
  if (signal?.aborted) return "cancelled";
  if (typeof Worker === "undefined") return null;

  let live: LiveWorker;
  try {
    live = await (starting ?? start());
  } catch (e) {
    if (signal?.aborted) return "cancelled";
    console.warn("Could not start the solver worker; solving on the main thread instead.", e);
    return null;
  }
  if (signal?.aborted) return "cancelled";

  const outcome = await new Promise<WorkerSolveResult>((resolve) => {
    if (current !== live) {
      resolve(null); // failed and dropped in the meantime
      return;
    }
    const id = nextId++;
    const onAbort = () => {
      if (!live.pending.has(id)) return;
      live.pending.delete(id);
      resolve("cancelled");
      // the solve cannot be interrupted inside the worker: end the worker (others waiting on it fall back)
      drop(live);
    };
    live.pending.set(id, (result) => {
      signal?.removeEventListener("abort", onAbort);
      resolve(result);
    });
    signal?.addEventListener("abort", onAbort);
    try {
      live.worker.postMessage(options ? { id, userData, options } : { id, userData });
    } catch (e) {
      // e.g. DataCloneError: this input cannot cross threads; the worker itself is fine
      live.pending.delete(id);
      signal?.removeEventListener("abort", onAbort);
      console.warn("Could not send the roster to the solver worker; solving on the main thread instead.", e);
      resolve(null);
    }
  });

  // stopped meanwhile (also when the worker failed at the same time): no main-thread fallback
  if (outcome === "cancelled" || signal?.aborted) return "cancelled";
  if (outcome?.engineLoadFailed) {
    console.warn("The solver worker could not load HiGHS; solving on the main thread instead.");
    return null;
  }
  return outcome;
}

/** Tests only: swap the worker factory (null restores the real one) and forget the current worker. */
export function setSolverWorkerFactoryForTests(next: SolverWorkerFactory | null): void {
  if (current) drop(current);
  starting = null;
  current = null;
  factory = next ?? defaultFactory;
}
