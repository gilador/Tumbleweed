import type { FindScheduleRunView } from "./findScheduleRunView";

/**
 * The one state a find-schedule button shows (desktop button, short-layout floating button, phone
 * pill). Its colour, label, check mark, aria and title are all read from this one value in the same
 * render, so they always change together (a roster switch never shows a grey "Find a schedule" or a
 * green "Schedule is optimal").
 */
export type FindScheduleButtonState = "running" | "other-roster-running" | "optimal" | "disabled" | "ready";

export function findScheduleButtonState(run: FindScheduleRunView, isOptimizeDisabled: boolean, isAlreadyOptimized: boolean): FindScheduleButtonState {
  if (run.here) return "running";
  if (run.elsewhere) return "other-roster-running";
  if (isAlreadyOptimized) return "optimal";
  if (isOptimizeDisabled) return "disabled";
  return "ready";
}

/** Green (the run's own look, or ready to run) or the quiet grey (optimal, disabled, another roster's run). */
export const isGreenFindScheduleState = (state: FindScheduleButtonState): boolean => state === "running" || state === "ready";

/** The label's locale key. */
export const findScheduleLabelKey = (state: FindScheduleButtonState): "scheduleOptimal" | "findSchedule" =>
  state === "optimal" ? "scheduleOptimal" : "findSchedule";
