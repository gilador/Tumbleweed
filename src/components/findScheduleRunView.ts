/**
 * How a find-schedule button shows a run (desktop button, short-layout floating button, phone pill).
 * A run belongs to the roster it was started on (useShiftOptimization `optimizingRosterId`); on
 * another roster's tab the button must not look like that roster is being solved, and a second run
 * cannot be started: it is shown disabled, titled "Calculating another roster…". Stopping is offered
 * only on the solved roster's tab.
 */
export interface FindScheduleRunView {
  /** The run is this roster's: spinner, progress, stop. */
  here: boolean;
  /** A run for another roster is going on: disabled, no progress, no stop. */
  elsewhere: boolean;
}

export function findScheduleRunView(running: boolean, runningRosterId: string | null | undefined, rosterId: string): FindScheduleRunView {
  if (!running) return { here: false, elsewhere: false };
  // (the run's roster is not known yet, right as it starts: it is the open one)
  const here = !runningRosterId || runningRosterId === rosterId;
  return { here, elsewhere: !here };
}

/** The locale key of the button's title while a run for another roster goes on. */
export const CALCULATING_OTHER_ROSTER_KEY = "calculatingOtherRoster";
