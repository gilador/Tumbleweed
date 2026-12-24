/**
 * The app's shift-layout setting change, pure: new operating hours cut into `level.shifts` equal
 * shifts (generateDynamicHours / generateWeeklyDynamicHours), every staff member's availability grid
 * resized to the new hours, and the roster's assignments cleared when the number of shifts changes.
 * Used by the intensity slider and the operating hours of both layouts (hooks/useIntensityChange.ts)
 * and by the chat's roster settings (chat/applyCard.ts `set_shift_layout`).
 */
import type { ShiftState } from "../stores/shiftStore";
import { getActiveRosterFromState, updateActiveRoster } from "../stores/shiftStore";
import type { ShiftLevel } from "./shiftLevels";
import { generateDynamicHours, generateWeeklyDynamicHours } from "./shiftManagerUtils";
import { getShiftsPerDay } from "./weeklyScheduleUtils";

function recutDay(
  prev: ShiftState,
  startTime: string,
  endTime: string,
  postsLen: number,
  staffCount: number,
  scheduleMode: "24h" | "7d",
  shiftCount: number | null
): ShiftState {
  const newHours =
    scheduleMode === "7d"
      ? generateWeeklyDynamicHours(
          startTime,
          endTime,
          postsLen,
          staffCount,
          shiftCount
        )
      : generateDynamicHours(
          startTime,
          endTime,
          postsLen,
          staffCount,
          shiftCount
        );

  const roster = getActiveRosterFromState(prev);
  const activeRosterId = prev.activeRosterId;

  const updatedUserShiftData = (prev.userShiftData || []).map((userData) => {
    const updatedConstraints = (roster.posts || []).map((post, postIdx) => {
      return newHours.map((hour, hourIndex) => {
        const existingConstraint =
          userData.constraints?.[postIdx]?.[hourIndex];
        return (
          existingConstraint || {
            postID: post.id,
            hourID: hour.id,
            availability: true,
          }
        );
      });
    });
    return {
      ...userData,
      constraints: updatedConstraints,
      constraintsByRoster: {
        ...userData.constraintsByRoster,
        [activeRosterId]: updatedConstraints,
      },
    };
  });

  const shouldClearAssignments = roster.hours?.length !== newHours.length;
  const clearedAssignments = shouldClearAssignments
    ? (roster.posts || []).map(() => newHours.map(() => null))
    : roster.assignments;

  return {
    ...updateActiveRoster(prev, (r) => ({
      ...r,
      startTime,
      endTime,
      hours: newHours,
      assignments: clearedAssignments,
    })),
    userShiftData: updatedUserShiftData,
  };
}

/**
 * Pure: build the next ShiftState by applying a level change. Mirrors the body
 * of the old `applyLevel` in both view files — single source of truth.
 */
export function buildLevelApplyState(
  prev: ShiftState,
  level: Pick<ShiftLevel, "shifts">,
  startTime: string,
  endTime: string,
  postsLen: number,
  staffCount: number,
  scheduleMode: "24h" | "7d"
): ShiftState {
  return {
    ...recutDay(prev, startTime, endTime, postsLen, staffCount, scheduleMode, level.shifts),
    selectedShiftCount: level.shifts,
  };
}

const hasAssignments = (state: ShiftState): boolean =>
  (getActiveRosterFromState(state).assignments || []).some((row) => row.some((cell) => cell !== null));

const shiftsPerDay = (state: ShiftState): number => getShiftsPerDay(getActiveRosterFromState(state).hours || []);

/**
 * Pure: new operating hours, cut into the number of shifts the roster already has chosen. While
 * people are assigned that is the roster's own number, whatever was chosen before.
 */
export function buildHoursChangeState(prev: ShiftState, startTime: string, endTime: string): ShiftState {
  const roster = getActiveRosterFromState(prev);
  const assigned = hasAssignments(prev);
  const next = recutDay(
    prev,
    startTime,
    endTime,
    roster.posts?.length || 0,
    prev.userShiftData?.length || 0,
    roster.scheduleMode,
    assigned ? shiftsPerDay(prev) : prev.selectedShiftCount
  );
  return assigned ? { ...next, selectedShiftCount: shiftsPerDay(next) } : next;
}

/** Pure: the shifts per day new operating hours would force on a roster, clearing its assignments; null when they clear nothing. */
export function shiftsForcedByHours(state: ShiftState, startTime: string, endTime: string): number | null {
  if (!hasAssignments(state)) return null;
  const shifts = shiftsPerDay(buildHoursChangeState(state, startTime, endTime));
  return shifts === shiftsPerDay(state) ? null : shifts;
}
