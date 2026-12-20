/**
 * One run of the find-schedule button, without React (hooks/useShiftOptimization.ts gives it the
 * Recoil setter, the toasts and the stop). What a run guarantees:
 *
 *  - a weekly roster's days are written as each is solved (service/dayByDayWrites.ts); a daily
 *    roster is solved once and written at the end;
 *  - saving is held for the whole run and released exactly once at its end, after its last write
 *    (the release saves the state as it is then: stores/persistenceHold.ts);
 *  - a failed week, a stop (also one pressed before the solve started), an exception, or a change
 *    by the user meanwhile ends with the roster as it was before the run, the user's own changes
 *    kept (`restore`), and never a result applied over them;
 *  - the optimisation signature is saved only when the whole run succeeded, built from the roster
 *    that was solved (`rosterId`, the one on screen at the click) and saved as that roster's own:
 *    parked on it when another tab is open now (whose signature and sync icon stay as they are);
 *  - success is announced only from what the final write actually put in the state: the solved
 *    roster holds exactly the solver's result and the signature was saved with it.
 */
import type { UserShiftData } from "../models";
import type { ShiftState } from "../stores/shiftStore";
import { updateRosterById } from "../stores/shiftStore";
import type { MultiRosterProgress, MultiRosterResult, RosterInput } from "./shiftOptimizedService";
import { buildOptimizationSignature } from "./optimizationSignature";
import { DayByDayWrites, keptCellNames } from "./dayByDayWrites";

export type FindScheduleOutcome = "success" | "failed" | "stopped" | "roster-changed" | "error";

export interface FindScheduleRunDeps {
  /** The state at the click: the solver's inputs. */
  state: ShiftState;
  /** The roster to solve (the one on screen at the click). */
  rosterId: string;
  /** A functional state update (Recoil's setter: the updater runs at once, against the latest state). */
  update(updater: (prev: ShiftState) => ShiftState): void;
  optimize(inputs: RosterInput[], progress: MultiRosterProgress): Promise<MultiRosterResult>;
  holdPersistence(): () => void;
  /** Lets the busy button reach the screen before the solve starts. */
  waitForPaint(): Promise<void>;
  setProgress(progress: { day: number; total: number } | null): void;
  /** The user's stop for this run (created before the run starts, so an early stop is never lost). */
  stop: AbortController;
  t(key: string, options?: Record<string, unknown>): string;
  showSuccess(message: string, duration?: number, highlightText?: string): void;
  showError(message: string, duration?: number): void;
  showInfo(message: string, duration?: number): void;
  /** Why the solver could not fill the roster (staff missing, or availability). */
  staffingProblemMessage(): string;
  formatDuration(ms: number): string;
}

/** Person ids per post and shift as the solver's result assigns them (null where nobody). */
function resultCells(result: boolean[][][], posts: number, hours: number, ids: string[]): (string | null)[][] {
  return Array.from({ length: posts }, (_, p) =>
    Array.from({ length: hours }, (_, h) => {
      const who = result?.[p]?.[h]?.findIndex((on) => on) ?? -1;
      return who >= 0 && who < ids.length ? ids[who] : null;
    })
  );
}

/**
 * Saves `signature` as the solved roster's own: in the global field while it is the open roster,
 * else parked on the roster itself (service/rosterTransitions.ts), leaving the open roster's alone.
 */
function withSignature(state: ShiftState, rosterId: string, signature: string | null): ShiftState {
  if (state.activeRosterId === rosterId) return { ...state, optimizationSignature: signature };
  return updateRosterById(state, rosterId, (r) => ({ ...r, optimizationSignature: signature }));
}

export async function runFindSchedule(deps: FindScheduleRunDeps): Promise<FindScheduleOutcome> {
  const { state, rosterId, update, stop, t } = deps;
  // Save once at the end, not on every day's write (each save serialises the whole state).
  const release = deps.holdPersistence();
  let writes: DayByDayWrites | null = null;
  /** Takes the run's writes back (cells the user changed since stay as they are). */
  const rollBack = () => {
    const w = writes;
    if (w?.wrote(rosterId)) update((prev) => w.restore(prev, rosterId));
  };
  try {
    // The solver can block the page while it works: let the busy button reach the screen first.
    await deps.waitForPaint();
    if (stop.signal.aborted) {
      deps.showInfo(t("scheduleSearchStopped"));
      return "stopped";
    }

    const roster = state.rosters.find((r) => r.id === rosterId);
    if (!roster) return "failed";
    // Only the roster on screen: the button, its progress and its result are about what the user sees.
    const userData: UserShiftData[] = (state.userShiftData || []).map((u) => ({
      ...u,
      constraints: u.constraintsByRoster?.[roster.id] || u.constraints,
    }));
    const inputs: RosterInput[] = [{ rosterId, userData, posts: roster.posts, hours: roster.hours }];
    const ids = (state.userShiftData || []).map((u) => u.user.id);

    // A weekly roster is solved day by day; each solved day is written at once.
    const w = (writes = new DayByDayWrites(state));
    const { results, allOptimal, durationMs, cancelled } = await deps.optimize(inputs, {
      onDayStart: (_rosterId, day, total) => deps.setProgress({ day: day + 1, total }),
      onDaysSolved: (id, start, end, part) => {
        if (stop.signal.aborted) return; // stopped: no more days are written
        update((prev) => w.writeDays(prev, id, start, end, part));
      },
      // the whole-week fallback has no days to count: the plain spinner again
      onFullWeek: () => deps.setProgress(null),
      isCancelled: () => w.stale,
      signal: stop.signal,
    });

    if (w.stale) {
      // The user changed the roster while it ran: their change stays, the run's own writes go back.
      rollBack();
      deps.showInfo(t("scheduleSearchRosterChanged"));
      return "roster-changed";
    }
    if (cancelled || stop.signal.aborted) {
      // Stopped by the user: not a failure. The roster goes back to how it was before the run; the
      // sync status, the saved signature and the failure flag stay as they were.
      rollBack();
      deps.showInfo(t("scheduleSearchStopped"));
      return "stopped";
    }

    const result = results.get(rosterId);
    // What the final write committed (set inside the updater, which runs at once).
    let committed: { matches: boolean; signature: boolean } | null = null;
    update((prev) => {
      let next = prev;
      if (result && !result.isOptim) {
        // a week that failed after some of its days were written: back to how it was
        if (w.wrote(rosterId)) next = w.restore(next, rosterId);
      } else if (result && w.wrote(rosterId)) {
        // solved day by day: its cells already hold the result, unless the user changed them since
        if (!w.owns(next, rosterId)) w.stale = true;
      } else if (result) {
        // a daily roster, solved once: applied only over a roster nobody changed meanwhile
        if (w.changed(next, rosterId)) {
          w.stale = true;
        } else {
          const r = next.rosters.find((x) => x.id === rosterId)!;
          next = updateRosterById(next, rosterId, (x) => ({
            ...x,
            assignments: resultCells(result.result, r.posts.length, r.hours.length, ids),
            customCellDisplayNames: keptCellNames(r.customCellDisplayNames),
          }));
        }
      }
      if (w.stale) return prev;

      const solved = next.rosters.find((x) => x.id === rosterId)!;
      if (allOptimal && result) {
        const expected = resultCells(result.result, solved.posts.length, solved.hours.length, ids);
        if (!expected.every((row, p) => row.every((cell, h) => (solved.assignments?.[p]?.[h] ?? null) === cell))) {
          // never expected: the roster does not hold the solver's result. Nothing is saved as solved.
          committed = { matches: false, signature: false };
          return w.wrote(rosterId) ? w.restore(prev, rosterId) : prev;
        }
        const signature = buildOptimizationSignature({
          userShiftData: state.userShiftData,
          posts: roster.posts,
          hours: roster.hours,
          startTime: roster.startTime,
          endTime: roster.endTime,
          selectedShiftCount: state.selectedShiftCount,
          assignments: solved.assignments,
          customCellDisplayNames: solved.customCellDisplayNames ?? {},
          rosterId,
        });
        next = {
          ...withSignature(next, rosterId, signature),
          // the sync icon is the open roster's: flipped only when the solved roster is the open one
          ...(next.activeRosterId === rosterId ? { syncStatus: "synced" as const } : {}),
          optimizationFailed: false,
        };
        committed = { matches: true, signature: !!signature };
      } else {
        next = {
          ...withSignature(next, rosterId, null),
          ...(next.activeRosterId === rosterId ? { syncStatus: "no-optimised" as const } : {}),
          // An engine failure has nothing to do with staff: leave the flag as it was.
          optimizationFailed: result?.errorCode !== "engine-unavailable" ? true : next.optimizationFailed,
        };
        committed = { matches: false, signature: false };
      }
      return next;
    });

    if (w.stale) {
      rollBack();
      deps.showInfo(t("scheduleSearchRosterChanged"));
      return "roster-changed";
    }

    if (!allOptimal || !result?.isOptim) {
      if (result?.errorCode === "engine-unavailable") {
        deps.showError(t("optimizationEngineUnavailable"));
      } else if (result && !result.isOptim) {
        let detailedMessage = deps.staffingProblemMessage();
        if (result.infeasiblePositions?.length) {
          const problematicSlots = result.infeasiblePositions.map((pos) => pos.description).join(", ");
          detailedMessage += `\n\n${t("problematicTimeSlots")}:\n${problematicSlots}`;
          detailedMessage += `\n\n${t("fixAvailabilityHint")}`;
        }
        deps.showError(detailedMessage);
      }
      return "failed";
    }

    const done = committed as { matches: boolean; signature: boolean } | null;
    if (!done || !done.matches || !done.signature) {
      // Never announce a success the state does not hold: take the run back.
      console.error("Find schedule: the final write does not hold the solver's result; nothing is reported as solved.");
      deps.showError(t("optimizationError"));
      return "error";
    }

    // Defensive: a run reported optimal but the roster got no assignment at all.
    const assignedAny = result.result.some((post) => post.some((shift) => shift.some(Boolean)));
    if (!assignedAny) {
      deps.showError(deps.staffingProblemMessage());
      return "failed";
    }
    console.log("Optimization successful, new assignments applied.");
    const formatted = `(${deps.formatDuration(durationMs)})`;
    deps.showSuccess(t("optimizationSuccessWithDuration", { duration: formatted }), undefined, formatted);
    return "success";
  } catch (error) {
    // e.g. a day's solve threw: the run's days go back (the user's changes stay); a daily roster
    // that threw was never written, so it stays exactly as it was.
    console.error("Error during optimization:", error);
    try {
      rollBack();
    } catch (restoreError) {
      console.error("Could not take the run's writes back:", restoreError);
    }
    deps.showError(t("optimizationError"));
    return "error";
  } finally {
    deps.setProgress(null);
    release();
  }
}
