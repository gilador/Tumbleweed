import {
  computeLevels,
  computeOpHours,
  canCoverRoster,
  needsMoreStaffToCover,
  staffShortfall,
  requiredStaff,
  explainStaffingProblem,
} from "../shiftLevels";

describe("staffShortfall", () => {
  it("without shiftCount: one person per post is the minimum", () => {
    expect(staffShortfall(2, 1)).toBe(1);
    expect(staffShortfall(2, 2)).toBe(0);
    expect(staffShortfall(3, 1)).toBe(2);
    expect(staffShortfall(0, 0)).toBe(0);
    expect(staffShortfall(0, 5)).toBe(0);
  });

  it("with a shift count: one crew for a single shift, two crews for two or more", () => {
    expect(staffShortfall(2, 2, 4)).toBe(2); // needs 4
    expect(staffShortfall(2, 4, 4)).toBe(0);
    // was 0 under the old capacity formula ceil(6/2) = 3; the solver needs two crews of 2
    expect(staffShortfall(2, 3, 3)).toBe(1);
    expect(staffShortfall(2, 2, 3)).toBe(2);
  });

  it("the reported weekly case: 7 posts, 8 staff, 1 shift a day for 7 days -> 6 missing", () => {
    expect(staffShortfall(7, 8, 7)).toBe(6);
    expect(staffShortfall(7, 14, 7)).toBe(0);
  });

  it("is 0 exactly when the matching computeLevels level is feasible", () => {
    for (const posts of [1, 2, 3, 4]) {
      for (const staff of [1, 2, 3, 4, 5, 8]) {
        for (const level of computeLevels(12, posts, staff)) {
          expect(staffShortfall(posts, staff, level.shifts) === 0).toBe(level.feasible);
          if (!level.feasible) {
            expect(staffShortfall(posts, staff, level.shifts)).toBe(level.staffGap);
          }
        }
      }
    }
  });
});

describe("computeLevels", () => {
  // ── Clean divisions filter ──────────────────────────────────
  describe("clean divisions", () => {
    it("only includes shift counts that produce 15-min increment durations", () => {
      const levels = computeLevels(10, 2, 20);
      const shiftCounts = levels.map((l) => l.shifts);

      // 10h: 1×10, 2×5, 4×2.5, 5×2, 8×1.25, 10×1, 20×0.5
      expect(shiftCounts).toContain(1);
      expect(shiftCounts).toContain(2);
      expect(shiftCounts).toContain(4);
      expect(shiftCounts).toContain(5);
      expect(shiftCounts).toContain(10);
      expect(shiftCounts).toContain(20);

      // 3×3.33, 6×1.67, 7×1.43 excluded
      expect(shiftCounts).not.toContain(3);
      expect(shiftCounts).not.toContain(6);
      expect(shiftCounts).not.toContain(7);
    });

    it("durations are all multiples of 0.25h", () => {
      const levels = computeLevels(10, 2, 20);
      for (const level of levels) {
        expect((level.duration * 4) % 1).toBeCloseTo(0, 5);
      }
    });
  });

  // ── Feasibility formula ─────────────────────────────────────
  describe("feasibility: staff ≥ requiredStaff(posts, shifts × days)", () => {
    it("marks feasible when capacity is sufficient", () => {
      // 2 shifts, 5 posts, 12 staff
      // needed = 10, maxPerWorker = ceil(2/2) = 1, available = 12
      const levels = computeLevels(10, 5, 12);
      const level2 = levels.find((l) => l.shifts === 2);
      expect(level2).toBeDefined();
      expect(level2!.feasible).toBe(true);
      expect(level2!.neededSlots).toBe(10);
      expect(level2!.availableSlots).toBe(12);
    });

    it("marks infeasible when capacity is insufficient", () => {
      // 5 shifts, 5 posts, 6 staff: two crews of 5 needed (10)
      // needed = 25 post-shifts a day; 6 staff keep floor(6/2) = 3 posts covered -> 15
      const levels = computeLevels(10, 5, 6);
      const level5 = levels.find((l) => l.shifts === 5);
      expect(level5).toBeDefined();
      expect(level5!.feasible).toBe(false);
      expect(level5!.neededSlots).toBe(25);
      expect(level5!.availableSlots).toBe(15);
      expect(level5!.staffGap).toBe(4);
    });

    it("an odd daily shift count needs two crews too (3 shifts, 2 posts, 3 staff)", () => {
      // the old capacity formula (3 × ceil(3/2) = 6 ≥ 6) said feasible; the solver says no
      const three = computeLevels(24, 2, 3).find((l) => l.shifts === 3)!;
      expect(three.feasible).toBe(false);
      expect(three.staffGap).toBe(1);
      expect(computeLevels(24, 2, 4).find((l) => l.shifts === 3)!.feasible).toBe(true);
    });

    it("single shift feasible when staff >= posts", () => {
      const levels = computeLevels(10, 5, 5);
      const level1 = levels.find((l) => l.shifts === 1);
      expect(level1!.feasible).toBe(true);
    });

    it("single shift infeasible when staff < posts", () => {
      const levels = computeLevels(10, 5, 3);
      const level1 = levels.find((l) => l.shifts === 1);
      expect(level1!.feasible).toBe(false);
    });
  });

  // ── Gap calculations ────────────────────────────────────────
  describe("gap calculations", () => {
    it("computes staffGap for infeasible levels", () => {
      // 4 shifts, 5 posts, 6 staff
      // needed = 20, maxPerWorker = ceil(4/2) = 2, available = 12
      // staffGap = ceil(20/2) - 6 = 4
      const levels = computeLevels(10, 5, 6);
      const level4 = levels.find((l) => l.shifts === 4);
      expect(level4!.feasible).toBe(false);
      expect(level4!.staffGap).toBe(4);
    });

    it("computes postGap for infeasible levels", () => {
      // 4 shifts, 5 posts, 6 staff, available = 12
      // postGap = 5 - floor(12/4) = 5 - 3 = 2
      const levels = computeLevels(10, 5, 6);
      const level4 = levels.find((l) => l.shifts === 4);
      expect(level4!.postGap).toBe(2);
    });

    it("feasible levels have no gap info", () => {
      const levels = computeLevels(10, 2, 12);
      const feasible = levels.filter((l) => l.feasible);
      for (const level of feasible) {
        expect(level.staffGap).toBeUndefined();
        expect(level.postGap).toBeUndefined();
      }
    });
  });

  // ── Rest derivation ─────────────────────────────────────────
  describe("rest derivation", () => {
    it("rest equals duration for multi-shift levels", () => {
      const levels = computeLevels(10, 2, 20);
      const level4 = levels.find((l) => l.shifts === 4);
      expect(level4!.restBetween).toBe(2.5); // duration = 2.5h
    });

    it("rest is 0 for single shift", () => {
      const levels = computeLevels(10, 2, 20);
      const level1 = levels.find((l) => l.shifts === 1);
      expect(level1!.restBetween).toBe(0);
    });
  });

  // ── Per-worker breakdown ────────────────────────────────────
  describe("per-worker breakdown", () => {
    it("computes shifts per worker and work hours", () => {
      // 4 shifts, 5 posts, 12 staff → needed=20, shiftsPerWorker=ceil(20/12)=2
      const levels = computeLevels(10, 5, 12);
      const level4 = levels.find((l) => l.shifts === 4);
      expect(level4!.shiftsPerWorker).toBe(2);
      expect(level4!.workHours).toBe(5); // 2 × 2.5h
    });

    it("minimal load when many staff", () => {
      // 2 shifts, 3 posts, 12 staff → needed=6, shiftsPerWorker=ceil(6/12)=1
      const levels = computeLevels(10, 3, 12);
      const level2 = levels.find((l) => l.shifts === 2);
      expect(level2!.shiftsPerWorker).toBe(1);
      expect(level2!.workHours).toBe(5); // 1 × 5h
    });

    it("infeasible levels have 0 shifts per worker", () => {
      const levels = computeLevels(10, 5, 3);
      const infeasible = levels.filter((l) => !l.feasible);
      for (const level of infeasible) {
        expect(level.shiftsPerWorker).toBe(0);
      }
    });
  });

  // ── Ordering ────────────────────────────────────────────────
  describe("ordering", () => {
    it("levels are sorted by shift count ascending", () => {
      const levels = computeLevels(10, 2, 20);
      for (let i = 1; i < levels.length; i++) {
        expect(levels[i].shifts).toBeGreaterThan(levels[i - 1].shifts);
      }
    });
  });

  // ── Min shift duration ──────────────────────────────────────
  describe("min shift duration", () => {
    it("defaults to 0.5h", () => {
      const levels = computeLevels(10, 2, 20);
      const minDur = Math.min(...levels.map((l) => l.duration));
      expect(minDur).toBeGreaterThanOrEqual(0.5);
    });

    it("custom minimum caps max levels", () => {
      const levels = computeLevels(10, 2, 20, 2.0);
      for (const level of levels) {
        expect(level.duration).toBeGreaterThanOrEqual(2.0);
      }
      // Max shift count = 10/2 = 5
      expect(levels[levels.length - 1].shifts).toBeLessThanOrEqual(5);
    });
  });

  // ── Edge cases ──────────────────────────────────────────────
  describe("edge cases", () => {
    it("returns empty for 0 staff", () => {
      expect(computeLevels(10, 2, 0)).toEqual([]);
    });

    it("returns empty for 0 posts", () => {
      expect(computeLevels(10, 0, 5)).toEqual([]);
    });

    it("returns empty for 0 operation hours", () => {
      expect(computeLevels(0, 2, 5)).toEqual([]);
    });

    it("handles 1h operation", () => {
      const levels = computeLevels(1, 1, 2);
      expect(levels.length).toBeGreaterThanOrEqual(1);
      expect(levels[0].shifts).toBe(1);
      expect(levels[0].duration).toBe(1);
    });

    it("handles large staff count", () => {
      const levels = computeLevels(10, 2, 100);
      // All levels should be feasible with 100 staff
      for (const level of levels) {
        expect(level.feasible).toBe(true);
      }
    });

    it("staff equals posts: only 1 shift feasible", () => {
      const levels = computeLevels(10, 5, 5);
      const feasible = levels.filter((l) => l.feasible);
      expect(feasible.length).toBe(1);
      expect(feasible[0].shifts).toBe(1);
    });
  });
});

describe("requiredStaff (the solver's no-neighbouring-shifts rule)", () => {
  it("one shift: one person per post; two or more in a row: two crews", () => {
    expect(requiredStaff(7, 1)).toBe(7);
    expect(requiredStaff(7, 2)).toBe(14);
    expect(requiredStaff(7, 7)).toBe(14); // weekly, one shift a day
    expect(requiredStaff(2, 3)).toBe(4);
    expect(requiredStaff(0, 5)).toBe(0);
    expect(requiredStaff(3, 0)).toBe(0);
  });
});

describe("weekly levels (days: 7)", () => {
  it("the reported case: 7 posts, 8 staff, 08:00-18:00 -> no option is feasible, 1 shift needs 6 more", () => {
    const levels = computeLevels(10, 7, 8, { days: 7 });
    expect(levels.some((l) => l.feasible)).toBe(false);
    const one = levels.find((l) => l.shifts === 1)!;
    expect(one.staffGap).toBe(6);
    expect(one.postGap).toBe(3); // 8 people keep 4 posts covered on alternate days
    for (const l of levels) expect(l.staffGap).toBe(6);
    expect(canCoverRoster(10, 7, 8, 7)).toBe(false);
    expect(needsMoreStaffToCover("08:00", "18:00", 7, 8, 7)).toBe(true);
  });

  it("the same staff covers a daily roster with one shift", () => {
    expect(computeLevels(10, 7, 8).find((l) => l.shifts === 1)!.feasible).toBe(true);
    expect(canCoverRoster(10, 7, 8)).toBe(true);
  });

  it("boundary: exactly two crews make every weekly option feasible", () => {
    expect(computeLevels(10, 7, 14, { days: 7 }).every((l) => l.feasible)).toBe(true);
    expect(computeLevels(10, 7, 13, { days: 7 }).some((l) => l.feasible)).toBe(false);
    expect(staffShortfall(7, 13, 7)).toBe(1);
  });

  it("the minimum-duration number form still works", () => {
    expect(computeLevels(10, 2, 20, 2.0)).toEqual(computeLevels(10, 2, 20, { minShiftDuration: 2 }));
  });
});

describe("explainStaffingProblem", () => {
  it("a headcount shortfall carries the count; otherwise availability is the problem", () => {
    expect(explainStaffingProblem(7, 8, 7)).toEqual({ kind: "needs_staff", count: 6 });
    expect(explainStaffingProblem(7, 14, 7)).toEqual({ kind: "availability" });
    expect(explainStaffingProblem(2, 1, 1)).toEqual({ kind: "needs_staff", count: 1 });
  });
});

describe("computeOpHours", () => {
  it("computes the span and wraps past midnight", () => {
    expect(computeOpHours("08:00", "18:00")).toBe(10);
    expect(computeOpHours("22:00", "06:00")).toBe(8);
    expect(computeOpHours("08:00", "08:00")).toBe(24);
  });
  it("counts the minutes", () => {
    expect(computeOpHours("08:30", "16:00")).toBe(7.5);
    expect(computeOpHours("08:15", "16:30")).toBe(8.25);
    expect(computeOpHours("22:30", "06:15")).toBe(7.75);
    expect(computeOpHours("08:30", "08:15")).toBe(23.75);
  });
  it("falls back to 08:00-18:00", () => {
    expect(computeOpHours(undefined, undefined)).toBe(10);
  });
});

describe("canCoverRoster", () => {
  it("cannot cover with fewer staff than posts", () => {
    expect(canCoverRoster(10, 2, 1)).toBe(false);
  });
  it("can cover with staff equal to posts", () => {
    expect(canCoverRoster(10, 2, 2)).toBe(true);
  });
  it("cannot cover with zero posts or zero staff", () => {
    expect(canCoverRoster(10, 0, 3)).toBe(false);
    expect(canCoverRoster(10, 3, 0)).toBe(false);
  });
});

describe("needsMoreStaffToCover", () => {
  it("is true only when posts and staff exist but cannot cover", () => {
    expect(needsMoreStaffToCover("08:00", "18:00", 2, 1)).toBe(true);
    expect(needsMoreStaffToCover("08:00", "18:00", 2, 2)).toBe(false);
    expect(needsMoreStaffToCover("08:00", "18:00", 0, 3)).toBe(false);
    expect(needsMoreStaffToCover("08:00", "18:00", 3, 0)).toBe(false);
  });
});
