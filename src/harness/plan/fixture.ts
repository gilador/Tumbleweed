/**
 * Eval fixture (tw-fixture/0.1) -> harness Gazetteer + calendar. Lets the harness run on the same
 * roster states the reference executor and scorer v2 use. Ids are the fixture's ids; an assignment's
 * store "hour id" is `${date}|${slotId}`; weekdays are JS (0 = Sunday) inside the harness and ISO
 * (1 = Monday ... 7 = Sunday) on the wire.
 */
import type { Gazetteer } from "../gazetteer";
import { firstNameAliases } from "../gazetteer";
import type { LangPack } from "../langpack";
import { slotContaining } from "../slots";
import type { HarnessAssignment, HarnessConstraint, HarnessSlot } from "../types";
import type { EvalFixture, IsoDate, Weekday } from "./evalTypes";

export interface Calendar {
  today: IsoDate;
  /** Every date of the horizon, in order. */
  horizon: IsoDate[];
  /** JS weekday (0 = Sunday) of today. */
  todayJs: number;
  /** Weekend as JS weekdays. */
  weekendJs: number[];
  /** The date a weekday name means: the first date >= today with that weekday (else the first in the horizon). */
  dateFor(jsDay: number): IsoDate | null;
  /** Dates from today to the end of the horizon ("this week"). */
  thisWeek: IsoDate[];
}

export const jsDayOf = (iso: IsoDate): number => new Date(iso + "T00:00:00Z").getUTCDay();
export const isoWeekday = (jsDay: number): Weekday => (jsDay === 0 ? 7 : jsDay) as Weekday;
export const jsFromIso = (w: Weekday): number => (w === 7 ? 0 : w);
export function addDays(iso: IsoDate, n: number): IsoDate {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function calendarOf(fx: EvalFixture): Calendar {
  const n = fx.horizonDays ?? 7;
  const horizon = Array.from({ length: n }, (_, i) => addDays(fx.weekStart, i));
  const upcoming = horizon.filter((d) => d >= fx.today);
  return {
    today: fx.today,
    horizon,
    todayJs: jsDayOf(fx.today),
    weekendJs: fx.weekend.map(jsFromIso),
    thisWeek: upcoming.length ? upcoming : horizon,
    dateFor(js) {
      return upcoming.find((d) => jsDayOf(d) === js) ?? horizon.find((d) => jsDayOf(d) === js) ?? null;
    },
  };
}

/** Fixture slots -> harness slots. A default slot word aliases a slot only when it names it unambiguously. */
function harnessSlots(fx: EvalFixture, pack: LangPack): HarnessSlot[] {
  const timed = fx.slots.filter((s) => s.start && s.end);
  const names = new Set(fx.slots.map((s) => pack.matchKey(s.name)));
  // default word -> the fixture slots whose start falls in that word's window
  const claim = new Map<string, string[]>();
  for (const d of pack.defaultSlots) {
    if (names.has(pack.matchKey(d.label))) continue; // a slot literally has that name
    const hit = timed.filter((s) => slotContaining([{ start: d.start, end: d.end }], s.start!) !== null);
    if (hit.length === 1) claim.set(d.label, [hit[0].id]);
  }
  return fx.slots.map((s) => {
    const def = pack.defaultSlots.find((d) => pack.matchKey(d.label) === pack.matchKey(s.name));
    const extra = pack.defaultSlots.filter((d) => claim.get(d.label)?.[0] === s.id).flatMap((d) => [d.label, ...d.aliases]);
    // plural of a slot name ("lates", "earlies") means the same slot (recurring)
    const plural = /y$/.test(s.name) ? s.name.slice(0, -1) + "ies" : /s$/.test(s.name) ? null : s.name + "s";
    const aliases = [...new Set([s.name, ...(def ? def.aliases : []), ...extra, ...(plural ? [plural] : [])].filter((a) => !(names.has(pack.matchKey(a)) && pack.matchKey(a) !== pack.matchKey(s.name))))];
    return {
      id: s.id, label: s.name, aliases, start: s.start ?? "00:00", end: s.end ?? "00:00", hourIds: [], source: "store" as const, named: true,
      ...(s.start && s.end ? {} : { untimed: true }),
    };
  });
}

export function gazetteerFromFixture(fx: EvalFixture, pack: LangPack): Gazetteer {
  const extraAliases = firstNameAliases(fx.people, pack);
  const people = fx.people.map((p) => ({ id: p.id, name: p.name, aliases: [...new Set([...(p.aliases ?? []), ...(extraAliases.get(p.id) ?? [])])] }));
  const posts = fx.posts.map((p) => ({ id: p.id, name: p.name, aliases: [] }));
  const slots = harnessSlots(fx, pack);
  const assignments: HarnessAssignment[] = fx.assignments.map((a) => ({
    personId: a.personId, postId: a.postId, hourId: `${a.date}|${a.slotId}`, slotId: a.slotId, day: jsDayOf(a.date),
  }));
  const constraints: HarnessConstraint[] = [];
  for (const c of fx.constraints) {
    if (c.kind !== "unavailable") { constraints.push({ id: c.id, personId: c.personId, kind: c.kind, postIds: [...c.postIds] }); continue; }
    const slotIds: (string | undefined)[] = c.slotIds === null ? [undefined] : c.slotIds;
    const whens: { day?: number; date?: string }[] =
      "dates" in c.when ? c.when.dates.map((d) => ({ day: jsDayOf(d), date: d })) :
      "weekdays" in c.when ? c.when.weekdays.map((w) => ({ day: jsFromIso(w) })) : [{}];
    const whenKind = "dates" in c.when ? "dates" : "weekdays" in c.when ? "weekdays" : "always";
    for (const w of whens) for (const s of slotIds) {
      constraints.push({ id: c.id, personId: c.personId, kind: "unavailable", postIds: [], whenKind, ...(w.day !== undefined ? { day: w.day } : {}), ...(w.date ? { date: w.date } : {}), ...(s ? { slotId: s } : {}) });
    }
  }
  return { people, posts, slots, assignments, constraints, hasDates: true };
}

/** Date of a harness assignment cell. */
export const cellDate = (a: HarnessAssignment): IsoDate => a.hourId.split("|")[0];
