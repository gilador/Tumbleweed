import { getDaySlice } from "./weeklyScheduleUtils";

/**
 * Weekly roster: the days (0-6) on which any of `userIds` is assigned, for the day strip's dots.
 * `undefined` when there are none (or nobody to look for).
 */
export function daysWithAssignedUsers(
  assignments: (string | null)[][] | undefined,
  hoursCount: number,
  userIds: string[],
): Set<number> | undefined {
  if (userIds.length === 0 || !assignments) return undefined;
  const days = new Set<number>();
  for (let dayIdx = 0; dayIdx < 7; dayIdx++) {
    const slice = getDaySlice(hoursCount, dayIdx);
    for (let p = 0; p < (assignments.length || 0); p++) {
      for (let h = slice.start; h < slice.end; h++) {
        const assigned = assignments[p]?.[h];
        if (assigned != null && userIds.includes(assigned)) {
          days.add(dayIdx);
          break;
        }
      }
      if (days.has(dayIdx)) break;
    }
  }
  return days.size > 0 ? days : undefined;
}
