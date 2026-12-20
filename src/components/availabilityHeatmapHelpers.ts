import type { MultiSelectKind } from "../stores/selectionStore";
import type { Constraint } from "../models";

/** The availability quick actions that overwrite every shift of the selected people. */
export type BulkAvailabilityAction = "available" | "unavailable" | "weekdays" | "weekends";

/**
 * True when the selected people's availability (posts x hours; a missing cell counts as available)
 * mixes available and unavailable shifts: a quick action would then wipe a custom pattern that no
 * other button can bring back, so it asks first. A uniform state (everyone all available or all
 * unavailable) is restored by the opposite button, so the action runs straight away.
 */
export function hasCustomAvailability(grids: Constraint[][][], postCount: number, hourCount: number): boolean {
  let seenAvailable = false;
  let seenUnavailable = false;
  for (const grid of grids) {
    for (let p = 0; p < postCount; p++) {
      for (let h = 0; h < hourCount; h++) {
        if (grid?.[p]?.[h]?.availability === false) seenUnavailable = true;
        else seenAvailable = true;
        if (seenAvailable && seenUnavailable) return true;
      }
    }
  }
  return false;
}

/** Compute which staff IDs the heatmap should drive itself by.
 * Multi-staff selection wins; falls back to single-staff selection;
 * empty otherwise. Posts-kind multi never resolves to staff IDs.
 */
export function getActiveStaffIds(
  multiSelected: Set<string> | null,
  multiSelectKind: MultiSelectKind | null,
  selectedStaffId: string | null
): string[] {
  if (multiSelectKind === "staff" && multiSelected) {
    return Array.from(multiSelected);
  }
  if (selectedStaffId !== null) return [selectedStaffId];
  return [];
}
