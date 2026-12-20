/**
 * Creates the solver Web Worker. Kept in its own module and loaded with a dynamic import by
 * shiftSolverClient.ts, so code that never starts a worker (Jest, node) never sees the Vite
 * `?worker` import.
 */
import ShiftSolverWorker from "./shiftSolver.worker?worker";

export function createShiftSolverWorker(): Worker {
  return new ShiftSolverWorker();
}
