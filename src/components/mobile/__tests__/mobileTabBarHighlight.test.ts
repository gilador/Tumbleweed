// Regression guard: empty Posts/Staff tabs get a dot in the phone tab bar.

import { readFileSync } from "fs";
import { resolve } from "path";

const read = (p: string) => readFileSync(resolve(__dirname, p), "utf-8");
const bar = read("../MobileTabBar.tsx");
const shell = read("../MobileShell.tsx");
const css = read("../../../index.css");
const loadLocale = (n: string) => JSON.parse(read(`../../../locales/${n}.json`));

describe("mobile tab bar setup dot", () => {
  it("MobileTabBar marks only non-active tabs in highlightTabs", () => {
    expect(bar).toContain("highlightTabs?: TabId[]");
    expect(bar).toContain("!isActive && highlightTabs.includes(id)");
    expect(bar).toContain("sr-only");
    expect(bar).toContain('t("tabNeedsSetup")');
    expect(bar).toContain("data-needs-setup");
  });

  it("draws a dot on the icon, no glow", () => {
    expect(bar).toContain("relative inline-flex");
    expect(bar).toContain("data-testid={`tab-dot-${id}`}");
    expect(bar).toContain("bg-amber-500");
    expect(bar).not.toContain("tab-needs-setup");
    expect(bar).not.toContain("tab-highlight-");
    expect(css).not.toContain("tab-needs-setup");
    expect(css).not.toContain("--setup-glow-rgb");
  });

  it("MobileShell builds highlightTabs and passes onGoToTab", () => {
    expect(shell).toMatch(/postCount === 0\) highlightTabs\.push\("settings"\)/);
    expect(shell).toMatch(/staffCount = \(recoilState\.userShiftData \|\| \[\]\)\.length/);
    expect(shell).toMatch(/staffCount === 0\) highlightTabs\.push\("staff"\)/);
    expect(shell).toContain("highlightTabs={highlightTabs}");
    expect(shell).toContain("onGoToTab={handleTabChange}");
  });

  it("MobileShell puts Staff in warningTabs when uncoverable or the last optimisation failed", () => {
    expect(shell).toMatch(
      /postCount > 0 &&\s+\(needsMoreStaffToCover\([^;]*?postCount, staffCount, days\) \|\|\s+gapFor\(days\) !== null \|\|\s+gapFor\(activeRoster\.hours\?\.length \?\? 0\) !== null \|\|\s+recoilState\.optimizationFailed === true\)\s*\) warningTabs\.push\("staff"\)/
    );
    // weekly rosters are judged over their 7 days
    expect(shell).toContain("const days = rosterDays(activeRoster.scheduleMode);");
    expect(shell).toContain("warningTabs={warningTabs}");
    expect(shell).toContain("useLevels();");
  });

  it("MobileTabBar draws a red dot for warningTabs that wins over the amber one", () => {
    expect(bar).toContain("warningTabs?: TabId[]");
    expect(bar).toContain("warningTabs.includes(id)");
    expect(bar).toContain("bg-red-500");
    expect(bar).toContain("bg-amber-500");
    expect(bar).toContain('data-kind={isWarning ? "warning" : "setup"}');
    expect(bar).toContain('t("tabNeedsAttention")');
    expect(bar).toMatch(/isHighlighted = isWarning \|\|/);
  });

  it("locales have tabNeedsAttention", () => {
    expect(loadLocale("en").tabNeedsAttention).toBe("needs attention");
    expect(loadLocale("he").tabNeedsAttention).toBe("דורש טיפול");
  });

  it("locales have the tabNeedsSetup key and identical key sets", () => {
    const en = loadLocale("en");
    const he = loadLocale("he");
    expect(typeof en.tabNeedsSetup).toBe("string");
    expect(typeof he.tabNeedsSetup).toBe("string");
    expect(Object.keys(en).sort()).toEqual(Object.keys(he).sort());
  });
});
