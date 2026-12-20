/**
 * A weekly roster solved day by day (rollingSolve.ts): the real HiGHS (node build) for the rules and
 * the fairness, a fake part solver for the order of events and the fallbacks.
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

import { optimizeAllRosters, optimizeWeekByDay } from "../shiftOptimizedService";
import { solveShift, convertToLPFormat, type OptimizedShiftResult } from "../shiftSolver";
import { isWeeklyRoster, solveWeekByDay, type PartSolver } from "../rollingSolve";
import { rosterRuleViolations, fairness } from "../rosterRules";
import type { UniqueString, UserShiftData } from "../../models";
import { waitForPaint } from "../../lib/waitForPaint";

beforeEach(() => {
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

const DAYS = 7;

/** A week of `perDay` shifts a day; `available(person, post, day, shiftOfDay)`. */
function week(people: number, posts: number, perDay: number, available: (u: number, p: number, d: number, s: number) => boolean = () => true): UserShiftData[] {
  return Array.from({ length: people }, (_, u) => ({
    user: { id: `u${u}`, name: `U${u}` },
    constraints: Array.from({ length: posts }, (_, p) =>
      Array.from({ length: perDay * DAYS }, (_, h) => ({
        postID: `p${p}`,
        hourID: `h${h}`,
        availability: available(u, p, Math.floor(h / perDay), h % perDay),
      }))
    ),
    totalAssignments: 0,
  })) as unknown as UserShiftData[];
}

/** Who holds post `p` on shift `h` (-1 nobody). */
const who = (result: boolean[][][], p: number, h: number) => result[p][h].findIndex(Boolean);

function weeklyHours(perDay: number): UniqueString[] {
  return Array.from({ length: perDay * DAYS }, (_, h) => ({ id: `h${h}`, value: `${Math.floor(h / perDay)}·${String(8 + (h % perDay)).padStart(2, "0")}:00` }));
}

/** Each day solved alone with the plain model: no carry across days, no fairness seed. */
async function naiveByDay(userData: UserShiftData[], perDay: number): Promise<boolean[][][]> {
  const posts = userData[0].constraints.length;
  const out: boolean[][][] = Array.from({ length: posts }, () => []);
  for (let d = 0; d < DAYS; d++) {
    const part = userData.map((u) => ({ ...u, constraints: u.constraints.map((row) => row.slice(d * perDay, (d + 1) * perDay)) }));
    const r = (await solveShift(part)).result;
    expect(r.isOptim).toBe(true);
    for (let p = 0; p < posts; p++) out[p].push(...r.result[p]);
  }
  return out;
}

describe("the model's options", () => {
  it("without options it is the whole-roster model; the seed moves each person's earlier count to the right-hand side", () => {
    const m = [[[true, true]], [[true, true]]]; // 2 people, 1 post, 2 shifts
    const plain = convertToLPFormat(m);
    expect(plain).toContain("- 1 above_avg_0 + 1 below_avg_0 = 1\n");
    expect(convertToLPFormat(m, {})).toBe(plain);
    const seeded = convertToLPFormat(m, { priorAssigned: [2, 0], expectedAvg: 3 });
    expect(seeded).toContain("- 1 above_avg_0 + 1 below_avg_0 = 1\n");
    expect(seeded).toContain("- 1 above_avg_1 + 1 below_avg_1 = 3\n");
  });

  it("knows a weekly roster by its shifts", () => {
    expect(isWeeklyRoster(weeklyHours(2))).toBe(true);
    expect(isWeeklyRoster([{ id: "a", value: "08:00" }])).toBe(false);
    expect(isWeeklyRoster([])).toBe(false);
  });
});

describe("day by day with the real HiGHS", () => {
  it.each([
    [2, 2, 5],
    [3, 3, 8],
    [4, 2, 6],
  ])("%i shifts a day x %i posts x %i staff: every rule holds, and as fair as the whole-week solve", async (perDay, posts, people) => {
    const data = week(people, posts, perDay);
    const rolled = await optimizeWeekByDay(data);
    expect(rolled.isOptim).toBe(true);
    expect(rolled.path).toEqual({ blocks: Array.from({ length: DAYS }, (_, d) => [d, d]), fullWeek: false });
    expect(rosterRuleViolations(data, rolled.result)).toEqual([]);

    const full = (await solveShift(data)).result;
    expect(full.isOptim).toBe(true);
    expect(rosterRuleViolations(data, full.result)).toEqual([]);
    expect(fairness(rolled.result, people).spread).toBeLessThanOrEqual(fairness(full.result, people).spread + 1);
  }, 60000);

  it("keeps the rule across days: the naive day-alone solve breaks it, the carry does not", async () => {
    // 1 post, 4 shifts a day, people X=0 Y=1 Z=2 W=3. Day 0: Y, Z, Y, then only X on the last shift.
    // Day 1 alone prefers X on its first shift (Z already has shift 2); X just had day 0's last shift.
    const X = 0, Y = 1, Z = 2;
    const day0 = [[Y], [Z], [Y], [X]];
    const day1 = [[X, Z], [Y], [Z], [Y]];
    const data = week(4, 1, 4, (u, _p, d, s) => (d === 0 ? day0[s].includes(u) : d === 1 ? day1[s].includes(u) : true));

    const naive = await naiveByDay(data, 4);
    expect(who(naive, 0, 3)).toBe(X);
    expect(who(naive, 0, 4)).toBe(X);
    expect(rosterRuleViolations(data, naive)).toContainEqual({ rule: "neighbouring-shifts", shift: 3, person: X });

    const rolled = await optimizeWeekByDay(data);
    expect(rolled.isOptim).toBe(true);
    expect(who(rolled.result, 0, 3)).toBe(X);
    expect(who(rolled.result, 0, 4)).toBe(Z);
    expect(rosterRuleViolations(data, rolled.result)).toEqual([]);
  }, 60000);

  it("seeds the fairness goal with the earlier days", async () => {
    // 1 post, 2 shifts a day, people A B C D. Day 0 can only be A then B; day 1 can be A/C then B/D.
    // Alone, day 1 has no preference; seeded with day 0 it gives the shifts to C and D.
    const A = 0, B = 1, C = 2, D = 3;
    const day0 = [[A], [B]];
    const day1 = [[A, C], [B, D]];
    const data = week(4, 1, 2, (u, _p, d, s) => (d === 0 ? day0[s].includes(u) : d === 1 ? day1[s].includes(u) : true));
    const rolled = await optimizeWeekByDay(data);
    expect(rolled.isOptim).toBe(true);
    expect([who(rolled.result, 0, 2), who(rolled.result, 0, 3)]).toEqual([C, D]);
    expect(rosterRuleViolations(data, rolled.result)).toEqual([]);
    // 14 shifts over 4 people: 3 or 4 each
    expect(fairness(rolled.result, 4).spread).toBeLessThanOrEqual(1);
  }, 60000);

  it("re-solves the previous day with the blocked one when the earlier choice blocks it", async () => {
    // 1 post, 4 shifts a day, people X=0 Y=1 W=2 V=3. Day 0 alone puts X on its last shift (fairest);
    // day 1's first shift can only be X: day 1 alone fails, days 0-1 together put W there instead.
    const X = 0, Y = 1, W = 2, V = 3;
    const day0 = [[W], [Y], [V], [X, W]];
    const day1 = [[X], [Y], [V], [W]];
    const data = week(4, 1, 4, (u, _p, d, s) => (d === 0 ? day0[s].includes(u) : d === 1 ? day1[s].includes(u) : true));
    const solved: Array<[number, number]> = [];
    const rolled = await optimizeWeekByDay(data, { onDaysSolved: (start, end) => solved.push([start, end]) });
    expect(rolled.isOptim).toBe(true);
    expect(rolled.path.blocks.slice(0, 2)).toEqual([[0, 0], [0, 1]]);
    expect(rolled.path.fullWeek).toBe(false);
    expect(solved.slice(0, 3)).toEqual([[0, 4], [0, 8], [8, 12]]);
    expect(who(rolled.result, 0, 3)).toBe(W);
    expect(who(rolled.result, 0, 4)).toBe(X);
    expect(rosterRuleViolations(data, rolled.result)).toEqual([]);
  }, 60000);

  it("stops at once when the first day alone is proven infeasible (so is the week)", async () => {
    // one person, 1 post, 3 shifts a day: two neighbouring shifts need the same person
    const parts: number[] = [];
    const rolled = await solveWeekByDay(week(1, 1, 3), async (part, o) => {
      parts.push(part[0].constraints[0].length);
      return (await solveShift(part, o)).result;
    });
    expect(rolled.isOptim).toBe(false);
    expect(rolled.solverStatus).toBe("Infeasible");
    expect(rolled.path).toEqual({ blocks: [], fullWeek: false });
    expect(parts).toEqual([3]);
    expect(rolled.result).toHaveLength(1);
    expect(rolled.result[0]).toHaveLength(21);
  }, 60000);

  it("a shift nobody can take goes to the whole-week solve, which reports it as before", async () => {
    const data = week(3, 1, 2, (_u, _p, d, s) => !(d === 3 && s === 1));
    const rolled = await optimizeWeekByDay(data);
    expect(rolled.isOptim).toBe(false);
    expect(rolled.path.fullWeek).toBe(true);
    expect(rolled.infeasiblePositions?.map((p) => p.time_slot)).toEqual([7]);
  }, 60000);

  it("lets the browser paint each solved day before the next day starts", async () => {
    const events: string[] = [];
    (waitForPaint as jest.Mock).mockImplementation(async () => {
      events.push("paint");
    });
    const rolled = await optimizeWeekByDay(week(5, 2, 2), {
      onDayStart: (day) => events.push(`start ${day}`),
      onDaysSolved: (start) => events.push(`shown ${start / 2}`),
    });
    expect(rolled.isOptim).toBe(true);
    expect(events).toEqual([
      "start 0", "shown 0",
      ...[1, 2, 3, 4, 5, 6].flatMap((d) => [`start ${d}`, "paint", `shown ${d}`]),
    ]);
  }, 60000);

  it("sends the worker only what the solver reads (no other rosters' availability)", async () => {
    const parts: UserShiftData[][] = [];
    const data = week(5, 2, 2).map((u) => ({ ...u, constraintsByRoster: { other: u.constraints } }));
    // through optimizeWeekByDay's part solver: the main-thread solve sees what the worker would get
    const spy = jest.spyOn(await import("../shiftSolver"), "solveShift").mockImplementation(async (part) => {
      parts.push(part);
      return { result: { result: [], isOptim: false, error: "stop" } };
    });
    await optimizeWeekByDay(data);
    spy.mockRestore();
    expect(parts.length).toBeGreaterThan(0);
    for (const part of parts) for (const u of part) expect(Object.keys(u).sort()).toEqual(["constraints", "totalAssignments", "user"]);
  }, 60000);

  it("optimizeAllRosters solves a weekly roster day by day and a daily roster in one solve", async () => {
    const days: number[] = [];
    const weekly = week(5, 2, 2);
    const daily = weekly.map((u) => ({ ...u, constraints: u.constraints.map((row) => row.slice(0, 3)) }));
    const run = await optimizeAllRosters(
      [
        { rosterId: "w", userData: weekly, posts: [{ id: "p0", value: "A" }, { id: "p1", value: "B" }], hours: weeklyHours(2) },
        { rosterId: "d", userData: daily, posts: [{ id: "p0", value: "A" }, { id: "p1", value: "B" }], hours: [{ id: "a", value: "08:00" }, { id: "b", value: "09:00" }, { id: "c", value: "10:00" }] },
      ],
      { onDayStart: (_id, day) => days.push(day) }
    );
    expect(run.allOptimal).toBe(true);
    expect(days).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(rosterRuleViolations(weekly, run.results.get("w")!.result)).toEqual([]);
    expect(rosterRuleViolations(daily, run.results.get("d")!.result)).toEqual([]);
  }, 60000);
});

describe("day by day with a fake part solver", () => {
  const people = 4, posts = 1, perDay = 2;
  const data = week(people, posts, perDay);
  const ok = (shifts: number): OptimizedShiftResult => ({
    // person (h % 2) on shift h: no neighbours within the part
    result: [Array.from({ length: shifts }, (_, h) => Array.from({ length: people }, (_, u) => u === 2 + (h % 2)))],
    isOptim: true,
  });
  const fail: OptimizedShiftResult = { result: [], isOptim: false, error: "no", solverStatus: "Infeasible" };
  const parts = (calls: jest.Mock) => calls.mock.calls.map(([part]) => part[0].constraints[0].length);

  it("reports each day as it starts and as it is solved, in order", async () => {
    const events: string[] = [];
    const solve = jest.fn<ReturnType<PartSolver>, Parameters<PartSolver>>(async (part) => ok(part[0].constraints[0].length));
    const r = await solveWeekByDay(data, solve, {
      onDayStart: (day, total) => events.push(`start ${day}/${total}`),
      onDaysSolved: (start, end) => events.push(`solved ${start}-${end}`),
    });
    expect(r.isOptim).toBe(true);
    expect(events).toEqual(Array.from({ length: DAYS }, (_, d) => [`start ${d}/7`, `solved ${d * 2}-${d * 2 + 2}`]).flat());
  });

  it("carries the previous day's last shift and the earlier counts into each day", async () => {
    const solve = jest.fn<ReturnType<PartSolver>, Parameters<PartSolver>>(async (part) => ok(part[0].constraints[0].length));
    await solveWeekByDay(data, solve);
    const [part1, options1] = solve.mock.calls[1];
    // day 0 ended with person 3: not available for day 1's first shift (any post), available after
    expect(part1[3].constraints[0][0].availability).toBe(false);
    expect(part1[3].constraints[0][1].availability).toBe(true);
    expect(part1[2].constraints[0][0].availability).toBe(true);
    expect(options1).toEqual({ priorAssigned: [0, 0, 1, 1], expectedAvg: (posts * 4) / people });
    // the input itself is untouched
    expect(data[3].constraints[0][2].availability).toBe(true);
    expect(solve.mock.calls[0][1]).toEqual({ priorAssigned: [0, 0, 0, 0], expectedAvg: (posts * 2) / people });
  });

  it("day fails, the two days together succeed: continues day by day", async () => {
    let n = 0;
    const solve = jest.fn<ReturnType<PartSolver>, Parameters<PartSolver>>(async (part) => (++n === 4 ? fail : ok(part[0].constraints[0].length)));
    const r = await solveWeekByDay(data, solve);
    expect(r.isOptim).toBe(true);
    // the 4th solve (day 3) fails; days 2-3 together are solved
    expect(parts(solve)).toEqual([2, 2, 2, 2, 4, 2, 2, 2]);
    expect(r.path.blocks).toEqual([[0, 0], [1, 1], [2, 2], [2, 3], [4, 4], [5, 5], [6, 6]]);
    // the two days carry day 1's last shift and the counts of days 0-1
    expect(solve.mock.calls[4][0][3].constraints[0][0].availability).toBe(false);
    expect(solve.mock.calls[4][1]).toEqual({ priorAssigned: [0, 0, 2, 2], expectedAvg: (posts * 8) / people });
  });

  it("day fails and the two days fail too: the whole week in one model", async () => {
    let n = 0;
    const solve = jest.fn<ReturnType<PartSolver>, Parameters<PartSolver>>(async (part) => {
      n++;
      if (n === 4 || n === 5) return fail;
      return ok(part[0].constraints[0].length);
    });
    const solved: Array<[number, number]> = [];
    const r = await solveWeekByDay(data, solve, { onDaysSolved: (s, e) => solved.push([s, e]) });
    expect(parts(solve)).toEqual([2, 2, 2, 2, 4, 14]);
    expect(solve.mock.calls[5]).toHaveLength(1); // the plain whole-roster model, no options
    expect(r.isOptim).toBe(true);
    expect(r.path.fullWeek).toBe(true);
    expect(solved[solved.length - 1]).toEqual([0, 14]);
  });

  it("the whole week fails too: a failure, never a partial week", async () => {
    let n = 0;
    const solve = jest.fn<ReturnType<PartSolver>, Parameters<PartSolver>>(async (part) => (++n >= 3 ? { ...fail, result: [[[false]]] } : ok(part[0].constraints[0].length)));
    const r = await solveWeekByDay(data, solve);
    expect(r.isOptim).toBe(false);
    expect(r.path.fullWeek).toBe(true);
  });

  it("the first day fails without a proof (e.g. a time limit): the whole week in one model", async () => {
    let n = 0;
    const solve = jest.fn<ReturnType<PartSolver>, Parameters<PartSolver>>(async (part) => (++n === 1 ? { ...fail, solverStatus: "Time limit reached" } : ok(part[0].constraints[0].length)));
    const r = await solveWeekByDay(data, solve);
    expect(parts(solve)).toEqual([2, 14]);
    expect(r.isOptim).toBe(true);
  });

  it("the solver engine fails: stops with its error, no fallback", async () => {
    let n = 0;
    const solve = jest.fn<ReturnType<PartSolver>, Parameters<PartSolver>>(async (part) =>
      ++n === 2 ? { result: [], isOptim: false, errorCode: "engine-unavailable" } : ok(part[0].constraints[0].length)
    );
    const r = await solveWeekByDay(data, solve);
    expect(r.isOptim).toBe(false);
    expect(r.errorCode).toBe("engine-unavailable");
    expect(parts(solve)).toEqual([2, 2]);
  });

  it("stops when cancelled, reporting nothing more", async () => {
    let stop = false;
    const solved: number[] = [];
    const solve = jest.fn<ReturnType<PartSolver>, Parameters<PartSolver>>(async (part) => {
      if (solve.mock.calls.length === 3) stop = true; // the user changed the roster during day 2
      return ok(part[0].constraints[0].length);
    });
    const r = await solveWeekByDay(data, solve, { isCancelled: () => stop, onDaysSolved: (s) => solved.push(s) });
    expect(r.cancelled).toBe(true);
    expect(r.isOptim).toBe(false);
    expect(solved).toEqual([0, 2]);
    expect(solve).toHaveBeenCalledTimes(3);
  });

  it("optimizeAllRosters stops at a cancelled week and says so", async () => {
    let stop = false;
    const run = await optimizeAllRosters(
      [{ rosterId: "w", userData: data, posts: [{ id: "p0", value: "A" }], hours: weeklyHours(perDay) }],
      { onDaysSolved: () => (stop = true), isCancelled: () => stop }
    );
    expect(run.cancelled).toBe(true);
    expect(run.allOptimal).toBe(false);
    expect(run.results.size).toBe(0);
  }, 60000);
});
