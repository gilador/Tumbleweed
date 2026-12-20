/** The rules checker (rosterRules.ts) on hand-made rosters. */
import { rosterRuleViolations, assignmentsPerPerson, fairness } from "../rosterRules";
import type { UserShiftData } from "../../models";

/** people x posts x shifts availability -> UserShiftData */
function staff(avail: boolean[][][]): UserShiftData[] {
  return avail.map((posts, u) => ({
    user: { id: `u${u}`, name: `U${u}` },
    constraints: posts.map((row, p) => row.map((a, h) => ({ postID: `p${p}`, hourID: `h${h}`, availability: a }))),
    totalAssignments: 0,
  })) as unknown as UserShiftData[];
}

/** posts x shifts of person indexes (-1 nobody) -> posts x shifts x people */
function roster(who: number[][], people: number): boolean[][][] {
  return who.map((row) => row.map((u) => Array.from({ length: people }, (_, i) => i === u)));
}

const all = (posts: number, shifts: number, people: number) =>
  Array.from({ length: people }, () => Array.from({ length: posts }, () => Array(shifts).fill(true)));

describe("rosterRuleViolations", () => {
  it("accepts a roster that keeps every rule", () => {
    // 2 posts x 3 shifts, 4 people
    expect(rosterRuleViolations(staff(all(2, 3, 4)), roster([[0, 2, 0], [1, 3, 1]], 4))).toEqual([]);
  });

  it("flags an empty post", () => {
    expect(rosterRuleViolations(staff(all(1, 2, 2)), roster([[0, -1]], 2))).toEqual([{ rule: "coverage", post: 0, shift: 1, count: 0 }]);
  });

  it("flags two people on one post", () => {
    const r = roster([[0, 1]], 3);
    r[0][0][2] = true;
    expect(rosterRuleViolations(staff(all(1, 2, 3)), r)).toContainEqual({ rule: "coverage", post: 0, shift: 0, count: 2 });
  });

  it("flags a person assigned where they are not available", () => {
    const a = all(1, 2, 2);
    a[1][0][1] = false;
    expect(rosterRuleViolations(staff(a), roster([[0, 1]], 2))).toEqual([{ rule: "availability", post: 0, shift: 1, person: 1 }]);
  });

  it("flags one person on two posts of the same shift", () => {
    expect(rosterRuleViolations(staff(all(2, 1, 2)), roster([[0], [0]], 2))).toEqual([{ rule: "one-post-per-shift", shift: 0, person: 0 }]);
  });

  it("flags neighbouring shifts, on the same post or another one", () => {
    expect(rosterRuleViolations(staff(all(1, 2, 2)), roster([[0, 0]], 2))).toEqual([{ rule: "neighbouring-shifts", shift: 0, person: 0 }]);
    expect(rosterRuleViolations(staff(all(2, 2, 4)), roster([[0, 2], [1, 0]], 4))).toEqual([{ rule: "neighbouring-shifts", shift: 0, person: 0 }]);
  });

  it("counts assignments and the spread", () => {
    const r = roster([[0, 1, 0, 2]], 3);
    expect(assignmentsPerPerson(r, 3)).toEqual([2, 1, 1]);
    expect(fairness(r, 3)).toMatchObject({ spread: 1, min: 1, max: 2 });
  });
});
