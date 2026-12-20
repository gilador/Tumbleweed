import { selector } from "recoil";
import { shiftState, getActiveRosterFromState } from "./shiftStore";
import { findAssignmentConflicts, type RosterConflicts } from "../service/assignmentConflicts";

/** The active roster's assignment conflicts (double bookings, unavailable people), computed once per state. */
export const activeRosterConflictsSelector = selector<RosterConflicts>({
  key: "activeRosterConflicts",
  get: ({ get }) => {
    const state = get(shiftState);
    return findAssignmentConflicts(getActiveRosterFromState(state), state.userShiftData || []);
  },
});
