import { readFileSync } from "fs";
import { resolve } from "path";

// Source-text guards (jest runs in node, no React rendering) for the "there is more" cues, the
// shrinking shift cards, the readable week grid and start-keeping name truncation.

const read = (p: string) => readFileSync(resolve(__dirname, "..", p), "utf8");
const TABLE = read("AvailabilityTableView.tsx");
const SHIFT_CARD = read("schedule/ShiftCard.tsx");
const POST_CARD = read("schedule/PostCard.tsx");
const WHO_CELL = read("schedule/WhoCell.tsx");
const WEEK = read("WeeklyRosterGrid.tsx");
const DAY_STRIP = read("DayTabStrip.tsx");
const SHIFT_MANAGER = read("ShiftManager.tsx");
const EN = JSON.parse(read("../locales/en.json"));
const HE = JSON.parse(read("../locales/he.json"));

describe("vertical 'more' cue", () => {
  it("shift cards (positions) and position cards (shifts) show the pill, overlaid in a relative card", () => {
    expect(SHIFT_CARD).toMatch(/useScrollMore\(/);
    expect(SHIFT_CARD).toMatch(/<ScrollMorePill[\s\S]*?placement="border"[\s\S]*?unit="positions"/);
    expect(SHIFT_CARD).toMatch(/m-shift-block[^`]*\brelative\b/);
    expect(POST_CARD).toMatch(/<ScrollMorePill[\s\S]*?placement="border"[\s\S]*?unit="shifts"/);
    expect(POST_CARD).toMatch(/m-shift-block[^`]*\brelative\b/);
  });

  it("roster cards centre the pill on their bottom border; the week grid and staff cue keep it inside", () => {
    const pill = read("ScrollMorePill.tsx");
    expect(pill).toContain('left-1/2 -translate-x-1/2 ${placement === "border" ? "bottom-0 translate-y-1/2" : "bottom-1.5"}');
    expect(WEEK).toMatch(/<ScrollMorePill[\s\S]*?unit=/);
    expect(WEEK).not.toMatch(/<ScrollMorePill[^>]*placement="border"/);
    expect(read("StaffScrollCue.tsx")).not.toContain('placement="border"');
  });

  it("the staff list gets the cue from its parent (WorkerList itself is not changed)", () => {
    expect(SHIFT_MANAGER).toMatch(/<StaffScrollCue enabled=\{!isCurrent\}>\s*<WorkerList/);
  });

  it("the pill wording exists in both languages, with the same keys", () => {
    expect(Object.keys(HE.scrollMore).sort()).toEqual(Object.keys(EN.scrollMore).sort());
    expect(HE.scrollMore.positions_other).toBe("עוד {{count}} עמדות");
    expect(EN.scrollMore.positions_other).toBe("{{count}} more positions");
    expect(HE.scrollMore.people_other).toBe("עוד {{count}}");
  });
});

describe("shift cards shrink before they overflow", () => {
  it("cards keep their content width but may shrink only to 20rem (names stay readable)", () => {
    expect(TABLE).toMatch(/flex: "0 1 auto", width: "fit-content", minWidth: CARD_MIN_WIDTH, maxWidth: "24rem"/);
    expect(TABLE).toMatch(/export const CARD_MIN_WIDTH = "20rem"/);
  });

  it("the shift header keeps the time range and the duration whole (no truncating element)", () => {
    expect(SHIFT_CARD).toMatch(/className="range whitespace-nowrap flex-none"/);
    expect(SHIFT_CARD).toMatch(/ms-auto flex-none whitespace-nowrap/);
    expect(SHIFT_CARD).not.toMatch(/ms-auto[^"]*truncate/);
  });
});

describe("horizontal arrows point the right way in RTL and LTR", () => {
  it("both roster arrows take their icon from chevronPointing", () => {
    expect(TABLE).toMatch(/const StartChevron = chevronPointing\("start", dir\)/);
    expect(TABLE).toMatch(/const EndChevron = chevronPointing\("end", dir\)/);
    expect(TABLE).toMatch(/<StartChevron /);
    expect(TABLE).toMatch(/<EndChevron /);
    expect(TABLE).not.toMatch(/<IconChevronLeft size=\{20\}/);
    expect(TABLE).not.toMatch(/<IconChevronRight size=\{20\}/);
  });

  it("the week grid's arrows do the same", () => {
    expect(WEEK).toMatch(/const StartChevron = chevronPointing\("start", dir\)/);
    expect(WEEK).toMatch(/const EndChevron = chevronPointing\("end", dir\)/);
  });
});

describe("week grid", () => {
  it("day headers use the compact day label and mark today", () => {
    expect(WEEK).toMatch(/getCompactDayLabel\(effectiveStartDate, dayIndex, locale\)/);
    expect(WEEK).not.toMatch(/label\.split\(" "\)\[0\]/);
    expect(WEEK).toMatch(/aria-current=\{day\.isToday \? "date" : undefined\}/);
  });

  it("desktop cells show the name (start kept, full name for screen readers); the phone keeps badges", () => {
    expect(WEEK).toMatch(/isMobile \? \(\s*badge\s*\) : \(/);
    expect(WEEK).toMatch(/<span className=\{`block truncate[^`]*`\} dir="auto">\s*\{fullName \|\| "–"\}/);
    expect(WEEK).toMatch(/aria-label=\{/);
  });

  it("columns share the width with an 84px minimum and the grid scrolls instead of cutting days", () => {
    expect(WEEK).toMatch(/WEEK_CELL_MIN_WIDTH = "84px"/);
    expect(WEEK).toMatch(/repeat\(\$\{totalColumns\}, minmax\(\$\{cellMin\}, 1fr\)\)/);
    expect(WEEK).toMatch(/className="grid gap-1 min-w-min"/);
  });

  it("the conflict mark is still rendered in the cells", () => {
    expect(WEEK).toMatch(/<ConflictIcon\s+conflict=\{conflict\}/);
  });
});

describe("day strip", () => {
  it("uses compact chips with the long day in the tooltip, and a fade when cut", () => {
    expect(DAY_STRIP).toMatch(/getCompactDayLabel\(startDate, dayIndex, locale\)/);
    expect(DAY_STRIP).toMatch(/title=\{longLabel\}/);
    expect(DAY_STRIP).toMatch(/horizontalFadeMask\(/);
    // lighter selected chip, unselected without fill
    expect(DAY_STRIP).toContain("bg-zinc-200 text-zinc-900 font-semibold dark:bg-zinc-700 dark:text-white");
    expect(DAY_STRIP).toContain("bg-transparent text-muted-foreground hover:bg-muted");
    expect(DAY_STRIP).toContain("text-zinc-900/60 dark:text-white/70");
    expect(DAY_STRIP).not.toContain("bg-primary text-primary-foreground");
  });

  it("the toolbar gives the strip the room for seven chips, wrapping it to its own line if needed", () => {
    expect(TABLE).toMatch(/data-testid="day-strip-slot" className="flex-1 min-w-\[min\(100%,34rem\)\]"/);
  });
});

describe("names keep their start when cut", () => {
  it("roster cells use dir=auto on the truncating name", () => {
    const matches = WHO_CELL.match(/<span className="truncate" dir="auto" title=\{displayName\}>/g) ?? [];
    expect(matches.length).toBe(2);
  });
});
