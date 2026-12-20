import { createEmptyRoster, RosterState, UserShiftData } from "../models";
import { defaultHours } from "../constants/shiftManagerConstants";
import { getDefaultConstraints } from "./shiftManagerUtils";
import { getShiftsPerDay } from "./weeklyScheduleUtils";

/**
 * Pure state transitions behind the roster actions (switch, add, remove, rename). Shared by the
 * roster dropdown and the desktop roster tabs through `useRosterActions`.
 */
export interface RosterSlice {
  rosters: RosterState[];
  activeRosterId: string;
  userShiftData: UserShiftData[];
  /** The ACTIVE roster's "solved" signature; an inactive roster keeps its own on `RosterState.optimizationSignature`. */
  optimizationSignature?: string | null;
  /** The ACTIVE roster's shift count; an inactive roster keeps its own on `RosterState.selectedShiftCount`. */
  selectedShiftCount?: number | null;
}

/** The roster without its parked signature and shift count (the active roster never carries them). */
export function withoutParkedSignature(roster: RosterState): RosterState {
  if (!("optimizationSignature" in roster) && !("selectedShiftCount" in roster)) return roster;
  const { optimizationSignature: _parked, selectedShiftCount: _count, ...rest } = roster;
  return rest;
}

/**
 * A roster's own shift count when it is opened (or loaded as the open roster): the count its hours
 * are cut into wins over a saved count that differs (a count saved by another roster under the
 * single shared count of older versions). `saved` undefined: none known, taken from the hours;
 * null: none chosen yet (kept, so a solve made with none stays valid).
 */
export function ownShiftCount(roster: RosterState | undefined, saved: number | null | undefined): number | null {
  const fromHours = roster?.hours?.length ? getShiftsPerDay(roster.hours) : 0;
  const cut = Number.isInteger(fromHours) && fromHours > 0 ? fromHours : 0;
  if (saved === undefined) return cut > 0 ? cut : null;
  if (saved === null) return null;
  return cut > 0 && cut !== saved ? cut : saved;
}

/**
 * Makes `toId` the active roster: the global signature and shift count (the roster being left,
 * `fromId`) are parked on that roster, and the opened roster's own come back as the global ones.
 * `fromId` may no longer be in the list (a removed roster): its values go with it.
 */
export function moveRosterOwn(
  rosters: RosterState[],
  fromId: string,
  toId: string,
  global: { optimizationSignature?: string | null; selectedShiftCount?: number | null }
): { rosters: RosterState[]; optimizationSignature: string | null; selectedShiftCount: number | null } {
  if (fromId === toId) {
    return { rosters, optimizationSignature: global.optimizationSignature ?? null, selectedShiftCount: global.selectedShiftCount ?? null };
  }
  const opened = rosters.find((r) => r.id === toId);
  return {
    rosters: rosters.map((r) => {
      if (r.id === fromId) {
        return { ...r, optimizationSignature: global.optimizationSignature ?? null, selectedShiftCount: global.selectedShiftCount ?? null };
      }
      if (r.id === toId) return withoutParkedSignature(r);
      return r;
    }),
    optimizationSignature: opened?.optimizationSignature ?? null,
    selectedShiftCount: ownShiftCount(opened, opened?.selectedShiftCount),
  };
}

/**
 * The rosters with each one's own signature on it, the active roster's taken from the global field
 * (what Drive stores per roster file and what an export carries).
 */
export function rostersWithOwnSignatures(slice: RosterSlice): RosterState[] {
  return slice.rosters.map((r) =>
    r.id === slice.activeRosterId ? { ...r, optimizationSignature: slice.optimizationSignature ?? null } : r
  );
}

/**
 * Save the current availability under the old roster id and load the target roster's. The solved
 * signature and the shift count move with it: the left roster keeps its own (parked), the opened
 * roster's come back (its count follows its hours: ownShiftCount).
 */
export function switchRosterState<S extends RosterSlice>(prev: S, rosterId: string): S {
  const targetRoster = prev.rosters.find((r) => r.id === rosterId);
  if (!targetRoster) return prev;

  const updatedUsers = prev.userShiftData.map((u) => {
    const savedConstraints = {
      ...u.constraintsByRoster,
      [prev.activeRosterId]: u.constraints,
    };
    const targetConstraints = savedConstraints[rosterId] ||
      getDefaultConstraints(targetRoster.posts || [], targetRoster.hours || defaultHours);
    return {
      ...u,
      constraints: targetConstraints,
      constraintsByRoster: savedConstraints,
    };
  });

  const moved = moveRosterOwn(prev.rosters, prev.activeRosterId, rosterId, prev);
  return {
    ...prev,
    rosters: moved.rosters,
    activeRosterId: rosterId,
    userShiftData: updatedUsers,
    optimizationSignature: moved.optimizationSignature,
    selectedShiftCount: moved.selectedShiftCount,
  };
}

/** A new roster that copies the source roster's structure (posts, hours, mode, times) with no assignments. */
export function seedRosterFrom(source: RosterState, name: string, id?: string): RosterState {
  const newRoster = createEmptyRoster(name, id);
  return {
    ...newRoster,
    posts: [...source.posts],
    hours: [...source.hours],
    assignments: source.posts.map(() => source.hours.map(() => null)),
    scheduleMode: source.scheduleMode,
    startTime: source.startTime,
    endTime: source.endTime,
    startDate: source.startDate,
  };
}

/** Append a seeded roster; every staff member gets a default availability grid for it. */
export function addRosterState<S extends RosterSlice>(prev: S, seededRoster: RosterState): S {
  const updatedUsers = prev.userShiftData.map((u) => ({
    ...u,
    constraintsByRoster: {
      ...u.constraintsByRoster,
      [prev.activeRosterId]: u.constraints,
      [seededRoster.id]: getDefaultConstraints(
        seededRoster.posts,
        seededRoster.hours || defaultHours
      ),
    },
  }));

  return {
    ...prev,
    rosters: [...prev.rosters, seededRoster],
    userShiftData: updatedUsers,
  };
}

/**
 * Remove a roster and its saved availability. Removing the active roster activates the first
 * remaining one and loads its availability. The last roster cannot be removed.
 */
export function removeRosterState<S extends RosterSlice>(prev: S, rosterId: string): S {
  if (prev.rosters.length <= 1) return prev;

  const newRosters = prev.rosters.filter((r) => r.id !== rosterId);
  const newActiveId =
    prev.activeRosterId === rosterId ? newRosters[0].id : prev.activeRosterId;

  const updatedUsers = prev.userShiftData.map((u) => {
    const newCBR = { ...u.constraintsByRoster };
    delete newCBR[rosterId];

    // If we're switching active roster, load those constraints
    const newConstraints =
      prev.activeRosterId === rosterId
        ? newCBR[newActiveId] || u.constraints
        : u.constraints;

    return {
      ...u,
      constraints: newConstraints,
      constraintsByRoster: newCBR,
    };
  });

  if (prev.activeRosterId === rosterId) {
    // The removed roster's signature and shift count go with it; the opened roster's own come back.
    const moved = moveRosterOwn(newRosters, rosterId, newActiveId, {});
    return {
      ...prev,
      rosters: moved.rosters,
      activeRosterId: newActiveId,
      userShiftData: updatedUsers,
      optimizationSignature: moved.optimizationSignature,
      selectedShiftCount: moved.selectedShiftCount,
    };
  }

  return {
    ...prev,
    rosters: newRosters,
    activeRosterId: newActiveId,
    userShiftData: updatedUsers,
  };
}

export function renameRosterState<S extends RosterSlice>(prev: S, rosterId: string, newName: string): S {
  return {
    ...prev,
    rosters: prev.rosters.map((r) =>
      r.id === rosterId ? { ...r, name: newName } : r
    ),
  };
}
