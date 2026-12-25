import { buildHoursChangeState, buildLevelApplyState, shiftsForcedByHours } from "../shiftLayout";
import { createEmptyRoster } from "../../models/index";
import { getActiveRosterFromState, type ShiftState } from "../../stores/shiftStore";
import { generateDynamicHours, generateWeeklyDynamicHours, getDefaultConstraints } from "../shiftManagerUtils";

const posts = [{ id: "post-0", value: "מטבח" }];
const people = ["דנה", "נועה", "Emma", "Liam"];

function buildState(shifts: number, scheduleMode: "24h" | "7d" = "24h"): ShiftState {
  const cut = scheduleMode === "7d" ? generateWeeklyDynamicHours : generateDynamicHours;
  const hours = cut("08:00", "16:00", posts.length, people.length, shifts);
  const roster = {
    ...createEmptyRoster("מסעדה", "roster-1"),
    posts,
    hours,
    scheduleMode,
    startTime: "08:00",
    endTime: "16:00",
    assignments: [hours.map((_, i) => `u${i % people.length}`)],
  };
  return {
    hasInitialized: true,
    syncStatus: "idle",
    rosters: [roster],
    activeRosterId: "roster-1",
    selectedShiftCount: shifts,
    userShiftData: people.map((name, i) => ({
      user: { id: `u${i}`, name },
      constraints: getDefaultConstraints(posts, hours),
      constraintsByRoster: {},
      totalAssignments: 0,
    })),
  };
}

const withoutAssignments = (state: ShiftState): ShiftState => ({
  ...state,
  rosters: state.rosters.map((r) => ({ ...r, assignments: r.assignments.map((row) => row.map(() => null)) })),
});

const active = (state: ShiftState) => getActiveRosterFromState(state);
const starts = (state: ShiftState) => active(state).hours.map((h) => h.value);

describe("buildHoursChangeState", () => {
  beforeEach(() => {
    jest.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it.each([
    ["a later end", "08:00", "20:00", ["08:00", "14:00"]],
    ["a later start", "10:00", "16:00", ["10:00", "13:00"]],
    ["an end past midnight", "22:00", "06:00", ["22:00", "02:00"]],
  ])("%s keeps the number of shifts, equal, and the assignments", (_name, start, end, expected) => {
    const before = buildState(2);
    const after = buildHoursChangeState(before, start, end);
    expect(starts(after)).toEqual(expected);
    expect(active(after)).toMatchObject({ startTime: start, endTime: end });
    expect(active(after).assignments).toEqual(active(before).assignments);
    expect(after.selectedShiftCount).toBe(2);
  });

  it("a week keeps its shifts per day, past midnight too", () => {
    const before = buildState(1, "7d");
    const after = buildHoursChangeState(before, "22:00", "06:00");
    expect(starts(after)).toEqual(Array.from({ length: 7 }, (_, day) => `${day}·22:00`));
    expect(active(after).assignments).toEqual(active(before).assignments);
  });

  it("the hour and then the minutes keeps the number of shifts", () => {
    const hourFirst = buildHoursChangeState(buildState(2), "08:00", "20:00");
    expect(starts(buildHoursChangeState(hourFirst, "08:00", "20:30"))).toEqual(["08:00", "14:15"]);
  });

  it("hours that cannot keep the number of shifts change it, and the assignments go", () => {
    const after = buildHoursChangeState(buildState(2), "08:00", "16:15");
    expect(starts(after)).toEqual(["08:00", "10:45", "13:30"]);
    expect(active(after).assignments).toEqual([[null, null, null]]);
    expect(after.selectedShiftCount).toBe(3);
  });

  it("a roster with assignments keeps its own number of shifts, not one chosen before", () => {
    const before = { ...buildState(4), selectedShiftCount: 2 };
    const after = buildHoursChangeState(before, "08:00", "20:00");
    expect(starts(after)).toEqual(["08:00", "11:00", "14:00", "17:00"]);
    expect(active(after).assignments).toEqual(active(before).assignments);
    expect(after.selectedShiftCount).toBe(4);
  });

  it("without assignments the chosen number stays for the next hours", () => {
    const before = withoutAssignments(buildState(2));
    const forced = buildHoursChangeState(before, "08:00", "16:15");
    expect(starts(forced)).toHaveLength(3);
    expect(starts(buildHoursChangeState(forced, "08:00", "17:00"))).toEqual(["08:00", "12:30"]);
  });
});

describe("shiftsForcedByHours", () => {
  beforeEach(() => {
    jest.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it("names the new number of shifts a day when the assignments would go", () => {
    expect(shiftsForcedByHours(buildState(2), "08:00", "16:15")).toBe(3);
    expect(shiftsForcedByHours(buildState(2, "7d"), "08:00", "16:15")).toBe(3);
  });

  it("is null when the number stays, or nobody is assigned", () => {
    expect(shiftsForcedByHours(buildState(2), "08:00", "20:30")).toBeNull();
    expect(shiftsForcedByHours(buildState(2, "7d"), "08:00", "20:30")).toBeNull();
    expect(shiftsForcedByHours(withoutAssignments(buildState(2)), "08:00", "16:15")).toBeNull();
  });
});

describe("availability when the day is re-cut", () => {
  beforeEach(() => {
    jest.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  const twoPosts = [...posts, { id: "post-1", value: "Bar" }];

  /** A roster without assignments; the first person cannot do the shifts starting at `blocked`, on every post. */
  function blockedState(
    shifts: number,
    blocked: string[],
    { start = "06:00", end = "06:00", mode = "24h" as "24h" | "7d" } = {}
  ): ShiftState {
    const cut = mode === "7d" ? generateWeeklyDynamicHours : generateDynamicHours;
    const hours = cut(start, end, twoPosts.length, people.length, shifts);
    expect(hours.map((h) => h.value)).toEqual(expect.arrayContaining(blocked));
    const roster = {
      ...createEmptyRoster("Restaurant", "roster-1"),
      posts: twoPosts,
      hours,
      scheduleMode: mode,
      startTime: start,
      endTime: end,
      assignments: twoPosts.map(() => hours.map(() => null)),
    };
    return {
      ...buildState(shifts, mode),
      rosters: [roster],
      userShiftData: people.map((name, i) => {
        const constraints = getDefaultConstraints(twoPosts, hours).map((row) =>
          row.map((cell, h) => ({ ...cell, availability: i > 0 || !blocked.includes(hours[h].value) }))
        );
        return { user: { id: `u${i}`, name }, constraints, constraintsByRoster: { "roster-1": constraints }, totalAssignments: 0 };
      }),
    };
  }

  const recut = (state: ShiftState, shifts: number) => {
    const { startTime, endTime, scheduleMode } = active(state);
    return buildLevelApplyState(state, { shifts }, startTime, endTime, twoPosts.length, people.length, scheduleMode);
  };

  /** The starts the first person cannot do. The same on every post and in the per-roster copy; everyone else stays available. */
  function blockedStarts(state: ShiftState): string[] {
    const { hours } = active(state);
    const [first, ...others] = state.userShiftData;
    expect(first.constraintsByRoster?.[state.activeRosterId]).toEqual(first.constraints);
    for (const u of state.userShiftData) {
      expect(u.constraints.map((row) => row.map((c) => [c.postID, c.hourID]))).toEqual(
        twoPosts.map((post) => hours.map((hour) => [post.id, hour.id]))
      );
    }
    expect(others.every((u) => u.constraints.flat().every((c) => c.availability))).toBe(true);
    const [row, ...otherRows] = first.constraints.map((r) => hours.filter((_, h) => !r[h].availability).map((h) => h.value));
    otherRows.forEach((other) => expect(other).toEqual(row));
    return row;
  }

  it.each([
    ["3 to 6 shifts: the night is its two halves", 3, ["22:00"], 6, ["22:00", "02:00"]],
    ["6 to 3 shifts: the two halves are the night", 6, ["22:00", "02:00"], 3, ["22:00"]],
    ["3 to 2 shifts: any overlap blocks", 3, ["14:00"], 2, ["06:00", "18:00"]],
    ["6 to 3 shifts: half a shift blocks all of it", 6, ["02:00"], 3, ["22:00"]],
  ])("%s", (_name, shifts, blocked, newShifts, expected) => {
    expect(blockedStarts(recut(blockedState(shifts, blocked), newShifts))).toEqual(expected);
  });

  it("each post follows its own unavailability", () => {
    const before = blockedState(3, ["22:00"]);
    before.userShiftData[0].constraints[1].forEach((c) => (c.availability = c.hourID !== "hour-1"));
    const [kitchen, bar] = recut(before, 6).userShiftData[0].constraints;
    expect(kitchen.map((c) => c.availability)).toEqual([true, true, true, true, false, false]);
    expect(bar.map((c) => c.availability)).toEqual([false, false, true, true, true, true]);
  });

  it("a week: a blocked shift stays on its own day", () => {
    const after = recut(blockedState(3, ["2·22:00"], { mode: "7d" }), 6);
    expect(active(after).hours).toHaveLength(42);
    expect(blockedStarts(after)).toEqual(["2·22:00", "2·02:00"]);
  });

  it("a day that runs past midnight: the last shift ends at the roster's end", () => {
    const night = { start: "20:00", end: "04:00" };
    expect(blockedStarts(recut(blockedState(2, ["00:00"], night), 4))).toEqual(["00:00", "02:00"]);
    expect(blockedStarts(recut(blockedState(2, ["20:00"], night), 4))).toEqual(["20:00", "22:00"]);
  });

  it("operating hours that force another count compare with the old hours", () => {
    const before = blockedState(2, ["12:00"], { start: "08:00", end: "16:00" });
    const after = buildHoursChangeState(before, "08:00", "16:15");
    expect(starts(after)).toEqual(["08:00", "10:45", "13:30"]);
    expect(blockedStarts(after)).toEqual(["10:45", "13:30"]);
  });

  it("the same number of shifts keeps it by position, also when the hours move", () => {
    const before = blockedState(2, ["12:00"], { start: "08:00", end: "16:00" });
    const after = buildHoursChangeState(before, "18:00", "02:00");
    expect(blockedStarts(after)).toEqual(["22:00"]);
    expect(after.userShiftData[0].constraints).toEqual(before.userShiftData[0].constraints);
  });

  it("another roster's availability is untouched", () => {
    const before = blockedState(3, ["22:00"]);
    const other = [[{ postID: "x", hourID: "hour-1", availability: false }]];
    before.userShiftData[0].constraintsByRoster!["roster-2"] = other;
    const after = recut(before, 6);
    expect(after.userShiftData[0].constraintsByRoster!["roster-2"]).toBe(other);
    expect(blockedStarts(after)).toEqual(["22:00", "02:00"]);
  });
});
