// Setup card is remembered as finished; a quiet assistant hint appears afterwards.

import { readFileSync } from "fs";
import { resolve } from "path";

const read = (p: string) => readFileSync(resolve(__dirname, p), "utf-8");
const tab = read("../AssignmentsTab.tsx");
const shell = read("../MobileShell.tsx");
const hook = read("../useSetupDone.ts");
const loc = (n: string) => JSON.parse(read(`../../../locales/${n}.json`));

describe("setup done flag", () => {
  it("persists under tw-setup-done = 1 guarded by try/catch", () => {
    expect(hook).toContain('"tw-setup-done"');
    expect(hook).toContain('setItem(SETUP_DONE_KEY, "1")');
    expect((hook.match(/try \{/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(hook).toContain("return [done, markDone]");
  });

  it("the setup card is gated by the flag", () => {
    expect(tab).toContain("{!setupDone && !hasAnyAssignments && (");
  });

  it("the shell sets the flag when posts, staff, coverage and an assignment all hold", () => {
    expect(shell).toContain("useSetupDone()");
    expect(shell).toMatch(/setupComplete =[\s\S]*hasAnyAssignments;/);
    expect(shell).toMatch(/if \(!setupDone && setupComplete\) markSetupDone\(\)/);
  });

  it("setup dots stop once done, the red staff warning stays", () => {
    expect(shell).toContain('if (!setupDone && postCount === 0) highlightTabs.push("settings")');
    expect(shell).toContain('if (!setupDone && staffCount === 0) highlightTabs.push("staff")');
    expect(shell).toContain('warningTabs.push("staff")');
    expect(shell).not.toMatch(/!setupDone[^\n]*warningTabs/);
  });
});

describe("assistant hint", () => {
  const i = tab.indexOf("{setupDone && onOpenAssistant && (");
  const block = tab.slice(i, tab.indexOf("</button>", i));

  it("renders only with done flag and assistant available, and opens the assistant", () => {
    expect(i).toBeGreaterThan(-1);
    expect(block).toContain('type="button"');
    expect(block).toContain('data-testid="assistant-hint"');
    expect(block).toContain("onClick={onOpenAssistant}");
    expect(block).toContain("min-h-[44px]");
    expect(block).toContain("text-xs text-muted-foreground");
    expect(block).toContain('<IconSparkles size={14} aria-hidden="true"');
    expect(block).toContain('t("assistantHint")');
  });

  it("the shell passes the same open handler as to the strip above the tab bar", () => {
    expect(shell).toContain("onOpenAssistant={handleOpenAssistant}");
    expect(shell).toContain("onOpen={handleOpenAssistant}");
    expect(shell).toContain("setupDone={setupDone}");
  });

  it("locale keys exist in both files with equal key sets", () => {
    const en = loc("en");
    const he = loc("he");
    expect(typeof en.assistantHint).toBe("string");
    expect(typeof he.assistantHint).toBe("string");
    expect(Object.keys(en).sort()).toEqual(Object.keys(he).sort());
  });
});
