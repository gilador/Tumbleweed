/**
 * The roster's day strip marks (dayMarks.ts), the strip's drawing of them (DayTabStrip) and the
 * find-schedule button's day progress (FindScheduleProgress).
 * Components are checked as source text (Jest runs in node here).
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import { fullyAssignedDays, progressForRoster, rosterDayMarks } from "../dayMarks";

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");

/** posts x (7 x perDay) cells, all assigned except `holes` ([post, hour]). */
function week(posts: number, perDay: number, holes: Array<[number, number]> = []): (string | null)[][] {
  const a = Array.from({ length: posts }, () => Array.from({ length: perDay * 7 }, () => "u" as string | null));
  for (const [p, h] of holes) a[p][h] = null;
  return a;
}

describe("fullyAssignedDays", () => {
  it("a day with every cell assigned is done", () => {
    expect([...fullyAssignedDays(week(2, 3), 2, 21)]).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("one empty cell (any post) takes the day's mark away, and only that day's", () => {
    expect([...fullyAssignedDays(week(2, 3, [[1, 7]]), 2, 21)]).toEqual([0, 1, 3, 4, 5, 6]);
    expect([...fullyAssignedDays(week(2, 3, [[0, 0], [0, 20]]), 2, 21)]).toEqual([1, 2, 3, 4, 5]);
  });

  it("missing rows or cells count as empty", () => {
    expect(fullyAssignedDays(undefined, 2, 21).size).toBe(0);
    expect([...fullyAssignedDays([week(1, 3)[0]], 2, 21)]).toEqual([]);
  });

  it("no posts or no shifts: nothing is done", () => {
    expect(fullyAssignedDays([], 0, 21).size).toBe(0);
    expect(fullyAssignedDays(week(2, 3), 2, 0).size).toBe(0);
  });

  it("a daily roster (not a whole week of shifts) is not applicable", () => {
    expect(fullyAssignedDays([["u", "u", "u"]], 1, 3).size).toBe(0);
  });
});

describe("rosterDayMarks", () => {
  it("without a run: the roster's own fully assigned days, nothing busy", () => {
    expect(rosterDayMarks(week(1, 2, [[0, 5]]), 1, 14)).toEqual({ doneDays: new Set([0, 1, 3, 4, 5, 6]), busyDay: null });
  });

  it("during a run: the days before the one being solved are done, that day is busy, later days have no mark", () => {
    // the old roster is full, but its later days are about to be replaced
    expect(rosterDayMarks(week(1, 2), 1, 14, { day: 3, total: 7 })).toEqual({ doneDays: new Set([0, 1]), busyDay: 2 });
    expect(rosterDayMarks(week(1, 2), 1, 14, { day: 1, total: 7 })).toEqual({ doneDays: new Set(), busyDay: 0 });
  });
});

describe("DayTabStrip marks (source)", () => {
  const STRIP = read("../../components/DayTabStrip.tsx");

  it("draws a green check after the label of a done day and a small spinner on the busy day", () => {
    expect(STRIP).toContain('<IconCheck size={12} stroke={3} className="text-emerald-600 dark:text-emerald-400" />');
    expect(STRIP).toContain('<IconLoader2 size={12} className="animate-spin" />');
    expect(STRIP.indexOf("{label}</span>")).toBeLessThan(STRIP.indexOf('data-testid="day-mark"'));
  });

  it("keeps the icon's room on every chip when marks are on, and only then", () => {
    expect(STRIP).toMatch(/\{showMarks && \([\s\S]*?<span aria-hidden data-testid="day-mark" className="inline-flex w-3 h-3/);
    expect(STRIP).toContain("const showMarks = doneDays !== undefined || busyDay !== null;");
  });

  it("names a done day as assigned", () => {
    expect(STRIP).toContain('const chipName = isDone ? `${longLabel} · ${t("dayAssigned")}` : longLabel;');
  });

  it("is used with marks only by the roster's strips", () => {
    expect(read("../../components/AvailabilityTableView.tsx")).toContain("{...rosterDayMarks(assignments, posts.length, hours.length, dayProgress)}");
    expect(read("../../components/mobile/AssignmentsTab.tsx")).toContain(
      "{...rosterDayMarks(assignments, posts.length, hours.length, isOptimizing ? dayProgress : null)}"
    );
    for (const other of ["AvailabilityHeatmap.tsx", "AvailabilityHeatmapCompact.tsx", "mobile/StaffAvailability.tsx"]) {
      expect(read(`../../components/${other}`)).not.toMatch(/doneDays|busyDay|rosterDayMarks/);
    }
  });
});

describe("a run's marks belong to the roster being solved", () => {
  const progress = { day: 3, total: 7 };

  it("gives the progress to the solved roster's strip and nothing to another roster's", () => {
    expect(progressForRoster(progress, "r1", "r1")).toBe(progress);
    expect(progressForRoster(progress, "r1", "r2")).toBeNull();
    expect(progressForRoster(progress, null, "r1")).toBeNull();
    expect(progressForRoster(null, "r1", "r1")).toBeNull();
  });

  it("another roster shown during a run keeps its own marks", () => {
    // roster 2 is empty; roster 1 is on day 3 of 7
    const other = rosterDayMarks(undefined, 2, 14, progressForRoster(progress, "r1", "r2"));
    expect([...other.doneDays]).toEqual([]);
    expect(other.busyDay).toBeNull();
    const solved = rosterDayMarks(undefined, 2, 14, progressForRoster(progress, "r1", "r1"));
    expect([...solved.doneDays]).toEqual([0, 1]);
    expect(solved.busyDay).toBe(2);
  });

  it("the run remembers its roster, and both layouts pass the strip only that roster's progress", () => {
    const HOOK = read("../../hooks/useShiftOptimization.ts");
    expect(HOOK).toMatch(/setOptimizingRosterId\(activeRoster\.id\);\s*try \{/);
    expect(HOOK).toMatch(/finally \{\s*setOptimizeProgress\(null\);\s*setOptimizingRosterId\(null\);/);
    expect(read("../../components/ShiftManager.tsx")).toContain(
      "dayProgress={isOptimizing ? progressForRoster(optimizeProgress, optimizingRosterId, activeRoster.id) : null}"
    );
    expect(read("../../components/mobile/MobileShell.tsx")).toContain(
      "dayProgress={progressForRoster(optimizeProgress, optimizingRosterId, activeRoster.id)}"
    );
  });
});

describe("the find-schedule button's day progress (source)", () => {
  const PROGRESS = read("../../components/FindScheduleProgress.tsx");
  const DESKTOP = read("../../components/ShiftManager.tsx");
  const PHONE = read("../../components/mobile/FloatingActionButton.tsx");

  it("labels the button with the short day text while a week runs", () => {
    expect(PROGRESS).toContain('t("optimizingDayShort", { day: progress.day, total: progress.total })');
    expect(DESKTOP).toContain('<ProgressLabel label={t(findScheduleLabelKey(state))} progress={runHere ? optimizeProgress : null} weekly={isWeeklyRoster(activeRoster.hours)} stopping={runHere && isStopping} />');
    expect(PHONE).toContain("<ProgressLabel label={label} progress={dayProgress} weekly={weekly} stopping={isStopping} />");
  });

  it("fills a darker green layer from the start side, behind the text, by the days done", () => {
    expect(PROGRESS).toMatch(/className="pointer-events-none absolute inset-y-0 start-0 -z-10 bg-\[#1f7a40\] transition-\[width\] duration-200 ease-out motion-reduce:transition-none"/);
    expect(PROGRESS).toContain("style={{ width: `${(done / progress.total) * 100}%` }}");
    expect(PROGRESS).toContain("const done = Math.max(0, Math.min(progress.total, progress.day - 1));");
    for (const src of [DESKTOP, PHONE]) expect(src).toMatch(/overflow-hidden isolate/);
    expect(DESKTOP).toContain("<ProgressFill progress={runHere ? optimizeProgress : null} />");
    expect(PHONE).toContain("<ProgressFill progress={dayProgress} />");
  });

  it("reserves the widest label's width so the button does not change size", () => {
    expect(PROGRESS).toContain('<span className="relative inline-grid" data-testid="find-schedule-label">');
    expect(PROGRESS).toContain('<span aria-hidden className="invisible col-start-1 row-start-1">{label}</span>');
    expect(PROGRESS).toContain('{t("optimizingDayShort", { day: total, total })}');
  });

  it("gives the long text to assistive technology", () => {
    expect(PROGRESS).toContain('<span className="sr-only" aria-live="polite">');
    // the day, announced by the label's live region (the busy button itself is labelled "Stop the calculation")
    expect(PROGRESS).toContain('t("optimizingDay", { day: progress!.day, total: progress!.total })');
    expect(DESKTOP).toContain('aria-label={runHere ? t(isStopping ? "stoppingSchedule" : "stopFindingSchedule") : otherRun ? t(CALCULATING_OTHER_ROSTER_KEY) : undefined}');
    expect(PHONE).toContain('t("optimizingDay", {');
  });

  it("goes back to the plain spinner when the whole-week fallback runs", () => {
    expect(read("../findScheduleRun.ts")).toContain("onFullWeek: () => deps.setProgress(null),");
  });
});

// Saving during a run (held, released once, never over the run's last write): persistenceHold.test.ts
// and findScheduleRun.test.ts.

describe("locale keys", () => {
  const he = JSON.parse(read("../../locales/he.json"));
  const en = JSON.parse(read("../../locales/en.json"));
  it("has the short day text and the assigned word in both languages", () => {
    expect(he.optimizingDayShort).toBe("יום {{day}} מתוך {{total}}");
    expect(en.optimizingDayShort).toBe("Day {{day}} of {{total}}");
    expect(he.dayAssigned).toBe("שובץ");
    expect(en.dayAssigned).toBe("assigned");
  });
});
