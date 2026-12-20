/**
 * Whether applying a card makes the app re-cut a 24-hour roster (regenerate its shifts and clear
 * every assignment). Predicts what the app's hooks do with the state the card leaves:
 *
 * - hooks/useShiftOptimization.ts clears `optimizationSignature` when the active roster holds at
 *   least one assignment and the signature's inputs (userShiftData, the active roster's posts,
 *   hours, startTime and endTime, and selectedShiftCount) no longer match the saved signature.
 *   The signature also holds the active roster's assignments, but a difference there alone (hand
 *   edits) keeps it.
 *   With no assignment on the active roster it leaves the signature alone.
 * - hooks/useLevels.ts then re-cuts when `shouldAutoApplyLevel` holds; a signature blocks it.
 */
import { shouldAutoApplyLevel } from "../hooks/useLevels";
import { computeLevels } from "../service/shiftLevels";
import { buildOptimizationSignature, normalizeSavedSignature, signatureInputsPart } from "../service/optimizationSignature";
import { getActiveRosterFromState, type ShiftState } from "../stores/shiftStore";
import { applyChanges, InvalidChangeError } from "./applyCard";
import type { StoreChange } from "./types";

/**
 * The optimisation signature the app saves for this state: `buildOptimizationSignature`
 * (service/optimizationSignature.ts) over the active roster, as useShiftOptimization builds it.
 */
export function optimizationSignatureOf(state: ShiftState): string {
  const roster = getActiveRosterFromState(state);
  return buildOptimizationSignature({
    userShiftData: state.userShiftData,
    posts: roster.posts,
    hours: roster.hours,
    startTime: roster.startTime,
    endTime: roster.endTime,
    selectedShiftCount: state.selectedShiftCount,
    assignments: roster.assignments,
    customCellDisplayNames: roster.customCellDisplayNames ?? {},
    rosterId: state.activeRosterId,
  });
}

/** The signature as useShiftOptimization leaves it for this state. */
function signatureLeft(state: ShiftState): string | null {
  const saved = state.optimizationSignature ?? null;
  if (!saved) return null;
  const assigned = getActiveRosterFromState(state).assignments.flat().some((id) => id !== null);
  // the app keeps the signature when only the assignments differ (hand edits); it drops it when the inputs do
  const comparable = normalizeSavedSignature(saved, state.activeRosterId);
  if (!comparable) return saved; // unreadable: the app leaves it as it is
  return assigned && signatureInputsPart(optimizationSignatureOf(state)) !== signatureInputsPart(comparable) ? null : saved;
}

/** useLevels' auto-apply check on this state (its level selection, then `shouldAutoApplyLevel`). */
function recuts(state: ShiftState): boolean {
  const roster = getActiveRosterFromState(state);
  const staff = state.userShiftData.length;
  const posts = roster.posts.length;
  const [sh] = (roster.startTime || "08:00").split(":").map(Number);
  const [eh] = (roster.endTime || "18:00").split(":").map(Number);
  let opHours = eh - sh;
  if (opHours <= 0) opHours += 24;

  const feasible = computeLevels(opHours, posts, staff).filter((l) => l.feasible);
  const chosen = state.selectedShiftCount;
  const selected =
    (chosen !== null && chosen !== undefined ? feasible.find((l) => l.shifts === chosen) : undefined) ??
    feasible[Math.floor(feasible.length / 2)] ??
    null;
  return shouldAutoApplyLevel(selected, posts, staff, roster.hours?.length || 0, signatureLeft(state), roster.scheduleMode || "24h");
}

/**
 * True when the app would re-cut the active roster once these changes are applied, and would not
 * have re-cut it before them. (The running app never leaves a roster waiting for a re-cut, so the
 * "before" check only matters for states the app would already have re-cut on its own.)
 */
export function willRecutShifts(state: ShiftState, changes: StoreChange[]): boolean {
  let after: ShiftState;
  try {
    after = applyChanges(state, changes);
  } catch (e) {
    // a card whose changes cannot be applied is refused or rebuilt elsewhere; nothing is re-cut
    if (e instanceof InvalidChangeError) return false;
    throw e;
  }
  return recuts(after) && !recuts(state);
}
