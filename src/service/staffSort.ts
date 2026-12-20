// Staff list display order (current layouts only; the stored order never changes).

export type StaffSortMode = "name-asc" | "name-desc" | "assignments-desc" | "assignments-asc";

export const STAFF_SORT_MODES: readonly StaffSortMode[] = [
  "name-asc",
  "name-desc",
  "assignments-desc",
  "assignments-asc",
];

export const DEFAULT_STAFF_SORT: StaffSortMode = "assignments-desc";
export const STAFF_SORT_KEY = "ui.staffSort";

type Assignments = readonly (readonly (string | null)[])[];

// Per roster matrix (by identity; roster matrices are replaced, never changed in place): every
// person's count, from one pass over the cells. The staff list asks once per person per render (the
// sort and each row's pill), which was people x cells work on every roster write.
const countsByMatrix = new WeakMap<Assignments, Map<string, number>>();

function countsOf(assignments: Assignments): Map<string, number> {
  let counts = countsByMatrix.get(assignments);
  if (!counts) {
    counts = new Map();
    for (const postAssignments of assignments) {
      for (const assignedUserId of postAssignments) {
        if (assignedUserId !== null) counts.set(assignedUserId, (counts.get(assignedUserId) ?? 0) + 1);
      }
    }
    countsByMatrix.set(assignments, counts);
  }
  return counts;
}

/** How many cells of the roster hold this person: the number the staff row's counter pill shows. */
export function countAssignments(
  assignments: Assignments | undefined,
  userId: string
): number {
  if (!assignments) return 0;
  return countsOf(assignments).get(userId) ?? 0;
}

const compareNames = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

/**
 * A sorted copy (the input is not touched). Stable: equal entries keep their input order.
 * Assignment modes break ties by name A–Z.
 */
export function sortStaff<T extends { id: string; name: string }>(
  users: readonly T[],
  countFor: (userId: string) => number,
  mode: StaffSortMode
): T[] {
  const rows = users.map((user, index) => ({
    user,
    index,
    count: mode === "assignments-desc" || mode === "assignments-asc" ? countFor(user.id) : 0,
  }));
  rows.sort((a, b) => {
    let diff: number;
    if (mode === "name-asc") diff = compareNames(a.user.name, b.user.name);
    else if (mode === "name-desc") diff = compareNames(b.user.name, a.user.name);
    else {
      diff = mode === "assignments-desc" ? b.count - a.count : a.count - b.count;
      if (diff === 0) diff = compareNames(a.user.name, b.user.name);
    }
    return diff !== 0 ? diff : a.index - b.index;
  });
  return rows.map((r) => r.user);
}

export function isStaffSortMode(value: unknown): value is StaffSortMode {
  return typeof value === "string" && (STAFF_SORT_MODES as readonly string[]).includes(value);
}

/** The remembered mode; missing, invalid or unreadable storage means the default. */
export function readStaffSort(): StaffSortMode {
  try {
    const raw = localStorage.getItem(STAFF_SORT_KEY);
    return isStaffSortMode(raw) ? raw : DEFAULT_STAFF_SORT;
  } catch {
    return DEFAULT_STAFF_SORT;
  }
}

/** Remembers the mode. Storage errors are ignored (the choice just is not remembered). */
export function writeStaffSort(mode: StaffSortMode): void {
  try {
    localStorage.setItem(STAFF_SORT_KEY, mode);
  } catch {
    /* private mode */
  }
}
