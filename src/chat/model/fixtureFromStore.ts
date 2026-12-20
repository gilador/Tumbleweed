/**
 * The live store (active roster) as a forms-contract `Fixture`, plus the maps back from fixture
 * cells to the app's hour ids and labels. Pure: reads the state, never writes.
 *
 * Days: a 7-day roster's hour belongs to the operating day of its `dayIndex` (as the app's grid and
 * the rules path show it), named by the weekday of `startDate + dayIndex`. A 24-hour roster has no
 * days (`day: null`).
 * Shifts: one per distinct start time, labelled with the word the app shows for it (the same
 * `slotsFromStore` labelling the rules path uses) or null when the app shows a time range. The
 * contract wants starts in increasing clock order, so an operating day that runs past midnight
 * (06:00, 12:00, 18:00, 00:00) is listed sorted (00:00 first); its 00:00 cell keeps the operating
 * day the app gives it ("Sunday 00:00" is the app's Sunday-night shift). `open` keeps the app's own order
 * for position words: the start of the first shift of the operating day, as the app lists and shows it.
 */
import type { RosterState } from "../../models";
import { getDayOfWeek } from "../../service/dayLabelUtils";
import { parseFlatHour } from "../../service/weeklyScheduleUtils";
import { getActiveRosterFromState, type ShiftState } from "../../stores/shiftStore";
import { slotsFromStore } from "../../harness/gazetteer";
import { englishPack } from "../../harness/lang/en";
import { gridOf } from "../storeView";
import type { Fixture, FixtureShift } from "./contractTypes";

export const FIXTURE_WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;

export interface FixtureMaps {
  rosterId: string;
  /**
   * False when the active roster cannot carry shifts: no hours, no people, no posts, or a 7-day
   * roster without a start date. Only adding people and posts works then (as the rules path).
   */
  usable: boolean;
  /** The hour id of a fixture cell, or null when the roster has no such cell. */
  hourOf(day: string | null, shift: string): string | null;
  /** The fixture cell of an hour id, or null for an unknown hour. */
  cellOf(hourId: string): { day: string | null; shift: string } | null;
  /** Fixture days in roster order (`[null]` on a 24-hour roster). */
  days: (string | null)[];
  /** Fixture shift starts in fixture order. */
  shifts: string[];
}

export interface StoreFixture {
  fixture: Fixture;
  maps: FixtureMaps;
}

const pad = (n: number) => String(n).padStart(2, "0");
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const validClock = (t: string | undefined): t is string => !!t && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(t);
const key = (day: string | null, shift: string) => `${day ?? ""}\u0000${shift}`;

/** Weekend days (0 = Sunday): the same source the rules parser uses (the language pack's; Friday and Saturday). */
export function weekendDays(): readonly number[] {
  return englishPack.cmd?.weekendDays ?? [5, 6];
}

type ShiftRoster = Pick<RosterState, "hours" | "posts" | "assignments" | "scheduleMode" | "startDate" | "endTime">;

/**
 * The shifts the app shows for a roster, sorted by clock (one per start time, with its word label or
 * null), and the start of the first one in the app's own order: `slotsFromStore` keeps the order of
 * `roster.hours`, which the app generates from the roster's start time onwards (generateDynamicHours)
 * and shows in that order, so its first slot opens the operating day (20:00 for 20:00, 00:00, 04:00).
 */
function storeShifts(roster: ShiftRoster): { shifts: FixtureShift[]; opening: string | undefined } {
  const slots = slotsFromStore(roster, englishPack);
  const out = slots.map((s) => ({ label: /^\p{L}/u.test(s.label) ? s.label : null, start: s.start }));
  const opening = slots[0]?.start;
  return { shifts: out.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0)), opening };
}

/** The shifts the app shows for a roster: one per start time, with its word label or null. */
export function shiftsOf(roster: ShiftRoster): FixtureShift[] {
  return storeShifts(roster).shifts;
}

const clockMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/**
 * The planner's rule for `open` with `close` (contract v1.6, "The operating day"): going round the clock
 * from `open` every other start comes before `close`; a `close` equal to `open` is a day that never closes.
 */
export function openFitsClose(starts: string[], open: string, close: string | undefined): boolean {
  if (!close || close === open) return true;
  const ahead = (t: string) => (clockMinutes(t) - clockMinutes(open) + 24 * 60) % (24 * 60);
  return starts.every((s) => s === open || ahead(s) < ahead(close));
}

export function fixtureFromStore(state: ShiftState, now: Date): StoreFixture {
  const roster = getActiveRosterFromState(state);
  const weekend = weekendDays();
  const hasDates = roster.scheduleMode === "7d" && !!roster.startDate;
  const usable = roster.hours.length > 0 && roster.posts.length > 0 && state.userShiftData.length > 0 && (roster.scheduleMode !== "7d" || hasDates);
  const mode: Fixture["mode"] = hasDates ? "7d" : "24h";

  const { shifts, opening } = storeShifts(roster);
  const close = validClock(roster.endTime) ? roster.endTime : undefined;
  const starts = shifts.map((s) => s.start);
  // the app's first shift opens the day; when the stored closing time does not fit it (hours edited
  // apart from the closing time, or the default slots of a roster with no hours), `open` is left out and
  // the planner derives the opening from `close`, as before version 1.6, so the fixture stays valid
  const open = opening && validClock(opening) && starts.includes(opening) && openFitsClose(starts, opening, close) ? opening : undefined;
  const toCell = new Map<string, { day: string | null; shift: string }>();
  const toHour = new Map<string, string>();
  const days: (string | null)[] = [];
  for (const hour of roster.hours) {
    const { dayIndex, time } = parseFlatHour(hour.value);
    const day = hasDates ? FIXTURE_WEEKDAYS[getDayOfWeek(roster.startDate!, dayIndex)] : null;
    if (!days.includes(day)) days.push(day);
    toCell.set(hour.id, { day, shift: time });
    // a 7-day roster stored without dates repeats the same times every day: the first one wins
    if (!toHour.has(key(day, time))) toHour.set(key(day, time), hour.id);
  }
  if (!days.length) days.push(mode === "7d" ? "sunday" : null);

  const people = state.userShiftData.map((u) => ({ id: u.user.id, name: u.user.name }));
  const personIds = new Set(people.map((p) => p.id));
  const posts = roster.posts.map((p) => ({ id: p.id, name: p.value }));

  const assignments: Fixture["assignments"] = [];
  roster.hours.forEach((hour, h) => {
    const cell = toCell.get(hour.id)!;
    roster.posts.forEach((post, p) => {
      const who = roster.assignments[p]?.[h];
      // a cell still naming a removed person is not a holding the planner could know about
      if (who && personIds.has(who)) assignments.push({ post: post.id, day: cell.day, shift: cell.shift, person: who });
    });
  });

  const unavailable: Fixture["unavailable"] = [];
  for (const user of state.userShiftData) {
    if (!roster.posts.length || !roster.hours.length) break;
    const grid = gridOf(user, roster);
    roster.hours.forEach((hour, h) => {
      const cell = toCell.get(hour.id)!;
      roster.posts.forEach((post, p) => {
        if (grid[p]?.[h] && !grid[p][h].availability) unavailable.push({ person: user.user.id, post: post.id, day: cell.day, shift: cell.shift });
      });
    });
  }

  const fixture: Fixture = {
    mode,
    start_date: hasDates ? roster.startDate : null,
    today: isoDate(now),
    weekend: weekend.map((d) => FIXTURE_WEEKDAYS[d]),
    weekdays: FIXTURE_WEEKDAYS.filter((_, i) => !weekend.includes(i)),
    // the closing time ends the day's last shift (a 08:00-18:00 roster's 15:30 shift ends at 18:00)
    ...(close ? { close } : {}),
    // the start of the app's operating day: position words (first, last) count from it
    ...(open ? { open } : {}),
    shifts,
    people,
    posts,
    assignments,
    unavailable,
  };
  const maps: FixtureMaps = {
    rosterId: roster.id,
    usable,
    hourOf: (day, shift) => toHour.get(key(mode === "7d" ? day?.toLowerCase() ?? null : null, shift)) ?? null,
    cellOf: (hourId) => toCell.get(hourId) ?? null,
    days,
    shifts: shifts.map((s) => s.start),
  };
  return { fixture, maps };
}
