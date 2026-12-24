import type { UniqueString, UserShiftData } from "../models";
import type { RequirementShortfall } from "./qualifications";
import { buildOptimizationSignature, normalizeSavedSignature, signatureInputsPart } from "./optimizationSignature";

/** What decides whether "find a schedule" can run on the open roster (useShiftOptimization). */
export interface OptimizeStatusInput {
  isEditing: boolean;
  hasInitialized: boolean;
  syncStatus: string;
  /** The saved "solved" signature of the open roster, as stored (any format). */
  optimizationSignature: string | null | undefined;
  activeRosterId: string | null | undefined;
  userShiftData: UserShiftData[];
  selectedShiftCount: number | null;
  /** The required qualifications the roster's own shifts are missing (the solver guard's value), or null. */
  shortfall: RequirementShortfall | null;
  roster: {
    posts: UniqueString[];
    hours: UniqueString[];
    startTime: string;
    endTime: string;
    assignments: (string | null)[][];
    customCellDisplayNames?: { [slotKey: string]: string };
  };
}

/**
 * The open roster's solve status. `effect` is the state change the hook makes after the render
 * (never something the button shows): "mark-not-optimised" (no assignments yet, staff to place) or
 * "clear-signature" (the inputs changed: the saved signature no longer applies).
 */
export interface OptimizeStatus {
  disabled: boolean;
  alreadyOptimized: boolean;
  /** The locale key of the button's title. */
  titleKey: string;
  effect: "mark-not-optimised" | "clear-signature" | null;
  /** Set only when missing qualifications are what disables the button: the title names them instead of `titleKey`. */
  shortfall?: RequirementShortfall;
}

/**
 * Derived during the render from the current state, so a roster switch shows the new roster's
 * status in the same frame as everything else (no effect-set state).
 */
export function deriveOptimizeStatus(input: OptimizeStatusInput): OptimizeStatus {
  const status = solveStatus(input);
  // Only a roster that could otherwise be solved is held back; its state change stays the same.
  return input.shortfall && !status.disabled ? { ...status, disabled: true, shortfall: input.shortfall } : status;
}

/** The status before missing qualifications are considered. */
function solveStatus(input: OptimizeStatusInput): OptimizeStatus {
  const { roster } = input;
  // Edit mode is active.
  if (input.isEditing) {
    return { disabled: true, alreadyOptimized: false, titleKey: "cannotOptimizeEditMode", effect: null };
  }
  // Sync status is out-of-sync (error state).
  if (input.syncStatus === "out-of-sync") {
    return { disabled: true, alreadyOptimized: false, titleKey: "cannotOptimizeOutOfSync", effect: null };
  }

  // No actual assignments currently exist in the state.
  const hasAnyActualAssignments = roster.assignments && roster.assignments.flat().some((userId) => userId !== null);
  if (!hasAnyActualAssignments) {
    if (input.userShiftData && input.userShiftData.length > 0) {
      return { disabled: false, alreadyOptimized: false, titleKey: "generateInitialAssignments", effect: "mark-not-optimised" };
    }
    return { disabled: true, alreadyOptimized: false, titleKey: "cannotOptimizeNoUsers", effect: null };
  }

  // Assignments exist: check whether they are still the solver's result. In the current format (a
  // signature saved by an older version is rebuilt from its own inputs).
  const savedSignature = normalizeSavedSignature(input.optimizationSignature, input.activeRosterId);
  if (!savedSignature) {
    return { disabled: false, alreadyOptimized: false, titleKey: "optimizeWithNewConstraints", effect: null };
  }

  const currentSignature = buildOptimizationSignature({
    userShiftData: input.userShiftData,
    posts: roster.posts,
    hours: roster.hours,
    startTime: roster.startTime,
    endTime: roster.endTime,
    selectedShiftCount: input.selectedShiftCount,
    assignments: roster.assignments,
    customCellDisplayNames: roster.customCellDisplayNames ?? {},
    rosterId: input.activeRosterId,
  });

  // Any hand change to the assignments ends the optimal state: the button turns ready again.
  // It returns to optimal only if the assignments again equal the solver's result.
  if (currentSignature === savedSignature) {
    return { disabled: true, alreadyOptimized: true, titleKey: "alreadyOptimized", effect: null };
  }
  if (signatureInputsPart(currentSignature) === signatureInputsPart(savedSignature)) {
    // Only the assignments changed by hand: keep the saved signature (it also keeps useLevels
    // from re-cutting the shifts, which would clear every assignment).
    return { disabled: false, alreadyOptimized: false, titleKey: "optimizeWithUpdatedConstraints", effect: null };
  }
  // The inputs changed: the saved signature no longer applies. Never dropped before the saved
  // roster has loaded: a half-loaded state is not a change.
  return {
    disabled: false,
    alreadyOptimized: false,
    titleKey: "optimizeWithUpdatedConstraints",
    effect: input.hasInitialized ? "clear-signature" : null,
  };
}

/**
 * What decides whether the open roster can be filled, as one string: a failed run's warning holds
 * only while it stays the same. Names and hand-made assignments do not count.
 */
export function failedRunInputs(
  input: Pick<OptimizeStatusInput, "activeRosterId" | "userShiftData" | "selectedShiftCount" | "roster">
): string {
  const { roster, activeRosterId } = input;
  const inputs = signatureInputsPart(
    buildOptimizationSignature({
      userShiftData: (input.userShiftData ?? []).map((u) => ({ ...u, user: { ...u.user, name: "" } })),
      posts: (roster.posts ?? []).map((p) => ({ ...p, value: "" })),
      hours: roster.hours,
      startTime: roster.startTime,
      endTime: roster.endTime,
      selectedShiftCount: input.selectedShiftCount,
      assignments: [],
      customCellDisplayNames: {},
      rosterId: activeRosterId,
    })
  );
  return `${activeRosterId} ${inputs}`;
}
