import { readFileSync } from "fs";
import { resolve } from "path";
import { cn } from "../../service/utils";

// Source-shape guard for the "pressable controls are round" pass: one CSS
// token (`--control-radius`) drives a Tailwind utility (`rounded-control`)
// that every standalone pressable control uses, so the shape can be dialled
// back in one line. Rows, cells and containers keep their own radius.
// (Jest runs in `node` env here, so we read source text instead of mounting.)

const read = (p: string) => readFileSync(resolve(__dirname, p), "utf8");

const INDEX_CSS = read("../../index.css");
const TAILWIND_CONFIG = read("../../../tailwind.config.js");
const BUTTON = read("../elements/button.tsx");
const ROSTER_SWITCHER = read("../RosterSwitcher.tsx");
const SCHEDULE_SECTION_HEADER = read("../ScheduleSectionHeader.tsx");
const ASSIGNMENTS_TAB = read("../mobile/AssignmentsTab.tsx");
const CHAT_PANEL = read("../../chat/ChatPanel.tsx");
const WORKER_LIST = read("../WorkerList.tsx");
const AVAILABILITY_TABLE_VIEW = read("../AvailabilityTableView.tsx");

/** className text of the element carrying the given data-testid (within ~600 chars after it). */
function classAfterTestId(source: string, testId: string): string {
  const m = source.match(
    new RegExp(`data-testid="${testId}"[\\s\\S]{0,600}?className=\\{?[\`"]([^\`"]*)`)
  );
  if (!m) throw new Error(`no className found after data-testid="${testId}"`);
  return m[1];
}

describe("control radius token", () => {
  it("index.css defines --control-radius in :root", () => {
    const root = INDEX_CSS.match(/:root\s*\{[\s\S]*?\n\s*\}/);
    expect(root).not.toBeNull();
    expect(root![0]).toMatch(/--control-radius:\s*9999px;/);
  });

  it("tailwind config maps borderRadius.control to the token", () => {
    expect(TAILWIND_CONFIG).toMatch(
      /borderRadius:\s*\{[\s\S]*?control:\s*"var\(--control-radius\)"/
    );
  });
});

describe("pressable controls use rounded-control", () => {
  it("shared Button base class and size variants use rounded-control, not rounded-md", () => {
    expect(BUTTON).toMatch(/whitespace-nowrap rounded-control text-sm/);
    expect(BUTTON).toMatch(/sm: "h-8 rounded-control px-3 text-xs"/);
    expect(BUTTON).toMatch(/lg: "h-10 rounded-control px-8"/);
    expect(BUTTON).not.toMatch(/rounded-md/);
  });

  it("roster switcher trigger is rounded-control", () => {
    expect(ROSTER_SWITCHER).toMatch(
      /onClick=\{\(\) => setIsOpen\(!isOpen\)\}\s*className="[^"]*\brounded-control\b/
    );
  });

  it("schedule daily/weekly segmented toggle wrapper is rounded-control", () => {
    expect(SCHEDULE_SECTION_HEADER).toMatch(
      /className="flex rounded-control border border-border overflow-hidden"/
    );
  });

  it("phone setup-checklist: section is rounded-lg, the setup-next button is rounded-control", () => {
    const section = ASSIGNMENTS_TAB.match(/data-testid="setup-checklist"[^>]*>/);
    expect(section).not.toBeNull();
    expect(section![0]).toContain("rounded-lg");
    const btn = ASSIGNMENTS_TAB.match(/<button[^>]*data-testid="setup-next"[\s\S]*?<\/button>/);
    expect(btn).not.toBeNull();
    expect(btn![0]).toContain("rounded-control");
  });

  it("chat send button is the shared Button (so it inherits rounded-control)", () => {
    expect(CHAT_PANEL).toMatch(/<Button[^>]*data-testid="chat-send"/);
    expect(CHAT_PANEL).toMatch(/import \{ Button \}/);
  });
});

describe("cn() treats rounded-control as a radius class", () => {
  it("a caller's rounded-full / rounded-none overrides the Button's rounded-control", () => {
    expect(cn("rounded-control", "rounded-full")).toBe("rounded-full");
    expect(cn("rounded-control", "rounded-none")).toBe("rounded-none");
    expect(cn("rounded-md", "rounded-control")).toBe("rounded-control");
  });
});

describe("rows stay rectangular", () => {
  // The dashed add rows share the corner radius of the card they sit in (rounded-lg).
  it("staff-empty-add ghost row does not use rounded-control", () => {
    const cls = classAfterTestId(WORKER_LIST, "staff-empty-add");
    expect(cls).toContain("rounded-lg");
    expect(cls).not.toContain("rounded-control");
  });

  it("posts-empty-add ghost row does not use rounded-control", () => {
    const cls = classAfterTestId(AVAILABILITY_TABLE_VIEW, "posts-empty-add");
    expect(cls).toContain("rounded-lg");
    expect(cls).not.toContain("rounded-control");
  });
});
