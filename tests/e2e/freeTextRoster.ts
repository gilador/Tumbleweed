/**
 * For free-text-e2e.spec.ts: a test fixture (forms contract) as a saved app state, the persisted store
 * read back in contract terms, and the state a gold response should leave.
 */
import { computeLevels, computeOpHours } from "../../src/service/shiftLevels";
import { buildOptimizationSignature } from "../../src/service/optimizationSignature";
import { parseFlatHour } from "../../src/service/weeklyScheduleUtils";
import { allowedLevels, clockOf, countForHours, hasSupportedGoal, minutesOf, resolveHours, resolveShifts, spanOf } from "../../src/chat/model/rosterSettings";
import type { Fixture, PlannerAnswer, PlannerResponse, SetHoursChange, SetShiftsChange } from "../../src/chat/model/contractTypes";
import type { PersistedShiftData } from "../../src/stores/shiftStore";

export const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const ROSTER_ID = "default-roster";

export type TestFixture = Omit<Fixture, "weekend" | "weekdays"> & Partial<Pick<Fixture, "weekend" | "weekdays">>;

type Spelled = { name?: string | string[] };
type GoldChange = { op: string; key?: string; person?: string | null; post?: string; day?: string | null; shift?: string; available?: boolean } & Spelled;
export interface GoldResponse {
  kind: PlannerResponse["kind"];
  reason?: string;
  confirmable?: boolean;
  changes?: GoldChange[];
  alternatives?: GoldResponse[];
}

export interface RunRow {
  id: string;
  set: string;
  lang: "en" | "he";
  sentence: string;
  fixture: string;
  headline: boolean;
  render: string;
  raw: string;
  response: PlannerResponse;
  continuation_answers: PlannerAnswer[] | null;
  gold: GoldResponse;
  continuation_gold: GoldResponse | null;
  gold_kind: string;
  correct: boolean;
  e2e_eligible: boolean;
  e2e_correct: boolean | null;
}

/** The app keeps the closing time of every roster; a fixture without one closes when its last shift, as long as the others, ends. */
export function closingTime(fixture: TestFixture): string {
  if (fixture.close) return fixture.close;
  const starts = fixture.shifts.map((s) => minutesOf(s.start));
  const gaps = starts.slice(1).map((s, i) => s - starts[i]);
  if (gaps.length && gaps.every((g) => g === gaps[0])) return clockOf(starts[starts.length - 1] + gaps[0]);
  return fixture.open ?? fixture.shifts[0].start;
}

function weekdayAt(startDate: string, dayIndex: number): string {
  const d = new Date(`${startDate}T00:00:00`);
  d.setDate(d.getDate() + dayIndex);
  return WEEKDAYS[d.getDay()];
}

/** `heldShifts`: the roster was seeded as already solved, else the app re-cuts its shifts on load. */
export function seedState(fixture: TestFixture): { state: PersistedShiftData; heldShifts: boolean } {
  const week = fixture.mode === "7d";
  const opening = fixture.open ?? fixture.shifts[0].start;
  const first = fixture.shifts.findIndex((s) => s.start === opening);
  const times = [...fixture.shifts.slice(first), ...fixture.shifts.slice(0, first)].map((s) => s.start);
  const hours = week
    ? Array.from({ length: 7 }, (_, d) => times.map((t, i) => ({ id: `d${d}-h${i}`, value: `${d}·${t}` }))).flat()
    : times.map((t, i) => ({ id: `hour-${i + 1}`, value: t }));
  const posts = fixture.posts.map((p) => ({ id: p.id, value: p.name }));
  const cellOf = hours.map((h) => {
    const { dayIndex, time } = parseFlatHour(h.value);
    return `${week ? weekdayAt(fixture.start_date!, dayIndex) : ""}|${time}`;
  });
  const held = new Map(fixture.assignments.map((a) => [`${a.post}|${a.day ?? ""}|${a.shift}`, a.person]));
  const closed = new Set(fixture.unavailable.map((u) => `${u.person}|${u.post}|${u.day ?? ""}|${u.shift}`));
  const assignments = posts.map((p) => cellOf.map((c) => held.get(`${p.id}|${c}`) ?? null));
  const endTime = closingTime(fixture);
  const userShiftData = fixture.people.map((person) => {
    const grid = () => posts.map((p) => hours.map((h, i) => ({ postID: p.id, hourID: h.id, availability: !closed.has(`${person.id}|${p.id}|${cellOf[i]}`) })));
    return { user: { id: person.id, name: person.name }, constraints: grid(), constraintsByRoster: { [ROSTER_ID]: grid() }, totalAssignments: 0 };
  });
  const roster = {
    id: ROSTER_ID,
    name: "",
    posts,
    hours,
    assignments,
    manuallyEditedSlots: {},
    customCellDisplayNames: {},
    scheduleMode: fixture.mode,
    startTime: opening,
    endTime,
    startDate: week ? fixture.start_date : null,
    cachedWeeklyState: null,
  };
  const level = computeLevels(computeOpHours(opening, endTime), posts.length, userShiftData.length).find((l) => l.shifts === times.length);
  // useLevels re-cuts a 24-hour roster without assignments when its staff cannot cover its shifts, unless it is marked solved
  const heldShifts = !week && !fixture.assignments.length && !level?.feasible;
  const state: PersistedShiftData = {
    rosters: [roster],
    activeRosterId: ROSTER_ID,
    userShiftData,
    hasInitialized: true,
    selectedShiftCount: times.length,
    ...(heldShifts ? { optimizationSignature: buildOptimizationSignature({ ...roster, userShiftData, selectedShiftCount: times.length, rosterId: ROSTER_ID }) } : {}),
  };
  return { state, heldShifts };
}

/** A roster in contract terms. Cells are "post|day|start", closed cells "person|post|day|start" (day "" on a 24-hour roster). */
export interface RosterView {
  mode: string;
  startDate: string | null;
  people: Record<string, string>;
  posts: Record<string, string>;
  cells: Record<string, string>;
  closed: string[];
  starts: string[];
  start: string;
  end: string;
}

export function viewOfFixture(fixture: TestFixture): RosterView {
  const opening = fixture.open ?? fixture.shifts[0].start;
  return {
    mode: fixture.mode,
    startDate: fixture.mode === "7d" ? fixture.start_date : null,
    people: Object.fromEntries(fixture.people.map((p) => [p.id, p.name])),
    posts: Object.fromEntries(fixture.posts.map((p) => [p.id, p.name])),
    cells: Object.fromEntries(fixture.assignments.map((a) => [`${a.post}|${a.day ?? ""}|${a.shift}`, a.person])),
    closed: [...new Set(fixture.unavailable.map((u) => `${u.person}|${u.post}|${u.day ?? ""}|${u.shift}`))].sort(),
    starts: fixture.shifts.map((s) => s.start).sort(),
    start: opening,
    end: closingTime(fixture),
  };
}

/** `gridsDisagree`: people whose two stored availability grids (the shown one and the roster's own) differ. */
export function viewOfStore(state: PersistedShiftData): { view: RosterView; gridsDisagree: string[] } {
  const roster = state.rosters.find((r) => r.id === state.activeRosterId) ?? state.rosters[0];
  const week = roster.scheduleMode === "7d";
  const cellOf = roster.hours.map((h) => {
    const { dayIndex, time } = parseFlatHour(h.value);
    return `${week && roster.startDate ? weekdayAt(roster.startDate, dayIndex) : ""}|${time}`;
  });
  const cells: Record<string, string> = {};
  roster.posts.forEach((p, pi) =>
    cellOf.forEach((c, hi) => {
      const who = roster.assignments[pi]?.[hi];
      if (who) cells[`${p.id}|${c}`] = who;
    }),
  );
  const closed: string[] = [];
  const gridsDisagree: string[] = [];
  for (const u of state.userShiftData) {
    const closedIn = (grid: typeof u.constraints | undefined) =>
      roster.posts.flatMap((p, pi) => cellOf.flatMap((c, hi) => (grid?.[pi]?.[hi]?.availability === false ? [`${u.user.id}|${p.id}|${c}`] : [])));
    const shown = closedIn(u.constraints);
    closed.push(...shown);
    const own = u.constraintsByRoster?.[roster.id];
    if (own && JSON.stringify(closedIn(own)) !== JSON.stringify(shown)) gridsDisagree.push(u.user.id);
  }
  return {
    view: {
      mode: roster.scheduleMode,
      startDate: week ? roster.startDate : null,
      people: Object.fromEntries(state.userShiftData.map((u) => [u.user.id, u.user.name])),
      posts: Object.fromEntries(roster.posts.map((p) => [p.id, p.value])),
      cells,
      closed: closed.sort(),
      starts: [...new Set(roster.hours.map((h) => parseFlatHour(h.value).time))].sort(),
      start: roster.startTime,
      end: roster.endTime,
    },
    gridsDisagree,
  };
}

/** Differences between two views, as short lines; empty when equal. */
export function viewDiff(want: RosterView, got: RosterView): string[] {
  const out: string[] = [];
  for (const k of ["mode", "startDate", "start", "end"] as const) if (want[k] !== got[k]) out.push(`${k}: want ${want[k]}, got ${got[k]}`);
  if (want.starts.join() !== got.starts.join()) out.push(`shifts: want ${want.starts.join()}, got ${got.starts.join()}`);
  for (const k of ["people", "posts", "cells"] as const) {
    for (const id of new Set([...Object.keys(want[k]), ...Object.keys(got[k])])) {
      if (want[k][id] !== got[k][id]) out.push(`${k} ${id}: want ${want[k][id] ?? "(none)"}, got ${got[k][id] ?? "(none)"}`);
    }
  }
  const [w, g] = [new Set(want.closed), new Set(got.closed)];
  for (const c of w) if (!g.has(c)) out.push(`unavailable missing: ${c}`);
  for (const c of g) if (!w.has(c)) out.push(`unavailable extra: ${c}`);
  return out;
}

// ------------------------------------------------------------------ the state a gold card should leave

export interface Expected {
  view: RosterView;
  /** Accepted names of what the card creates or renames: "people" / "posts" -> id or new: key -> spellings. */
  names: Record<"people" | "posts", Record<string, string[]>>;
  /** Set when not every part of the result can be derived from the gold; says what is compared. */
  loose: string | null;
  fill: boolean;
  /** The app has to ask something the gold does not answer (looser / tighter). */
  appAsks: boolean;
}

const spellings = (name: string | string[] | undefined): string[] => (Array.isArray(name) ? name : [name ?? ""]);

export function expectedAfter(before: RosterView, gold: GoldResponse): Expected {
  const v: RosterView = { ...before, people: { ...before.people }, posts: { ...before.posts }, cells: { ...before.cells }, starts: [...before.starts] };
  const names: Expected["names"] = { people: {}, posts: {} };
  const closed = new Set(before.closed);
  const changes = gold.changes ?? [];
  const drop = (test: (parts: string[]) => boolean) => {
    for (const c of closed) if (test(c.split("|"))) closed.delete(c);
  };
  // creations and removals first: the planner lists the cells as the whole card leaves them
  for (const c of changes) {
    switch (c.op) {
      case "clear_roster":
        v.cells = {};
        break;
      case "add_person":
      case "rename_person": {
        const id = c.op === "add_person" ? c.key! : c.person!;
        names.people[id] = spellings(c.name);
        v.people[id] = names.people[id][0];
        break;
      }
      case "add_post":
      case "rename_post": {
        const id = c.op === "add_post" ? c.key! : c.post!;
        names.posts[id] = spellings(c.name);
        v.posts[id] = names.posts[id][0];
        break;
      }
      case "remove_person":
        delete v.people[c.person!];
        for (const [cell, who] of Object.entries(v.cells)) if (who === c.person) delete v.cells[cell];
        drop(([person]) => person === c.person);
        break;
      case "remove_post":
        delete v.posts[c.post!];
        for (const cell of Object.keys(v.cells)) if (cell.split("|")[0] === c.post) delete v.cells[cell];
        drop(([, post]) => post === c.post);
        break;
    }
  }
  const loose: string[] = [];
  let [fill, appAsks] = [false, false];
  for (const c of changes) {
    const cell = `${c.post}|${c.day ?? ""}|${c.shift}`;
    if (c.op === "set_cell") {
      if (c.person) v.cells[cell] = c.person;
      else delete v.cells[cell];
    } else if (c.op === "set_availability") {
      if (c.available) closed.delete(`${c.person}|${cell}`);
      else closed.add(`${c.person}|${cell}`);
    }
  }
  v.closed = [...closed].sort();
  for (const c of changes) {
    if (c.op === "fill_roster") {
      fill = true;
      loose.push("fill_roster: every cell is held, by someone available there; people, posts, availability and shifts as expected");
    } else if (c.op === "set_hours" || c.op === "set_shifts") {
      loose.push(`${c.op}: hours and shift starts against the app's own reading of the gold goal (rosterSettings.ts), assignments kept by position or cleared, unavailable cells by position or, with another number of shifts, on every new shift that overlaps the old one`);
      const next = layoutAfter(v, c as unknown as SetHoursChange | SetShiftsChange);
      if (next === "ask") appAsks = true;
      else if (next) recutView(v, next);
    }
  }
  return { view: v, names, loose: loose.length ? loose.join("; ") : null, fill, appAsks };
}

interface NextLayout {
  start: string;
  end: string;
  shifts: number;
}

/** null: the goal changes nothing on this roster (the app says so). */
function layoutAfter(v: RosterView, change: SetHoursChange | SetShiftsChange): NextLayout | "ask" | null {
  const [posts, staff, current] = [Object.keys(v.posts).length, Object.keys(v.people).length, v.starts.length];
  if (change.op === "set_hours") {
    const hours = resolveHours({ start: v.start, end: v.end }, change);
    if (!hours.ok) return null;
    const shifts = countForHours(allowedLevels(hours.start, hours.end, posts, staff), current);
    return shifts === null ? null : { start: hours.start, end: hours.end, shifts };
  }
  if (!hasSupportedGoal(change)) return null;
  const span = spanOf(v.start, v.end);
  const levels = allowedLevels(v.start, v.end, posts, staff);
  const outcome = resolveShifts({ levels, current, posts, staff, days: v.mode === "7d" ? 7 : 1, all: computeLevels(span / 60, posts, staff), span }, change);
  if (outcome.kind === "ask") return "ask";
  return outcome.kind === "set" ? { start: v.start, end: v.end, shifts: outcome.shifts } : null;
}

function recutView(v: RosterView, next: NextLayout) {
  const inOrder = (starts: string[], opening: string) => {
    const from = (t: string) => (minutesOf(t) - minutesOf(opening) + 24 * 60) % (24 * 60);
    return [...starts].sort((a, b) => from(a) - from(b));
  };
  const old = inOrder(v.starts, v.start);
  const length = spanOf(next.start, next.end) / next.shifts;
  const starts = Array.from({ length: next.shifts }, (_, i) => clockOf(minutesOf(next.start) + i * length));
  const kept = next.shifts === old.length;
  v.cells = kept
    ? Object.fromEntries(
        Object.entries(v.cells).map(([cell, who]) => {
          const [post, day, start] = cell.split("|");
          return [`${post}|${day}|${starts[old.indexOf(start)]}`, who];
        }),
      )
    : {};
  const day = 24 * 60;
  const at = (t: string, opening: string) => minutesOf(opening) + ((minutesOf(t) - minutesOf(opening) + day) % day);
  const oldEnd = minutesOf(v.start) + spanOf(v.start, v.end);
  const overlapping = (start: string) => {
    const i = old.indexOf(start);
    const [from, to] = [at(start, v.start), i + 1 < old.length ? at(old[i + 1], v.start) : oldEnd];
    return starts.filter((_, n) => {
      const begins = minutesOf(next.start) + n * length;
      return begins < to && begins + length > from;
    });
  };
  v.closed = [
    ...new Set(
      v.closed.flatMap((c) => {
        const [person, post, weekday, start] = c.split("|");
        return (kept ? [starts[old.indexOf(start)]] : overlapping(start)).map((s) => `${person}|${post}|${weekday}|${s}`);
      }),
    ),
  ].sort();
  Object.assign(v, { start: next.start, end: next.end, starts: [...starts].sort() });
}

/** What is wrong with `got` as the result of a gold card; empty when it is that result. */
export function expectedDiff(want: Expected, before: RosterView, got: RosterView): string[] {
  const out: string[] = [];
  // app-made ids -> the gold's new: keys, by accepted name
  const ids = new Map<string, string>();
  for (const kind of ["people", "posts"] as const) {
    for (const [key, accepted] of Object.entries(want.names[kind])) {
      if (!key.startsWith("new:")) continue;
      const id = Object.keys(got[kind]).find((x) => !(x in before[kind]) && !ids.has(x) && accepted.includes(got[kind][x]));
      if (id) ids.set(id, key);
    }
  }
  const idOf = (x: string) => ids.get(x) ?? x;
  const named = (kind: "people" | "posts") =>
    Object.fromEntries(
      Object.entries(got[kind]).map(([id, name]) => {
        const key = idOf(id);
        return [key, want.names[kind][key]?.includes(name) ? want.view[kind][key] : name];
      }),
    );
  const mapped: RosterView = {
    ...got,
    people: named("people"),
    posts: named("posts"),
    cells: Object.fromEntries(
      Object.entries(got.cells).map(([cell, who]) => {
        const [post, ...rest] = cell.split("|");
        return [[idOf(post), ...rest].join("|"), idOf(who)];
      }),
    ),
    closed: got.closed
      .map((c) => {
        const [person, post, ...rest] = c.split("|");
        return [idOf(person), idOf(post), ...rest].join("|");
      })
      .sort(),
  };
  const target: RosterView = { ...want.view };
  if (want.fill) {
    target.cells = mapped.cells;
    const days = mapped.mode === "7d" ? WEEKDAYS : [""];
    const shut = new Set(mapped.closed);
    for (const post of Object.keys(mapped.posts))
      for (const day of days)
        for (const start of mapped.starts) {
          const who = mapped.cells[`${post}|${day}|${start}`];
          if (!who) out.push(`not filled: ${post}|${day}|${start}`);
          else if (shut.has(`${who}|${post}|${day}|${start}`)) out.push(`filled with an unavailable person: ${post}|${day}|${start} ${who}`);
        }
  }
  return [...out, ...viewDiff(target, mapped)];
}
