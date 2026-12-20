import { readFileSync } from "fs";
import { resolve } from "path";

// Desktop roster tabs: one tab per roster under the schedule header line. Jest runs in node, so
// these checks read the sources as text.

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");
const TABS = read("../RosterTabs.tsx");
const SWITCHER = read("../RosterSwitcher.tsx");
const SHIFT_MANAGER = read("../ShiftManager.tsx");
const HEADER = read("../ScheduleSectionHeader.tsx");

describe("RosterTabs", () => {
  it("shares the roster actions with the dropdown", () => {
    expect(TABS).toMatch(/useRosterActions\(\)/);
    expect(SWITCHER).toMatch(/useRosterActions\(\)/);
    // the state updates no longer live in the dropdown
    expect(SWITCHER).not.toMatch(/getDefaultConstraints/);
    expect(SWITCHER).not.toMatch(/createEmptyRoster/);
  });

  it("is a tablist of tabs with aria-selected and a roving tabindex", () => {
    expect(TABS).toContain('data-testid="roster-tabs-row"');
    expect(TABS).toContain('role="tablist"');
    expect(TABS).toContain('aria-label={t("rosterTabsLabel")}');
    expect(TABS).toContain('role="tab"');
    expect(TABS).toMatch(/aria-selected=\{selected\}/);
    expect(TABS).toMatch(/tabIndex=\{selected \? 0 : -1\}/);
    expect(TABS).toContain("data-testid={`roster-tab-${roster.id}`}");
  });

  it("handles ArrowLeft/ArrowRight (mirrored in RTL), Home and End", () => {
    for (const key of ["ArrowLeft", "ArrowRight", "Home", "End"]) {
      expect(TABS).toContain(`"${key}"`);
    }
    expect(TABS).toMatch(/getComputedStyle\(listRef\.current\)\.direction === "rtl"/);
  });

  it("gates the + button by MAX_ROSTERS and selects the new roster", () => {
    expect(TABS).toMatch(/\{rosters\.length < MAX_ROSTERS && \(\s*<button[\s\S]*?data-testid="roster-tab-add"/);
    expect(TABS).toMatch(/aria-label=\{t\("addRoster"\)\}/);
    expect(TABS).toMatch(/const newId = addRoster\(\);\s*[\s\S]*?if \(newId\) switchRoster\(newId\);/);
  });

  it("has a rename/delete menu with a confirmed delete", () => {
    expect(TABS).toContain('role="menu"');
    expect(TABS).toContain('role="menuitem"');
    expect(TABS).toContain('data-testid="roster-tab-menu"');
    expect(TABS).toContain('aria-haspopup="menu"');
    expect(TABS).toContain('aria-label={t("rosterActions")}');
    expect(TABS).toContain('t("contextMenu.rename")');
    expect(TABS).toContain('t("contextMenu.delete")');
    expect(TABS).toMatch(/\{rosters\.length > 1 && \(\s*<button\s+type="button"\s+role="menuitem"/);
    expect(TABS).toContain('data-testid="roster-delete-confirm"');
    expect(TABS).toMatch(/if \(pendingRemoveRoster\) removeRoster\(pendingRemoveRoster\.id\);/);
    expect(TABS).toContain("onContextMenu");
  });

  it("renders the menu in the row root, outside the scrolling tab list", () => {
    const list = TABS.indexOf('role="tablist"');
    const listEnd = TABS.indexOf("data-testid=\"roster-tab-add\"");
    const menu = TABS.indexOf('role="menu"');
    expect(menu).toBeGreaterThan(listEnd);
    expect(listEnd).toBeGreaterThan(list);
    expect(TABS).toMatch(/className="relative flex flex-none items-end min-w-0 border-b border-border"/);
  });

  it("has a status slot that gives way first, then end buttons that never shrink", () => {
    expect(TABS).toMatch(/export function RosterTabs\(\{ status, end \}: \{ status\?: ReactNode; end\?: ReactNode \}\)/);
    const status = TABS.indexOf('data-testid="roster-tabs-status"');
    const end = TABS.indexOf("{end}</div>");
    expect(status).toBeGreaterThan(TABS.indexOf("data-testid=\"roster-tab-add\""));
    expect(end).toBeGreaterThan(status);
    // the notice truncates (shrink 1000, down to 0) before the tab list (shrink 1) scrolls; a fixed
    // 30px height (a tab's) so the row never changes height with or without a notice
    expect(TABS).toContain('className="ms-auto flex min-w-0 shrink-[1000] items-center h-[30px] ps-2 pb-1"');
    expect(TABS).toContain('<div className="flex flex-none items-center gap-1 ps-1 pb-1">{end}</div>');
    expect(TABS).toContain('className="flex min-w-0 items-end gap-0.5 overflow-x-auto -mb-px [&::-webkit-scrollbar]:hidden"');
  });

  it("renames inline with the shared inline-rename style", () => {
    expect(TABS).toContain('data-inline-rename=""');
    expect(TABS).toMatch(/fieldSizing: "content", minWidth: "3rem", maxWidth: "160px"/);
    expect(TABS).toMatch(/e\.stopPropagation\(\);\s*finishRename\(false\);/);
  });

  it("does not use rounded-control (index.css restyles bordered rounded-control buttons)", () => {
    expect(TABS).not.toMatch(/className=[^\n]*rounded-control/);
    expect(TABS).not.toMatch(/"[^"\n]*\brounded-control\b[^"\n]*"/);
  });
});

describe("ShiftManager desktop roster tabs", () => {
  it("renders <RosterTabs exactly once, on desktop only", () => {
    expect(SHIFT_MANAGER.match(/<RosterTabs\b/g) ?? []).toHaveLength(1);
    expect(SHIFT_MANAGER).toMatch(/\{!isCurrent && !isShort && \(\s*<RosterTabs\b/);
  });

  it("no longer renders a desktop header line (so no rosterPicker={false})", () => {
    expect(SHIFT_MANAGER.match(/rosterPicker=\{false\}/g) ?? []).toHaveLength(0);
  });

  it("the tabs row holds only roster-level things, in order: the status notice, then share", () => {
    const start = SHIFT_MANAGER.indexOf("<RosterTabs");
    const tabs = SHIFT_MANAGER.slice(start, SHIFT_MANAGER.indexOf("/>\n      )}", start));
    const status = tabs.indexOf("status={");
    const notice = tabs.indexOf("<ActionHint");
    const end = tabs.indexOf("end={");
    const share = tabs.indexOf("{rosterTools}");
    expect(status).toBeGreaterThan(-1);
    expect(notice).toBeGreaterThan(status);
    expect(end).toBeGreaterThan(notice);
    expect(share).toBeGreaterThan(end);
    // the notice in its truncating (inline) form
    expect(tabs).toMatch(/<ActionHint[\s\S]*?\binline\s*\/>/);
    expect(SHIFT_MANAGER).toMatch(/inline \? "text-start truncate"/);
  });

  it("never holds Shift times or the day/week toggle (they are in the roster toolbar)", () => {
    const start = SHIFT_MANAGER.indexOf("<RosterTabs");
    const tabs = SHIFT_MANAGER.slice(start, SHIFT_MANAGER.indexOf("/>\n      )}", start));
    expect(tabs).not.toContain('data-testid="shift-settings-button"');
    expect(tabs).not.toContain("shiftTimes");
    expect(tabs).not.toContain("ScheduleViewToggle");
    expect(tabs).not.toContain("toolbarStart");
  });
});

describe("ScheduleSectionHeader rosterPicker", () => {
  it("has an optional rosterPicker prop defaulting to true", () => {
    expect(HEADER).toMatch(/rosterPicker\?: boolean;/);
    expect(HEADER).toMatch(/rosterPicker = true,/);
  });
});

describe("roster tabs locale keys", () => {
  const en = JSON.parse(read("../../locales/en.json"));
  const he = JSON.parse(read("../../locales/he.json"));
  it("exist in both locales", () => {
    expect(en.rosterTabsLabel).toBe("Rosters");
    expect(he.rosterTabsLabel).toBe("סידורים");
    expect(en.rosterActions).toBe("Roster actions");
    expect(he.rosterActions).toBe("פעולות סידור");
  });
});
