import type { Constraint, Post, UniqueString, UserShiftData } from "../models";

/** What the saved optimisation signature covers. */
export interface OptimizationSignatureInput {
  userShiftData: UserShiftData[];
  posts: Post[];
  hours: UniqueString[];
  startTime: string;
  endTime: string;
  selectedShiftCount: number | null;
  /** The active roster's assignments (posts x hours; a weekly roster's hours are its 7 x shifts flat list). */
  assignments: (string | null)[][];
  /** The active roster's per-cell name overrides (clearing a cell by hand writes an empty one here). */
  customCellDisplayNames: { [slotKey: string]: string };
  /**
   * The active roster's id: each person's availability is read from `constraintsByRoster[rosterId]`,
   * else `constraints` (the same precedence as the solver's input in useShiftOptimization).
   */
  rosterId?: string | null;
}

/** Format of signatures built here; signatures saved before it (plain JSON of the inputs) have no `v`. */
const SIGNATURE_VERSION = 2;

/** The availability the solver sees, laid on posts x hours: "1" available, "0" not; a missing cell is available. */
function availabilityRows(user: UserShiftData, rosterId: string | null | undefined, postCount: number, hourCount: number): string[] {
  const grid: Constraint[][] | undefined =
    (rosterId ? user?.constraintsByRoster?.[rosterId] : undefined) ?? user?.constraints;
  const rows: string[] = [];
  for (let p = 0; p < postCount; p++) {
    let row = "";
    for (let h = 0; h < hourCount; h++) row += (grid?.[p]?.[h]?.availability ?? true) ? "1" : "0";
    rows.push(row);
  }
  return rows;
}

/**
 * The signature's qualification keys, only when a post has a requirement (else none, so a roster
 * without requirements keeps the signature it always had): `req`, each post's sorted
 * [qualification id, level] pairs; `quals`, per person the sorted ids they hold among those the
 * posts use (any other qualification does not concern this roster).
 */
function qualificationKeys(posts: Post[], staff: UserShiftData[]): { req?: [string, string][][]; quals?: string[][] } {
  const req = posts.map((p) =>
    (p?.requirements ?? [])
      .map((r): [string, string] => [r.qualificationId, r.level])
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  );
  const used = new Set(req.flat().map(([id]) => id));
  if (used.size === 0) return {};
  return { req, quals: staff.map((u) => (u?.user?.qualificationIds ?? []).filter((id) => used.has(id)).sort()) };
}

/**
 * The signature saved after a successful solve; the schedule counts as optimal while the current
 * one equals it. It includes the active roster's assignments, so any change by hand (assign,
 * reassign, clear a cell, clear all) makes the schedule "not optimal" again.
 *
 * It holds only what decides the roster (people's ids, names and availability; posts; shifts;
 * hours; the shift count; assignments; name overrides; and, only when a post has requirements, the
 * qualifications: qualificationKeys), in a fixed shape: loading a saved roster
 * re-lays each person's `constraints` (new hour ids, key order, filled holes; see
 * service/hydrateShiftState), and that must not read as a change.
 *
 * chat/layoutWarning.ts (optimizationSignatureOf) builds it from a whole state with this function.
 */
export function buildOptimizationSignature(state: OptimizationSignatureInput): string {
  const posts = state.posts ?? [];
  const hours = state.hours ?? [];
  const names = state.customCellDisplayNames ?? {};
  return JSON.stringify({
    v: SIGNATURE_VERSION,
    staff: (state.userShiftData ?? []).map((u) => [
      u?.user?.id ?? null,
      u?.user?.name ?? null,
      availabilityRows(u, state.rosterId, posts.length, hours.length),
    ]),
    posts: posts.map((p) => [p?.id ?? null, p?.value ?? null]),
    hours: hours.map((h) => [h?.id ?? null, h?.value ?? null]),
    startTime: state.startTime ?? null,
    endTime: state.endTime ?? null,
    selectedShiftCount: state.selectedShiftCount ?? null,
    assignments: posts.map((_, p) => hours.map((_, h) => state.assignments?.[p]?.[h] ?? null)),
    customCellDisplayNames: Object.keys(names)
      .sort()
      .map((key) => [key, names[key]]),
    ...qualificationKeys(posts, state.userShiftData ?? []),
  });
}

/**
 * A saved signature in the current format, so it can be compared with a freshly built one; null when
 * there is none or it cannot be read. A signature saved before the current format holds the very
 * inputs it was built from, so it is rebuilt from them (`rosterId`: the active roster's id, to read
 * its availability the same way): a roster solved before the change stays optimal while its inputs
 * are unchanged.
 */
export function normalizeSavedSignature(signature: string | null | undefined, rosterId?: string | null): string | null {
  if (!signature) return null;
  try {
    const parsed = JSON.parse(signature);
    if (!parsed || typeof parsed !== "object") return null;
    if (parsed.v === SIGNATURE_VERSION) return signature;
    if (parsed.v !== undefined) return null;
    return buildOptimizationSignature({ ...parsed, rosterId });
  } catch {
    return null;
  }
}

/**
 * The signature without its assignment part (the solver's inputs only), or null when it cannot be
 * read. Two signatures with the same inputs part differ only by hand changes to the assignments:
 * the schedule is no longer optimal, but the saved signature is kept, because it is also what
 * protects the roster's shifts from being re-cut (hooks/useLevels), which would clear every
 * assignment. Pass signatures in the current format (normalizeSavedSignature for a saved one).
 */
export function signatureInputsPart(signature: string | null | undefined): string | null {
  if (!signature) return null;
  try {
    const parsed = JSON.parse(signature);
    if (!parsed || typeof parsed !== "object") return null;
    const { assignments: _a, customCellDisplayNames: _c, ...inputs } = parsed;
    return JSON.stringify(inputs);
  } catch {
    return null;
  }
}
