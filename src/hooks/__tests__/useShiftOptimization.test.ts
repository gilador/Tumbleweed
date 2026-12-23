jest.mock("../../lib/analytics", () => ({
  trackEvent: jest.fn(),
}));

import { readFileSync } from "fs";
import { resolve } from "path";
import { formatOptimizationDuration } from "../useShiftOptimization";

describe("handleOptimize infeasibility guard (source)", () => {
  const src = readFileSync(resolve(__dirname, "../useShiftOptimization.ts"), "utf-8");
  const lvl = readFileSync(resolve(__dirname, "../useLevels.ts"), "utf-8");
  // the run itself (after the guard) is service/findScheduleRun.ts; its behaviour: service/__tests__/findScheduleRun.test.ts
  const run = readFileSync(resolve(__dirname, "../../service/findScheduleRun.ts"), "utf-8");
  const start = src.indexOf("const handleOptimize");
  const body = src.slice(start);
  const guardAt = body.indexOf("guardPosts === 0");
  const solverAt = body.indexOf("await runFindSchedule(");

  it("checks posts, staff, shifts and the staff the roster's own shifts need before the solver runs", () => {
    expect(guardAt).toBeGreaterThan(-1);
    expect(solverAt).toBeGreaterThan(guardAt);
    const pre = body.slice(0, solverAt);
    // all of the roster's shifts in a row (a weekly roster's hours span the week)
    expect(pre).toContain("const guardShortfall = staffShortfall(guardPosts, guardStaff, guardHours);");
    const guard = body.slice(guardAt, solverAt);
    expect(guard).toContain("guardStaff === 0");
    expect(guard).toContain("guardHours === 0");
    expect(guard).toContain("guardShortfall > 0");
    expect(guard).not.toContain("canCoverRoster");
    expect(guard).toContain('t("optimizationNeedsStaff", { count: guardShortfall })');
    // a staff shortfall lights the Staff tab's red dot, as a failed run does
    expect(guard).toMatch(/if \(guardShortfall > 0\) \{\s+\/\/[^\n]*\n\s+setRecoilState\(\(prev\) => \(\{ \.\.\.prev, optimizationFailed: true \}\)\);/);
    expect(guard).toMatch(/\} else \{\s+showError\(t\("optimizationInfeasible"\)\);\s+\}\s+return;/);
  });

  it("too few qualified people for the same shifts: named in the toast, the red dot, no solve", () => {
    // one value for the guard and for the disabled button
    expect(src).toContain("const shiftCount = activeRoster.hours?.length || 0;");
    expect(src).toMatch(
      /const missingQualified = useMemo\(\s+\(\) => requirementShortfall\(activeRoster\.posts \?\? \[\], recoilState\.userShiftData \?\? \[\], shiftCount\),/
    );
    expect(src).toContain("shortfall: missingQualified,");
    expect(body.slice(0, guardAt)).toContain("const guardHours = shiftCount;");
    expect(body.slice(0, guardAt)).toContain("const guardMissing = missingQualified;");
    const guard = body.slice(guardAt, solverAt);
    expect(guard).toMatch(
      /guardShortfall > 0 \|\| guardMissing\) \{\s+if \(guardMissing\) \{\s+setRecoilState\(\(prev\) => \(\{ \.\.\.prev, optimizationFailed: true \}\)\);\s+showError\(missingText\(guardMissing\)\);\s+\} else if \(guardShortfall > 0\)/
    );
  });

  it("post-run failures say how many people are missing, else that availability is the problem", () => {
    expect(body).toContain("const problem = explainStaffingProblem(guardPosts, guardStaff, guardHours, guardMissing);");
    expect(body).toContain('if (problem.kind === "needs_qualified") return missingText(problem.shortfall);');
    expect(body).toMatch(
      /problem\.kind === "needs_staff"\s+\? t\("optimizationNeedsStaff", \{ count: problem\.count \}\)\s+: t\("optimizationAvailabilityInfeasible"\)/
    );
    expect(body.slice(solverAt)).toContain("staffingProblemMessage,");
    expect(run).toContain("let detailedMessage = deps.staffingProblemMessage();");
    // no 7d exclusion any more: the count covers weekly rosters too
    expect(run).not.toContain('scheduleMode !== "7d"');
    expect(run).not.toContain('t("optimizationInfeasible")');
  });

  it("only flags optimizationFailed when the failure is not engine-unavailable", () => {
    expect(run).toContain('optimizationFailed: result?.errorCode !== "engine-unavailable" ? true : next.optimizationFailed,');
    expect(run.match(/optimizationFailed: /g)).toHaveLength(2);
  });

  it("both locales define optimizationNeedsStaff with identical key sets", () => {
    const en = JSON.parse(readFileSync(resolve(__dirname, "../../locales/en.json"), "utf-8"));
    const he = JSON.parse(readFileSync(resolve(__dirname, "../../locales/he.json"), "utf-8"));
    expect(en.optimizationNeedsStaff).toContain("{{count}}");
    expect(he.optimizationNeedsStaff).toContain("{{count}}");
    expect(Object.keys(he).sort()).toEqual(Object.keys(en).sort());
  });

  it("runs after the isOptimizeDisabled early return", () => {
    const early = body.indexOf("if (isOptimizeDisabled && !optimizeStatus.shortfall)");
    expect(early).toBeGreaterThan(-1);
    expect(early).toBeLessThan(guardAt);
  });

  it("shows the staffing error instead of success when nothing got assigned", () => {
    expect(run).toMatch(/if \(!assignedAny\) \{\s+deps\.showError\(deps\.staffingProblemMessage\(\)\);\s+return "failed";\s+\}/);
  });

  it("useLevels shares the opHours formula and judges weekly rosters over 7 days", () => {
    expect(lvl).toContain("computeOpHours(startTime, endTime)");
    expect(lvl).not.toContain("opHours += 24");
    expect(lvl).toContain("const days = rosterDays(activeRoster.scheduleMode);");
    expect(lvl).toContain("computeLevels(opHours, posts, staff, { days })");
  });

  it("both locales define the availability failure message", () => {
    const en = JSON.parse(readFileSync(resolve(__dirname, "../../locales/en.json"), "utf-8"));
    const he = JSON.parse(readFileSync(resolve(__dirname, "../../locales/he.json"), "utf-8"));
    expect(en.optimizationAvailabilityInfeasible).toBeTruthy();
    expect(he.optimizationAvailabilityInfeasible).toBeTruthy();
    // number-neutral Hebrew (like needMoreStaff): "חסרים אנשי צוות: N"
    expect(he.optimizationNeedsStaff).toContain("חסרים אנשי צוות: {{count}}");
  });
});

describe("formatOptimizationDuration", () => {
  it("formats 0ms as '0ms'", () => {
    expect(formatOptimizationDuration(0)).toBe("0ms");
  });

  it("formats sub-second durations with ms precision", () => {
    expect(formatOptimizationDuration(320)).toBe("320ms");
    expect(formatOptimizationDuration(999)).toBe("999ms");
  });

  it("clamps negative durations to 0ms", () => {
    expect(formatOptimizationDuration(-50)).toBe("0ms");
  });

  it("formats the 1000ms boundary as '1.0s'", () => {
    expect(formatOptimizationDuration(1000)).toBe("1.0s");
  });

  it("formats seconds with one decimal", () => {
    expect(formatOptimizationDuration(1050)).toBe("1.1s");
    expect(formatOptimizationDuration(1249)).toBe("1.2s");
  });

  it("formats the 59999ms boundary as '60.0s'", () => {
    expect(formatOptimizationDuration(59999)).toBe("60.0s");
  });

  it("formats the 60000ms boundary as '1m 0s'", () => {
    expect(formatOptimizationDuration(60000)).toBe("1m 0s");
  });

  it("rounds seconds inside the minutes tier", () => {
    expect(formatOptimizationDuration(61500)).toBe("1m 2s");
  });

  it("re-distributes when rounded seconds would equal 60", () => {
    // 119500ms → 120s total → 2m 0s (avoids degenerate '1m 60s')
    expect(formatOptimizationDuration(119500)).toBe("2m 0s");
  });

  it("formats large minute durations", () => {
    expect(formatOptimizationDuration(185000)).toBe("3m 5s");
  });

  it("produces an LTR-safe atomic token when wrapped in parens for RTL interpolation", () => {
    const formatted = `(${formatOptimizationDuration(1200)})`;
    expect(formatted).toBe("(1.2s)");
    // Simulating the Hebrew template interpolation in i18next
    const hebrewTemplate = "שיבוצי המשמרות אופטמו בהצלחה {{duration}}";
    const interpolated = hebrewTemplate.replace("{{duration}}", formatted);
    expect(interpolated).toBe("שיבוצי המשמרות אופטמו בהצלחה (1.2s)");
    expect(interpolated.includes(formatted)).toBe(true);
  });
});
