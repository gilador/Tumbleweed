// The activity range and the shift intensity moved from the posts tab to the roster screen
// (ShiftTimesCard). Reads sources as text.
import * as fs from "fs";
import * as path from "path";

const read = (f: string) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const settings = read("SettingsTab.tsx");
const card = read("ShiftTimesCard.tsx");
const assignments = read("AssignmentsTab.tsx");
const shell = read("MobileShell.tsx");
const hook = read("useCollapsed.ts");
const readLocale = (name: string) =>
  JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "..", "locales", name), "utf8"));

describe("posts tab is just the posts list", () => {
  it("no longer renders the activity range, the intensity panel or their dialog", () => {
    expect(settings).not.toContain('t("activityRange")');
    expect(settings).not.toContain("<IntensityPanel");
    expect(settings).not.toContain("useIntensityChange");
    expect(settings).not.toContain("<TimeInput");
    expect(settings).not.toContain("useScheduleMode");
    expect(settings).not.toContain("intensityConfirmTitle");
  });

  it("no longer collapses cards or uses the old storage keys", () => {
    expect(settings).not.toContain("useCollapsed");
    expect(settings).not.toContain("tw-posts-tab-");
    expect(card).not.toContain("tw-posts-tab-");
  });

  it("still renders the posts list", () => {
    expect(settings).toContain("{/* Posts */}");
    expect(settings).toContain('t("posts")');
  });

  it("the shell no longer passes hours or toast props to the posts tab", () => {
    const call = shell.slice(shell.indexOf("<SettingsTab"), shell.indexOf("/>", shell.indexOf("<SettingsTab")));
    expect(call).not.toContain("startTime=");
    expect(call).not.toContain("showToastWithAction=");
  });
});

describe("roster screen shift-times card", () => {
  it("AssignmentsTab renders ShiftTimesCard after the setup checklist and above the roster", () => {
    const cardAt = assignments.indexOf("<ShiftTimesCard");
    expect(cardAt).toBeGreaterThan(-1);
    expect(cardAt).toBeGreaterThan(assignments.indexOf('data-testid="setup-checklist"'));
    expect(cardAt).toBeLessThan(assignments.indexOf("{postsDone && ("));
    expect(cardAt).toBeLessThan(assignments.indexOf("<WeeklyRosterGrid"));
    expect(cardAt).toBeLessThan(assignments.indexOf("<TimeCard"));
    expect(assignments).toContain("<ShiftTimesCard showToastWithAction={showToastWithAction} dismissToast={dismissToast} />");
  });

  it("the shell passes the undo-toast functions to the roster screen", () => {
    const call = shell.slice(shell.indexOf("<AssignmentsTab"), shell.indexOf("/>", shell.indexOf("<AssignmentsTab")));
    expect(call).toContain("showToastWithAction={showActionable}");
    expect(call).toContain("dismissToast={removeToast}");
  });

  it("uses its own storage key, collapsed by default", () => {
    expect(card).toContain('SHIFT_TIMES_COLLAPSED_KEY = "tw-roster-shift-times-collapsed"');
    expect(card).toContain("useCollapsed(SHIFT_TIMES_COLLAPSED_KEY, true)");
  });

  it("useCollapsed falls back to the given default when nothing is stored", () => {
    expect(hook).toContain("defaultCollapsed = false");
    expect(hook).toContain("if (stored === null) return defaultCollapsed;");
    expect(hook).toContain('return stored === "1";');
    expect(hook).toContain("try {");
  });

  it("the header button is a 44px toggle wired with aria-expanded / aria-controls", () => {
    expect(card).toContain("aria-expanded={!collapsed}");
    expect(card).toContain("aria-controls={BODY_ID}");
    expect(card).toContain("id={BODY_ID}");
    expect(card).toContain("flex w-full min-h-[44px] items-center gap-3 text-start");
    expect(card).toContain('t("shiftTimes")');
  });

  it("the open body has two labelled sections: activity range, then shift intensity", () => {
    const range = card.indexOf('t("activityRange")');
    const intensity = card.indexOf('t("shiftIntensity")');
    expect(range).toBeGreaterThan(-1);
    expect(intensity).toBeGreaterThan(range);
    expect(card.indexOf("<IntensityPanel")).toBeGreaterThan(intensity);
    expect(card).toContain('aria-labelledby="shift-times-range-title"');
    expect(card).toContain('aria-labelledby="shift-times-intensity-title"');
    expect(card).toContain("divide-y divide-border");
  });

  it("passes hideTitle to IntensityPanel, which still renders its title by default", () => {
    expect(card).toMatch(/<IntensityPanel[\s\S]*?variant="mobile"[\s\S]*?hideTitle[\s\S]*?\/>/);
    const panel = fs.readFileSync(path.join(__dirname, "..", "..", "IntensityPanel.tsx"), "utf8");
    expect(panel).toContain("hideTitle = false");
    expect(panel).toContain("{!hideTitle && (");
  });

  it("marks the daily/weekly toggle buttons with aria-pressed", () => {
    expect(card).toContain('aria-pressed={scheduleMode === "24h"}');
    expect(card).toContain('aria-pressed={scheduleMode === "7d"}');
    expect(card).not.toContain('t("operationHours")');
  });

  it("owns the shift-count confirmation dialog", () => {
    expect(card).toContain("intensity.confirmState.open");
    expect(card).toContain('t("intensityConfirmTitle")');
  });
});

describe("locales", () => {
  it("define the card and section titles", () => {
    const he = readLocale("he.json");
    const en = readLocale("en.json");
    expect(he.shiftTimes).toBe("זמני משמרות");
    expect(he.activityRange).toBe("טווח פעילות");
    expect(he.shiftIntensity).toBe("עצימות משמרות");
    for (const l of [he, en]) {
      expect(l.shiftTimes).toBeTruthy();
      expect(l.activityRange).toBeTruthy();
      expect(l.shiftIntensity).toBeTruthy();
    }
    expect(Object.keys(en).sort()).toEqual(Object.keys(he).sort());
  });
});
