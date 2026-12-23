/**
 * Shared context for the card row builders (one module per op family under cardRows/).
 * Name lookups, row-text helpers and a running view of the roster: a later row of a card sees the
 * cells and availability the earlier rows of the same card set, and the people and posts they add or
 * remove.
 */
import type { PlannedOp } from "../../harness/command";
import type { ShiftState } from "../../stores/shiftStore";
import { parseFlatHour } from "../../service/weeklyScheduleUtils";
import { WEEKDAY_NAMES, hourIdsFor, weekdayOf, weekdayOfHour } from "../cells";
import { missingQualifications } from "../missingQualifications";
import { gridOf, type StoreViewResult } from "../storeView";
import type { CardRow, NoticeCode, StoreChange } from "../types";

export type Refusal = { type: "refused"; code: NoticeCode; text: string };
export type RowsResult = { type: "rows"; rows: CardRow[] } | Refusal;
/** Every op family exports builders of this shape; buildCard dispatches on op.type. */
export type RowBuilder = (op: PlannedOp, ctx: RowContext) => RowsResult;

export const refuse = (code: NoticeCode, text: string): Refusal => ({ type: "refused", code, text });
export const rowsOf = (rows: CardRow[]): RowsResult => ({ type: "rows", rows });

export interface RowContext {
  state: ShiftState;
  view: StoreViewResult;
  newId: () => string;
  /** Display names as stored; the id itself when unknown. */
  personName(userId: string): string;
  postName(postId: string): string;
  /** Person id for a name the parser returned (swap carries names), or null. */
  personIdByName(name: string): string | null;
  /** "Sunday", or null in a roster without dates. */
  dayLabel(hourId: string): string | null;
  /** The shift's word label ("morning"), or its start time when it has none. */
  shiftLabel(hourId: string): string;
  /** "Sunday morning", or "morning" in a roster without dates. */
  whenText(hourId: string): string;
  /** "gate, Sunday morning". */
  whereText(postId: string, hourId: string): string;
  /**
   * Refusal for an op's day that the roster cannot place, or null when it is fine (or absent).
   * In a roster without dates, "today" is accepted (the only day there is); builders then get the op
   * with `day: null` from buildCard.
   */
  checkDay(day: string | null | undefined): Refusal | null;
  /**
   * The shift an op states: `op.slotId`, else `op.slot` (a label) matched by label or alias.
   * slotId null when the op states no shift; refused `no_such_shift` when it states one the roster lacks.
   */
  shiftOf(op: PlannedOp): { type: "shift"; slotId: string | null } | Refusal;
  /** Roster hour ids for a shift and day (see hourIdsFor). */
  hourIds(sel: { slotId?: string | null; day?: string | null }): string[];
  /** Who holds a cell: the live roster, overlaid with this card's earlier set_cell changes. */
  holder(postId: string, hourId: string): string | null;
  /** A set_cell change on the active roster; later holder() calls see it. */
  setCell(postId: string, hourId: string, userId: string | null): StoreChange;
  /** True when the cell is unavailable: the user's grid, overlaid with this card's earlier set_availability changes. */
  isUnavailable(userId: string, postId: string, hourId: string): boolean;
  /** A set_availability change on the active roster; later isUnavailable() calls see it. */
  setAvailability(userId: string, postId: string, hourId: string, available: boolean): StoreChange;
  /** Names of the qualifications the post requires and the person lacks; empty when they are qualified. */
  missingQualifications(userId: string, postId: string): string[];
  /** Post ids of the active roster as the card leaves them so far: live posts, minus removed, plus added. */
  posts(): string[];
  /** True when an earlier row of this card removes the person. */
  isRemovedPerson(userId: string): boolean;
  /**
   * The name of a person or post the op targets that an earlier row of this card removes, or null.
   * Reads personId, postId, persons (names) and posts (names).
   */
  removedTarget(op: PlannedOp): string | null;
  /**
   * The op with ids of people and posts this card creates ("new:<name>", as the parser writes them)
   * replaced by the new ids. Call after the creating row's builder ran.
   */
  resolveCreated(op: PlannedOp): PlannedOp;
  /** An add_person change with a fresh `worker-` id; later rows see the person. */
  addPerson(name: string): StoreChange;
  /** An add_post change on the active roster; later rows see the post (no assignments). */
  addPost(name: string): Extract<StoreChange, { kind: "add_post" }>;
  /** A remove_post change on the active roster; later rows see the post as gone. */
  removePost(postId: string): StoreChange;
  /** A remove_person change; later rows see the person as gone. */
  removePerson(userId: string): StoreChange;
  /** A row with a fresh id. */
  row(text: string, changes: StoreChange[], extra?: Partial<Pick<CardRow, "tone" | "note" | "blocked">>): CardRow;
}

export function createRowContext(input: { state: ShiftState; view: StoreViewResult; newId: () => string }): RowContext {
  const { state, view, newId } = input;
  const { roster, gaz } = view;
  const overlay = new Map<string, string | null>();
  const key = (postId: string, hourId: string) => `${postId}\u0000${hourId}`;
  const userOf = (id: string) => state.userShiftData.find((u) => u.user.id === id);
  const addedPeople = new Map<string, string>(); // id -> name
  const createdIds = new Map<string, string>(); // "new:<name>" -> id
  const addedPosts = new Map<string, string>(); // id -> name
  const removedPosts = new Set<string>();
  const removedPeople = new Set<string>();
  const availabilityOverlay = new Map<string, boolean>(); // user, post, hour -> available
  const cellKey = (userId: string, postId: string, hourId: string) => `${userId}\u0000${postId}\u0000${hourId}`;
  const slotOfHour = (hourId: string) => gaz.slots.find((s) => s.hourIds.includes(hourId));

  const ctx: RowContext = {
    state,
    view,
    newId,
    personName: (id) => addedPeople.get(id) ?? userOf(id)?.user.name ?? gaz.people.find((p) => p.id === id)?.name ?? id,
    postName: (id) => addedPosts.get(id) ?? roster.posts.find((p) => p.id === id)?.value ?? id,
    personIdByName(name) {
      const k = name.trim().toLowerCase();
      const hit = gaz.people.find((p) => p.name.toLowerCase() === k) ?? gaz.people.find((p) => p.aliases.some((a) => a.toLowerCase() === k));
      return hit?.id ?? null;
    },
    dayLabel(hourId) {
      const w = weekdayOfHour(view, hourId);
      return w === null ? null : WEEKDAY_NAMES[w];
    },
    shiftLabel(hourId) {
      const slot = slotOfHour(hourId);
      if (slot) return /^\p{L}/u.test(slot.label) ? slot.label : slot.start;
      const hour = roster.hours.find((h) => h.id === hourId);
      return hour ? parseFlatHour(hour.value).time : hourId;
    },
    whenText: (hourId) => [ctx.dayLabel(hourId), ctx.shiftLabel(hourId)].filter(Boolean).join(" "),
    whereText: (postId, hourId) => `${ctx.postName(postId)}, ${ctx.whenText(hourId)}`,
    checkDay(day) {
      if (!day) return null;
      // a 24-hour roster is one operating day: "today" names it, any other day is one it does not have
      if (!gaz.hasDates && day.toLowerCase() === "today") return null;
      if (!gaz.hasDates) return refuse("no_days", "This roster has no days. Leave the day out, or switch to the weekly view.");
      if (weekdayOf(view, day) === null) return refuse("not_understood", "I can't tell which day that is. Name the day.");
      return null;
    },
    shiftOf(op) {
      const missing = () => refuse("no_such_shift", `There is no ${op.slot ?? op.slotId} shift.`);
      if (op.slotId) return gaz.slots.some((s) => s.id === op.slotId) ? { type: "shift", slotId: op.slotId } : missing();
      if (!op.slot) return { type: "shift", slotId: null };
      const k = op.slot.trim().toLowerCase();
      const slot = gaz.slots.find((s) => s.label.toLowerCase() === k) ?? gaz.slots.find((s) => s.aliases.some((a) => a.toLowerCase() === k));
      return slot ? { type: "shift", slotId: slot.id } : missing();
    },
    hourIds: (sel) => hourIdsFor(view, sel),
    holder(postId, hourId) {
      const k = key(postId, hourId);
      if (overlay.has(k)) return overlay.get(k)!;
      if (removedPosts.has(postId)) return null;
      const p = roster.posts.findIndex((x) => x.id === postId);
      const h = roster.hours.findIndex((x) => x.id === hourId);
      return p < 0 || h < 0 ? null : roster.assignments[p]?.[h] ?? null;
    },
    setCell(postId, hourId, userId) {
      overlay.set(key(postId, hourId), userId);
      return { kind: "set_cell", rosterId: roster.id, postId, hourId, userId };
    },
    isUnavailable(userId, postId, hourId) {
      const set = availabilityOverlay.get(cellKey(userId, postId, hourId));
      if (set !== undefined) return !set;
      const user = userOf(userId);
      const p = roster.posts.findIndex((x) => x.id === postId);
      const h = roster.hours.findIndex((x) => x.id === hourId);
      if (!user || p < 0 || h < 0) return false;
      return gridOf(user, roster)[p][h].availability === false;
    },
    setAvailability(userId, postId, hourId, available) {
      availabilityOverlay.set(cellKey(userId, postId, hourId), available);
      return { kind: "set_availability", rosterId: roster.id, userId, postId, hourId, available };
    },
    missingQualifications: (userId, postId) => missingQualifications(state, roster, userId, postId, "Unknown qualification"),
    posts: () => [...roster.posts.map((p) => p.id).filter((id) => !removedPosts.has(id)), ...addedPosts.keys()],
    isRemovedPerson: (userId) => removedPeople.has(userId),
    removedTarget(op) {
      const people = [op.personId, ...(op.persons ?? []).map((n) => ctx.personIdByName(n))];
      const person = people.find((id): id is string => !!id && removedPeople.has(id));
      if (person) return ctx.personName(person);
      const postIdByName = (name: string) => {
        const k = name.trim().toLowerCase();
        return (gaz.posts.find((p) => p.name.toLowerCase() === k) ?? gaz.posts.find((p) => p.aliases.some((a) => a.toLowerCase() === k)))?.id;
      };
      const posts = [op.postId, ...(op.posts ?? []).map(postIdByName)];
      const post = posts.find((id): id is string => !!id && removedPosts.has(id));
      return post ? ctx.postName(post) : null;
    },
    resolveCreated(op) {
      const personId = op.personId ? createdIds.get(op.personId) : undefined;
      const postId = op.postId ? createdIds.get(op.postId) : undefined;
      return personId || postId ? { ...op, ...(personId ? { personId } : {}), ...(postId ? { postId } : {}) } : op;
    },
    addPerson(name) {
      const userId = `worker-${newId()}`;
      addedPeople.set(userId, name);
      createdIds.set(`new:${name}`, userId);
      return { kind: "add_person", userId, name };
    },
    addPost(name) {
      const postId = `post-${newId()}`;
      addedPosts.set(postId, name);
      createdIds.set(`new:${name}`, postId);
      return { kind: "add_post", rosterId: roster.id, postId, name };
    },
    removePost(postId) {
      removedPosts.add(postId);
      return { kind: "remove_post", rosterId: roster.id, postId };
    },
    removePerson(userId) {
      removedPeople.add(userId);
      return { kind: "remove_person", userId };
    },
    row: (text, changes, extra = {}) => ({ id: newId(), text, tone: "normal", changes, ...extra }),
  };
  return ctx;
}
