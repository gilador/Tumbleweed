import type { UserShiftData } from "../../models";
import { failedRunInputs } from "../optimizeStatus";

const person = (id: string, name: string, available = true): UserShiftData => ({
  user: { id, name },
  constraints: [[{ postID: "p1", hourID: "h1", availability: available }]],
  totalAssignments: 0,
});

const base = {
  activeRosterId: "r1",
  selectedShiftCount: 1,
  userShiftData: [person("u1", "Emma")],
  roster: { posts: [{ id: "p1", value: "Kitchen" }], hours: [{ id: "h1", value: "08:00" }], startTime: "08:00", endTime: "16:00", assignments: [[null]] },
};

describe("failedRunInputs", () => {
  it("stays the same when only names or assignments change", () => {
    const same = failedRunInputs(base);
    expect(failedRunInputs({ ...base, userShiftData: [person("u1", "Liam")] })).toBe(same);
    expect(failedRunInputs({ ...base, roster: { ...base.roster, posts: [{ id: "p1", value: "Bar" }] } })).toBe(same);
    expect(failedRunInputs({ ...base, roster: { ...base.roster, assignments: [["u1"]] } })).toBe(same);
  });

  it("changes with the staff, their availability, the posts, the shifts and the open roster", () => {
    const { roster } = base;
    const changed = [
      { ...base, userShiftData: [...base.userShiftData, person("u2", "Liam")] },
      { ...base, userShiftData: [person("u1", "Emma", false)] },
      { ...base, roster: { ...roster, posts: [...roster.posts, { id: "p2", value: "Bar" }] } },
      { ...base, roster: { ...roster, hours: [...roster.hours, { id: "h2", value: "12:00" }] } },
      { ...base, activeRosterId: "r2" },
    ].map(failedRunInputs);
    expect(new Set([failedRunInputs(base), ...changed]).size).toBe(changed.length + 1);
  });
});
