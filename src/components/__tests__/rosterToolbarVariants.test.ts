// Desktop, weekly roster: one roster toolbar under the tabs in both the day and the week view:
// [day | week] [Shift times] [+ Add position], then (day view only) [time | position] [days].
import { readFileSync } from "fs";
import { resolve } from "path";
import { daysWithAssignedUsers } from "../../service/assignmentDays";

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");
const MANAGER = read("../ShiftManager.tsx");
const TABLE = read("../AvailabilityTableView.tsx");
const between = (src: string, from: string, to: string) => {
  const s = src.indexOf(from);
  return src.slice(s, src.indexOf(to, s + from.length));
};
const WEEK_TOOLBAR = between(MANAGER, "const weekToolbar = (", "// Short viewport:");

describe("week view toolbar (ShiftManager weekToolbar)", () => {
  it("is rendered above the summary of the desktop week view", () => {
    expect(MANAGER).toMatch(/<>\s*\{weekToolbar\}/);
  });

  it("starts with the day/week toggle, then Shift times and Add position, wired like the day view's", () => {
    expect(MANAGER).toMatch(
      /const toolbarStart = \(\s*<ScheduleViewToggle weeklyView=\{weeklyView\} onWeeklyViewChange=\{setWeeklyView\} \/>/
    );
    const start = WEEK_TOOLBAR.indexOf("{toolbarStart}");
    const shift = WEEK_TOOLBAR.indexOf('data-testid="shift-settings-button"');
    const add = WEEK_TOOLBAR.indexOf('data-testid="add-position-button"');
    expect(start).toBeGreaterThan(-1);
    expect(shift).toBeGreaterThan(start);
    expect(add).toBeGreaterThan(shift);
    expect(WEEK_TOOLBAR).toMatch(/onClick=\{handleToggleShiftSettings\}/);
    expect(WEEK_TOOLBAR).toMatch(/onClick=\{handleAddPost\}/);
    expect(WEEK_TOOLBAR).toContain('{t("shiftTimes")}');
    expect(WEEK_TOOLBAR).toContain('{t("addPosition")}');
  });

  it("has no grouping or day strip", () => {
    expect(WEEK_TOOLBAR).not.toContain("GroupToggle");
    expect(WEEK_TOOLBAR).not.toContain("DayTabStrip");
  });

  it("uses the roster table's toolbar classes, so nothing moves between the views", () => {
    expect(WEEK_TOOLBAR).toContain('className="d-strip-row flex items-center gap-3 flex-wrap mb-1"');
    expect(TABLE).toContain('"d-strip-row flex items-center gap-3 flex-wrap mb-1"');
  });

  it("day view: the days sit on the summary's line, after it, as 24px chips; other layouts keep them in the toolbar", () => {
    expect(TABLE).toContain("{isWeekly && !rosterToolbar && (");
    const row = TABLE.slice(TABLE.indexOf('data-testid="summary-days-row"'));
    expect(row.indexOf('data-testid="schedule-summary"')).toBeLessThan(row.indexOf('data-testid="day-strip-slot"'));
    expect(row).toMatch(/<DayTabStrip\s+compact/);
    expect(read("../DayTabStrip.tsx")).toContain('${compact ? "h-6" : "h-8"}');
  });

  it("both control clusters are 32px tall (the day strip's height), so the controls sit at the same height", () => {
    expect(WEEK_TOOLBAR).toContain('<div className="flex items-center gap-2 min-h-8">');
    expect(TABLE).toContain('`flex items-center gap-2${rosterToolbar ? " min-h-8" : ""}`');
  });

  it("the day view gets the shared toolbar only for a desktop weekly roster", () => {
    expect(MANAGER).toContain('const weeklyToolbar = !isCurrent && !isShort && activeRoster.scheduleMode === "7d";');
    expect(MANAGER).toMatch(/\{\.\.\.\(weeklyToolbar && \{\s*rosterToolbar: \{ start: toolbarStart \},/);
  });

  it("the shown day and the grouping live in ShiftManager, so they survive switching views", () => {
    expect(MANAGER).toMatch(/selectedDay: rosterDay,\s*onSelectedDayChange: setRosterDay,\s*groupBy: rosterGroupBy,\s*onGroupByChange: setRosterGroupBy,/);
    expect(TABLE).toContain("const selectedDay = selectedDayProp ?? ownSelectedDay;");
    expect(TABLE).toContain("const groupBy = groupByProp ?? ownGroupBy;");
  });
});

describe("roster table toolbar order (rosterToolbar)", () => {
  it("puts start first, then Shift times, Add position, then the group toggle", () => {
    const cluster = between(TABLE, 'data-testid="schedule-controls-cluster"', "{isWeekly && (");
    const start = cluster.indexOf("rosterToolbar ? rosterToolbar.start : <GroupToggle");
    const shift = cluster.indexOf('data-testid="shift-settings-button"');
    const add = cluster.indexOf('data-testid="add-position-button"');
    const group = cluster.indexOf("{rosterToolbar && <GroupToggle");
    expect(start).toBeGreaterThan(-1);
    expect(shift).toBeGreaterThan(start);
    expect(add).toBeGreaterThan(shift);
    expect(group).toBeGreaterThan(add);
  });
});

describe("daysWithAssignedUsers", () => {
  // 7 days x 2 shifts
  const row = (cells: Record<number, string>) => Array.from({ length: 14 }, (_, h) => cells[h] ?? null);
  it("returns the days on which any of the people is assigned", () => {
    const assignments = [row({ 0: "a", 5: "b" }), row({ 13: "a" })];
    expect(daysWithAssignedUsers(assignments, 14, ["a"])).toEqual(new Set([0, 6]));
    expect(daysWithAssignedUsers(assignments, 14, ["b"])).toEqual(new Set([2]));
  });
  it("is undefined with nobody to look for or nobody found", () => {
    expect(daysWithAssignedUsers([row({ 0: "a" })], 14, [])).toBeUndefined();
    expect(daysWithAssignedUsers([row({ 0: "a" })], 14, ["z"])).toBeUndefined();
    expect(daysWithAssignedUsers(undefined, 14, ["a"])).toBeUndefined();
  });
});
