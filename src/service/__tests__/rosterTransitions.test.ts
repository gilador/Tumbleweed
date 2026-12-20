import { createEmptyRoster, RosterState, UserShiftData } from "../../models";
import {
  addRosterState,
  removeRosterState,
  renameRosterState,
  seedRosterFrom,
  switchRosterState,
  RosterSlice,
} from "../rosterTransitions";
import { getDefaultConstraints } from "../shiftManagerUtils";

const roster = (id: string, posts: string[], hours: string[]): RosterState => ({
  ...createEmptyRoster(`name-${id}`, id),
  posts: posts.map((p) => ({ id: p, value: p })) as RosterState["posts"],
  hours: hours.map((h) => ({ id: h, value: h })) as RosterState["hours"],
  assignments: posts.map(() => hours.map(() => "x" as never)),
  scheduleMode: "7d",
  startTime: "06:00",
  endTime: "22:00",
});

const user = (id: string, constraints: unknown, cbr?: Record<string, unknown>): UserShiftData =>
  ({
    user: { id, name: id },
    constraints,
    constraintsByRoster: cbr,
    totalAssignments: 0,
  }) as unknown as UserShiftData;

const A = roster("a", ["p1", "p2"], ["h1", "h2", "h3"]);
const B = roster("b", ["q1"], ["k1"]);

const base = (): RosterSlice & { extra: string } => ({
  extra: "kept",
  rosters: [A, B],
  activeRosterId: "a",
  userShiftData: [user("u1", "A-now", { a: "A-old", b: "B-saved" }), user("u2", "A2-now")],
});

describe("switchRosterState", () => {
  it("saves the current availability under the old id and loads the target's", () => {
    const next = switchRosterState(base(), "b");
    expect(next.activeRosterId).toBe("b");
    expect(next.extra).toBe("kept");
    const [u1, u2] = next.userShiftData;
    expect(u1.constraintsByRoster).toEqual({ a: "A-now", b: "B-saved" });
    expect(u1.constraints).toBe("B-saved");
    // nothing saved for b yet: a default grid for b's posts and hours
    expect(u2.constraintsByRoster).toEqual({ a: "A2-now" });
    expect(u2.constraints).toEqual(getDefaultConstraints(B.posts, B.hours));
  });

  it("ignores an unknown roster", () => {
    const prev = base();
    expect(switchRosterState(prev, "zzz")).toBe(prev);
  });
});

describe("seedRosterFrom + addRosterState", () => {
  it("copies the source's posts and hours with empty assignments", () => {
    const seeded = seedRosterFrom(A, "roster 3", "c");
    expect(seeded.id).toBe("c");
    expect(seeded.name).toBe("roster 3");
    expect(seeded.posts).toEqual(A.posts);
    expect(seeded.posts).not.toBe(A.posts);
    expect(seeded.hours).toEqual(A.hours);
    expect(seeded.assignments).toEqual([
      [null, null, null],
      [null, null, null],
    ]);
    expect(seeded.scheduleMode).toBe("7d");
    expect(seeded.startTime).toBe("06:00");
    expect(seeded.endTime).toBe("22:00");
  });

  it("appends it and gives every staff member a default grid for it, without switching", () => {
    const seeded = seedRosterFrom(A, "roster 3", "c");
    const next = addRosterState(base(), seeded);
    expect(next.rosters.map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect(next.activeRosterId).toBe("a");
    const grid = getDefaultConstraints(A.posts, A.hours);
    for (const u of next.userShiftData) {
      expect(u.constraintsByRoster?.c).toEqual(grid);
      expect(u.constraintsByRoster?.a).toBe(u.constraints);
    }
    expect(next.userShiftData[0].constraintsByRoster?.b).toBe("B-saved");
  });
});

describe("removeRosterState", () => {
  it("removing the active roster activates the first remaining one and loads its availability", () => {
    const next = removeRosterState(base(), "a");
    expect(next.rosters.map((r) => r.id)).toEqual(["b"]);
    expect(next.activeRosterId).toBe("b");
    expect(next.userShiftData[0].constraints).toBe("B-saved");
    expect(next.userShiftData[0].constraintsByRoster).toEqual({ b: "B-saved" });
    // nothing saved for b: keeps what it had
    expect(next.userShiftData[1].constraints).toBe("A2-now");
  });

  it("removing another roster keeps the active one and its availability", () => {
    const next = removeRosterState(base(), "b");
    expect(next.activeRosterId).toBe("a");
    expect(next.userShiftData[0].constraints).toBe("A-now");
    expect(next.userShiftData[0].constraintsByRoster).toEqual({ a: "A-old" });
  });

  it("the last roster cannot be removed", () => {
    const prev = { ...base(), rosters: [A] };
    expect(removeRosterState(prev, "a")).toBe(prev);
  });
});

describe("renameRosterState", () => {
  it("renames only that roster", () => {
    const next = renameRosterState(base(), "b", "Night");
    expect(next.rosters[1].name).toBe("Night");
    expect(next.rosters[0]).toBe(A);
  });
});
