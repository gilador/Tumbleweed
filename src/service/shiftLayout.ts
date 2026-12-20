/**
 * The app's shift-layout setting change, pure: new operating hours cut into `level.shifts` equal
 * shifts (generateDynamicHours / generateWeeklyDynamicHours), every staff member's availability grid
 * resized to the new hours, and the roster's assignments cleared when the number of shifts changes.
 * Used by the intensity slider (hooks/useIntensityChange.ts) and the chat's roster settings
 * (chat/applyCard.ts `set_shift_layout`).
 */
import type { ShiftState } from "../stores/shiftStore";
import { getActiveRosterFromState, updateActiveRoster } from "../stores/shiftStore";
import type { ShiftLevel } from "./shiftLevels";
import { generateDynamicHours, generateWeeklyDynamicHours } from "./shiftManagerUtils";

/**
 * Pure: build the next ShiftState by applying a level change. Mirrors the body
 * of the old `applyLevel` in both view files — single source of truth.
 */
export function buildLevelApplyState(
  prev: ShiftState,
  level: ShiftLevel,
  startTime: string,
  endTime: string,
  postsLen: number,
  staffCount: number,
  scheduleMode: "24h" | "7d"
): ShiftState {
  const newHours =
    scheduleMode === "7d"
      ? generateWeeklyDynamicHours(
          startTime,
          endTime,
          postsLen,
          staffCount,
          level.shifts
        )
      : generateDynamicHours(
          startTime,
          endTime,
          postsLen,
          staffCount,
          level.shifts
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
    selectedShiftCount: level.shifts,
    userShiftData: updatedUserShiftData,
  };
}
