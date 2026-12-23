import { readFileSync } from "fs";
import { resolve } from "path";

// Current layouts: the page header ends with sync + profile only; share joins the roster tabs row
// (desktop) or the roster switcher in the toolbar lead (short). Jest runs in node and these checks
// read the sources as text.

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");
const SHIFT_MANAGER_SRC = read("../ShiftManager.tsx");
const SCHEDULE_HEADER_SRC = read("../ScheduleSectionHeader.tsx");

/** Source between two markers (the first after `from`). */
function between(src: string, start: string, end: string, from = 0): string {
  const a = src.indexOf(start, from);
  expect(a).toBeGreaterThan(-1);
  const b = src.indexOf(end, a + start.length);
  expect(b).toBeGreaterThan(a);
  return src.slice(a, b);
}

describe("page header end (current layouts)", () => {
  // the header's parts (brand, sync, profile menu) are built once before `const header = (`
  const header = between(SHIFT_MANAGER_SRC, "const brandMark = (", "const showWeeklyGrid");
  const headerBody = between(SHIFT_MANAGER_SRC, "const header = (", "const showWeeklyGrid");

  it("holds no share, settings or bordered action pill", () => {
    expect(header).not.toMatch(/actionItems/);
    expect(header).not.toMatch(/layout-actions/);
    expect(header).not.toMatch(/SharePopup/);
    expect(header).not.toMatch(/handleToggleShiftSettings/);
  });

  it("is the chat button (short), then sync, then the profile button", () => {
    const chat = headerBody.indexOf('data-testid="chat-sheet-toggle"');
    const sync = headerBody.indexOf("{syncIcon}");
    const profile = headerBody.indexOf("{profileMenu}");
    expect(chat).toBeGreaterThan(-1);
    expect(sync).toBeGreaterThan(chat);
    expect(profile).toBeGreaterThan(sync);
    expect(header).toMatch(
      /const syncIcon = !isCurrent && \(\s*<div data-testid="header-sync" className="inline-flex items-center justify-center w-8 h-8">\s*<SyncStatusIcon status=\{syncStatus\} size=\{18\} \/>\s*<\/div>\s*\);/
    );
    expect(between(SHIFT_MANAGER_SRC, "const profileMenu = (", "const header = (")).toContain("ref={userMenuRef}");
  });

  it("the legacy layout keeps its action column", () => {
    expect(SHIFT_MANAGER_SRC).toMatch(/<VerticalActionGroup[^>]*>\s*\{actionItems\}/);
  });
});

describe("roster tools (current layouts)", () => {
  const tools = between(SHIFT_MANAGER_SRC, "const rosterTools = (", "const brandMark = (");

  it("hold only the share button; shift settings moved to the roster toolbar", () => {
    expect(tools).toMatch(/<SharePopup/);
    expect(tools).toMatch(/disabled=\{!hasAssignments\}/);
    expect(tools).not.toMatch(/handleToggleShiftSettings/);
    expect(tools).not.toMatch(/<button/);
  });

  it("the roster table of the current layouts receives the shift-settings toggle", () => {
    expect(SHIFT_MANAGER_SRC).toMatch(/onToggleShiftSettings=\{!isCurrent \? handleToggleShiftSettings : undefined\}/);
    expect(SHIFT_MANAGER_SRC).toMatch(/shiftSettingsOpen=\{!isCurrent \? showShiftSettings : undefined\}/);
  });

  it("go to the end of the desktop roster tabs row (not legacy) and the short toolbar lead", () => {
    // desktop: the share button sits at the end of the tabs row, not in the header line
    const tabs = between(SHIFT_MANAGER_SRC, "<RosterTabs", "/>\n      )}");
    expect(tabs).toMatch(/\{rosterTools\}/);
    expect(SHIFT_MANAGER_SRC).not.toMatch(/tools=\{isCurrent \? undefined : rosterTools\}/);
    // desktop has no header line before the tabs: only the screen-reader title
    const section = between(SHIFT_MANAGER_SRC, "const scheduleSection = (", "<RosterTabs");
    expect(section).toContain('<h2 className="sr-only">{t("schedule")}</h2>');
    expect(section).not.toMatch(/\btools=/);
    const compact = between(SHIFT_MANAGER_SRC, "const compactScheduleHeader = (", "const scheduleSection = (");
    expect(compact).toMatch(/\bcompact\b/);
    // the short header's tools: share, plus an icon-only "Shift times" button while the weekly grid
    // is shown (the weekly grid has no toolbar of its own to hold it)
    expect(compact).toMatch(/tools=\{\s*<>\s*\{rosterTools\}/);
    expect(compact).toMatch(/\{showWeeklyGrid && \(\s*<button[\s\S]*?data-testid="shift-settings-button"[\s\S]*?aria-label=\{t\("shiftTimes"\)\}/);
    expect(SHIFT_MANAGER_SRC).toMatch(/toolbarLead=\{isShort \? compactScheduleHeader : undefined\}/);
  });
});

describe("shift settings button (roster toolbar)", () => {
  const TABLE_SRC = read("../AvailabilityTableView.tsx");
  const btn = between(TABLE_SRC, '<button\n                  type="button"\n                  data-testid="shift-settings-button"', "</button>");

  it("sits after the group toggle; Add position is out of the toolbar, at the start of the cards", () => {
    const toggle = TABLE_SRC.indexOf("<GroupToggle");
    const settings = TABLE_SRC.indexOf('data-testid="shift-settings-button"');
    const cluster = between(TABLE_SRC, 'data-testid="schedule-controls-cluster"', 'data-testid="day-strip-slot"');
    expect(toggle).toBeGreaterThan(-1);
    expect(settings).toBeGreaterThan(toggle);
    expect(cluster).not.toMatch(/add-position-button|AddPositionButton|onAddPost/);
    expect(TABLE_SRC).toMatch(/data-testid="schedule-add"[\s\S]*?<AddPositionButton onClick=\{onAddPost\} \/>[\s\S]*?ref=\{scrollContainerRef\}/);
    expect(TABLE_SRC).toMatch(/\{onToggleShiftSettings && \(/);
  });

  it("is an expanded-state pill with the toolbar pill classes, icon 13 and a label", () => {
    const pillClass = 'className="inline-flex items-center gap-1 h-[26px] px-3 rounded-control border border-border bg-background text-foreground text-xs font-medium hover:bg-muted"';
    expect(btn).toContain(pillClass);
    expect(btn).toMatch(/aria-expanded=\{shiftSettingsOpen\}/);
    expect(btn).toMatch(/onClick=\{onToggleShiftSettings\}/);
    expect(btn).toMatch(/title=\{shiftSettingsOpen \? t\("hideShiftAdjustment"\) : t\("showShiftAdjustment"\)\}/);
    expect(btn).toMatch(/<IconAdjustmentsFilled size=\{13\} \/> : <IconAdjustments size=\{13\} \/>/);
  });

  it("is icon-only with an aria-label in the compact toolbar", () => {
    expect(btn).toMatch(/aria-label=\{compactToolbar \? t\("shiftTimes"\) : undefined\}/);
    expect(btn).toMatch(/\{!compactToolbar && t\("shiftTimes"\)\}/);
  });

  it("has the shiftTimes key in both locales", () => {
    const en = JSON.parse(read("../../locales/en.json"));
    const he = JSON.parse(read("../../locales/he.json"));
    expect(en.shiftTimes).toBe("Shift times");
    expect(he.shiftTimes).toBe("זמני משמרות");
  });
});

describe("ScheduleSectionHeader group", () => {
  it("renders roster switcher + tools in one gap-1 group after the title and before the stats", () => {
    const title = SCHEDULE_HEADER_SRC.indexOf('{t("schedule")}</h2>');
    const group = SCHEDULE_HEADER_SRC.indexOf('data-testid="roster-tools"');
    const stats = SCHEDULE_HEADER_SRC.indexOf('t("positionsLabel")');
    expect(title).toBeGreaterThan(-1);
    expect(group).toBeGreaterThan(title);
    expect(stats).toBeGreaterThan(group);
    expect(SCHEDULE_HEADER_SRC).toMatch(
      /\{rosterPicker && tools !== undefined && \(\s*<div data-testid="roster-tools" className="flex items-center gap-1 flex-none">\s*<RosterSwitcher \/>\s*\{tools\}\s*<\/div>\s*\)\}/
    );
  });

  it("without tools (legacy) the switcher stays after the stats", () => {
    const stats = SCHEDULE_HEADER_SRC.indexOf("<ScheduleStats");
    const fallback = SCHEDULE_HEADER_SRC.indexOf("{rosterPicker && tools === undefined && <RosterSwitcher />}");
    expect(fallback).toBeGreaterThan(stats);
  });

  it("rosterPicker={false} (desktop) drops every RosterSwitcher; it defaults to true", () => {
    expect(SCHEDULE_HEADER_SRC).toMatch(/rosterPicker\?: boolean;/);
    expect(SCHEDULE_HEADER_SRC).toMatch(/rosterPicker = true,/);
    const uses = SCHEDULE_HEADER_SRC.match(/<RosterSwitcher \/>/g) ?? [];
    expect(uses).toHaveLength(2);
    const guarded = SCHEDULE_HEADER_SRC.match(/\{rosterPicker && tools [!=]== undefined && /g) ?? [];
    expect(guarded).toHaveLength(2);
  });

  it("the arrangement C title row wraps", () => {
    expect(SCHEDULE_HEADER_SRC).toMatch(/"flex items-center gap-x-3 gap-y-2 flex-none flex-wrap min-h-7"/);
  });
});
