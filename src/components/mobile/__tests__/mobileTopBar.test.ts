// The phone top bar persists across the three tabs (not the staff drill-down).
// Reads sources as text.

import { readFileSync } from "fs";
import { resolve } from "path";

const read = (f: string) => readFileSync(resolve(__dirname, "..", f), "utf-8");
const shell = read("MobileShell.tsx");
const bar = read("MobileTopBar.tsx");
const settings = read("SettingsTab.tsx");
const assignments = read("AssignmentsTab.tsx");

describe("MobileTopBar", () => {
  it("MobileShell renders the bar once, not on the staff-availability drill-down", () => {
    expect(shell.match(/<MobileTopBar/g)).toHaveLength(1);
    expect(shell).toContain('route.screen !== "staff-availability" && <MobileTopBar />');
    expect(shell.indexOf("<MobileTopBar")).toBeLessThan(shell.indexOf("flex-1 min-h-0 relative"));
  });

  it("the bar holds roster switcher, sync icon, logo, a 56px row and no h1", () => {
    expect(bar).toContain("RosterSwitcher");
    expect(bar).toContain("SyncStatusIcon");
    expect(bar).toContain("tumbleweedIcon");
    expect(bar).toContain("items-center gap-2 h-14 px-4");
    expect(bar).not.toContain("<h1");
    expect(bar).not.toContain("setup-glow");
  });

  it("SettingsTab no longer carries the brand row or roster/sync row", () => {
    expect(settings).not.toContain("tumbleweedIcon");
    expect(settings).not.toContain('t("shiftManager")');
    expect(settings).not.toContain("RosterSwitcher");
    expect(settings).not.toContain("SyncStatusIcon");
  });

  it("AssignmentsTab no longer renders the roster switcher", () => {
    expect(assignments).not.toContain("<RosterSwitcher");
  });

  it("the user menu is an opaque popover (width and background are separate classes)", () => {
    expect(bar).toMatch(/className="[^"]*\bw-48 bg-popover text-popover-foreground\b[^"]*\bz-50\b/);
    // no class name glued to the next one, e.g. "w-48bg-popover"
    expect(bar).not.toMatch(/\b[a-z]+-\d+(bg|text|border|rounded|shadow|flex)-/);
  });
});
