import type { Constraint, RosterState, UniqueString, UserShiftData } from "../models";
import type { ShiftState } from "../stores/shiftStore";

/**
 * Adding and removing posts. Everything per post is stored by post POSITION, not by post id:
 * the roster's `assignments[post][hour]`, every user's availability grid (`constraints` for the
 * active roster, `constraintsByRoster[rosterId]` for every roster), the slot maps
 * `manuallyEditedSlots` / `customCellDisplayNames` (keys `${post}-${hour}`) and, inside
 * `cachedWeeklyState`, `assignments` and each cached user's `constraints`. So a post and its
 * rows must be inserted / removed at the same index everywhere, and slot keys re-numbered.
 */

type SlotMap<T> = { [slotKey: string]: T };

/** Re-keys a `${post}-${hour}` slot map. `mapPost` gives the new post index, or null to drop the slot. */
function rekeySlots<T>(slots: SlotMap<T> | undefined, mapPost: (p: number) => number | null): SlotMap<T> {
  const out: SlotMap<T> = {};
  for (const [key, value] of Object.entries(slots || {})) {
    const m = /^(\d+)-(\d+)$/.exec(key);
    if (!m) {
      out[key] = value;
      continue;
    }
    const p = mapPost(Number(m[1]));
    if (p !== null) out[`${p}-${m[2]}`] = value;
  }
  return out;
}

/** One row per post and one cell per hour; holes are filled as "available" (same as chat/storeView gridOf). */
function alignGrid(grid: Constraint[][] | undefined, posts: UniqueString[], hours: UniqueString[]): Constraint[][] {
  return posts.map((post, p) =>
    hours.map((hour, h) => grid?.[p]?.[h] ?? { postID: post.id, hourID: hour.id, availability: true }),
  );
}

const availableRow = (postId: string, hours: UniqueString[]): Constraint[] =>
  hours.map((hour) => ({ postID: postId, hourID: hour.id, availability: true }));

function insertAt<T>(rows: T[], index: number, row: T, pad: () => T): T[] {
  const next = [...rows];
  while (next.length < index) next.push(pad());
  next.splice(index, 0, row);
  return next;
}

/** The user's grid for a roster: the active roster lives in `constraints`, others in `constraintsByRoster`. */
function gridFor(state: ShiftState, user: UserShiftData, rosterId: string): Constraint[][] | undefined {
  return rosterId === state.activeRosterId ? user.constraints : user.constraintsByRoster?.[rosterId];
}

function withGrid(state: ShiftState, user: UserShiftData, rosterId: string, grid: Constraint[][]): UserShiftData {
  return {
    ...user,
    ...(rosterId === state.activeRosterId ? { constraints: grid } : {}),
    constraintsByRoster: { ...user.constraintsByRoster, [rosterId]: grid },
  };
}

/** A cached user's grid, mirrored into its constraintsByRoster entry for the roster when one exists. */
function withCachedGrid(user: UserShiftData, rosterId: string, grid: Constraint[][]): UserShiftData {
  return {
    ...user,
    constraints: grid,
    ...(user.constraintsByRoster && rosterId in user.constraintsByRoster
      ? { constraintsByRoster: { ...user.constraintsByRoster, [rosterId]: grid } }
      : {}),
  };
}

/**
 * Inserts `post` at `index` of roster `rosterId` (0 = first, `posts.length` = last), with an empty
 * assignment row and an all-available availability row at that same index, and shifts every slot
 * key of the posts after it. Returns `state` unchanged when the roster does not exist.
 */
export function insertPost(state: ShiftState, rosterId: string, post: UniqueString, index: number): ShiftState {
  const roster = state.rosters.find((r) => r.id === rosterId);
  if (!roster) return state;
  const posts = roster.posts || [];
  const hours = roster.hours || [];
  const at = Math.max(0, Math.min(index, posts.length));
  const shift = (p: number) => (p >= at ? p + 1 : p);
  const cache = roster.cachedWeeklyState;

  const nextRoster: RosterState = {
    ...roster,
    posts: [...posts.slice(0, at), post, ...posts.slice(at)],
    assignments: insertAt(
      (roster.assignments || []).map((row) => [...row]),
      at,
      hours.map(() => null),
      () => hours.map(() => null),
    ),
    manuallyEditedSlots: rekeySlots(roster.manuallyEditedSlots, shift),
    customCellDisplayNames: rekeySlots(roster.customCellDisplayNames, shift),
    cachedWeeklyState: cache
      ? {
          ...cache,
          assignments: insertAt(
            cache.assignments.map((row) => [...row]),
            at,
            cache.hours.map(() => null),
            () => cache.hours.map(() => null),
          ),
          userShiftData: cache.userShiftData.map((u) =>
            withCachedGrid(u, rosterId, insertAt(alignGrid(u.constraints, posts, cache.hours), at, availableRow(post.id, cache.hours), () => [])),
          ),
        }
      : cache,
  };

  return {
    ...state,
    rosters: state.rosters.map((r) => (r.id === rosterId ? nextRoster : r)),
    userShiftData: (state.userShiftData || []).map((u) =>
      withGrid(state, u, rosterId, insertAt(alignGrid(gridFor(state, u, rosterId), posts, hours), at, availableRow(post.id, hours), () => [])),
    ),
  };
}

/**
 * Removes the posts `postIds` from roster `rosterId` together with their assignment rows,
 * availability rows, slot entries and cached weekly rows; the remaining posts keep their data and
 * their slot keys are re-numbered. Returns `state` unchanged when nothing matches.
 */
export function removePosts(state: ShiftState, rosterId: string, postIds: string[]): ShiftState {
  const roster = state.rosters.find((r) => r.id === rosterId);
  if (!roster) return state;
  const posts = roster.posts || [];
  const hours = roster.hours || [];
  const ids = new Set(postIds);
  const removed = new Set(posts.flatMap((p, i) => (ids.has(p.id) ? [i] : [])));
  if (removed.size === 0) return state;

  const keep = <T>(_: T, i: number) => !removed.has(i);
  const mapPost = (p: number): number | null => {
    if (removed.has(p)) return null;
    let below = 0;
    removed.forEach((i) => {
      if (i < p) below++;
    });
    return p - below;
  };
  const cache = roster.cachedWeeklyState;

  const nextRoster: RosterState = {
    ...roster,
    posts: posts.filter(keep),
    assignments: (roster.assignments || []).filter(keep).map((row) => [...row]),
    manuallyEditedSlots: rekeySlots(roster.manuallyEditedSlots, mapPost),
    customCellDisplayNames: rekeySlots(roster.customCellDisplayNames, mapPost),
    cachedWeeklyState: cache
      ? {
          ...cache,
          assignments: cache.assignments.filter(keep).map((row) => [...row]),
          userShiftData: cache.userShiftData.map((u) =>
            withCachedGrid(u, rosterId, alignGrid(u.constraints, posts, cache.hours).filter(keep)),
          ),
        }
      : cache,
  };

  return {
    ...state,
    rosters: state.rosters.map((r) => (r.id === rosterId ? nextRoster : r)),
    userShiftData: (state.userShiftData || []).map((u) =>
      withGrid(state, u, rosterId, alignGrid(gridFor(state, u, rosterId), posts, hours).filter(keep)),
    ),
  };
}
