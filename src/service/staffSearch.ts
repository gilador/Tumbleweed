/**
 * Staff search by name (desktop staff box and the phone's staff tab): a case-insensitive
 * substring match on the name, ignoring spaces around the query.
 */

export function normalizeStaffQuery(q: string): string {
  return q.trim().toLocaleLowerCase();
}

/** An empty (or all-space) query matches everyone. */
export function matchesStaffSearch(name: string, query: string): boolean {
  const q = normalizeStaffQuery(query);
  if (q === "") return true;
  return name.toLocaleLowerCase().includes(q);
}

/** The items whose name matches; the same array (same reference) when the query is empty. */
export function filterStaffBySearch<T>(list: T[], query: string, getName: (item: T) => string): T[] {
  const q = normalizeStaffQuery(query);
  if (q === "") return list;
  return list.filter((item) => getName(item).toLocaleLowerCase().includes(q));
}
