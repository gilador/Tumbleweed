/**
 * Turns live app state into the parser's view of it (gazetteer + availability rules),
 * and fingerprints the state so a card can detect that it went stale.
 */
import type { Constraint, RosterState, UserShiftData } from "../models";
import { getDayOfWeek } from "../service/dayLabelUtils";
import { parseFlatHour } from "../service/weeklyScheduleUtils";
import { getActiveRosterFromState, type ShiftState } from "../stores/shiftStore";
import { buildGazetteer, slotsFromStore, type Gazetteer } from "../harness/gazetteer";
import { englishPack } from "../harness/lang/en";
import type { HarnessConstraint, HarnessSlot } from "../harness/types";

export interface StoreViewResult {
  gaz: Gazetteer;
  roster: RosterState;
  today: number | null;
}

/** Full `[post][hour]` availability grid of the active roster; missing cells are available. */
export function gridOf(user: UserShiftData, roster: RosterState): Constraint[][] {
  return roster.posts.map((post, p) =>
    roster.hours.map((hour, h) => user.constraints?.[p]?.[h] ?? { postID: post.id, hourID: hour.id, availability: true }),
  );
}

export function constraintsFromGrid(state: ShiftState, roster: RosterState, slots: HarnessSlot[]): HarnessConstraint[] {
  const out: HarnessConstraint[] = [];
  if (!roster.posts.length || !roster.hours.length) return out;
  const hasDates = roster.scheduleMode === "7d" && !!roster.startDate;
  const dayOfHour = roster.hours.map((h) => parseFlatHour(h.value).dayIndex);
  const dayIndices = [...new Set(dayOfHour)];
  for (const user of state.userShiftData) {
    const grid = gridOf(user, roster);
    const denied = (p: number, h: number) => !grid[p][h].availability;
    const allPosts = (hs: number[]) => hs.length > 0 && roster.posts.every((_, p) => hs.every((h) => denied(p, h)));
    const id = (kind: string, key: string | number) => `grid:${user.user.id}:${kind}:${key}`;
    const personId = user.user.id;

    roster.posts.forEach((post, p) => {
      if (roster.hours.every((_, h) => denied(p, h))) {
        out.push({ id: id("post_deny", post.id), personId, kind: "post_deny", postIds: [post.id] });
      }
    });
    if (hasDates) {
      for (const d of dayIndices) {
        const hs = roster.hours.flatMap((_, h) => (dayOfHour[h] === d ? [h] : []));
        if (allPosts(hs)) {
          const day = getDayOfWeek(roster.startDate!, d);
          out.push({ id: id("unavailable", `day${day}`), personId, kind: "unavailable", postIds: [], day });
        }
      }
    }
    for (const slot of slots) {
      const hs = slot.hourIds.flatMap((hid) => {
        const h = roster.hours.findIndex((x) => x.id === hid);
        return h < 0 ? [] : [h];
      });
      if (allPosts(hs)) {
        out.push({ id: id("unavailable", slot.id), personId, kind: "unavailable", postIds: [], slotId: slot.id });
      }
    }
  }
  return out;
}

export function viewOf(state: ShiftState, now: Date): StoreViewResult {
  const roster = getActiveRosterFromState(state);
  const slots = slotsFromStore(roster, englishPack);
  const gaz = buildGazetteer(
    { roster, userShiftData: state.userShiftData },
    englishPack,
    { constraints: constraintsFromGrid(state, roster, slots) },
  );
  return { gaz, roster, today: todayIndex(roster, now) };
}

function todayIndex(roster: RosterState, now: Date): number | null {
  if (roster.scheduleMode !== "7d" || !roster.startDate) return null;
  const start = new Date(roster.startDate + "T00:00:00");
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const offset = Math.round((day.getTime() - start.getTime()) / 86400000);
  return offset >= 0 && offset <= 6 ? now.getDay() : null;
}

const cells = (grid: Constraint[][] | undefined) => (grid ?? []).map((row) => row.map((c) => (c.availability ? 1 : 0)).join("")).join("/");

/**
 * Changes with people, the active roster, any roster's posts, hours, assignments, availability,
 * schedule mode, start date or operating hours, and the selected shift count and optimisation
 * signature (which decide a re-cut). Also with people's qualifications and posts' requirements,
 * added only where there are any. Ignores sync state.
 */
export function fingerprint(state: ShiftState): string {
  return JSON.stringify([
    state.activeRosterId,
    state.selectedShiftCount ?? null,
    state.optimizationSignature ?? null,
    state.rosters.map((r) => [
      r.id,
      r.scheduleMode ?? null,
      r.startDate ?? null,
      r.startTime ?? null,
      r.endTime ?? null,
      r.posts.map((p) => [p.id, p.value, ...(p.requirements ?? []).map((q) => [q.qualificationId, q.level])]),
      r.hours.map((h) => [h.id, h.value]),
      r.assignments,
    ]),
    state.userShiftData.map((u) => [
      u.user.id,
      u.user.name,
      cells(u.constraints),
      Object.entries(u.constraintsByRoster ?? {}).map(([rid, g]) => [rid, cells(g)]),
      ...(u.user.qualificationIds ?? []),
    ]),
  ]);
}
