/**
 * Seed ShiftState values for chat tests, built with the app's own generators.
 * Synthetic names only.
 */
import { createEmptyRoster, type RosterState, type UserShiftData } from "../../models";
import { generateDynamicHours, generateWeeklyDynamicHours, getDefaultConstraints } from "../../service/shiftManagerUtils";
import { initialLoadState, type ShiftState } from "../../stores/shiftStore";

export const SUNDAY_NOON = new Date("2026-12-06T12:00:00");

const PEOPLE = [
  ["u_noa", "Noa"],
  ["u_daniel", "Daniel"],
  ["u_jonathan", "Jonathan"],
  ["u_emmanuel", "Emmanuel"],
  ["u_eve", "Eve"],
  ["u_dawn", "Dawn"],
] as const;

const POSTS = [
  ["post_gate", "gate"],
  ["post_tower", "tower"],
  ["post_kitchen", "kitchen"],
] as const;

function finish(roster: RosterState, peopleCount: number): ShiftState {
  roster.posts = POSTS.map(([id, value]) => ({ id, value }));
  roster.assignments = roster.posts.map(() => roster.hours.map(() => null));
  const userShiftData: UserShiftData[] = PEOPLE.slice(0, peopleCount).map(([id, name]) => ({
    user: { id, name },
    constraints: getDefaultConstraints(roster.posts, roster.hours),
    totalAssignments: 0,
  }));
  return {
    ...initialLoadState,
    rosters: [roster],
    activeRosterId: roster.id,
    userShiftData,
    hasInitialized: true,
    selectedShiftCount: 3,
  };
}

/**
 * 7-day roster, 06:00 start, three shifts a day (06:00, 14:00, 22:00).
 * `assign` = [personName, postName, dayIndex, "HH:MM"][]; postName is the post's label ("gate").
 */
export function seedState7d(opts: { assign?: [personName: string, post: string, dayIndex: number, time: string][]; startDate?: string } = {}): ShiftState {
  const roster = createEmptyRoster("week", "roster-week");
  roster.scheduleMode = "7d";
  roster.startTime = "06:00";
  roster.endTime = "06:00";
  roster.startDate = opts.startDate ?? "2026-12-06";
  roster.hours = generateWeeklyDynamicHours("06:00", "06:00", POSTS.length, PEOPLE.length, 3);
  const state = finish(roster, PEOPLE.length);
  const perDay = roster.hours.length / 7;
  for (const [name, post, dayIndex, time] of opts.assign ?? []) {
    const person = PEOPLE.find(([, n]) => n === name);
    const p = roster.posts.findIndex((x) => x.id === post || x.value === post);
    const h = roster.hours.findIndex((x, i) => Math.floor(i / perDay) === dayIndex && x.value.endsWith(`·${time}`));
    if (!person || p < 0 || h < 0) throw new Error(`seedState7d: bad assignment ${name}/${post}/${dayIndex}/${time}`);
    roster.assignments[p][h] = person[0];
  }
  return state;
}

/** 24-hour roster over the same people and posts; hours from `generateDynamicHours`. */
export function seedState24(opts: { people?: number } = {}): ShiftState {
  const roster = createEmptyRoster("day", "roster-day");
  roster.startTime = "06:00";
  roster.endTime = "06:00";
  roster.hours = generateDynamicHours("06:00", "06:00", POSTS.length, PEOPLE.length, 3);
  return finish(roster, opts.people ?? PEOPLE.length);
}
