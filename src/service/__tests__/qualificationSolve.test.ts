/**
 * Required qualifications through the two real entry points, "find schedule" (findScheduleRun.ts) and
 * the assistant's fill (autoAssign.ts), with the real HiGHS (node build): an unqualified person is
 * never placed on a post that requires the qualification, and a roster without requirements is solved
 * exactly as before.
 */
jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../../lib/waitForPaint", () => ({ waitForPaint: jest.fn(() => Promise.resolve()) }));
jest.mock("../highsLoader", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const load = require("highs");
  let instance: Promise<unknown> | null = null;
  return {
    getHighs: () => (instance ??= load()),
    resetHighs: () => {
      instance = null;
    },
  };
});

import { autoAssignRoster } from "../autoAssign";
import { runFindSchedule, type FindScheduleOutcome } from "../findScheduleRun";
import { eligibility, isEligible, setPostRequirement, solverStaff } from "../qualifications";
import { solveWeekByDay } from "../rollingSolve";
import { rosterRuleViolations } from "../rosterRules";
import { optimizeAllRosters, type RosterInput } from "../shiftOptimizedService";
import { createEmptyRoster, type RosterState, type UserShiftData } from "../../models";
import type { ShiftState } from "../../stores/shiftStore";

beforeEach(() => {
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

const POSTS = 3;
const PEOPLE = 8;
const DRIVER = "q-driver";
/** Not the first people: without the rule the solver has no reason to pick them for the post. */
const DRIVERS = [5, 7];

/** 3 posts, 8 people available everywhere, two of them drivers; no post requires anything yet. */
function stateFor(weekly: boolean, perDay = 2): ShiftState {
  const days = weekly ? 7 : 1;
  const roster: RosterState = {
    ...createEmptyRoster("סידור", "r"),
    posts: Array.from({ length: POSTS }, (_, p) => ({ id: `p${p}`, value: `עמדה ${p}` })),
    hours: Array.from({ length: perDay * days }, (_, h) => {
      const time = `${String(8 + (h % perDay) * 4).padStart(2, "0")}:00`;
      return { id: `h${h}`, value: weekly ? `${Math.floor(h / perDay)}·${time}` : time };
    }),
    scheduleMode: weekly ? "7d" : "24h",
  };
  roster.assignments = roster.posts.map(() => roster.hours.map(() => null));
  const userShiftData: UserShiftData[] = Array.from({ length: PEOPLE }, (_, u) => {
    const constraints = roster.posts.map((p) => roster.hours.map((h) => ({ postID: p.id, hourID: h.id, availability: true })));
    return {
      user: { id: `u${u}`, name: `U${u}`, ...(DRIVERS.includes(u) ? { qualificationIds: [DRIVER] } : {}) },
      constraints,
      constraintsByRoster: { r: constraints },
      totalAssignments: 0,
    };
  });
  return {
    rosters: [roster],
    activeRosterId: "r",
    userShiftData,
    qualifications: [{ id: DRIVER, name: "נהג" }],
    hasInitialized: true,
    selectedShiftCount: null,
    syncStatus: "idle",
  };
}

const requireDriver = (s: ShiftState, post = "p0") => setPostRequirement(s, "r", post, DRIVER, "required");

/** Presses "find schedule": the outcome, the state after it, and what the solver was given. */
async function findSchedule(start: ShiftState): Promise<{ outcome: FindScheduleOutcome; state: ShiftState; inputs: RosterInput[] }> {
  let state = start;
  let inputs: RosterInput[] = [];
  const outcome = await runFindSchedule({
    state: start,
    rosterId: "r",
    update: (updater) => {
      state = updater(state);
    },
    optimize: (given, progress) => {
      inputs = given;
      return optimizeAllRosters(given, progress);
    },
    holdPersistence: () => () => {},
    waitForPaint: () => Promise.resolve(),
    setProgress: () => {},
    stop: new AbortController(),
    t: (key) => key,
    showSuccess: () => {},
    showError: () => {},
    showInfo: () => {},
    staffingProblemMessage: () => "staffing",
    formatDuration: () => "1s",
  });
  return { outcome, state, inputs };
}

/** Every rule on a finished roster, checked against the manager's own availability (no mask). */
function violations(s: ShiftState, assignments: (string | null)[][]) {
  const ids = s.userShiftData.map((u) => u.user.id);
  const result = assignments.map((row) => row.map((cell) => ids.map((id) => id === cell)));
  return rosterRuleViolations(s.userShiftData, result, eligibility(s.userShiftData, s.rosters[0].posts));
}

/** The people placed on posts they are not eligible for. */
function unqualified(s: ShiftState, assignments: (string | null)[][]): string[] {
  const byId = new Map(s.userShiftData.map((u) => [u.user.id, u.user]));
  return s.rosters[0].posts.flatMap((post, p) => assignments[p].filter((id): id is string => !!id && !isEligible(byId.get(id)!, post)));
}

describe.each([
  ["daily", false],
  ["weekly", true],
])("a %s roster (real HiGHS)", (_name, weekly) => {
  it("find schedule never places an unqualified person on the post, and stores no mask", async () => {
    const start = requireDriver(stateFor(weekly));
    const { outcome, state } = await findSchedule(start);
    expect(outcome).toBe("success");
    const cells = state.rosters[0].assignments;
    expect(cells.flat().every((c) => c !== null)).toBe(true);
    expect(unqualified(start, cells)).toEqual([]);
    expect(violations(start, cells)).toEqual([]);
    expect(state.userShiftData).toBe(start.userShiftData);
  }, 60000);

  it("the assistant's fill keeps the rule too", async () => {
    const start = requireDriver(stateFor(weekly));
    const filled = await autoAssignRoster(start, "r");
    if (!filled.ok) throw new Error(filled.reason);
    expect(violations(start, filled.assignments)).toEqual([]);
  }, 60000);

  it("fails rather than break the rule when there are too few qualified people", async () => {
    // two posts need a driver, two shifts in a row: four drivers, two present
    const start = requireDriver(requireDriver(stateFor(weekly)), "p1");
    const { outcome, state } = await findSchedule(start);
    expect(outcome).toBe("failed");
    expect(state.rosters[0].assignments).toEqual(start.rosters[0].assignments);
    expect(await autoAssignRoster(start, "r")).toMatchObject({ ok: false, reason: "infeasible" });
  }, 60000);

  it("without requirements: the same solver input and the same result as before", async () => {
    const start = stateFor(weekly);
    // what both callers built before the feature
    const before: RosterInput = {
      rosterId: "r",
      userData: start.userShiftData.map((u) => ({ ...u, constraints: u.constraintsByRoster?.r || u.constraints })),
      posts: start.rosters[0].posts,
      hours: start.rosters[0].hours,
    };
    const old = (await optimizeAllRosters([before])).results.get("r")!;
    expect(old.isOptim).toBe(true);
    const expected = old.result.map((post) => post.map((shift) => `u${shift.findIndex(Boolean)}`));

    const { outcome, state, inputs } = await findSchedule(start);
    expect(outcome).toBe("success");
    expect(inputs).toStrictEqual([before]);
    expect(state.rosters[0].assignments).toEqual(expected);
    expect(await autoAssignRoster(start, "r")).toEqual({ ok: true, assignments: expected });
    // the rule is what keeps unqualified people out above: this result does place them there
    expect(unqualified(requireDriver(start), expected)).not.toEqual([]);
  }, 60000);
});

describe("the end-of-week check", () => {
  it("discards a day-by-day week that breaks a required qualification", async () => {
    const start = requireDriver(stateFor(true));
    const roster = start.rosters[0];
    // unmasked input on purpose: only the check can notice
    const data = start.userShiftData;
    const eligible = eligibility(data, roster.posts);
    const crews = [[0, 1, 2], [3, 4, 6]]; // no driver
    let calls = 0;
    const solve = async (part: UserShiftData[]) => {
      calls++;
      const shifts = part[0].constraints[0].length;
      return {
        isOptim: true,
        result: Array.from({ length: POSTS }, (_, p) => Array.from({ length: shifts }, (_, h) => part.map((_, u) => crews[h % 2][p] === u))),
      };
    };
    expect((await solveWeekByDay(data, solve)).path.fullWeek).toBe(false);
    expect(calls).toBe(7);
    expect((await solveWeekByDay(data, solve, {}, eligible)).path.fullWeek).toBe(true);
    expect(solverStaff(start, roster)[0].constraints[0].some((c) => c.availability)).toBe(false);
  });
});
