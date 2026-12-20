/**
 * The only code that writes to the store on behalf of the chat panel.
 * Pure: (state, card) -> new state. Performs exactly the changes listed on the card's rows.
 */
import type { Constraint, RosterState, UserShiftData } from "../models";
import type { ShiftState } from "../stores/shiftStore";
import { fingerprint, gridOf } from "./storeView";
import type { Card, StoreChange } from "./types";
import { insertPost, removePosts } from "../service/postRows";
import { computeLevels } from "../service/shiftLevels";
import { buildLevelApplyState } from "../service/shiftLayout";
import { spanOf } from "./model/rosterSettings";

export class StaleCardError extends Error {
  constructor() {
    super("The schedule changed since this card was built");
    this.name = "StaleCardError";
    Object.setPrototypeOf(this, StaleCardError.prototype);
  }
}

export class BlockedCardError extends Error {
  constructor(public readonly reason: string) {
    super(`The card has a blocked row: ${reason}`);
    this.name = "BlockedCardError";
    Object.setPrototypeOf(this, BlockedCardError.prototype);
  }
}

export class InvalidChangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidChangeError";
    Object.setPrototypeOf(this, InvalidChangeError.prototype);
  }
}

export function applyCard(state: ShiftState, card: Card): ShiftState {
  if (fingerprint(state) !== card.fingerprint) throw new StaleCardError();
  const blocked = card.rows.find((r) => r.blocked);
  if (blocked) throw new BlockedCardError(blocked.blocked!);
  return applyChanges(state, card.rows.flatMap((r) => r.changes));
}

/** No fingerprint check. Throws InvalidChangeError (state untouched: nothing is mutated in place). */
export function applyChanges(state: ShiftState, changes: StoreChange[]): ShiftState {
  return changes.reduce(applyOne, state);
}

function rosterOf(state: ShiftState, rosterId: string): RosterState {
  const roster = state.rosters.find((r) => r.id === rosterId);
  if (!roster) throw new InvalidChangeError(`No roster ${rosterId}`);
  return roster;
}

function postIndex(roster: RosterState, postId: string): number {
  const p = roster.posts.findIndex((x) => x.id === postId);
  if (p < 0) throw new InvalidChangeError(`No post ${postId} in roster ${roster.id}`);
  return p;
}

function hourIndex(roster: RosterState, hourId: string): number {
  const h = roster.hours.findIndex((x) => x.id === hourId);
  if (h < 0) throw new InvalidChangeError(`No hour ${hourId} in roster ${roster.id}`);
  return h;
}

function requireUser(state: ShiftState, userId: string): UserShiftData {
  const user = state.userShiftData.find((u) => u.user.id === userId);
  if (!user) throw new InvalidChangeError(`No user ${userId}`);
  return user;
}

/** The user's full grid for a roster: the active roster lives in `constraints`, others in `constraintsByRoster`. */
function userGrid(state: ShiftState, user: UserShiftData, roster: RosterState): Constraint[][] {
  const source = roster.id === state.activeRosterId ? user.constraints : user.constraintsByRoster?.[roster.id];
  return gridOf({ ...user, constraints: source ?? [] }, roster);
}

/** Stores `grid` as the user's grid for `rosterId`, mirroring `constraints` when that roster is active. */
function withGrid(state: ShiftState, user: UserShiftData, rosterId: string, grid: Constraint[][]): UserShiftData {
  return {
    ...user,
    ...(rosterId === state.activeRosterId ? { constraints: grid } : {}),
    constraintsByRoster: { ...user.constraintsByRoster, [rosterId]: grid },
  };
}

function mapRoster(state: ShiftState, rosterId: string, f: (r: RosterState) => RosterState): ShiftState {
  return { ...state, rosters: state.rosters.map((r) => (r.id === rosterId ? f(r) : r)) };
}

function applyOne(state: ShiftState, change: StoreChange): ShiftState {
  switch (change.kind) {
    case "set_cell": {
      const roster = rosterOf(state, change.rosterId);
      const p = postIndex(roster, change.postId);
      const h = hourIndex(roster, change.hourId);
      if (change.userId !== null) requireUser(state, change.userId);
      return mapRoster(state, roster.id, (r) => {
        // Mirrors handleAssignmentChange in hooks/useAssignmentHandlers.ts.
        const assignments = r.assignments.map((row) => [...row]);
        const original = assignments[p][h];
        assignments[p][h] = change.userId;
        const slotKey = `${p}-${h}`;
        const manuallyEditedSlots = { ...r.manuallyEditedSlots };
        const customCellDisplayNames = { ...r.customCellDisplayNames };
        delete customCellDisplayNames[slotKey];
        if (original !== change.userId) {
          const existing = manuallyEditedSlots[slotKey];
          if (!existing) {
            manuallyEditedSlots[slotKey] = { originalUserId: original, currentUserId: change.userId };
          } else if (change.userId === existing.originalUserId) {
            delete manuallyEditedSlots[slotKey];
          } else {
            manuallyEditedSlots[slotKey] = { ...existing, currentUserId: change.userId };
          }
        }
        return { ...r, assignments, manuallyEditedSlots, customCellDisplayNames };
      });
    }

    case "add_person": {
      if (state.userShiftData.some((u) => u.user.id === change.userId)) {
        throw new InvalidChangeError(`User ${change.userId} already exists`);
      }
      const constraintsByRoster: Record<string, Constraint[][]> = {};
      for (const r of state.rosters) {
        constraintsByRoster[r.id] = gridOf({ user: { id: "", name: "" }, constraints: [], totalAssignments: 0 }, r);
      }
      const newUser: UserShiftData = {
        user: { id: change.userId, name: change.name },
        constraints: constraintsByRoster[state.activeRosterId] ?? [],
        constraintsByRoster,
        totalAssignments: 0,
      };
      // Same position as addUser in hooks/useUserHandlers.ts: first.
      return { ...state, userShiftData: [newUser, ...state.userShiftData] };
    }

    case "remove_person": {
      requireUser(state, change.userId);
      return { ...state, userShiftData: state.userShiftData.filter((u) => u.user.id !== change.userId) };
    }

    case "add_post": {
      const roster = rosterOf(state, change.rosterId);
      if (roster.posts.some((p) => p.id === change.postId)) {
        throw new InvalidChangeError(`Post ${change.postId} already exists in roster ${roster.id}`);
      }
      // Appended (last); its assignment row, availability rows and cached weekly rows go at the same index.
      return insertPost(state, roster.id, { id: change.postId, value: change.name }, roster.posts.length);
    }

    case "remove_post": {
      const roster = rosterOf(state, change.rosterId);
      postIndex(roster, change.postId);
      return removePosts(state, roster.id, [change.postId]);
    }

    case "rename_person": {
      // Mirrors updateUserName in hooks/useUserHandlers.ts: the same entry, only its name; assignments,
      // availability and rules (all keyed by id) stay as they are.
      requireUser(state, change.userId);
      if (!change.name.trim()) throw new InvalidChangeError(`Empty name for ${change.userId}`);
      return {
        ...state,
        userShiftData: state.userShiftData.map((u) => (u.user.id === change.userId ? { ...u, user: { ...u.user, name: change.name } } : u)),
      };
    }

    case "rename_post": {
      // Mirrors handlePostEdit in hooks/usePostHandlers.ts: the post's `value` in that roster, nothing else.
      const roster = rosterOf(state, change.rosterId);
      postIndex(roster, change.postId);
      if (!change.name.trim()) throw new InvalidChangeError(`Empty name for post ${change.postId}`);
      return mapRoster(state, roster.id, (r) => ({ ...r, posts: r.posts.map((p) => (p.id === change.postId ? { ...p, value: change.name } : p)) }));
    }

    case "set_availability": {
      const roster = rosterOf(state, change.rosterId);
      const p = postIndex(roster, change.postId);
      const h = hourIndex(roster, change.hourId);
      const user = requireUser(state, change.userId);
      const grid = userGrid(state, user, roster).map((row) => [...row]);
      grid[p][h] = { ...grid[p][h], availability: change.available };
      return {
        ...state,
        userShiftData: state.userShiftData.map((u) => (u === user ? withGrid(state, u, roster.id, grid) : u)),
      };
    }

    case "set_shift_layout": {
      // the app's own setting change (hooks/useIntensityChange.ts buildLevelApplyState): new hours cut
      // into `shifts` equal shifts; assignments are cleared when the number of shifts changes
      const roster = rosterOf(state, change.rosterId);
      if (roster.id !== state.activeRosterId) throw new InvalidChangeError(`Roster ${roster.id} is not the active roster`);
      const posts = roster.posts.length;
      const staff = state.userShiftData.length;
      const level = computeLevels(spanOf(change.startTime, change.endTime) / 60, posts, staff).find((l) => l.shifts === change.shifts);
      if (!level) throw new InvalidChangeError(`${change.shifts} shifts do not fit ${change.startTime}-${change.endTime}`);
      return buildLevelApplyState(state, level, change.startTime, change.endTime, posts, staff, roster.scheduleMode || "24h");
    }

    case "clear_assignments": {
      // Mirrors handleClearAllAssignments in hooks/useAssignmentHandlers.ts.
      rosterOf(state, change.rosterId);
      return mapRoster(state, change.rosterId, (r) => ({
        ...r,
        assignments: (r.assignments || []).map((row) => row.map(() => null)),
        manuallyEditedSlots: {},
        customCellDisplayNames: {},
      }));
    }

    case "fill_roster":
      throw new InvalidChangeError("fill_roster runs the auto-assign; the model session applies it (modelSession.ts)");

    case "clear_cached_weekly": {
      const roster = rosterOf(state, change.rosterId);
      const cache = roster.cachedWeeklyState;
      if (!cache) return state;
      return mapRoster(state, roster.id, (r) => ({
        ...r,
        cachedWeeklyState: {
          ...cache,
          assignments: cache.assignments.map((row) => row.map((id) => (id === change.userId ? null : id))),
          userShiftData: cache.userShiftData.filter((u) => u.user.id !== change.userId),
        },
      }));
    }
  }
}
