import { readFileSync } from "fs";
import { join } from "path";

// Desktop (arrangement C): a toggle right after share in the roster tabs row maximizes the roster.
// Jest runs in node without a DOM, so these read the sources as text.

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
const manager = read("ShiftManager.tsx");
const layout = read("layout/VariantLayout.tsx");
const en = JSON.parse(read("../locales/en.json"));
const he = JSON.parse(read("../locales/he.json"));

describe("roster maximize toggle (ShiftManager source)", () => {
  const tabsAt = manager.indexOf("<RosterTabs");
  const tabs = manager.slice(tabsAt, manager.indexOf("/>\n      )}", manager.indexOf("data-testid=\"roster-maximize-toggle\"")));

  it("sits in the desktop tabs row, right after share", () => {
    expect(tabsAt).toBeGreaterThan(-1);
    const share = tabs.indexOf("{rosterTools}");
    const toggle = tabs.indexOf('data-testid="roster-maximize-toggle"');
    expect(share).toBeGreaterThan(-1);
    expect(toggle).toBeGreaterThan(share);
    // only one toggle on the page (not in the short layout's tools)
    expect(manager.match(/roster-maximize-toggle/g)).toHaveLength(1);
    expect(manager.slice(manager.lastIndexOf("{!isCurrent && !isShort && (", tabsAt), tabsAt)).toContain(
      "{!isCurrent && !isShort && ("
    );
  });

  it("is wired with aria-pressed, the label/title keys and both icons", () => {
    const at = manager.indexOf('data-testid="roster-maximize-toggle"');
    const button = manager.slice(manager.lastIndexOf("<button", at), manager.indexOf("</button>", at));
    expect(button).toContain("aria-pressed={rosterMaximized}");
    expect(button).toContain('aria-label={rosterMaximized ? t("restoreRoster") : t("maximizeRoster")}');
    expect(button).toContain('title={rosterMaximized ? t("restoreRoster") : t("maximizeRoster")}');
    expect(button).toContain("onClick={() => changeRosterMaximized()}");
    expect(button).toContain("<IconArrowsMaximize");
    expect(button).toContain("<IconArrowsMinimize");
    // the share button's look
    expect(button).toContain("h-8 w-8 rounded-control hover:bg-accent flex items-center justify-center");
  });

  it("is desktop only, in memory, and reset when the page leaves the desktop arrangement", () => {
    expect(manager).toContain("const [rosterMaximizedState, setRosterMaximized] = useState(false);");
    expect(manager).toContain("const rosterMaximized = rosterMaximizedState && !isCurrent && !isShort;");
    expect(manager).toMatch(
      /useEffect\(\(\) => \{\s*if \(isCurrent \|\| isShort\) setRosterMaximized\(false\);\s*\}, \[isCurrent, isShort\]\);/
    );
    expect(manager).not.toMatch(/writeSetting\([^)]*maximiz|localStorage[^\n]*maximiz/i);
    expect(manager).toContain("maximized={rosterMaximized}");
  });

  it("has both locale keys in both files", () => {
    for (const k of ["maximizeRoster", "restoreRoster"]) {
      expect(typeof en[k]).toBe("string");
      expect(typeof he[k]).toBe("string");
    }
    expect(he.maximizeRoster).toBe("הגדלת הסידור למסך מלא");
    expect(he.restoreRoster).toBe("חזרה לתצוגה רגילה");
  });
});

describe("VariantLayout maximized (source)", () => {
  const c = layout.slice(layout.indexOf('data-layout="c"'));

  it("hides (never unmounts) the staff row and the assistant column once the slide has closed", () => {
    expect(c).toContain('data-maximized={maximized ? "true" : undefined}');
    expect(c).toMatch(/className=\{`\$\{look\.panesHidden \? "hidden" : "flex"\} flex-none gap-4`\}[\s\S]*?data-testid="staff-row"/);
    expect(c).toMatch(
      /className=\{`\$\{look\.panesHidden \? "hidden" : "flex"\} min-h-0 flex-none flex-col`\}[\s\S]*?ref=\{chatSlotRef\}/
    );
    // the staff and availability content stay rendered either way
    expect(c).not.toMatch(/(maximized|panesHidden) && \(\s*<div/);
  });

  it("drops both drag lines once closed", () => {
    expect(c).toMatch(/\{look\.linesShown && \(\s*<StaffRowResizeHandle/);
    expect(c).toMatch(/\{look\.linesShown && \(\s*<AssistantResizeHandle/);
  });

  it("leaves the compact branch alone", () => {
    const compact = layout.slice(layout.indexOf("if (compact)"), layout.indexOf('data-layout="c"'));
    expect(compact).not.toContain("maximized");
  });
});
