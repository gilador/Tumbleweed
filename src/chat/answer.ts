/**
 * Read-only answers to parser queries ("who is on the gate monday"), computed from the live state.
 * Never writes. Returns null when the question cannot be answered here.
 */
import type { QuerySpec } from "../harness/command";
import { isEligible } from "../service/qualifications";
import type { ShiftState } from "../stores/shiftStore";
import { hourIdsFor, weekdayOf, weekdayOfHour, WEEKDAY_NAMES } from "./cells";
import { missingQualifications } from "./missingQualifications";
import { gridOf, type StoreViewResult } from "./storeView";

export function answerQuery(q: QuerySpec, state: ShiftState, view: StoreViewResult): string | null {
  switch (q.kind) {
    case "assignments":
      return assignmentsAnswer(q, view);
    case "free":
      return freeAnswer(q, state, view);
    case "roster":
      return rosterAnswer(q, view);
    default:
      return null;
  }
}

const nameOf = (view: StoreViewResult, id: string) => view.gaz.people.find((p) => p.id === id)?.name ?? id;

/** "Monday morning" / "morning" for an hour of the active roster. */
function whenOf(view: StoreViewResult, hourId: string): string {
  const slot = view.gaz.slots.find((s) => s.hourIds.includes(hourId));
  const weekday = weekdayOfHour(view, hourId);
  return [weekday === null ? null : WEEKDAY_NAMES[weekday], slot?.label].filter(Boolean).join(" ");
}

/** Scope hour ids, or null when the stated day cannot be placed on this roster. */
function scopeHours(q: QuerySpec, view: StoreViewResult): string[] | null {
  if (q.day) {
    if (!view.gaz.hasDates || weekdayOf(view, q.day) === null) return null;
  }
  const ids = hourIdsFor(view, { slotId: q.slotId, day: q.day });
  if (q.slotId && !view.gaz.slots.some((s) => s.id === q.slotId)) return null;
  return ids;
}

function scopeText(q: QuerySpec, view: StoreViewResult): string {
  const day = q.day ? WEEKDAY_NAMES[weekdayOf(view, q.day)!] : null;
  const slot = q.slotId ? view.gaz.slots.find((s) => s.id === q.slotId)?.label : null;
  if (day) return ` on ${day}${slot ? ` ${slot}` : ""}`;
  return slot ? ` in the ${slot} shift` : "";
}

function assignmentsAnswer(q: QuerySpec, view: StoreViewResult): string | null {
  const hourIds = scopeHours(q, view);
  if (!hourIds) return null;
  const { roster } = view;
  const wanted = new Set(hourIds);
  const post = q.postId ? roster.posts.find((p) => p.id === q.postId) : null;
  if (q.postId && !post) return null;
  const lines: string[] = [];
  roster.hours.forEach((hour, h) => {
    if (!wanted.has(hour.id)) return;
    roster.posts.forEach((p, pi) => {
      const userId = roster.assignments[pi]?.[h];
      if (!userId || (q.postId && p.id !== q.postId) || (q.personId && userId !== q.personId)) return;
      const who = q.personId ? p.value : q.postId ? nameOf(view, userId) : `${nameOf(view, userId)} (${p.value})`;
      lines.push(`${whenOf(view, hour.id)}: ${who}`);
    });
  });
  if (lines.length) return lines.join("\n");
  const where = post ? `on ${post.value}` : "on any post";
  return q.personId
    ? `${nameOf(view, q.personId)} isn't ${post ? where : "on any shift"}${scopeText(q, view)}.`
    : `Nobody is ${where}${scopeText(q, view)}.`;
}

/**
 * Who is free in the scope: not assigned anywhere in that hour, and available (on the named post, or
 * on at least one post) with the qualifications that post requires. About one person: a yes / no line per hour.
 */
function freeAnswer(q: QuerySpec, state: ShiftState, view: StoreViewResult): string | null {
  const hourIds = scopeHours(q, view);
  if (!hourIds) return null;
  const { roster } = view;
  const postIndex = q.postId ? roster.posts.findIndex((p) => p.id === q.postId) : -1;
  if (q.postId && postIndex < 0) return null;
  const person = q.personId ? state.userShiftData.find((u) => u.user.id === q.personId) : undefined;
  if (q.personId && !person) return null;
  /** The posts asked about that the person is available for in that hour. */
  const openPosts = (u: (typeof state.userShiftData)[number], h: number) => {
    const grid = gridOf(u, roster);
    return roster.posts.filter((_, p) => (postIndex < 0 || p === postIndex) && grid[p][h].availability);
  };
  const canTake = (u: (typeof state.userShiftData)[number], h: number) => openPosts(u, h).some((p) => isEligible(u.user, p));
  const lines: string[] = [];
  roster.hours.forEach((hour, h) => {
    if (!hourIds.includes(hour.id)) return;
    const when = whenOf(view, hour.id);
    if (person) {
      const name = nameOf(view, person.user.id);
      const on = roster.posts.find((_, p) => roster.assignments[p]?.[h] === person.user.id);
      if (on) lines.push(`No, ${name} is on ${on.value} ${when}.`);
      else if (!openPosts(person, h).length) lines.push(`No, ${name} is unavailable ${when}.`);
      else if (!canTake(person, h)) {
        const missing = q.postId ? missingQualifications(state, roster, person.user.id, q.postId, "Unknown qualification") : [];
        lines.push(
          q.postId
            ? `No, ${name} is not qualified for ${roster.posts[postIndex].value} ${when}, missing: ${missing.join(", ")}.`
            : `No, ${name} is not qualified for any available post ${when}.`,
        );
      }
      else lines.push(`Yes, ${name} is free ${when}.`);
      return;
    }
    const busy = new Set(roster.assignments.map((row) => row?.[h]).filter(Boolean));
    const free = state.userShiftData.filter((u) => !busy.has(u.user.id) && canTake(u, h));
    if (free.length) lines.push(`${when}: ${free.map((u) => nameOf(view, u.user.id)).join(", ")}`);
  });
  if (lines.length) return lines.join("\n");
  return `Nobody is free${q.postId ? ` on ${roster.posts[postIndex].value}` : ""}${scopeText(q, view)}.`;
}

function rosterAnswer(q: QuerySpec, view: StoreViewResult): string | null {
  const list = (title: string, names: string[], none: string) => (names.length ? `${title}: ${names.join(", ")}.` : none);
  if (q.entity === "person") return list("People", view.gaz.people.map((p) => p.name), "There are no people on the roster.");
  if (q.entity === "post") return list("Posts", view.gaz.posts.map((p) => p.name), "There are no posts on the roster.");
  if (q.entity === "slot") return list("Shifts", view.gaz.slots.map((s) => s.label), "There are no shifts on the roster.");
  return null;
}
