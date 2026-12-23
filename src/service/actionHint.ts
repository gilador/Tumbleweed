import type { RequirementShortfall } from "./qualifications";
import { computeLevels } from "./shiftLevels";

export type HintKey =
  | { key: "hintAddStaff" }
  | { key: "hintAddPosts" }
  | { key: "hintOptimized" }
  | { key: "hintNotOptimized" }
  | { key: "hintOverCapacity"; capacity: string; needed: string }
  /** Shown with qualifications.ts `shortfallText`, which picks the locale key. */
  | { key: "needQualified"; shortfall: RequirementShortfall }
  | { key: "hintRunOptimizer" }
  | { key: "hintConflicts"; count: number }
  | null;

export type HintVariant = "info" | "warning" | "success";

/**
 * Determine the action hint based on current state.
 * Uses the level-based feasibility model (shiftLevels requiredStaff).
 */
export function getActionHint(params: {
  posts: number;
  staff: number;
  opHours: number;
  hasAssignments: boolean;
  isOptimized: boolean;
  selectedShiftCount: number | null;
  optimizationFailed?: boolean;
  /** Assigned slots on the active roster with a double booking or an unavailable person. */
  conflictCount?: number;
  /** Days the shifts repeat over (7 for a weekly roster; default 1). */
  days?: number;
  /** The qualified people the roster's own shifts are missing (what find schedule would report). */
  shortfall?: RequirementShortfall | null;
}): { hint: HintKey; variant: HintVariant } {
  const { posts, staff, opHours, hasAssignments, isOptimized, optimizationFailed, days = 1 } = params;

  // 1. Missing inputs
  if (staff === 0) {
    return { hint: { key: "hintAddStaff" }, variant: "info" };
  }
  if (posts === 0) {
    return { hint: { key: "hintAddPosts" }, variant: "info" };
  }

  // 2. Too few qualified people: named before a general shortage, as find schedule does
  if (params.shortfall) {
    return { hint: { key: "needQualified", shortfall: params.shortfall }, variant: "warning" };
  }

  // Check feasibility via levels
  const levels = computeLevels(opHours, posts, staff, { days });
  const feasibleLevels = levels.filter((l) => l.feasible);
  const hasFeasibleLevels = feasibleLevels.length > 0;

  // Check if the selected shift count is feasible
  const { selectedShiftCount } = params;
  const selectedLevel = selectedShiftCount !== null
    ? levels.find((l) => l.shifts === selectedShiftCount)
    : null;
  const isSelectedFeasible = selectedLevel ? selectedLevel.feasible : hasFeasibleLevels;

  // No feasible levels at all, or the selected level is infeasible
  if (!hasFeasibleLevels || !isSelectedFeasible) {
    const refLevel = selectedLevel || levels.find((l) => l.shifts === 1);
    return {
      hint: {
        key: "hintOverCapacity",
        capacity: (refLevel?.availableSlots ?? 0).toString(),
        needed: (refLevel?.neededSlots ?? posts).toString(),
      },
      variant: "warning",
    };
  }

  // 3. Optimizer ran and explicitly failed (infeasible due to real constraints)
  //    computeLevels may say feasible, but HiGHS with availability/rest constraints disagrees
  if (optimizationFailed) {
    const refLevel = selectedLevel || levels.find((l) => l.shifts === 1);
    return {
      hint: {
        key: "hintOverCapacity",
        capacity: (refLevel?.availableSlots ?? 0).toString(),
        needed: (refLevel?.neededSlots ?? posts).toString(),
      },
      variant: "warning",
    };
  }

  // 4. The roster on screen has assignments that need a look (double booked / unavailable).
  //    After the missing-input and capacity warnings, before any "optimal" or "changed" notice.
  const conflictCount = params.conflictCount ?? 0;
  if (conflictCount > 0) {
    return { hint: { key: "hintConflicts", count: conflictCount }, variant: "warning" };
  }

  // 5. Optimizer ran successfully and assignments exist
  if (isOptimized && hasAssignments) {
    return { hint: { key: "hintOptimized" }, variant: "success" };
  }

  // 5. Manual assignments exist
  if (hasAssignments) {
    return { hint: { key: "hintNotOptimized" }, variant: "info" };
  }

  // 6. Ready to optimize
  return { hint: { key: "hintRunOptimizer" }, variant: "info" };
}
