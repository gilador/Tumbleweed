/**
 * Preferred qualifications through the real entry points with the real HiGHS (node build), daily and
 * weekly: after a solve the people of each shift sit in their best seats, and nothing else about the
 * solver's roster changes. The same solve with the preferences removed is "the solver's own" roster:
 * a preference never reaches the solver, so both runs solve the same model.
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
import { runFindSchedule } from "../findScheduleRun";
import { preferredHits } from "../preferredSeating";
import { eligibility, setPostRequirement, solverStaff } from "../qualifications";
import { assignmentsPerPerson, rosterRuleViolations } from "../rosterRules";
import { optimizeAllRosters, optimizeShift, optimizeWeekByDay, type RosterInput } from "../shiftOptimizedService";
import { createEmptyRoster, type RequirementLevel, type RosterState, type UserShiftData } from "../../models";
import type { ShiftState } from "../../stores/shiftStore";

let warn: jest.SpyInstance;
beforeEach(() => {
  jest.spyOn(console, "log").mockImplementation(() => {});
  warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

const POSTS = 3;
const PEOPLE = 9;
const DRIVER = "q-driver";
const BARTENDER = "q-bartender";
const HELD: Record<string, number[]> = { [DRIVER]: [2, 4, 5, 7, 8], [BARTENDER]: [0, 3, 6, 8] };

/** 3 posts, 9 people, no requirement yet. Each person has a post they cannot take on some of the shifts. */
function stateFor(weekly: boolean): ShiftState {
  const perDay = weekly ? 2 : 6;
  const roster: RosterState = {
    ...createEmptyRoster("סידור", "r"),
    posts: Array.from({ length: POSTS }, (_, p) => ({ id: `p${p}`, value: `עמדה ${p}` })),
    hours: Array.from({ length: perDay * (weekly ? 7 : 1) }, (_, h) => {
      const time = `${String(8 + (h % perDay) * 2).padStart(2, "0")}:00`;
      return { id: `h${h}`, value: weekly ? `${Math.floor(h / perDay)}·${time}` : time };
    }),
    scheduleMode: weekly ? "7d" : "24h",
  };
  roster.assignments = roster.posts.map(() => roster.hours.map(() => null));
  const userShiftData: UserShiftData[] = Array.from({ length: PEOPLE }, (_, u) => {
    const constraints = roster.posts.map((post, p) =>
      roster.hours.map((hour, h) => ({ postID: post.id, hourID: hour.id, availability: !(p === u % POSTS && (h + u) % 3 === 0) }))
    );
    const qualificationIds = Object.keys(HELD).filter((q) => HELD[q].includes(u)).sort();
    return {
      user: { id: `u${u}`, name: `U${u}`, ...(qualificationIds.length ? { qualificationIds } : {}) },
      constraints,
      constraintsByRoster: { r: constraints },
      totalAssignments: 0,
    };
  });
  return {
    rosters: [roster],
    activeRosterId: "r",
    userShiftData,
    qualifications: [
      { id: DRIVER, name: "נהג" },
      { id: BARTENDER, name: "ברמן" },
    ],
    hasInitialized: true,
    selectedShiftCount: null,
    syncStatus: "idle",
  };
}

type Need = [post: string, qualification: string, level: RequirementLevel];
const withNeeds = (state: ShiftState, needs: Need[]) =>
  needs.reduce((s, [post, q, level]) => setPostRequirement(s, "r", post, q, level), state);

/** One preference on a post and two on another; then preferences beside a required qualification. */
const PREFERRED: Need[] = [
  ["p0", DRIVER, "preferred"],
  ["p2", BARTENDER, "preferred"],
  ["p2", DRIVER, "preferred"],
];
const MIXED: Need[] = [
  ["p1", DRIVER, "required"],
  ["p0", BARTENDER, "preferred"],
  ["p2", DRIVER, "preferred"],
];

/** What both callers give the solver. */
function inputFor(state: ShiftState): RosterInput {
  const roster = state.rosters[0];
  return { rosterId: "r", userData: solverStaff(state, roster), posts: roster.posts, hours: roster.hours };
}

interface Shown {
  start: number;
  end: number;
  result: boolean[][][];
}

async function solve(state: ShiftState): Promise<{ result: boolean[][][]; shown: Shown[] }> {
  const shown: Shown[] = [];
  const run = await optimizeAllRosters([inputFor(state)], {
    // a copy: what the screen was given at that moment
    onDaysSolved: (_id, start, end, result) => shown.push({ start, end, result: structuredClone(result) }),
  });
  expect(run.allOptimal).toBe(true);
  return { result: run.results.get("r")!.result, shown };
}

/** Who works shift `h`, by post. */
const crew = (result: boolean[][][], h: number) => result.map((post) => post[h].findIndex(Boolean));

function permutations(list: number[]): number[][] {
  if (list.length < 2) return [list];
  return list.flatMap((x, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [x, ...rest]));
}

/** Preferences met on each shift, and the most its own people could meet in any allowed seating (brute force). */
function hitsPerShift(state: ShiftState, result: boolean[][][]): { met: number[]; best: number[] } {
  const { posts, hours } = state.rosters[0];
  const staff = state.userShiftData;
  const hits = preferredHits(staff, posts);
  const eligible = eligibility(staff, posts);
  const score = (people: number[]) => people.reduce((sum, u, p) => sum + hits[u][p], 0);
  const met = hours.map((_, h) => score(crew(result, h)));
  const best = hours.map((_, h) =>
    Math.max(
      ...permutations(crew(result, h))
        .filter((people) => people.every((u, p) => eligible[u][p] && staff[u].constraints[p][h].availability))
        .map(score)
    )
  );
  return { met, best };
}

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

/** Every rule, against the manager's own availability (no mask). */
const violations = (state: ShiftState, result: boolean[][][]) =>
  rosterRuleViolations(state.userShiftData, result, eligibility(state.userShiftData, state.rosters[0].posts));

/** Presses "find schedule" and returns the cells it wrote. */
async function findSchedule(start: ShiftState): Promise<(string | null)[][]> {
  let state = start;
  const outcome = await runFindSchedule({
    state: start,
    rosterId: "r",
    update: (updater) => {
      state = updater(state);
    },
    optimize: optimizeAllRosters,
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
  expect(outcome).toBe("success");
  return state.rosters[0].assignments;
}

const cellsOf = (result: boolean[][][]) => result.map((post) => post.map((shift) => `u${shift.findIndex(Boolean)}`));

describe.each([
  ["daily", false],
  ["weekly", true],
])("a %s roster (real HiGHS)", (_name, weekly) => {
  it.each([
    ["preferred only", PREFERRED],
    ["required and preferred together", MIXED],
  ])("%s: best seats within each shift, everyone's shifts as the solver chose, no rule broken", async (_case, needs) => {
    const state = withNeeds(stateFor(weekly), needs);
    const own = (await solve(withNeeds(stateFor(weekly), needs.filter(([, , level]) => level === "required")))).result;
    const { result } = await solve(state);

    // the same people on every shift, so everyone's number of shifts is the solver's
    state.rosters[0].hours.forEach((_, h) => expect([...crew(result, h)].sort()).toEqual([...crew(own, h)].sort()));
    expect(assignmentsPerPerson(result, PEOPLE)).toEqual(assignmentsPerPerson(own, PEOPLE));
    // no unavailable or unqualified person was seated, and the other rules hold
    expect(violations(state, result)).toEqual([]);

    const { met, best } = hitsPerShift(state, result);
    expect(met).toEqual(best);
    // the solver's own roster leaves preferences unmet: there was something to do
    expect(sum(met)).toBeGreaterThan(sum(hitsPerShift(state, own).met));
    expect(warn).not.toHaveBeenCalled();
  }, 60000);

  it("both callers write the re-seated roster", async () => {
    const state = withNeeds(stateFor(weekly), MIXED);
    const expected = cellsOf((await solve(state)).result);
    expect(await findSchedule(state)).toEqual(expected);
    expect(await autoAssignRoster(state, "r")).toEqual({ ok: true, assignments: expected });
  }, 60000);

  it.each([
    ["no requirement", [] as Need[]],
    ["only a required one", [["p1", DRIVER, "required"]] as Need[]],
  ])("%s: exactly the solver's own result", async (_case, needs) => {
    const state = withNeeds(stateFor(weekly), needs);
    const input = inputFor(state);
    // the solve below optimizeAllRosters, where nothing is re-seated
    const own = weekly ? await optimizeWeekByDay(input.userData) : await optimizeShift(input.userData);
    const run = await optimizeAllRosters([input]);
    expect(run.results.get("r")).toEqual(own);
  }, 60000);
});

it("weekly: the days shown as they are solved are the final week, cell for cell", async () => {
  const { result, shown } = await solve(withNeeds(stateFor(true), PREFERRED));
  expect(shown.map(({ start, end }) => [start, end])).toEqual(Array.from({ length: 7 }, (_, d) => [d * 2, d * 2 + 2]));
  for (const { start, end, result: part } of shown) {
    expect(part).toEqual(result.map((post) => post.slice(start, end)));
  }
}, 60000);
