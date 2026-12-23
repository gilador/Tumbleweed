/**
 * Staff qualifications: the only code that writes `state.qualifications`, `user.qualificationIds`
 * and `post.requirements`, and the hard rule of a "required" qualification. Pure (no React, no Recoil).
 *
 * The stored form is canonical, because sync compares file text: an empty list is absent (never []),
 * ids on a person and on a post are sorted, with no repeats. An operation that changes nothing
 * returns the same state object, so nothing re-renders or saves.
 */
import type { Constraint, Post, PostRequirement, Qualification, RequirementLevel, RosterState, User, UserShiftData } from "../models";
import type { PersistedShiftData } from "../stores/shiftStore";
import { requiredStaff } from "./shiftLevels";

export const QUALIFICATION_NAME_MAX = 24;

export type QualificationNameError = "empty" | "tooLong" | "duplicate";

/** Why `name` cannot be used, or null. `exceptId`: the qualification being renamed (its own name is free to it). */
export function qualificationNameError(
  state: Pick<PersistedShiftData, "qualifications">,
  name: string,
  exceptId?: string
): QualificationNameError | null {
  const trimmed = name.trim();
  if (trimmed === "") return "empty";
  if (Array.from(trimmed).length > QUALIFICATION_NAME_MAX) return "tooLong";
  const key = trimmed.toLowerCase();
  const taken = state.qualifications?.some((q) => q.id !== exceptId && q.name.trim().toLowerCase() === key);
  return taken ? "duplicate" : null;
}

// --- Canonical form ---

/** `obj` with `key` set to `list`, or without `key` when the list is empty. Always a copy. */
function withList<T extends object, K extends keyof T>(obj: T, key: K, list: NonNullable<T[K]> & unknown[]): T {
  const next = { ...obj };
  if (list.length > 0) next[key] = list;
  else delete next[key];
  return next;
}

/** Sorted by plain text order (not by locale: every device must write the same text). */
const compareIds = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const canonicalIds = (ids: string[]): string[] => Array.from(new Set(ids)).sort(compareIds);

function withUserQualification(user: User, id: string, on: boolean): User {
  const held = user.qualificationIds ?? [];
  if (held.includes(id) === on) return user;
  return withList(user, "qualificationIds", canonicalIds(on ? [...held, id] : held.filter((x) => x !== id)));
}

function withPostRequirement<P extends Post>(post: P, id: string, level: RequirementLevel | null): P {
  const all = post.requirements ?? [];
  const current = all.filter((r) => r.qualificationId === id);
  if (level === null ? current.length === 0 : current.length === 1 && current[0].level === level) return post;
  const byId = new Map<string, PostRequirement>();
  for (const r of all) if (r.qualificationId !== id) byId.set(r.qualificationId, r);
  if (level !== null) byId.set(id, { ...current[0], qualificationId: id, level });
  const next = Array.from(byId.values()).sort((a, b) => compareIds(a.qualificationId, b.qualificationId));
  return withList<Post, "requirements">(post, "requirements", next) as P;
}

/** `list.map(fn)`, or the same list when `fn` changed no item. */
function mapChanged<T>(list: T[], fn: (item: T) => T): T[] {
  let changed = false;
  const next = list.map((item) => {
    const mapped = fn(item);
    if (mapped !== item) changed = true;
    return mapped;
  });
  return changed ? next : list;
}

function mapUsers(staff: UserShiftData[], fn: (user: User) => User): UserShiftData[] {
  return mapChanged(staff, (u) => {
    const user = fn(u.user);
    return user === u.user ? u : { ...u, user };
  });
}

const knows = (state: PersistedShiftData, id: string) => !!state.qualifications?.some((q) => q.id === id);

// --- Operations ---

function newQualificationId(state: PersistedShiftData): string {
  for (;;) {
    let id = "q-";
    for (let i = 0; i < 8; i++) id += Math.floor(Math.random() * 36).toString(36);
    if (!knows(state, id)) return id;
  }
}

/** Adds a qualification to the end of the team's list. An invalid name: the same state and `id: null`. */
export function addQualification<T extends PersistedShiftData>(state: T, name: string): { state: T; id: string | null } {
  if (qualificationNameError(state, name)) return { state, id: null };
  const id = newQualificationId(state);
  return { state: { ...state, qualifications: [...(state.qualifications ?? []), { id, name: name.trim() }] }, id };
}

/** Changes the name only. An invalid name or an unknown id: the same state. */
export function renameQualification<T extends PersistedShiftData>(state: T, id: string, name: string): T {
  if (qualificationNameError(state, name, id)) return state;
  const list = state.qualifications ?? [];
  const next = mapChanged(list, (q) => (q.id === id && q.name !== name.trim() ? { ...q, name: name.trim() } : q));
  return next === list ? state : { ...state, qualifications: next };
}

/**
 * Removes it from the list and clears every reference: people, posts of every roster, and the staff
 * copies in every roster's cached week. Also clears references to an id the list does not know.
 */
export function removeQualification<T extends PersistedShiftData>(state: T, id: string): T {
  const without = (staff: UserShiftData[]) => mapUsers(staff, (u) => withUserQualification(u, id, false));

  const userShiftData = without(state.userShiftData ?? []);
  const rosters = mapChanged(state.rosters, (r) => {
    const posts = mapChanged(r.posts ?? [], (p) => withPostRequirement(p, id, null));
    const cached = r.cachedWeeklyState;
    const cachedStaff = cached?.userShiftData && without(cached.userShiftData);
    let next = r;
    if (r.posts && posts !== r.posts) next = { ...next, posts };
    if (cached && cachedStaff && cachedStaff !== cached.userShiftData) {
      next = { ...next, cachedWeeklyState: { ...cached, userShiftData: cachedStaff } };
    }
    return next;
  });

  let next = state;
  if (state.userShiftData && userShiftData !== state.userShiftData) next = { ...next, userShiftData };
  if (rosters !== state.rosters) next = { ...next, rosters };
  if (knows(state, id)) {
    const list = state.qualifications!.filter((q) => q.id !== id);
    next = withList<PersistedShiftData, "qualifications">(next, "qualifications", list) as T;
  }
  return next;
}

/**
 * Grants (`on`) or removes a qualification for one or several people. Granting an id that is not in
 * the team's list is refused; removing one is allowed (it clears a leftover reference).
 */
export function setPeopleQualification<T extends PersistedShiftData>(state: T, userIds: string[], qualificationId: string, on: boolean): T {
  if (on && !knows(state, qualificationId)) return state;
  const who = new Set(userIds);
  const staff = state.userShiftData ?? [];
  const next = mapUsers(staff, (u) => (who.has(u.id) ? withUserQualification(u, qualificationId, on) : u));
  return next === staff ? state : { ...state, userShiftData: next };
}

/**
 * Sets a post's requirement to `level`, or removes it (null). Setting an id that is not in the
 * team's list is refused; removing one is allowed (it clears a leftover reference).
 */
export function setPostRequirement<T extends PersistedShiftData>(
  state: T,
  rosterId: string,
  postId: string,
  qualificationId: string,
  level: RequirementLevel | null
): T {
  if (level !== null && !knows(state, qualificationId)) return state;
  const rosters = mapChanged(state.rosters, (r) => {
    if (r.id !== rosterId) return r;
    const posts = mapChanged(r.posts, (p) => (p.id === postId ? withPostRequirement(p, qualificationId, level) : p));
    return posts === r.posts ? r : { ...r, posts };
  });
  return rosters === state.rosters ? state : { ...state, rosters };
}

// --- The hard rule ---

/**
 * The person holds every "required" qualification of the post. Compares ids only: an id the team's
 * list does not know (it syncs in another file) still applies, so the rule fails closed.
 */
export function isEligible(user: Pick<User, "qualificationIds">, post: Pick<Post, "requirements">): boolean {
  return (post.requirements ?? []).every(
    (r) => r.level !== "required" || (user.qualificationIds?.includes(r.qualificationId) ?? false)
  );
}

/** Ids of the post's "required" qualifications the person does not hold; empty exactly when `isEligible`. */
export function missingRequired(user: Pick<User, "qualificationIds">, post: Pick<Post, "requirements">): string[] {
  return requiredIds(post).filter((id) => !user.qualificationIds?.includes(id));
}

/** [person][post]: `isEligible` for all of them. */
export function eligibility(staff: UserShiftData[], posts: Post[]): boolean[][] {
  return staff.map((u) => posts.map((p) => isEligible(u.user, p)));
}

/**
 * What a solve is given for one roster: each person's availability grid for that roster, with every
 * cell of a post they are not eligible for unavailable. Copies: the state, where the grids are the
 * manager's own availability, is never written.
 *
 * The solver reads a grid by position (row = post, column = shift), so the mask goes by position too.
 * A masked row is written out for every shift of the roster: a missing cell reads as available in the UI.
 */
export function solverStaff(state: Pick<PersistedShiftData, "userShiftData">, roster: RosterState): UserShiftData[] {
  return (state.userShiftData || []).map((u) => {
    const grid = u.constraintsByRoster?.[roster.id] || u.constraints;
    const blocked = (roster.posts ?? []).map((post) => !isEligible(u.user, post));
    if (!blocked.includes(true)) return { ...u, constraints: grid };

    const constraints = [...grid];
    blocked.forEach((isBlocked, p) => {
      if (isBlocked) constraints[p] = unavailableRow(grid[p] ?? [], roster, p);
    });
    // a masked row past the end of a short grid must not leave holes before it
    for (let p = 0; p < constraints.length; p++) constraints[p] ??= [];
    return { ...u, constraints };
  });
}

function unavailableRow(row: Constraint[], roster: RosterState, post: number): Constraint[] {
  return Array.from({ length: Math.max(row.length, roster.hours.length) }, (_, h): Constraint => {
    const cell = row[h] ?? { postID: roster.posts[post].id, hourID: roster.hours[h]?.id ?? "" };
    return { ...cell, availability: false };
  });
}

// --- Saying what is missing ---

/** Requirements the staff cannot meet, however they are placed. */
export type RequirementShortfall =
  /** Fewer people hold it than the posts that require it need: `missing` more holders. */
  | { kind: "qualification"; qualificationId: string; missing: number }
  /** No single qualification explains it: these posts together have `missing` too few people who can fill them. */
  | { kind: "posts"; postIds: string[]; missing: number };

export type QualificationShortfall =
  | RequirementShortfall
  /** The requirements can be met; there are simply too few people. `missing` equals `staffShortfall`. */
  | { kind: "headcount"; missing: number };

type StaffQualifications = { user: Pick<User, "qualificationIds"> }[];

const requiredIds = (post: Pick<Post, "requirements">): string[] =>
  (post.requirements ?? []).filter((r) => r.level === "required").map((r) => r.qualificationId);

/**
 * What stops `staff` from filling every post over `shifts` shifts in a row, availability ignored, or
 * null. `shifts` is the count requiredStaff (shiftLevels.ts) is given: a weekly roster's shifts all in
 * a row. Without requirements it is null exactly when `staff ≥ requiredStaff`, else "headcount".
 *
 * Two neighbouring shifts share nobody and two crews can alternate, so the roster can be staffed if and
 * only if every post, taken min(shifts, 2) times (its "seats"), gets a different eligible person. Posts
 * without a required qualification take anyone, so it is enough to match the seats that do require one:
 * the rest can then be filled if and only if there are enough people in all.
 */
export function qualificationShortfall(posts: Post[], staff: StaffQualifications, shifts: number): QualificationShortfall | null {
  const copies = Math.min(shifts, 2);
  if (posts.length === 0 || copies <= 0) return null;

  // the simplest true reason first: one qualification with fewer holders than seats (the largest gap)
  const seatsOf = new Map<string, number>();
  for (const post of posts) for (const id of requiredIds(post)) seatsOf.set(id, (seatsOf.get(id) ?? 0) + copies);
  let worst: RequirementShortfall | null = null;
  for (const [qualificationId, seats] of Array.from(seatsOf)) {
    const missing = seats - staff.filter((u) => u.user.qualificationIds?.includes(qualificationId)).length;
    if (missing > (worst?.missing ?? 0)) worst = { kind: "qualification", qualificationId, missing };
  }
  if (worst) return worst;

  const unseated = unseatedPosts(posts, staff, copies);
  if (unseated) return unseated;

  const missing = requiredStaff(posts.length, shifts) - staff.length;
  return missing > 0 ? { kind: "headcount", missing } : null;
}

/** The posts with a required qualification that cannot all be seated (a Hall violator), or null. */
function unseatedPosts(posts: Post[], staff: StaffQualifications, copies: number): RequirementShortfall | null {
  const seats = posts.flatMap((post, p) => (requiredIds(post).length > 0 ? Array.from({ length: copies }, () => p) : []));
  const candidates = posts.map((post) => staff.flatMap((u, i) => (isEligible(u.user, post) ? [i] : [])));
  const seatOf = new Map<number, number>(); // person -> seat

  /** Seats `seat`, moving others if needed (an augmenting path). `tried`: the people looked at. */
  const place = (seat: number, tried: Set<number>): boolean => {
    for (const person of candidates[seats[seat]]) {
      if (tried.has(person)) continue;
      tried.add(person);
      const taken = seatOf.get(person);
      if (taken === undefined || place(taken, tried)) {
        seatOf.set(person, seat);
        return true;
      }
    }
    return false;
  };

  const left = seats.map((_, seat) => seat).filter((seat) => !place(seat, new Set()));
  if (left.length === 0) return null;

  // everyone who could fill a seat left over already sits at one of these posts
  const short = new Set(left.map((seat) => seats[seat]));
  for (const seat of left) {
    const tried = new Set<number>();
    place(seat, tried);
    tried.forEach((person) => short.add(seats[seatOf.get(person)!]));
  }
  return { kind: "posts", postIds: posts.filter((_, p) => short.has(p)).map((post) => post.id), missing: left.length };
}

/** `qualificationShortfall` when requirements are what is missing; null for a plain headcount shortage (`staffShortfall`'s). */
export function requirementShortfall(posts: Post[], staff: StaffQualifications, shifts: number): RequirementShortfall | null {
  const shortfall = qualificationShortfall(posts, staff, shifts);
  return shortfall?.kind === "headcount" ? null : shortfall;
}

/** The only two answers a roster has: for a single shift, and for two or more in a row. */
export interface RosterShortfalls {
  one: RequirementShortfall | null;
  more: RequirementShortfall | null;
}

export function rosterShortfalls(posts: Post[], staff: StaffQualifications): RosterShortfalls {
  return { one: requirementShortfall(posts, staff, 1), more: requirementShortfall(posts, staff, 2) };
}

/** The shortfall for `shifts` shifts in a row (a weekly roster: shifts per day × 7). */
export function shortfallFor(shortfalls: RosterShortfalls, shifts: number): RequirementShortfall | null {
  if (shifts <= 0) return null;
  return shifts === 1 ? shortfalls.one : shortfalls.more;
}

/**
 * The shortfall in words. `where`: "line" (the red line, the hint, the setup card) or "toast" (find
 * schedule). An id the team's list does not know is shown as an unknown qualification.
 */
/**
 * A name set apart from the sentence around it, so that in a sentence of the other writing direction
 * (a Hebrew name in English text, or the reverse) the punctuation and number after it stay in place.
 */
export const isolated = (text: string): string => `\u2068${text}\u2069`;

export function shortfallText(
  t: (key: string, options?: Record<string, unknown>) => string,
  shortfall: RequirementShortfall,
  names: { qualifications?: Qualification[]; posts: Post[] },
  where: "line" | "toast" = "line"
): string {
  if (shortfall.kind === "posts") {
    const posts = names.posts.filter((p) => shortfall.postIds.includes(p.id)).map((p) => p.value).join(", ");
    return t("needQualifiedForPosts", { posts: isolated(posts), count: shortfall.missing });
  }
  const name = names.qualifications?.find((q) => q.id === shortfall.qualificationId)?.name ?? t("unknownQualification");
  return t(where === "toast" ? "optimizationNeedsQualified" : "needQualified", { name: isolated(name), count: shortfall.missing });
}
