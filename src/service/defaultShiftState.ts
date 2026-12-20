import type { RosterState, UniqueString, UserShiftData } from "../models";
import { defaultPosts, OPERATION_END_TIME, OPERATION_START_TIME } from "../constants/shiftManagerConstants";
import { getDefaultConstraints } from "./shiftManagerUtils";

export const DEFAULT_ROSTER_ID = "default-roster";

/**
 * What is shown after the saved roster could not be read (hooks/useShiftManagerInitialization): the
 * same default roster and people as a fresh install, over the placeholder state. It carries no
 * local store id and the load state is "failed", so Drive sync never runs on it, and nothing is
 * saved over the unreadable record until a copy of it is kept (lib/localLoadState).
 */
export function fallbackAfterFailedLoad<S extends { localDataId?: string }>(prev: S, hours: UniqueString[]): S {
  const { localDataId: _none, ...rest } = prev;
  return {
    ...(rest as S),
    ...buildDefaultShiftData(hours),
    hasInitialized: true,
    syncStatus: "out-of-sync",
    selectedShiftCount: null,
    optimizationSignature: null,
  };
}

/**
 * The roster and people the app starts with when nothing is saved (hooks/useShiftManagerInitialization).
 * service/driveSync/pristine.ts recognises this data as "not the user's" while it is untouched.
 */
export function buildDefaultShiftData(hours: UniqueString[]): {
  rosters: RosterState[];
  activeRosterId: string;
  userShiftData: UserShiftData[];
} {
  const roster: RosterState = {
    id: DEFAULT_ROSTER_ID,
    name: "",
    posts: defaultPosts,
    hours,
    assignments: defaultPosts.map(() => hours.map(() => null)),
    manuallyEditedSlots: {},
    customCellDisplayNames: {},
    scheduleMode: "24h",
    startTime: OPERATION_START_TIME,
    endTime: OPERATION_END_TIME,
    startDate: null,
    cachedWeeklyState: null,
  };
  const person = (id: string, name: string): UserShiftData => ({
    user: { id, name },
    constraints: getDefaultConstraints(defaultPosts, hours),
    constraintsByRoster: { [DEFAULT_ROSTER_ID]: getDefaultConstraints(defaultPosts, hours) },
    totalAssignments: 0,
  });
  return {
    rosters: [roster],
    activeRosterId: DEFAULT_ROSTER_ID,
    userShiftData: [person("worker-2", "עובד 2"), person("worker-1", "עובד 1")],
  };
}
