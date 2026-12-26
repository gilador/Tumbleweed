/**
 * A qualification edit while a roster is being solved counts as a change to what the run depends on
 * (dayByDayWrites.ts; docs/superpowers/specs/staff-qualifications design G2). The whole run:
 * findScheduleRun.test.ts.
 */
import { DayByDayWrites } from "../dayByDayWrites";
import { updateRosterById, type ShiftState } from "../../stores/shiftStore";
import type { Post, RosterState, UserShiftData } from "../../models";

const DRIVER = "q-driver";
const BAR = "q-bar";
const PEOPLE = 3;

function state(): ShiftState {
  const roster = {
    id: "r1",
    name: "R",
    posts: [{ id: "p0", value: "A", requirements: [{ qualificationId: DRIVER, level: "preferred" }] }],
    hours: Array.from({ length: 4 }, (_, h) => ({ id: `h${h}`, value: `${Math.floor(h / 2)}·0${h % 2}:00` })),
    assignments: [["a", "b", "c", "d"]],
    customCellDisplayNames: {},
  } as unknown as RosterState;
  return {
    rosters: [roster, { ...roster, id: "r2" }],
    activeRosterId: "r1",
    userShiftData: Array.from({ length: PEOPLE }, (_, u) => ({
      user: { id: `id${u}`, name: `N${u}`, ...(u === 0 ? { qualificationIds: [DRIVER] } : {}) },
      constraints: [],
      totalAssignments: 0,
    })) as UserShiftData[],
    qualifications: [{ id: DRIVER, name: "Driver" }],
    syncStatus: "synced",
  } as unknown as ShiftState;
}

/** 1 post x shifts, person index per shift -> posts x shifts x people */
const part = (...who: number[]) => [who.map((w) => Array.from({ length: PEOPLE }, (_, u) => u === w))];

const setPost = (post: Partial<Post>, rosterId = "r1") => (s: ShiftState) =>
  updateRosterById(s, rosterId, (r) => ({ ...r, posts: r.posts.map(({ requirements: _r, ...p }) => ({ ...p, ...post })) }));
const setIds = (index: number, qualificationIds?: string[]) => (s: ShiftState): ShiftState => ({
  ...s,
  userShiftData: s.userShiftData.map((u, i) => {
    if (i !== index) return u;
    const { qualificationIds: _old, ...user } = u.user;
    return { ...u, user: qualificationIds ? { ...user, qualificationIds } : user };
  }),
});

const edits: [string, (s: ShiftState) => ShiftState][] = [
  ["a requirement is added", setPost({ requirements: [{ qualificationId: BAR, level: "required" }, { qualificationId: DRIVER, level: "preferred" }] })],
  ["a requirement is removed", setPost({})],
  ["a requirement's level changes", setPost({ requirements: [{ qualificationId: DRIVER, level: "required" }] })],
  ["a requirement is swapped for another", setPost({ requirements: [{ qualificationId: BAR, level: "preferred" }] })],
  ["a person is granted a qualification", setIds(1, [DRIVER])],
  ["a person loses a qualification", setIds(0)],
  ["a person's qualification is swapped for another", setIds(0, [BAR])],
];

describe("DayByDayWrites and qualifications", () => {
  it.each(edits)("stops the run when %s, takes its days back and keeps the edit", (_name, edit) => {
    const before = state();
    const w = new DayByDayWrites(before);
    const s1 = w.writeDays(before, "r1", 0, 2, part(0, 1));
    expect(s1.rosters[0].assignments).toEqual([["id0", "id1", "c", "d"]]);
    const edited = edit(s1);
    expect(w.owns(edited, "r1")).toBe(false);
    expect(w.writeDays(edited, "r1", 2, 4, part(2, 0))).toBe(edited);
    expect(w.stale).toBe(true);

    // the cells still line up with the run's: none of its picks may stay behind
    const back = w.restore(edited, "r1");
    expect(back.rosters[0].assignments).toEqual([["a", "b", "c", "d"]]);
    expect(back.rosters[0].posts).toEqual(edited.rosters[0].posts);
    expect(back.userShiftData).toBe(edited.userShiftData);
  });

  it.each(edits)("a roster solved in one go also sees that %s", (_name, edit) => {
    const before = state();
    expect(new DayByDayWrites(before).changed(edit(before), "r1")).toBe(true);
  });

  const same: [string, (s: ShiftState) => ShiftState][] = [
    ["the state is replaced by an equal one", (s) => JSON.parse(JSON.stringify(s))],
    ["a qualification is renamed", (s) => ({ ...s, qualifications: [{ id: DRIVER, name: "Courier" }] })],
    ["another roster's requirement changes", setPost({ requirements: [{ qualificationId: BAR, level: "required" }] }, "r2")],
  ];
  it.each(same)("goes on when %s", (_name, change) => {
    const before = state();
    const w = new DayByDayWrites(before);
    const s1 = change(w.writeDays(before, "r1", 0, 2, part(0, 1)));
    const s2 = w.writeDays(s1, "r1", 2, 4, part(2, 0));
    expect(w.stale).toBe(false);
    expect(s2.rosters[0].assignments).toEqual([["id0", "id1", "id2", "id0"]]);
  });
});
