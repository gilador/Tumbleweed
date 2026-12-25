/**
 * The app's shift-layout setting change, pure: new operating hours cut into `level.shifts` equal
 * shifts (generateDynamicHours / generateWeeklyDynamicHours), every staff member's availability grid
 * re-laid on the new hours (recutAvailability), and the roster's assignments cleared when the number of
 * shifts changes.
 * Used by the intensity slider and the operating hours of both layouts (hooks/useIntensityChange.ts)
 * and by the chat's roster settings (chat/applyCard.ts `set_shift_layout`).
 */
import type { Constraint, RosterState, UniqueString } from "../models";
import type { ShiftState } from "../stores/shiftStore";
import { getActiveRosterFromState, updateActiveRoster } from "../stores/shiftStore";
import { computeOpHours, type ShiftLevel } from "./shiftLevels";
import { generateDynamicHours, generateWeeklyDynamicHours } from "./shiftManagerUtils";
import { getDisplayTime, getShiftEndTime, getShiftsPerDay, parseFlatHour } from "./weeklyScheduleUtils";

interface ShiftWindow {
  dayIndex: number;
  start: string;
  end: string;
}

const shiftWindows = (hours: UniqueString[], endTime: string): ShiftWindow[] =>
  hours.map(({ value }, i) => ({
    dayIndex: parseFlatHour(value).dayIndex,
    start: getDisplayTime(value),
    end: getShiftEndTime(hours, i, endTime),
  }));

/** Whether two shifts of the same roster day share clock time, past midnight too; touching ends do not. */
const overlaps = (a: ShiftWindow, b: ShiftWindow): boolean =>
  a.dayIndex === b.dayIndex &&
  (a.start === b.start ||
    computeOpHours(a.start, b.start) < computeOpHours(a.start, a.end) ||
    computeOpHours(b.start, a.start) < computeOpHours(b.start, b.end));

/**
 * Pure: a person's availability in `roster` (as it is before the change) laid on new hours that end
 * at `newEndTime`. The same number of shifts a day keeps it by position. Another number follows the
 * clock: a new shift is unavailable when it overlaps any shift the person could not do that day.
 */
export function recutAvailability(
  constraints: Constraint[][] | undefined,
  roster: RosterState,
  newHours: UniqueString[],
  newEndTime: string
): Constraint[][] {
  const oldHours = roster.hours || [];
  const sameCount = getShiftsPerDay(oldHours) === getShiftsPerDay(newHours);
  const oldWindows = shiftWindows(oldHours, roster.endTime);
  const newWindows = shiftWindows(newHours, newEndTime);
  return (roster.posts || []).map((post, postIdx) => {
    const row = constraints?.[postIdx];
    const blocked = oldWindows.filter((_, i) => row?.[i]?.availability === false);
    return newHours.map((hour, i) => {
      const kept = sameCount ? row?.[i] : undefined;
      return (
        kept || {
          postID: post.id,
          hourID: hour.id,
          availability: sameCount || !blocked.some((old) => overlaps(old, newWindows[i])),
        }
      );
    });
  });
}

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
    const updatedConstraints = recutAvailability(userData.constraints, roster, newHours, endTime);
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
