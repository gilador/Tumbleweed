/**
 * The roster's day strip marks (DayTabStrip `doneDays` / `busyDay`, weekly rosters only):
 *  - a day is done when every cell of it (all posts x that day's shifts) has someone assigned. It is
 *    read from the roster itself, so it holds after a reload, for a roster filled by hand, and a day
 *    emptied later loses its mark;
 *  - while a weekly roster is solved day by day (useShiftOptimization `optimizeProgress`), the days
 *    before the one being solved are done in this run, that day is busy, the later ones have no mark
 *    yet (their old assignments are about to be replaced).
 */
import { getDaySlice } from "./weeklyScheduleUtils";

const WEEK_DAYS = 7;

/** The days (0-6) of a weekly roster whose cells are all assigned; empty when there is nothing to assign. */
export function fullyAssignedDays(assignments: (string | null)[][] | undefined, postCount: number, hourCount: number): Set<number> {
  const done = new Set<number>();
  if (postCount <= 0 || hourCount <= 0 || hourCount % WEEK_DAYS !== 0) return done;
  for (let day = 0; day < WEEK_DAYS; day++) {
    const { start, end } = getDaySlice(hourCount, day);
    let full = true;
    for (let p = 0; p < postCount && full; p++) {
      for (let h = start; h < end; h++) {
        if (assignments?.[p]?.[h] == null) {
          full = false;
          break;
        }
      }
    }
    if (full) done.add(day);
  }
  return done;
}

export interface DayMarks {
  doneDays: Set<number>;
  busyDay: number | null;
}

/**
 * The run's progress as far as one roster's day strip is concerned: the progress when that roster is
 * the one being solved, nothing otherwise. Without this, switching to another roster during a run
 * drew the run's "done" checks on a roster nobody solved.
 */
export function progressForRoster<P>(progress: P | null | undefined, solvingRosterId: string | null | undefined, rosterId: string): P | null {
  return progress && solvingRosterId === rosterId ? progress : null;
}

/** The marks to draw; `progress`: the day being solved (1-based) of how many, while a run goes on. */
export function rosterDayMarks(
  assignments: (string | null)[][] | undefined,
  postCount: number,
  hourCount: number,
  progress?: { day: number; total: number } | null
): DayMarks {
  if (progress) {
    const busyDay = Math.max(0, Math.min(WEEK_DAYS - 1, progress.day - 1));
    return { doneDays: new Set(Array.from({ length: busyDay }, (_, d) => d)), busyDay };
  }
  return { doneDays: fullyAssignedDays(assignments, postCount, hourCount), busyDay: null };
}
