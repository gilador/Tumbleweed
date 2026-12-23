/**
 * Where a solve result is re-seated for preferences, with scripted solves in place of the worker:
 * two days solved together, both whole-week fallbacks, the check that keeps the solver's own seating,
 * and the solver's own objects when there is nothing to do.
 */
jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../../lib/waitForPaint", () => ({ waitForPaint: jest.fn(() => Promise.resolve()) }));
jest.mock("../shiftSolverClient", () => ({ solveInWorker: jest.fn() }));
jest.mock("../preferredSeating", () => {
  const actual = jest.requireActual("../preferredSeating");
  return { ...actual, reseatForPreferences: jest.fn(actual.reseatForPreferences) };
});

import { reseatForPreferences } from "../preferredSeating";
import { rosterRuleViolations } from "../rosterRules";
import { optimizeAllRosters, type RosterInput } from "../shiftOptimizedService";
import { solveInWorker } from "../shiftSolverClient";
import type { OptimizedShiftResult } from "../shiftSolver";
import type { Post, UserShiftData } from "../../models";

const solver = solveInWorker as jest.Mock;
const reseat = reseatForPreferences as jest.Mock;

let warn: jest.SpyInstance;
beforeEach(() => {
  warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  solver.mockReset();
  reseat.mockClear();
});
afterEach(() => warn.mockRestore());

const DRIVER = "q-driver";
const PER_DAY = 2;
const WEEK = PER_DAY * 7;
/** By shift parity: the people on posts 0 and 1. People 1 and 3 are drivers, so the solver has them on the wrong post. */
const CREWS = [
  [0, 1],
  [2, 3],
];
const RESEATED = [
  [1, 0],
  [3, 2],
];

function input(shifts: number, prefer = true): RosterInput {
  const posts: Post[] = [
    { id: "p0", value: "רכב", ...(prefer ? { requirements: [{ qualificationId: DRIVER, level: "preferred" as const }] } : {}) },
    { id: "p1", value: "שער" },
  ];
  const hours = Array.from({ length: shifts }, (_, h) => ({
    id: `h${h}`,
    value: shifts === WEEK ? `${Math.floor(h / PER_DAY)}·0${8 + (h % PER_DAY)}:00` : `0${8 + h}:00`,
  }));
  const userData: UserShiftData[] = [0, 1, 2, 3].map((u) => ({
    user: { id: `u${u}`, name: `U${u}`, ...(u % 2 ? { qualificationIds: [DRIVER] } : {}) },
    constraints: posts.map((p) => hours.map((h) => ({ postID: p.id, hourID: h.id, availability: true }))),
    totalAssignments: 0,
  }));
  return { rosterId: "r", userData, posts, hours };
}

/** posts x shifts x people, from the crew of each shift. */
const grid = (shifts: number, crewOf: (h: number) => number[]): boolean[][][] =>
  [0, 1].map((p) => Array.from({ length: shifts }, (_, h) => [0, 1, 2, 3].map((u) => crewOf(h)[p] === u)));

const ok = (shifts: number, crewOf = (h: number) => CREWS[h % 2]): OptimizedShiftResult => ({ result: grid(shifts, crewOf), isOptim: true });
const failed: OptimizedShiftResult = { result: [], isOptim: false };
const seated = (shifts: number) => grid(shifts, (h) => RESEATED[h % 2]);

/** Answers each solve by the number of shifts it was given; the results it gave, in order. */
function script(answer: (shifts: number, call: number) => OptimizedShiftResult): OptimizedShiftResult[] {
  const given: OptimizedShiftResult[] = [];
  solver.mockImplementation(async (part: UserShiftData[]) => {
    const result = answer(part[0].constraints[0].length, given.length);
    given.push(result);
    return { result };
  });
  return given;
}

/** Runs the week; `screen` is what the reported parts add up to, a later part replacing an earlier one. */
async function runWeek(roster = input(WEEK)) {
  const parts: Array<[number, number]> = [];
  const screen = grid(WEEK, () => []);
  let fullWeek = false;
  const run = await optimizeAllRosters([roster], {
    onDaysSolved: (_id, start, end, part) => {
      parts.push([start, end]);
      part.forEach((post, p) => post.forEach((cell, h) => (screen[p][start + h] = [...cell])));
    },
    onFullWeek: () => (fullWeek = true),
  });
  return { result: run.results.get("r")!, parts, screen, fullWeek };
}

describe("every part of a week is re-seated before it is shown", () => {
  it("day by day", async () => {
    const given = script((shifts) => ok(shifts));
    const { result, parts, screen, fullWeek } = await runWeek();
    expect(fullWeek).toBe(false);
    expect(parts).toHaveLength(7);
    expect(result.result).toEqual(seated(WEEK));
    expect(screen).toEqual(result.result);
    // the solver's own results are not written to
    given.forEach((r) => expect(r).toEqual(ok(PER_DAY)));
  });

  it("two days solved again together", async () => {
    // the fourth solve (day 3 alone) fails, days 2 and 3 together do not
    script((shifts, call) => (call === 3 ? failed : ok(shifts)));
    const { result, parts, screen, fullWeek } = await runWeek();
    expect(fullWeek).toBe(false);
    expect(parts).toContainEqual([2 * PER_DAY, 4 * PER_DAY]);
    expect(result.result).toEqual(seated(WEEK));
    expect(screen).toEqual(result.result);
  });

  it("the whole week, after a day that failed", async () => {
    script((shifts, call) => (shifts < WEEK && call >= 3 ? failed : ok(shifts)));
    const { result, parts, screen, fullWeek } = await runWeek();
    expect(fullWeek).toBe(true);
    expect(parts[parts.length - 1]).toEqual([0, WEEK]);
    expect(result.result).toEqual(seated(WEEK));
    expect(screen).toEqual(result.result);
  });

  it("the whole week, after days that break a rule together", async () => {
    // each day starts with the crew that ended the day before
    script((shifts) => (shifts < WEEK ? ok(shifts, () => CREWS[0]) : ok(shifts)));
    const { result, parts, screen, fullWeek } = await runWeek();
    expect(fullWeek).toBe(true);
    expect(parts[parts.length - 1]).toEqual([0, WEEK]);
    expect(result.result).toEqual(seated(WEEK));
    expect(screen).toEqual(result.result);
  });
});

describe("a seating that breaks a rule", () => {
  /** Puts the shift's first person on both posts. */
  const broken = (result: boolean[][][]) => [result[0], result[0]];

  it("daily: the solver's own result is kept, with one warning", async () => {
    reseat.mockImplementationOnce(broken);
    const given = script((shifts) => ok(shifts));
    const run = await optimizeAllRosters([input(4)]);
    expect(run.results.get("r")).toBe(given[0]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("keeping the solver's own seating");
  });

  it("weekly: the solver's own days are kept, with one warning for the week", async () => {
    for (let d = 0; d < 7; d++) reseat.mockImplementationOnce(broken);
    script((shifts) => ok(shifts));
    const roster = input(WEEK);
    const { result, screen, fullWeek } = await runWeek(roster);
    expect(fullWeek).toBe(false);
    expect(result.result).toEqual(ok(WEEK).result);
    expect(screen).toEqual(result.result);
    expect(rosterRuleViolations(roster.userData, result.result)).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("nothing to re-seat", () => {
  it("no preferred requirement: the solver's own object, and the re-seating never runs", async () => {
    const given = script((shifts) => ok(shifts));
    const run = await optimizeAllRosters([input(4, false)]);
    expect(run.results.get("r")).toBe(given[0]);
    expect((await runWeek(input(WEEK, false))).result.result).toEqual(ok(WEEK).result);
    expect(reseat).not.toHaveBeenCalled();
  });

  it("a preference already met: the solver's own object", async () => {
    const given = script((shifts) => ok(shifts, (h) => RESEATED[h % 2]));
    const run = await optimizeAllRosters([input(4)]);
    expect(run.results.get("r")).toBe(given[0]);
  });

  it("a failed solve is passed on as it is", async () => {
    script(() => failed);
    const run = await optimizeAllRosters([input(4)]);
    expect(run.results.get("r")).toBe(failed);
    expect(reseat).not.toHaveBeenCalled();
  });
});
