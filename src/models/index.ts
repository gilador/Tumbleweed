export interface UniqueString {
  id: string;
  value: string;
}

/** One entry of the team's qualifications list ("driver", "bartender"). Shared by all rosters. */
export interface Qualification {
  id: string;
  name: string;
}

/** Hours the team saved under a name of its own ("Lunch service"). Shared by all rosters. Times are "HH:MM". */
export interface SavedRange {
  id: string;
  name: string;
  start: string;
  end: string;
}

/** "required": only holders may be placed on the post. "preferred": placed when it costs no fairness. */
export type RequirementLevel = "required" | "preferred";

export interface PostRequirement {
  qualificationId: string;
  level: RequirementLevel;
}

/**
 * A post. Shifts keep using UniqueString. `requirements` is absent when empty (never []), sorted by
 * qualification id, one entry per qualification. Write it only through service/qualifications.
 */
export interface Post extends UniqueString {
  requirements?: PostRequirement[];
}

export interface User {
  id: string;
  name: string;
  /**
   * Ids from the team's qualifications list. Absent when empty (never []), sorted, no repeats.
   * Write it only through service/qualifications.
   */
  qualificationIds?: string[];
}

export interface Constraint {
  postID: string;
  hourID: string;
  availability: boolean;
  assignedUser?: string;
}

export interface UserShiftData {
  user: User;
  constraints: Constraint[][];
  constraintsByRoster?: Record<string, Constraint[][]>;
  assignments?: boolean[][];
  totalAssignments: number;
}

export interface RosterState {
  id: string;
  name: string;
  posts: Post[];
  hours: UniqueString[];
  assignments: (string | null)[][];
  manuallyEditedSlots: {
    [slotKey: string]: {
      originalUserId: string | null;
      currentUserId: string | null;
    };
  };
  customCellDisplayNames: { [slotKey: string]: string };
  scheduleMode: "24h" | "7d";
  startTime: string;
  endTime: string;
  startDate: string | null;
  cachedWeeklyState: {
    hours: UniqueString[];
    assignments: (string | null)[][];
    userShiftData: UserShiftData[];
    startDate: string;
  } | null;
  /**
   * The roster's own "solved" signature while it is NOT the active roster (parked by
   * service/rosterTransitions when the user leaves it, loaded back when they open it). The active
   * roster's signature lives in the state's `optimizationSignature`, and the active roster carries no
   * parked one. Absent: never solved, or solved before signatures were kept per roster.
   */
  optimizationSignature?: string | null;
  /**
   * The roster's own shift count (level) while it is NOT the active roster, parked and loaded back
   * like `optimizationSignature`; the active roster's is the state's `selectedShiftCount`. Absent:
   * taken from the roster's hours when it is opened.
   */
  selectedShiftCount?: number | null;
}

export const MAX_ROSTERS = 5;

export function generateRosterId(): string {
  return `roster-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createEmptyRoster(name: string, id?: string): RosterState {
  return {
    id: id ?? generateRosterId(),
    name,
    posts: [],
    hours: [],
    assignments: [],
    manuallyEditedSlots: {},
    customCellDisplayNames: {},
    scheduleMode: "24h",
    startTime: "08:00",
    endTime: "18:00",
    startDate: null,
    cachedWeeklyState: null,
  };
}

export function getActiveRoster(rosters: RosterState[], activeRosterId: string): RosterState {
  return rosters.find((r) => r.id === activeRosterId) ?? rosters[0];
}

export type OptimizeShiftSolution = {
  result: boolean[][][];
  isOptim: boolean;
};

export class ShiftMap {
  private users: Map<string, UserShiftData> = new Map<string, UserShiftData>();

  constructor(users?: UserShiftData[]) {
    this.users = new Map<string, UserShiftData>();
    users?.forEach((user) => {
      this.addUser(user);
    });
  }

  addUser(userData: UserShiftData) {
    this.users.set(userData.user.id, userData);
  }

  getUser(userId: string): UserShiftData | undefined {
    return this.users.get(userId);
  }

  getShift(id: string): Constraint | undefined {
    for (const userData of this.users.values()) {
      for (const postConstraints of userData.constraints) {
        for (const constraint of postConstraints) {
          if (constraint.postID + constraint.hourID === id) {
            return constraint;
          }
        }
      }
    }
    return undefined;
  }

  updateUser(userData: UserShiftData) {
    this.users.set(userData.user.id, userData);
  }

  usersSize(): number {
    return this.users.size;
  }

  copy(): ShiftMap {
    const newMap = new ShiftMap();
    this.users.forEach((userData) => {
      newMap.addUser({
        ...userData,
        constraints: JSON.parse(JSON.stringify(userData.constraints)),
      });
    });
    return newMap;
  }
}
