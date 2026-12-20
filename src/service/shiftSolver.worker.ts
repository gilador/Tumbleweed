/**
 * Web Worker (module) that runs the scheduling solve (shiftSolver.ts, HiGHS wasm), so a big roster
 * never freezes the page. One HiGHS instance per worker, loaded on the first request and reused.
 * Protocol (shiftSolverClient.ts is the only client):
 *
 *   in:  {id, userData: UserShiftData[], options?: SolveOptions}
 *   out: {id, ok: true, outcome: SolveOutcome} | {id, ok: false, error: string}
 */
import type { UserShiftData } from "@/models";
import { solveShift, type SolveOptions, type SolveOutcome } from "./shiftSolver";

export type SolverRequest = { id: number; userData: UserShiftData[]; options?: SolveOptions };
export type SolverResponse =
  | { id: number; ok: true; outcome: SolveOutcome }
  | { id: number; ok: false; error: string };

interface WorkerScope {
  postMessage(message: SolverResponse): void;
  onmessage: ((ev: MessageEvent<SolverRequest>) => void) | null;
}
const scope = self as unknown as WorkerScope;

scope.onmessage = (ev) => {
  const { id, userData, options } = ev.data;
  (options ? solveShift(userData, options) : solveShift(userData)).then(
    (outcome) => scope.postMessage({ id, ok: true, outcome }),
    (e: unknown) => scope.postMessage({ id, ok: false, error: e instanceof Error ? e.message : String(e) }),
  );
};
