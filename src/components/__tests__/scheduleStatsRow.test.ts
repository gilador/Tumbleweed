import { readFileSync } from "fs";
import { resolve } from "path";

// Desktop roster: the stats line sits under the toolbar (above the cards), the chips row is gone and
// there is no header line (the status notice and day/week sit in the roster tabs row, see
// rosterTabs.test.ts). Jest runs in node; sources are read as text.

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");
const HEADER = read("../ScheduleSectionHeader.tsx");
const VIEW = read("../AvailabilityTableView.tsx");
const MANAGER = read("../ShiftManager.tsx");

describe("ScheduleStats", () => {
  it("is exported and carries the schedule-stats test id", () => {
    expect(HEADER).toMatch(/export function ScheduleStats\(/);
    expect(HEADER).toContain('data-testid="schedule-stats"');
  });
});

describe("ScheduleSectionHeader (legacy and short only)", () => {
  it("has no statusOnly mode any more", () => {
    expect(HEADER).not.toMatch(/statusOnly/);
  });

  it("hides the title visually and omits the stats only when compact", () => {
    expect(HEADER).toMatch(/compact \? "sr-only"/);
    expect(HEADER).toMatch(/\{!compact && \(\s*<ScheduleStats/);
  });

  it("renders the shared view toggle, then the end slot", () => {
    expect(HEADER).toMatch(/export function ScheduleViewToggle\(/);
    const toggle = HEADER.indexOf('{scheduleMode === "7d" && (\n        <ScheduleViewToggle');
    const end = HEADER.indexOf("{endSlotNode}");
    expect(toggle).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(toggle);
  });
});

describe("desktop has no header line", () => {
  const section = MANAGER.slice(MANAGER.indexOf("const scheduleSection = ("), MANAGER.indexOf("<RosterTabs"));

  it("renders only a screen-reader title before the roster tabs", () => {
    expect(section).toMatch(/\) : isCurrent \? \([\s\S]*?<ScheduleSectionHeader[\s\S]*?\) : \([\s\S]*?<h2 className="sr-only">\{t\("schedule"\)\}<\/h2>\s*\)\}/);
    // legacy and the short header are the only header uses
    expect(MANAGER.match(/<ScheduleSectionHeader\b/g)).toHaveLength(2);
    expect(MANAGER).not.toMatch(/endSlotPlacement="inline"/);
  });
});

describe("AvailabilityTableView shiftChips and summary", () => {
  it("declares shiftChips (default true) and summary", () => {
    expect(VIEW).toMatch(/shiftChips\?: boolean/);
    expect(VIEW).toMatch(/shiftChips = true/);
    expect(VIEW).toMatch(/summary\?: ReactNode/);
  });

  it("renders ScheduleNav only when shiftChips is on", () => {
    expect(VIEW).toMatch(/\{shiftChips && \(\s*<ScheduleNav/);
  });

  it("renders the summary line before the empty-state branch", () => {
    // the branch is built as `cardsArea` (cards or the empty state) and rendered after the summary
    const area = VIEW.indexOf("const cardsArea =");
    expect(VIEW.indexOf("posts.length === 0 ?")).toBeGreaterThan(area);
    expect(area).toBeGreaterThan(-1);
    const summary = VIEW.indexOf('data-testid="schedule-summary"');
    const rendered = VIEW.indexOf("{cardsArea}");
    expect(summary).toBeGreaterThan(-1);
    expect(rendered).toBeGreaterThan(summary);
  });
});

describe("ShiftManager wiring", () => {
  it("never passes statusOnly", () => {
    expect(MANAGER).not.toMatch(/\bstatusOnly\b/);
  });

  it("shows chips only in the legacy layout", () => {
    expect(MANAGER).toContain("shiftChips={isCurrent}");
  });

  it("passes the stats as summary on desktop only", () => {
    expect(MANAGER).toContain("summary={!isCurrent && !isShort ? scheduleStats : undefined}");
  });

  it("shows the stats above the weekly grid on desktop only", () => {
    // under the week view's toolbar, where the day view has its summary line
    expect(MANAGER).toMatch(/!isCurrent && !isShort \?\s*\(\s*<>\s*\{weekToolbar\}[\s\S]{0,120}<div data-testid="schedule-summary" className="flex-none px-1\.5 mb-2"/);
    // content-sized so the "find a schedule" row follows it (see findScheduleButton.test.ts)
    expect(MANAGER).toContain('<div className="min-h-0 flex-[0_1_auto]">{weeklyGrid}</div>');
  });
});
