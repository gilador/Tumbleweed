import { selector } from "recoil";
import { shiftState, getActiveRosterFromState } from "./shiftStore";
import type { Qualification } from "../models";
import { findAssignmentConflicts, type RosterConflicts } from "../service/assignmentConflicts";

const NO_QUALIFICATIONS: Qualification[] = [];

/** The team's qualifications, for naming the ids in a conflict or a picker note. Changes only when the list does. */
export const teamQualificationsSelector = selector<Qualification[]>({
  key: "teamQualifications",
  get: ({ get }) => get(shiftState).qualifications ?? NO_QUALIFICATIONS,
});

/** The active roster's assignment conflicts (double bookings, unavailable or unqualified people), computed once per state. */
export const activeRosterConflictsSelector = selector<RosterConflicts>({
  key: "activeRosterConflicts",
  get: ({ get }) => {
    const state = get(shiftState);
    return findAssignmentConflicts(getActiveRosterFromState(state), state.userShiftData || []);
  },
});
