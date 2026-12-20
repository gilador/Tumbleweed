import type { UniqueString, UserShiftData } from "../models";
import type { PersistedShiftData, ShiftState } from "../stores/shiftStore";
import { ownShiftCount, withoutParkedSignature } from "./rosterTransitions";

/**
 * What the app puts in the store when it loads a saved roster (hooks/useShiftManagerInitialization).
 * Each person's `constraints` is re-laid on the active roster's posts x hours: the cell at the same
 * position keeps its availability (missing cells are available) and takes the post's and hour's
 * current ids. So the loaded `constraints` can differ from the saved one in its ids, key order and
 * shape while the availability stays the same; the optimisation signature therefore looks only at
 * the availability (service/optimizationSignature).
 */
export function hydrateSavedShiftState(
  savedData: PersistedShiftData,
  fallbackHours: UniqueString[],
): Pick<ShiftState, "rosters" | "activeRosterId" | "userShiftData" | "selectedShiftCount" | "optimizationSignature"> {
  const activeRoster =
    savedData.rosters.find((r) => r.id === savedData.activeRosterId) ?? savedData.rosters[0];

  const savedHours = activeRoster?.hours || [];
  const hoursToUse = savedHours.length > 0 ? savedHours : fallbackHours;

  // Fix user constraints to have consistent hourIDs matching saved hours
  const userShiftData: UserShiftData[] = (savedData.userShiftData || []).map((userData) => {
    const updatedConstraints = (activeRoster?.posts || []).map((post, postIndex) => {
      return hoursToUse.map((hour, hourIndex) => {
        const existingConstraint = userData.constraints?.[postIndex]?.[hourIndex];
        return {
          postID: post.id,
          hourID: hour.id,
          availability: existingConstraint?.availability ?? true,
        };
      });
    });

    return {
      ...userData,
      constraints: updatedConstraints,
      constraintsByRoster: userData.constraintsByRoster || {
        [savedData.activeRosterId]: updatedConstraints,
      },
    };
  });

  // Signatures: the global one is the active roster's (data saved before signatures were kept per
  // roster has only that one, and it belongs to the roster that was active then); inactive rosters
  // keep their parked one. The active roster never carries a parked one: if it does (written by
  // another path), the global one wins and the parked one is used only when the global one is missing.
  const activeId = activeRoster?.id ?? savedData.activeRosterId;
  const optimizationSignature =
    savedData.optimizationSignature !== undefined
      ? savedData.optimizationSignature ?? null
      : activeRoster?.optimizationSignature ?? null;
  const rosters = savedData.rosters.map((r) => (r.id === activeId ? withoutParkedSignature(r) : r));
  // The shift count likewise (the global one is the active roster's). None saved reads as none chosen
  // (null), as before; a saved number follows the roster's own hours only when they are cut into
  // another count (older data shared one count across rosters).
  const savedCount =
    savedData.selectedShiftCount !== undefined ? savedData.selectedShiftCount : activeRoster?.selectedShiftCount ?? null;
  const selectedShiftCount = ownShiftCount(activeRoster, savedCount);

  return {
    rosters,
    activeRosterId: savedData.activeRosterId,
    userShiftData,
    selectedShiftCount,
    optimizationSignature,
  };
}
