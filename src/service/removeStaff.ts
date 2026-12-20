import type { RosterState } from "../models";
import type { ShiftState } from "../stores/shiftStore";

/**
 * Removes staff members and everything that points at them: their roster cells (in every roster,
 * including a roster's cached weekly state) become empty, so no assignment is left to a person who
 * no longer exists. Used by the staff bulk delete and by the staff box's Clear (removes everyone).
 */
export function removeStaffFromState(state: ShiftState, userIds: string[]): ShiftState {
  const removed = new Set(userIds);
  if (removed.size === 0) return state;
  const clearId = (id: string | null) => (id !== null && removed.has(id) ? null : id);

  const pruneRoster = (roster: RosterState): RosterState => {
    const manuallyEditedSlots: RosterState["manuallyEditedSlots"] = {};
    for (const [slotKey, edit] of Object.entries(roster.manuallyEditedSlots || {})) {
      const next = { originalUserId: clearId(edit.originalUserId), currentUserId: clearId(edit.currentUserId) };
      if (next.originalUserId !== next.currentUserId) manuallyEditedSlots[slotKey] = next;
    }
    const cache = roster.cachedWeeklyState;
    return {
      ...roster,
      assignments: (roster.assignments || []).map((row) => row.map(clearId)),
      manuallyEditedSlots,
      cachedWeeklyState: cache
        ? {
            ...cache,
            assignments: cache.assignments.map((row) => row.map(clearId)),
            userShiftData: cache.userShiftData.filter((u) => !removed.has(u.user.id)),
          }
        : cache,
    };
  };

  return {
    ...state,
    rosters: state.rosters.map(pruneRoster),
    userShiftData: (state.userShiftData || []).filter((u) => !removed.has(u.user.id)),
  };
}
