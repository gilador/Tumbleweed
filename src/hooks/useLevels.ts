import { useMemo, useCallback, useEffect } from "react";
import { useRecoilState } from "recoil";
import { shiftState, getActiveRosterFromState, updateActiveRoster } from "../stores/shiftStore";
import { computeLevels, computeOpHours, rosterDays, ShiftLevel } from "../service/shiftLevels";
import { generateDynamicHours } from "../service/shiftManagerUtils";
import { getShiftsPerDay } from "../service/weeklyScheduleUtils";

/**
 * Determines whether the auto-apply effect should regenerate hours and clear assignments.
 * Exported for testing.
 */
/**
 * Determines whether the auto-apply effect should regenerate hours and clear assignments.
 * Exported for testing.
 */
export function shouldAutoApplyLevel(
  selectedLevel: ShiftLevel | null,
  posts: number,
  staff: number,
  currentHourCount: number,
  optimizationSignature: string | null,
  scheduleMode: string
): boolean {
  if (!selectedLevel || posts === 0 || staff === 0) return false;
  // In 7D mode, hours are managed by useScheduleMode (7x single-day hours).
  // useLevels only generates single-day hours, so skip to avoid overwriting.
  if (scheduleMode === "7d") return false;
  if (currentHourCount === selectedLevel.shifts) return false;
  // A saved optimisation protects its shifts from being regenerated. A roster with no
  // shifts at all has nothing to protect, so a leftover signature must not block it
  // (it would stay empty for ever once enough staff are added).
  if (optimizationSignature && currentHourCount > 0) return false;
  return true;
}

/**
 * Whether the auto-apply effect may re-cut the roster's shifts now. A re-cut clears every assignment,
 * so a roster that has assignments is re-cut only when the user chose another level for THAT roster
 * in this session (the level chips: `userAskedRosterId`); never because it was loaded, opened, pulled
 * from Drive, or its signature was cleared. A roster with no assignments has nothing to lose.
 */
export function levelAutoApplyDecision(input: {
  wouldApply: boolean;
  hasAssignments: boolean;
  rosterId: string;
  userAskedRosterId: string | null;
}): boolean {
  if (!input.wouldApply) return false;
  if (!input.hasAssignments) return true;
  return input.userAskedRosterId === input.rosterId;
}

/** Whether any cell of the roster is assigned. */
export function rosterHasAssignments(assignments: (string | null)[][] | undefined): boolean {
  return !!assignments?.some((row) => row?.some((cell) => cell !== null && cell !== undefined));
}

/** The level the chips show as selected: the chosen count when feasible, else the middle feasible level. */
export function pickSelectedLevel(levels: ShiftLevel[], selectedShiftCount: number | null | undefined): ShiftLevel | null {
  if (levels.length === 0) return null;
  // If user has a selection, find the matching level
  if (selectedShiftCount !== null && selectedShiftCount !== undefined) {
    const match = levels.find((l) => l.shifts === selectedShiftCount && l.feasible);
    if (match) return match;
  }
  // Auto-select: pick the middle feasible level
  const feasible = levels.filter((l) => l.feasible);
  if (feasible.length === 0) return null;
  return feasible[Math.floor(feasible.length / 2)];
}

// The roster the user last chose a level for in this session (shared by every mounted useLevels),
// until that cut is done or another roster is opened.
let userLevelRequest: string | null = null;

/** Records that the user chose a level for the roster (only this allows re-cutting an assigned roster). */
export function requestLevelCut(rosterId: string): void {
  userLevelRequest = rosterId;
}

export interface UseLevelsResult {
  /** All computed levels (feasible and infeasible) */
  levels: ShiftLevel[];
  /** The currently selected level (or null if none selected / none feasible) */
  selectedLevel: ShiftLevel | null;
  /**
   * The level the roster's shifts are cut into right now (by its hours), feasible or not; null
   * when the roster has no shifts or the count matches no level. When it is not feasible the
   * chips show it as selected but needing staff (a weekly roster keeps its shifts as they are).
   */
  currentLevel: ShiftLevel | null;
  /** Days the shifts repeat over: 7 for a weekly roster, else 1 */
  days: number;
  /** Select a level by shift count and apply to roster hours */
  setLevel: (shiftCount: number) => void;
  /** Operation hours */
  opHours: number;
  /** Number of staff */
  staff: number;
  /** Number of posts */
  posts: number;
}

export function useLevels(): UseLevelsResult {
  const [recoilStateValue, setRecoilState] = useRecoilState(shiftState);
  const activeRoster = getActiveRosterFromState(recoilStateValue);

  const staff = recoilStateValue.userShiftData?.length || 0;
  const posts = activeRoster.posts?.length || 0;
  const startTime = activeRoster.startTime || "08:00";
  const endTime = activeRoster.endTime || "18:00";

  const opHours = computeOpHours(startTime, endTime);
  const days = rosterDays(activeRoster.scheduleMode);

  const levels = useMemo(
    () => computeLevels(opHours, posts, staff, { days }),
    [opHours, posts, staff, days]
  );

  const rosterShifts = getShiftsPerDay(activeRoster.hours || []);
  const currentLevel = useMemo(
    () => (rosterShifts > 0 ? levels.find((l) => l.shifts === rosterShifts) ?? null : null),
    [levels, rosterShifts]
  );

  const selectedShiftCount = recoilStateValue.selectedShiftCount;

  const selectedLevel = useMemo(() => pickSelectedLevel(levels, selectedShiftCount), [levels, selectedShiftCount]);

  // Auto-apply: when the selected level's shift count doesn't match the roster hours count,
  // regenerate the hours to match. This handles cases like:
  // - Fresh state (no selectedShiftCount yet)
  // - Posts/staff changed making the old shift count infeasible
  // - Old restTime-based state being migrated
  useEffect(() => {
    // Never on the placeholder state shown before the saved roster has loaded.
    if (!recoilStateValue.hasInitialized) return;
    const currentHourCount = activeRoster.hours?.length || 0;
    const scheduleMode = activeRoster.scheduleMode || "24h";
    const rosterId = recoilStateValue.activeRosterId;
    // A level chosen for another roster does not carry over to this one.
    if (userLevelRequest !== null && userLevelRequest !== rosterId) userLevelRequest = null;
    const wouldApply = shouldAutoApplyLevel(selectedLevel, posts, staff, currentHourCount, recoilStateValue.optimizationSignature ?? null, scheduleMode);
    const apply = levelAutoApplyDecision({
      wouldApply,
      hasAssignments: rosterHasAssignments(activeRoster.assignments),
      rosterId,
      userAskedRosterId: userLevelRequest,
    });
    if (!apply) {
      // Nothing left to cut (not merely held back by a signature): the request is done.
      const heldBySignature = shouldAutoApplyLevel(selectedLevel, posts, staff, currentHourCount, null, scheduleMode);
      if (!heldBySignature) userLevelRequest = null;
      return;
    }
    userLevelRequest = null;

    const newHours = generateDynamicHours(startTime, endTime, posts, staff, selectedLevel!.shifts);

    setRecoilState((prev) => {
      const roster = getActiveRosterFromState(prev);
      const activeRosterId = prev.activeRosterId;
      // The state moved on meanwhile (another roster opened, or this one got assignments).
      if (activeRosterId !== rosterId || (rosterHasAssignments(roster.assignments) && !rosterHasAssignments(activeRoster.assignments))) return prev;

      const updatedUserShiftData = (prev.userShiftData || []).map((userData) => {
        const updatedConstraints = (roster.posts || []).map((post) => {
          return newHours.map((hour, hourIndex) => {
            const existingConstraint = userData.constraints?.[roster.posts?.indexOf(post) || 0]?.[hourIndex];
            return existingConstraint || { postID: post.id, hourID: hour.id, availability: true };
          });
        });
        return {
          ...userData,
          constraints: updatedConstraints,
          constraintsByRoster: { ...userData.constraintsByRoster, [activeRosterId]: updatedConstraints },
        };
      });

      const clearedAssignments = (roster.posts || []).map(() => newHours.map(() => null));

      return {
        ...updateActiveRoster(prev, (r) => ({
          ...r,
          hours: newHours,
          assignments: clearedAssignments,
        })),
        selectedShiftCount: selectedLevel!.shifts,
        userShiftData: updatedUserShiftData,
        optimizationSignature: null,
      };
    });
  }, [recoilStateValue.hasInitialized, recoilStateValue.activeRosterId, selectedLevel?.shifts, posts, staff, startTime, endTime, recoilStateValue.optimizationSignature]);

  const setLevel = useCallback(
    (shiftCount: number) => {
      // The user's own choice for the open roster: the auto-apply may re-cut it even if assigned.
      requestLevelCut(recoilStateValue.activeRosterId);
      setRecoilState((prev) => ({
        ...prev,
        selectedShiftCount: shiftCount,
      }));
    },
    [setRecoilState, recoilStateValue.activeRosterId]
  );

  return {
    levels,
    selectedLevel,
    currentLevel,
    days,
    setLevel,
    opHours,
    staff,
    posts,
  };
}
