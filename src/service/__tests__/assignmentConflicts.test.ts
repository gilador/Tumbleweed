import {
  assigneeAt,
  candidateNote,
  findAssignmentConflicts,
  freeFirst,
  isUnavailableFor,
  type ConflictRoster,
} from "../assignmentConflicts";
import type { Constraint, UserShiftData } from "../../models";

const posts = [
  { id: "p0", value: "Gate" },
  { id: "p1", value: "Kitchen" },
  { id: "p2", value: "Bar" },
];

/** A person available everywhere except the listed [post, hour] cells. */
function person(id: string, hours: number, unavailable: [number, number][] = [], rosterId?: string): UserShiftData {
  const grid: Constraint[][] = posts.map((p, pi) =>
    Array.from({ length: hours }, (_, h) => ({
      postID: p.id,
      hourID: `h${h}`,
      availability: !unavailable.some(([up, uh]) => up === pi && uh === h),
    }))
  );
  return {
    user: { id, name: id.toUpperCase() },
    constraints: grid,
    constraintsByRoster: rosterId ? { [rosterId]: grid } : undefined,
    totalAssignments: 0,
  };
}

function roster(assignments: (string | null)[][], custom: Record<string, string> = {}): ConflictRoster {
  return { id: "r1", posts, assignments, customCellDisplayNames: custom };
}

describe("findAssignmentConflicts", () => {
  it("finds nothing on a clean roster", () => {
    const r = roster([
      ["ann", "bob"],
      ["bob", "cat"],
      ["cat", "ann"],
    ]);
    const res = findAssignmentConflicts(r, [person("ann", 2), person("bob", 2), person("cat", 2)]);
    expect(res.count).toBe(0);
    expect(res.slots.flat().every((s) => s === null)).toBe(true);
  });

  it("does not flag one person working two DIFFERENT shifts", () => {
    const r = roster([
      ["ann", null],
      [null, "ann"],
      [null, null],
    ]);
    expect(findAssignmentConflicts(r, [person("ann", 2)]).count).toBe(0);
  });

  it("flags a double booking on both slots, naming the other position", () => {
    const r = roster([
      ["ann", null],
      ["ann", null],
      [null, null],
    ]);
    const res = findAssignmentConflicts(r, [person("ann", 2)]);
    expect(res.count).toBe(2);
    expect(res.slots[0][0]).toEqual({ otherPosts: ["Kitchen"], unavailable: false });
    expect(res.slots[1][0]).toEqual({ otherPosts: ["Gate"], unavailable: false });
  });

  it("lists every other position for a triple booking", () => {
    const r = roster([["ann"], ["ann"], ["ann"]]);
    const res = findAssignmentConflicts(r, [person("ann", 1)]);
    expect(res.count).toBe(3);
    expect(res.slots[2][0]!.otherPosts).toEqual(["Gate", "Kitchen"]);
  });

  it("flags a person placed in a shift they are unavailable for", () => {
    const r = roster([
      [null, "bob"],
      [null, null],
      [null, null],
    ]);
    const res = findAssignmentConflicts(r, [person("bob", 2, [[0, 1]])]);
    expect(res.count).toBe(1);
    expect(res.slots[0][1]).toEqual({ otherPosts: [], unavailable: true });
  });

  it("reads the roster's own availability first (constraintsByRoster)", () => {
    const bob = person("bob", 1);
    bob.constraintsByRoster = { r1: person("bob", 1, [[0, 0]]).constraints };
    expect(isUnavailableFor(bob, "r1", 0, 0)).toBe(true);
    expect(isUnavailableFor(bob, "other", 0, 0)).toBe(false);
  });

  it("treats a missing availability cell as available", () => {
    const ghost: UserShiftData = { user: { id: "g", name: "G" }, constraints: [], totalAssignments: 0 };
    expect(findAssignmentConflicts(roster([["g"], [null], [null]]), [ghost]).count).toBe(0);
  });

  it("weekly roster: same flat hour (same day, same shift) conflicts; same time on another day does not", () => {
    // 2 days x 2 shifts flat: d0s0, d0s1, d1s0, d1s1
    const r = roster([
      ["ann", null, null, null],
      [null, null, "ann", null],
      ["bob", null, null, null],
    ]);
    // ann: day 0 shift 0 at Gate, day 1 shift 0 at Kitchen -> different days, no conflict
    // bob unavailable on day 0 shift 0 at Bar
    const res = findAssignmentConflicts(r, [person("ann", 4), person("bob", 4, [[2, 0]])]);
    expect(res.slots[0][0]).toBeNull();
    expect(res.slots[1][2]).toBeNull();
    expect(res.slots[2][0]).toEqual({ otherPosts: [], unavailable: true });
    expect(res.count).toBe(1);

    const doubled = roster([
      [null, null, "ann", null],
      [null, null, "ann", null],
      [null, null, null, null],
    ]);
    expect(findAssignmentConflicts(doubled, [person("ann", 4)]).count).toBe(2);
  });

  it("ignores cleared cells and free-text names (a custom display name wins over the assignment)", () => {
    const r = roster(
      [
        ["ann", null],
        ["ann", null],
        [null, null],
      ],
      { "1-0": "" }
    );
    expect(assigneeAt(r, 1, 0)).toBeNull();
    expect(findAssignmentConflicts(r, [person("ann", 2)]).count).toBe(0);
    const text = roster([["ann"], ["ann"], [null]], { "0-0": "Guest" });
    expect(findAssignmentConflicts(text, [person("ann", 1)]).count).toBe(0);
  });
});

describe("candidateNote", () => {
  const r = roster([
    ["ann", null],
    [null, null],
    [null, null],
  ]);
  const staff = [person("ann", 2), person("bob", 2, [[1, 0]]), person("cat", 2)];

  it("says where a person already works this shift", () => {
    expect(candidateNote(r, staff, "ann", 1, 0)).toEqual({ kind: "elsewhere", postName: "Gate" });
  });

  it("does not count the slot itself", () => {
    expect(candidateNote(r, staff, "ann", 0, 0)).toBeNull();
  });

  it("another shift is free", () => {
    expect(candidateNote(r, staff, "ann", 1, 1)).toBeNull();
  });

  it("says when the person is unavailable", () => {
    expect(candidateNote(r, staff, "bob", 1, 0)).toEqual({ kind: "unavailable" });
    expect(candidateNote(r, staff, "cat", 1, 0)).toBeNull();
  });

  it("freeFirst keeps order inside each group", () => {
    const order = freeFirst(staff, (u) => candidateNote(r, staff, u.user.id, 1, 0)).map((u) => u.user.id);
    expect(order).toEqual(["cat", "ann", "bob"]);
  });
});
