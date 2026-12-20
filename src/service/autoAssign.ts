/**
 * The auto-assign the app's optimise button runs (hooks/useShiftOptimization.ts `handleOptimize`),
 * for one roster, without React: the same guard, the same solver call (`optimizeAllRosters`), the
 * same failure cases and the same mapping of the solver's result to user ids. It does not write the
 * store; the caller applies `assignments`. A weekly roster is solved day by day inside
 * optimizeAllRosters (service/rollingSolve.ts), here without writing each day as it is solved.
 *
 * Kept in step with handleOptimize by hand (that hook is not refactored to call this yet): if the
 * guard, the failure messages or the mapping change there, change them here too.
 */
import type { UserShiftData } from "../models";
import type { ShiftState } from "../stores/shiftStore";
import { explainStaffingProblem, staffShortfall } from "./shiftLevels";
import { optimizeAllRosters, type MultiRosterResult, type RosterInput } from "./shiftOptimizedService";

export type AutoAssignResult =
  /** posts x hours, user ids (as the button writes `roster.assignments`). */
  | { ok: true; assignments: (string | null)[][] }
  /** "optimizationNeedsStaff": `count` more staff needed. */
  | { ok: false; reason: "needs_staff"; count: number }
  /** "optimizationInfeasible", with the solver's problem slots when it gave them ("problematicTimeSlots"). */
  | { ok: false; reason: "infeasible"; slots: string[] }
  /** "optimizationEngineUnavailable". */
  | { ok: false; reason: "engine_unavailable" }
  /** "optimizationError". */
  | { ok: false; reason: "error" };

export type Optimizer = (inputs: RosterInput[]) => Promise<MultiRosterResult>;

export async function autoAssignRoster(state: ShiftState, rosterId: string, optimize: Optimizer = optimizeAllRosters): Promise<AutoAssignResult> {
  const roster = state.rosters.find((r) => r.id === rosterId);
  if (!roster) return { ok: false, reason: "error" };
  const posts = roster.posts?.length || 0;
  const staff = state.userShiftData?.length || 0;
  const hours = roster.hours?.length || 0;

  // the button's guard: nothing can be assigned, or too few staff for the roster's own shifts
  const shortfall = staffShortfall(posts, staff, hours);
  if (posts === 0 || staff === 0 || hours === 0 || shortfall > 0) {
    return shortfall > 0 ? { ok: false, reason: "needs_staff", count: shortfall } : { ok: false, reason: "infeasible", slots: [] };
  }

  const userData: UserShiftData[] = (state.userShiftData || []).map((u) => ({ ...u, constraints: u.constraintsByRoster?.[roster.id] || u.constraints }));
  let run: MultiRosterResult;
  try {
    run = await optimize([{ rosterId: roster.id, userData, posts: roster.posts, hours: roster.hours }]);
  } catch {
    return { ok: false, reason: "error" };
  }
  const result = run.results.get(roster.id);
  if (!result) return { ok: false, reason: "infeasible", slots: [] };
  if (result.errorCode === "engine-unavailable") return { ok: false, reason: "engine_unavailable" };
  if (!result.isOptim) {
    // the headcount is enough (the guard): the staff's availability is the problem
    const problem = explainStaffingProblem(posts, staff, hours);
    if (problem.kind === "needs_staff") return { ok: false, reason: "needs_staff", count: problem.count };
    return { ok: false, reason: "infeasible", slots: (result.infeasiblePositions ?? []).map((p) => p.description) };
  }

  const assignments: (string | null)[][] = roster.posts.map(() => roster.hours.map(() => null));
  result.result.forEach((postAssignments, postIndex) => {
    if (postIndex >= assignments.length) return;
    postAssignments.forEach((shiftAssignments, shiftIndex) => {
      if (shiftIndex >= assignments[postIndex].length) return;
      const who = shiftAssignments.findIndex((isAssigned) => isAssigned);
      if (who >= 0 && who < userData.length) assignments[postIndex][shiftIndex] = userData[who]?.user.id || null;
    });
  });
  // the button's defensive check: a run reported optimal that assigned nobody
  if (!assignments.some((row) => row.some((id) => id !== null))) return { ok: false, reason: "infeasible", slots: [] };
  return { ok: true, assignments };
}
