/**
 * The find-schedule button's day-by-day writes (dayByDayWrites.ts). How a run uses them:
 * findScheduleRun.test.ts.
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import { DayByDayWrites } from "../dayByDayWrites";
import { updateRosterById, type ShiftState } from "../../stores/shiftStore";
import type { RosterState, UserShiftData } from "../../models";

const PEOPLE = 3;
const users = Array.from({ length: PEOPLE }, (_, u) => ({ user: { id: `id${u}`, name: `N${u}` }, constraints: [], totalAssignments: 0 })) as unknown as UserShiftData[];

function state(assignments: (string | null)[][], names: Record<string, string> = {}): ShiftState {
  const roster = {
    id: "r1",
    name: "R",
    posts: [{ id: "p0", value: "A" }],
    hours: Array.from({ length: 4 }, (_, h) => ({ id: `h${h}`, value: `${Math.floor(h / 2)}·0${h % 2}:00` })),
    assignments,
    customCellDisplayNames: names,
  } as unknown as RosterState;
  return {
    rosters: [roster],
    activeRosterId: "r1",
    userShiftData: users,
    syncStatus: "synced",
    optimizationSignature: "saved",
    optimizationFailed: false,
  } as unknown as ShiftState;
}

/** 1 post x shifts, person index per shift -> posts x shifts x people */
const part = (...who: number[]) => [who.map((w) => Array.from({ length: PEOPLE }, (_, u) => u === w))];
const cells = (s: ShiftState) => s.rosters[0].assignments;

describe("DayByDayWrites", () => {
  it("writes each solved day into its cells and leaves the others", () => {
    const before = state([["old0", "old1", "old2", "old3"]]);
    const w = new DayByDayWrites(before);
    const s1 = w.writeDays(before, "r1", 0, 2, part(2, 0));
    expect(cells(s1)).toEqual([["id2", "id0", "old2", "old3"]]);
    const s2 = w.writeDays(s1, "r1", 2, 4, part(1, 2));
    expect(cells(s2)).toEqual([["id2", "id0", "id1", "id2"]]);
    expect(w.stale).toBe(false);
    expect(w.owns(s2, "r1")).toBe(true);
  });

  it("never touches the optimal mark while it writes", () => {
    const before = state([[null, null, null, null]]);
    const w = new DayByDayWrites(before);
    const s1 = w.writeDays(before, "r1", 0, 2, part(0, 1));
    expect(s1.optimizationSignature).toBe("saved");
    expect(s1.syncStatus).toBe("synced");
    expect(s1.optimizationFailed).toBe(false);
  });

  it("drops empty name overrides (as the final apply does) and puts them back on restore", () => {
    const before = state([[null, null, null, null]], { "0-0": "", "0-3": "Guest" });
    const w = new DayByDayWrites(before);
    const s1 = w.writeDays(before, "r1", 0, 2, part(0, 1));
    expect(s1.rosters[0].customCellDisplayNames).toEqual({ "0-3": "Guest" });
    const back = w.restore(s1, "r1");
    expect(back.rosters[0].customCellDisplayNames).toBe(before.rosters[0].customCellDisplayNames);
  });

  it("a failed week: restore puts the roster back exactly as it was before the run", () => {
    const before = state([["a", "b", "c", "d"]]);
    const w = new DayByDayWrites(before);
    const s1 = w.writeDays(before, "r1", 0, 2, part(0, 1));
    const back = w.restore(s1, "r1");
    expect(back.rosters[0].assignments).toBe(before.rosters[0].assignments);
    expect(w.wrote("r1")).toBe(false);
  });

  it("a change by the user stops the run: nothing more is written, and their change is kept", () => {
    const before = state([[null, null, null, null]]);
    const w = new DayByDayWrites(before);
    const s1 = w.writeDays(before, "r1", 0, 2, part(0, 1));
    const edited = updateRosterById(s1, "r1", (r) => ({ ...r, assignments: [["id2", "id1", null, null]] }));
    const s2 = w.writeDays(edited, "r1", 2, 4, part(0, 1));
    expect(s2).toBe(edited);
    expect(w.stale).toBe(true);
    expect(w.owns(edited, "r1")).toBe(false);
    // the run's own write (cell 1) goes back; the user's cell 0 stays
    expect(cells(w.restore(edited, "r1"))).toEqual([["id2", null, null, null]]);
  });

  it("so do a change to the staff (who, order, availability), the shifts or a cell's name", () => {
    const before = state([[null, null, null, null]]);
    const changes: Array<(s: ShiftState) => ShiftState> = [
      (s) => ({ ...s, userShiftData: s.userShiftData.slice(1) }),
      (s) => ({ ...s, userShiftData: [s.userShiftData[1], s.userShiftData[0], s.userShiftData[2]] }),
      (s) => ({
        ...s,
        userShiftData: s.userShiftData.map((u, i) =>
          i === 0 ? { ...u, constraintsByRoster: { r1: [[{ availability: false }, { availability: true }, { availability: true }, { availability: true }]] } } : u
        ) as UserShiftData[],
      }),
      (s) => updateRosterById(s, "r1", (r) => ({ ...r, hours: r.hours.slice(0, 3) })),
      (s) => updateRosterById(s, "r1", (r) => ({ ...r, hours: r.hours.map((h, i) => (i === 3 ? { ...h, value: "1·05:00" } : h)) })),
      (s) => updateRosterById(s, "r1", (r) => ({ ...r, customCellDisplayNames: { "0-2": "Guest" } })),
    ];
    for (const change of changes) {
      const w = new DayByDayWrites(before);
      const s1 = w.writeDays(before, "r1", 0, 2, part(0, 1));
      w.writeDays(change(s1), "r1", 2, 4, part(0, 1));
      expect(w.stale).toBe(true);
    }
  });

  it("other state changes (the button's own status updates) do not stop it", () => {
    const before = state([[null, null, null, null]]);
    const w = new DayByDayWrites(before);
    const s1 = w.writeDays(before, "r1", 0, 2, part(0, 1));
    const s2 = w.writeDays({ ...s1, syncStatus: "no-optimised", optimizationSignature: null }, "r1", 2, 4, part(2, 0));
    expect(w.stale).toBe(false);
    expect(cells(s2)).toEqual([["id0", "id1", "id2", "id0"]]);
  });

  it("a state replaced by an equal one (loading, another roster's edit, a level effect) is not a change", () => {
    const before = state([[null, null, null, null]]);
    const w = new DayByDayWrites(before);
    const s1 = w.writeDays(before, "r1", 0, 2, part(0, 1));
    const copy = (s: ShiftState): ShiftState => JSON.parse(JSON.stringify(s));
    const other = { id: "r2", posts: [], hours: [], assignments: [], customCellDisplayNames: {} } as unknown as RosterState;
    const unrelated: Array<(s: ShiftState) => ShiftState> = [
      copy, // a fresh load of the very same data: every array a new one
      (s) => ({ ...s, userShiftData: [...s.userShiftData] }),
      (s) => ({ ...s, userShiftData: s.userShiftData.map((u) => ({ ...u, user: { ...u.user, name: "renamed" } })) }),
      (s) => ({ ...s, rosters: [...s.rosters, other] }),
    ];
    for (const change of unrelated) {
      const fresh = new DayByDayWrites(before);
      const t1 = fresh.writeDays(before, "r1", 0, 2, part(0, 1));
      const t2 = fresh.writeDays(change(t1), "r1", 2, 4, part(2, 0));
      expect(fresh.stale).toBe(false);
      expect(cells(t2)).toEqual([["id0", "id1", "id2", "id0"]]);
      expect(fresh.owns(t2, "r1")).toBe(true);
    }
    expect(w.owns(copy(s1), "r1")).toBe(true);
  });

  it("restore after a user edit: the run's cells go back, the user's cells and names stay, dropped names come back", () => {
    const before = state([["a", "b", "c", "d"]], { "0-1": "", "0-3": "" });
    const w = new DayByDayWrites(before);
    const s1 = w.writeDays(before, "r1", 0, 4, part(0, 1, 2, 0));
    expect(s1.rosters[0].customCellDisplayNames).toEqual({});
    // the user reassigns cell 3 (its dropped "" override stays dropped) and names cell 2
    const edited = updateRosterById(s1, "r1", (r) => ({ ...r, assignments: [["id0", "id1", "id2", "id2"]], customCellDisplayNames: { "0-2": "Guest" } }));
    const back = w.restore(edited, "r1");
    expect(cells(back)).toEqual([["a", "b", "c", "id2"]]);
    expect(back.rosters[0].customCellDisplayNames).toEqual({ "0-1": "", "0-2": "Guest" });
    expect(w.wrote("r1")).toBe(false);
  });

  it("restore when the shifts changed meanwhile: the cells no longer line up, the roster stays as the user left it", () => {
    const before = state([["a", "b", "c", "d"]]);
    const w = new DayByDayWrites(before);
    const s1 = w.writeDays(before, "r1", 0, 2, part(0, 1));
    const recut = updateRosterById(s1, "r1", (r) => ({ ...r, hours: r.hours.slice(0, 2), assignments: [[null, null]] }));
    expect(w.restore(recut, "r1")).toBe(recut);
  });

  it("changed: a roster it never wrote (a daily solve) is compared with the start", () => {
    const before = state([[null, null, null, null]]);
    const w = new DayByDayWrites(before);
    expect(w.changed(JSON.parse(JSON.stringify(before)), "r1")).toBe(false);
    expect(w.changed(updateRosterById(before, "r1", (r) => ({ ...r, assignments: [["id1", null, null, null]] })), "r1")).toBe(true);
  });
});

describe("the day-by-day progress text", () => {
  const he = JSON.parse(readFileSync(resolve(__dirname, "../../locales/he.json"), "utf8"));
  const en = JSON.parse(readFileSync(resolve(__dirname, "../../locales/en.json"), "utf8"));

  it("exists in both languages with the day and the total", () => {
    expect(he.optimizingDay).toBe("מחשב יום {{day}} מתוך {{total}}");
    expect(en.optimizingDay).toBe("Working on day {{day}} of {{total}}");
  });

  it("the two languages have the same keys", () => {
    expect(Object.keys(he).sort()).toEqual(Object.keys(en).sort());
  });
});
