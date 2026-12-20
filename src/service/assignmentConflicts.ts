import type { UniqueString, UserShiftData } from "../models";

/**
 * Assignment conflicts on one roster: a person placed in two positions in the same shift (for a
 * weekly roster, the same shift of the same day: its hours are the flat 7 x shifts-per-day list, so
 * one hour index is one shift of one day), or a person placed in a shift they are marked unavailable
 * for.
 *
 * What a cell holds follows the day/time cards (WhoCell): a custom display name, when set, wins over
 * the assignment; an empty one ("" or "-") is a cleared cell, any other text is a free-text name that
 * is not one of the staff, so neither is checked.
 */

/** The parts of a roster the checks read (a RosterState fits). */
export interface ConflictRoster {
  id: string;
  posts: UniqueString[];
  assignments: (string | null)[][];
  customCellDisplayNames?: { [slotKey: string]: string };
}

export interface SlotConflict {
  /** Names of the other positions the same person holds in this shift (empty when none). */
  otherPosts: string[];
  /** The person is marked unavailable for this position in this shift. */
  unavailable: boolean;
}

export interface RosterConflicts {
  /** [postIndex][hourIndex]: the slot's conflict, or null when it has none. */
  slots: (SlotConflict | null)[][];
  /** How many assigned slots have at least one conflict. */
  count: number;
}

/** Why a person is not a clean pick for a slot. "elsewhere" wins when both apply. */
export type CandidateNote =
  | { kind: "elsewhere"; postName: string }
  | { kind: "unavailable" }
  | null;

/** The staff member placed in a slot, or null (empty, cleared, or a free-text name). */
export function assigneeAt(roster: ConflictRoster, postIndex: number, hourIndex: number): string | null {
  const custom = roster.customCellDisplayNames?.[`${postIndex}-${hourIndex}`];
  if (custom !== undefined) return null;
  return roster.assignments[postIndex]?.[hourIndex] ?? null;
}

/**
 * True when the person is marked unavailable for this position and shift. Reads the roster's own
 * availability like the solver does (constraintsByRoster, else constraints); a missing cell counts
 * as available, as in the availability map.
 */
export function isUnavailableFor(
  user: UserShiftData | undefined,
  rosterId: string,
  postIndex: number,
  hourIndex: number
): boolean {
  if (!user) return false;
  const grid = user.constraintsByRoster?.[rosterId] || user.constraints;
  return grid?.[postIndex]?.[hourIndex]?.availability === false;
}

function hourCount(roster: ConflictRoster): number {
  return roster.assignments.reduce((max, row) => Math.max(max, row?.length ?? 0), 0);
}

/** Every assigned slot's conflicts, and how many slots have one. */
export function findAssignmentConflicts(roster: ConflictRoster, userShiftData: UserShiftData[]): RosterConflicts {
  const users = new Map(userShiftData.map((u) => [u.user.id, u]));
  const postCount = roster.posts.length;
  const hours = hourCount(roster);
  const slots: (SlotConflict | null)[][] = Array.from({ length: postCount }, () =>
    Array.from({ length: hours }, () => null as SlotConflict | null)
  );
  let count = 0;

  for (let h = 0; h < hours; h++) {
    // who holds which positions in this shift
    const byUser = new Map<string, number[]>();
    for (let p = 0; p < postCount; p++) {
      const id = assigneeAt(roster, p, h);
      if (id === null) continue;
      const list = byUser.get(id);
      if (list) list.push(p);
      else byUser.set(id, [p]);
    }
    for (const [id, postIndexes] of byUser) {
      for (const p of postIndexes) {
        const otherPosts = postIndexes.filter((o) => o !== p).map((o) => roster.posts[o]?.value ?? "");
        const unavailable = isUnavailableFor(users.get(id), roster.id, p, h);
        if (otherPosts.length === 0 && !unavailable) continue;
        slots[p][h] = { otherPosts, unavailable };
        count++;
      }
    }
  }
  return { slots, count };
}

/**
 * Two slot conflicts say the same (each recount builds new objects): lets a memoized roster row skip
 * re-rendering when its own mark did not change.
 */
export function sameSlotConflict(a: SlotConflict | null | undefined, b: SlotConflict | null | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return (a ?? null) === (b ?? null);
  return (
    a.unavailable === b.unavailable &&
    a.otherPosts.length === b.otherPosts.length &&
    a.otherPosts.every((name, i) => name === b.otherPosts[i])
  );
}

/**
 * For a person the manager may place in a slot: already working this shift in another position
 * (which one), or marked unavailable for it; null when free. The slot itself is not "elsewhere".
 */
export function candidateNote(
  roster: ConflictRoster,
  userShiftData: UserShiftData[],
  userId: string,
  postIndex: number,
  hourIndex: number
): CandidateNote {
  for (let p = 0; p < roster.posts.length; p++) {
    if (p === postIndex) continue;
    if (assigneeAt(roster, p, hourIndex) === userId) {
      return { kind: "elsewhere", postName: roster.posts[p]?.value ?? "" };
    }
  }
  const user = userShiftData.find((u) => u.user.id === userId);
  if (isUnavailableFor(user, roster.id, postIndex, hourIndex)) return { kind: "unavailable" };
  return null;
}

/** Free people first, then the rest; the order within each group is kept. */
export function freeFirst<T>(items: T[], noteOf: (item: T) => CandidateNote): T[] {
  const free: T[] = [];
  const flagged: T[] = [];
  for (const item of items) (noteOf(item) ? flagged : free).push(item);
  return [...free, ...flagged];
}
