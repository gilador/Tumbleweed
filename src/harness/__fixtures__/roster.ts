/**
 * Test fixtures built from the REAL store types (createEmptyRoster / UserShiftData), seeded with the
 * spec's English acceptance roster plus the collision names (June, Tower as a surname).
 * Synthetic names only.
 */
import { createEmptyRoster, type RosterState, type UserShiftData } from "../../models";
import { buildGazetteer, type HarnessExtras, type StoreView } from "../gazetteer";
import { englishPack } from "../lang/en";

export const PEOPLE = [
  ["p_noa", "Noa"],
  ["p_daniel", "Daniel"],
  ["p_jonathan", "Jonathan"],
  ["p_emmanuel", "Emmanuel"],
  ["p_eve", "Eve"],
  ["p_dawn", "Dawn"],
  ["p_june", "June"],
  ["p_dana", "Dana Tower"],
] as const;

export const POSTS = [
  ["post_gate", "gate"],
  ["post_tower", "tower"],
  ["post_kitchen", "kitchen"],
] as const;

/** Hours that reproduce the spec's default slot table from the store itself. */
export const TIMES = ["06:00", "12:00", "14:00", "17:00", "20:00"];

export function users(people: readonly (readonly [string, string])[] = PEOPLE): UserShiftData[] {
  return people.map(([id, name]) => ({ user: { id, name }, constraints: [], totalAssignments: 0 }));
}

/**
 * 24h roster: hours h0..h4 at TIMES, endTime 06:00. `assign` = [personId, postId, time][].
 */
export function roster24(assign: [string, string, string][] = [], posts: readonly (readonly [string, string])[] = POSTS): RosterState {
  const r = createEmptyRoster("demo", "roster-demo");
  r.posts = posts.map(([id, value]) => ({ id, value }));
  r.hours = TIMES.map((t, i) => ({ id: `h${i}`, value: t }));
  r.endTime = "06:00";
  r.assignments = r.posts.map(() => r.hours.map(() => null));
  for (const [pid, postId, time] of assign) {
    const p = r.posts.findIndex((x) => x.id === postId);
    const h = TIMES.indexOf(time);
    r.assignments[p][h] = pid;
  }
  return r;
}

/** 7d roster starting Sunday 2026-10-11: hour value "d·HH:MM", id "d<day>h<i>". */
export function roster7d(assign: [string, string, number, string][] = []): RosterState {
  const r = createEmptyRoster("week", "roster-week");
  r.scheduleMode = "7d";
  r.startDate = "2026-10-11";
  r.endTime = "06:00";
  r.posts = POSTS.map(([id, value]) => ({ id, value }));
  r.hours = [];
  for (let d = 0; d < 7; d++) TIMES.forEach((t, i) => r.hours.push({ id: `d${d}h${i}`, value: `${d}·${t}` }));
  r.assignments = r.posts.map(() => r.hours.map(() => null));
  for (const [pid, postId, dayIndex, time] of assign) {
    const p = r.posts.findIndex((x) => x.id === postId);
    const h = dayIndex * TIMES.length + TIMES.indexOf(time);
    r.assignments[p][h] = pid;
  }
  return r;
}

export function gaz(roster: RosterState = roster24(), extras: HarnessExtras = {}, people: readonly (readonly [string, string])[] = PEOPLE) {
  const store: StoreView = { roster, userShiftData: users(people) };
  return buildGazetteer(store, englishPack, extras);
}
