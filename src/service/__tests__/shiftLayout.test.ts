import { buildHoursChangeState, shiftsForcedByHours } from "../shiftLayout";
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
