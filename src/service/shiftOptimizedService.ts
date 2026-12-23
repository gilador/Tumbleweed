import { UserShiftData, RosterState } from "@/models";
import { trackEvent } from "@/lib/analytics";
import { solveShift, type OptimizedShiftResult, type SolveOptions, type SolveOutcome } from "./shiftSolver";
import { solveInWorker } from "./shiftSolverClient";
import { isWeeklyRoster, solveWeekByDay, type RollingProgress, type RollingResult } from "./rollingSolve";
import { eligibility } from "./qualifications";
import { preferredHits, reseatForPreferences } from "./preferredSeating";
import { rosterRuleViolations } from "./rosterRules";
import { waitForPaint } from "@/lib/waitForPaint";

export type { OptimizedShiftResult } from "./shiftSolver";

/** What a solve stopped by the user returns: no result (the caller sees it is cancelled and applies nothing). */
const STOPPED: SolveOutcome = { result: { result: [], isOptim: false } };

/**
 * One solve, in the solver Web Worker when there is one, else (or when it fails) here. No analytics.
 * `signal` (the user stopped the calculation) ends a worker solve at once and never falls back to
 * the main thread; a main-thread solve already running cannot be interrupted and runs to its end.
 */
async function solveAnywhere(userData: UserShiftData[], options?: SolveOptions, signal?: AbortSignal): Promise<SolveOutcome> {
  const inWorker = signal ? await solveInWorker(userData, options, signal) : options ? await solveInWorker(userData, options) : await solveInWorker(userData);
  if (inWorker === "cancelled") return STOPPED;
  if (inWorker) return inWorker;
  return options ? solveShift(userData, options) : solveShift(userData);
}

/**
 * One roster's solve. Runs in the solver Web Worker when the browser has one (the page stays
 * responsive), otherwise, or when the worker fails, the same solve runs here on the main thread.
 * Analytics are reported here, on the main thread, either way.
 */
export async function optimizeShift(
  userData: UserShiftData[],
  signal?: AbortSignal
): Promise<OptimizedShiftResult> {
  const outcome = await solveAnywhere(userData, undefined, signal);
  if (outcome.run) {
    trackEvent("optimizer-run", outcome.run);
  }
  return outcome.result;
}

/** What the solver reads of a person: no other rosters' availability (it would be copied to the worker for nothing). */
function leanUserData(userData: UserShiftData[]): UserShiftData[] {
  return userData.map((u) => ({ user: u.user, constraints: u.constraints, totalAssignments: u.totalAssignments }));
}

/** One solve's result with its people in their preferred seats; `userData` is what that solve was given. */
type Reseat = (userData: UserShiftData[], solved: OptimizedShiftResult) => OptimizedShiftResult;

/**
 * The re-seating of one roster's solves (service/preferredSeating.ts), or undefined when none of its
 * posts prefers a qualification: its results are then the solver's own objects.
 * The seating is checked against the solver's rules; one that breaks a rule the solver's own seating
 * keeps is never used (never expected; warned once per roster run).
 */
function preferredReseat(staff: UserShiftData[], posts: RosterState["posts"], eligible?: boolean[][]): Reseat | undefined {
  if (!posts.some((post) => post.requirements?.some((r) => r.level === "preferred"))) return undefined;
  // people x posts: the same for one day and for the whole week
  const mayTake = eligible ?? eligibility(staff, posts);
  const hits = preferredHits(staff, posts);
  let warned = false;
  return (userData, solved) => {
    if (!solved.isOptim) return solved;
    const result = reseatForPreferences(solved.result, { availability: userData, eligible: mayTake, preferredHits: hits });
    if (result === solved.result) return solved;
    const violations = rosterRuleViolations(userData, result, mayTake);
    if (violations.length > 0) {
      const own = new Set(rosterRuleViolations(userData, solved.result, mayTake).map((v) => JSON.stringify(v)));
      const added = violations.filter((v) => !own.has(JSON.stringify(v))).length;
      if (added > 0) {
        if (!warned) console.warn(`Preferred seating breaks the roster rules (${added} violations); keeping the solver's own seating.`);
        warned = true;
        return solved;
      }
    }
    return { ...solved, result };
  };
}

/**
 * A weekly roster, solved day by day (service/rollingSolve.ts), each day as one worker solve.
 * Between two days it waits for the browser to paint, so the day just written (progress.onDaysSolved)
 * reaches the screen before the next one starts, also when the solve runs on the main thread
 * (no worker): there, the days would otherwise run back to back in one task and show only at the end.
 * One "optimizer-run" event for the whole week when it was solved.
 * `eligible` (people x posts) goes to the week's final rules check.
 * `reseat` is applied to every part as it is solved (a day, two days together, or the whole week in
 * either fallback), before solveWeekByDay copies it into the week and reports it: the days shown and
 * the final week are the same seating. It moves nobody between shifts, so what a day carries into the
 * next one, and with it the next day's solve, stays as the solver left it.
 */
export async function optimizeWeekByDay(
  userData: UserShiftData[],
  progress?: RollingProgress,
  signal?: AbortSignal,
  eligible?: boolean[][],
  reseat?: Reseat
): Promise<RollingResult> {
  const startedAt = performance.now();
  let parts = 0;
  const result = await solveWeekByDay(
    leanUserData(userData),
    async (part, options) => {
      if (parts++ > 0) await waitForPaint(50);
      const { result: solved } = await solveAnywhere(part, options, signal);
      return reseat ? reseat(part, solved) : solved;
    },
    progress,
    eligible
  );
  if (result.isOptim) {
    trackEvent("optimizer-run", {
      staffCount: userData.length,
      constraintCount: (userData[0]?.constraints.length ?? 0) * (userData[0]?.constraints[0]?.length ?? 0),
      durationMs: performance.now() - startedAt,
    });
  }
  return result;
}

// --- Multi-roster optimization ---

export interface RosterInput {
  rosterId: string;
  userData: UserShiftData[];
  posts: RosterState["posts"];
  hours: RosterState["hours"];
}

export interface MultiRosterResult {
  results: Map<string, OptimizedShiftResult>;
  allOptimal: boolean;
  durationMs: number;
  /** `progress.isCancelled` stopped the run: the results are incomplete and must not be applied. */
  cancelled?: true;
}

/** Day-by-day progress of the weekly rosters in a multi-roster run (see RollingProgress). */
export interface MultiRosterProgress {
  onDayStart?(rosterId: string, day: number, total: number): void;
  onDaysSolved?(rosterId: string, start: number, end: number, result: boolean[][][]): void;
  onFullWeek?(rosterId: string): void;
  isCancelled?(): boolean;
  /**
   * The user's stop: aborting it ends the solve in the worker at once (no main-thread fallback) and
   * the run returns `cancelled`. A main-thread solve already running finishes first.
   */
  signal?: AbortSignal;
}

/**
 * Solves each roster in turn: a weekly roster day by day (optimizeWeekByDay), a daily roster in one
 * solve (optimizeShift).
 */
export async function optimizeAllRosters(
  inputs: RosterInput[],
  progress?: MultiRosterProgress
): Promise<MultiRosterResult> {
  const startedAt = performance.now();
  const results = new Map<string, OptimizedShiftResult>();
  let allOptimal = true;
  let cancelled = false;
  const signal = progress?.signal;
  const stopped = () => !!signal?.aborted || !!progress?.isCancelled?.();

  for (const input of inputs) {
    if (input.userData.length === 0 || input.posts.length === 0 || input.hours.length === 0) {
      // Skip rosters with no data
      continue;
    }
    if (stopped()) {
      cancelled = true;
      break;
    }

    let result: OptimizedShiftResult;
    if (isWeeklyRoster(input.hours)) {
      const rosterId = input.rosterId;
      const eligible = eligibility(input.userData, input.posts);
      const week = await optimizeWeekByDay(input.userData, {
        onDayStart: (day, total) => progress?.onDayStart?.(rosterId, day, total),
        onDaysSolved: (start, end, part) => progress?.onDaysSolved?.(rosterId, start, end, part),
        onFullWeek: () => progress?.onFullWeek?.(rosterId),
        isCancelled: stopped,
      }, signal, eligible, preferredReseat(input.userData, input.posts, eligible));
      if (week.cancelled) {
        cancelled = true;
        break;
      }
      result = week;
    } else {
      result = signal ? await optimizeShift(input.userData, signal) : await optimizeShift(input.userData);
      // stopped while it ran: its (empty) result is not a failure, nothing is applied
      if (signal?.aborted) {
        cancelled = true;
        break;
      }
      const reseat = preferredReseat(input.userData, input.posts);
      if (reseat) result = reseat(input.userData, result);
    }
    results.set(input.rosterId, result);

    if (!result.isOptim) {
      allOptimal = false;
    }
  }
  if (cancelled) {
    return { results, allOptimal: false, durationMs: performance.now() - startedAt, cancelled: true };
  }

  const durationMs = performance.now() - startedAt;

  trackEvent("optimizer-run-multi", {
    staffCount: inputs[0]?.userData.length || 0,
    constraintCount: inputs.reduce(
      (sum, i) => sum + i.posts.length * i.hours.length,
      0
    ),
    durationMs,
  });

  return { results, allOptimal, durationMs };
}
