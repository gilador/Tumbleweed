/**
 * Gazetteer over the store's REAL people, posts and slots (spec: phase 1).
 *
 * Mapping onto the existing store (packages/core/src/models, stores/shiftStore.ts):
 *   people      <- UserShiftData[].user {id, name}
 *   posts       <- RosterState.posts: UniqueString {id, value}
 *   slots       <- RosterState.hours: UniqueString {id, value "HH:MM" | "d·HH:MM"} grouped by time of day.
 *                  The store has no slot label, no explicit end and no aliases (GAP): label comes from
 *                  the LangPack's default slot words by start time, end = next hour's start (or
 *                  roster.endTime for the last one). If the store has no hours, the spec's default
 *                  table is used.
 *   assignments <- RosterState.assignments[postIndex][hourIndex] = userId | null
 *   days        <- 7d mode only: hour dayIndex + RosterState.startDate -> weekday (getDayOfWeek).
 *   constraints <- the store only has a per-user availability grid constraints[post][hour]; rule-level
 *                  unavailable / post_allow / post_deny (GAP) are HarnessConstraint, passed in.
 */
import type { RosterState, UserShiftData } from "../models";
import { getDayOfWeek } from "../service/dayLabelUtils";
import { parseFlatHour } from "../service/weeklyScheduleUtils";
import type { LangPack } from "./langpack";
import { slotContaining } from "./slots";
import type { GazPerson, GazPost, HarnessAssignment, HarnessConstraint, HarnessSlot } from "./types";

export interface Gazetteer {
  people: GazPerson[];
  posts: GazPost[];
  slots: HarnessSlot[];
  assignments: HarnessAssignment[];
  constraints: HarnessConstraint[];
  /** True when the store has real dates (7d mode with a startDate), so days map to cells. */
  hasDates: boolean;
}

export interface StoreView {
  roster: Pick<RosterState, "posts" | "hours" | "assignments" | "scheduleMode" | "startDate" | "endTime">;
  userShiftData: Pick<UserShiftData, "user">[];
}

export interface HarnessExtras {
  /** Slots added through the chat (store has no slot entity with a label). */
  slots?: HarnessSlot[];
  /** Rule-level constraints (store has no such model). */
  constraints?: HarnessConstraint[];
}

export function firstNameAliases(people: { id: string; name: string }[], pack: LangPack): Map<string, string[]> {
  const firsts = new Map<string, string[]>();
  for (const p of people) {
    const parts = p.name.trim().split(/\s+/);
    if (parts.length < 2) continue;
    const k = pack.matchKey(parts[0]);
    firsts.set(k, [...(firsts.get(k) ?? []), p.id]);
  }
  const full = new Set(people.map((p) => pack.matchKey(p.name)));
  const out = new Map<string, string[]>();
  for (const p of people) {
    const parts = p.name.trim().split(/\s+/);
    if (parts.length < 2) continue;
    const k = pack.matchKey(parts[0]);
    // only a unique first name that is not someone else's full name
    if (firsts.get(k)?.length === 1 && !full.has(k)) out.set(p.id, [parts[0]]);
  }
  return out;
}

export function slotsFromStore(roster: StoreView["roster"], pack: LangPack): HarnessSlot[] {
  const hours = roster.hours ?? [];
  if (!hours.length) {
    return pack.defaultSlots.map((d) => ({
      id: `slot:${d.label}`, label: d.label, aliases: [...d.aliases], start: d.start, end: d.end, hourIds: [], source: "default" as const,
    }));
  }
  // group by time of day (7d mode repeats the same times for 7 days)
  const byTime = new Map<string, string[]>();
  for (const h of hours) {
    const { time } = parseFlatHour(h.value);
    byTime.set(time, [...(byTime.get(time) ?? []), h.id]);
  }
  // keep the store's order (an overnight operating day runs 20:00, 00:00, 04:00: not sortable)
  const times = [...byTime.keys()];
  const raw = times.map((time, i) => ({ time, end: times[i + 1] ?? roster.endTime ?? time }));
  // label by the default slot window containing the start; unique labels only
  const labelOf = raw.map((r) => slotContaining(pack.defaultSlots.map((d) => ({ ...d })), r.time)?.label ?? null);
  const count = new Map<string, number>();
  labelOf.forEach((l) => l && count.set(l, (count.get(l) ?? 0) + 1));
  return raw.map((r, i) => {
    const word = labelOf[i];
    const unique = word && count.get(word) === 1;
    const def = pack.defaultSlots.find((d) => d.label === word);
    return {
      id: `slot@${r.time}`,
      label: unique ? word! : `${r.time}–${r.end}`,
      aliases: [...(unique && def ? def.aliases : []), r.time],
      start: r.time,
      end: r.end,
      hourIds: byTime.get(r.time)!,
      source: "store" as const,
    };
  });
}

export function buildGazetteer(store: StoreView, pack: LangPack, extras: HarnessExtras = {}): Gazetteer {
  const users = store.userShiftData.map((u) => u.user);
  const aliases = firstNameAliases(users, pack);
  const people: GazPerson[] = users.map((u) => ({ id: u.id, name: u.name, aliases: aliases.get(u.id) ?? [] }));
  const posts: GazPost[] = (store.roster.posts ?? []).map((p) => ({ id: p.id, name: p.value, aliases: [] }));
  const slots = [...slotsFromStore(store.roster, pack), ...(extras.slots ?? [])];
  const hasDates = store.roster.scheduleMode === "7d" && !!store.roster.startDate;

  const hourSlot = new Map<string, string>();
  for (const s of slots) for (const h of s.hourIds) hourSlot.set(h, s.id);
  const assignments: HarnessAssignment[] = [];
  const hours = store.roster.hours ?? [];
  (store.roster.assignments ?? []).forEach((row, p) =>
    (row ?? []).forEach((userId, h) => {
      if (!userId || !store.roster.posts[p] || !hours[h]) return;
      const { dayIndex } = parseFlatHour(hours[h].value);
      assignments.push({
        personId: userId,
        postId: store.roster.posts[p].id,
        hourId: hours[h].id,
        slotId: hourSlot.get(hours[h].id) ?? null,
        day: hasDates ? getDayOfWeek(store.roster.startDate!, dayIndex) : null,
      });
    }),
  );
  return { people, posts, slots, assignments, constraints: [...(extras.constraints ?? [])], hasDates };
}

/** Every assignment and constraint that refers to an entity (what a remove card must list). */
export function dependentsOf(gaz: Gazetteer, ref: { kind: "person" | "post" | "slot"; id: string }) {
  const assignments = gaz.assignments.filter((a) =>
    ref.kind === "person" ? a.personId === ref.id : ref.kind === "post" ? a.postId === ref.id : a.slotId === ref.id,
  );
  const constraints = gaz.constraints.filter((c) =>
    ref.kind === "person" ? c.personId === ref.id : ref.kind === "post" ? c.postIds.includes(ref.id) : c.slotId === ref.id,
  );
  return { assignments, constraints };
}
