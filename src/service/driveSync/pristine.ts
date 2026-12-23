/**
 * Whether the local data is still the app's untouched default (hooks/useShiftManagerInitialization
 * creates it when nothing is saved): then it is not the user's data, and a first Drive sync takes
 * Drive's copy without asking.
 *
 * Untouched means all of: one roster, id "default-roster", no name, the default posts, the default
 * times (08:00 to 18:00), daily mode, no assigned cell, no cell edits or name overrides, no weekly
 * cache, not solved; and exactly the two default people ("worker-1" and "worker-2" with their
 * default names, in any order), available everywhere. No qualifications either: none in the team's
 * list, on a person or on a post; and no saved activity ranges. The roster's shifts and the shift count are not compared: the app
 * re-cuts them by itself on the first load (hooks/useLevels).
 */
import type { PersistedShiftData } from "../../stores/shiftStore";
import { defaultPosts, OPERATION_END_TIME, OPERATION_START_TIME } from "../../constants/shiftManagerConstants";
import { isAllAvailable } from "./files";

export const DEFAULT_ROSTER_ID = "default-roster";
/** The default people as hooks/useShiftManagerInitialization creates them. */
export const DEFAULT_PEOPLE: Record<string, string> = { "worker-1": "עובד 1", "worker-2": "עובד 2" };

export function isPristineDefault(state: PersistedShiftData): boolean {
  if (state.rosters?.length !== 1) return false;
  const r = state.rosters[0];
  if (r.id !== DEFAULT_ROSTER_ID || (r.name ?? "") !== "") return false;
  if (state.qualifications?.length || state.savedRanges?.length) return false;
  // (a requirement on a default post differs here too)
  if (JSON.stringify(r.posts ?? []) !== JSON.stringify(defaultPosts)) return false;
  if (r.startTime !== OPERATION_START_TIME || r.endTime !== OPERATION_END_TIME) return false;
  if ((r.scheduleMode ?? "24h") !== "24h") return false;
  if ((r.assignments ?? []).some((row) => row?.some((c) => c !== null && c !== undefined))) return false;
  if (Object.keys(r.manuallyEditedSlots ?? {}).length > 0) return false;
  if (Object.keys(r.customCellDisplayNames ?? {}).length > 0) return false;
  if (r.cachedWeeklyState) return false;
  if (state.optimizationSignature || r.optimizationSignature) return false;
  const people = state.userShiftData ?? [];
  if (people.length !== Object.keys(DEFAULT_PEOPLE).length) return false;
  const seen = new Set<string>();
  for (const u of people) {
    const id = u?.user?.id;
    if (!id || DEFAULT_PEOPLE[id] !== u.user.name || seen.has(id)) return false;
    seen.add(id);
    if (u.user.qualificationIds?.length) return false;
    if (!isAllAvailable(u.constraints)) return false;
    for (const grid of Object.values(u.constraintsByRoster ?? {})) if (!isAllAvailable(grid)) return false;
  }
  return true;
}
