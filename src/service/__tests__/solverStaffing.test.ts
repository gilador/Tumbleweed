/**
 * The real HiGHS solver (node build of the `highs` package) against the staffing prediction the
 * app shows on the shift-intensity chips (shiftLevels). The solver forbids one person on two
 * neighbouring shifts of the roster's flat shift list, so a weekly roster's last shift of a day
 * and the next day's first shift count as neighbours too.
 */
jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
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

import { optimizeShift } from "../shiftOptimizedService";
import { computeLevels, requiredStaff, staffShortfall } from "../shiftLevels";
import type { UserShiftData } from "../../models";

beforeEach(() => {
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

/** `staff` people, all available on every post and shift of a roster with `slots` shifts in a row. */
function everyoneAvailable(posts: number, slots: number, staff: number): UserShiftData[] {
  return Array.from({ length: staff }, (_, u) => ({
    user: { id: `u${u}`, name: `U${u}` },
    constraints: Array.from({ length: posts }, (_, p) =>
      Array.from({ length: slots }, (_, h) => ({ postID: `p${p}`, hourID: `h${h}`, availability: true }))
    ),
  })) as unknown as UserShiftData[];
}

async function solves(posts: number, slots: number, staff: number): Promise<boolean> {
  return (await optimizeShift(everyoneAvailable(posts, slots, staff))).isOptim;
}

describe("the solver's staffing need (real HiGHS)", () => {
  it("the reported case: weekly, 1 shift a day, 7 posts, 8 staff cannot be solved", async () => {
    // 7 days x 1 shift = 7 shifts in a row; neighbouring days need different people
    expect(await solves(7, 7, 8)).toBe(false);
    expect(await solves(7, 7, 13)).toBe(false); // the old capacity formula's answer is not enough
    expect(await solves(7, 7, 14)).toBe(true); // two crews of 7, alternating days
  }, 60000);

  it("a single shift needs one person per post", async () => {
    expect(await solves(7, 1, 7)).toBe(true);
    expect(await solves(7, 1, 6)).toBe(false);
  }, 60000);

  it("an odd number of daily shifts still needs two crews (3 shifts, 2 posts)", async () => {
    expect(await solves(2, 3, 3)).toBe(false);
    expect(await solves(2, 3, 4)).toBe(true);
  }, 60000);

  it("agrees with requiredStaff on small rosters", async () => {
    for (const posts of [1, 2, 3]) {
      for (const slots of [1, 2, 3, 5, 7]) {
        const need = requiredStaff(posts, slots);
        expect(await solves(posts, slots, need)).toBe(true);
        expect(await solves(posts, slots, need - 1)).toBe(false);
      }
    }
  }, 120000);
});

describe("the chips' prediction for the reported case", () => {
  it("weekly: 1 shift a day is not feasible with 8 staff and 6 are missing", () => {
    const one = computeLevels(10, 7, 8, { days: 7 }).find((l) => l.shifts === 1)!;
    expect(one.feasible).toBe(false);
    expect(one.staffGap).toBe(6);
    expect(staffShortfall(7, 8, 7)).toBe(6);
  });
});
