// The assignment assistant on the phone: a strip above the bottom bar opens it as a drawer.

import { readFileSync } from "fs";
import { resolve } from "path";

const read = (p: string) => readFileSync(resolve(__dirname, p), "utf-8");
const bar = read("../MobileTabBar.tsx");
const peek = read("../AssistantPeek.tsx");
const drawer = read("../AssistantDrawer.tsx");
const shell = read("../MobileShell.tsx");
const panel = read("../../../chat/ChatPanel.tsx");
const loadLocale = (n: string) => JSON.parse(read(`../../../locales/${n}.json`));

describe("the assistant's strip and the phone tab bar", () => {
  it("is an action that opens a dialog, labelled through i18n", () => {
    expect(peek).toContain('t("chat.peekLabel")');
    expect(peek).toContain('aria-label={t("chat.open")}');
    expect(peek).toContain('aria-haspopup="dialog"');
    expect(peek).toContain("aria-expanded={open}");
    expect(peek).toContain('data-testid="tab-assistant"');
    expect(peek).toContain("IconAi");
    expect(peek).not.toContain("aria-current");
  });

  it("is not in the bar: it is right above it, and shown and hidden together with it", () => {
    expect(bar).not.toMatch(/assistantOpen|onOpenAssistant|tab-assistant|IconAi/);
    expect(shell).toMatch(
      /\{!isDrillDown && !showMultiSlot && \(\s*<>\s*<AssistantPeek\s[^<]*\/>\s*<MobileTabBar\s[^<]*\/>\s*<\/>\s*\)\}/
    );
    expect(shell.match(/<AssistantPeek\b/g)).toHaveLength(1);
  });

  it("keeps the tabs in order", () => {
    const a = bar.indexOf('id: "assignments"');
    const s = bar.indexOf('id: "settings"');
    const st = bar.indexOf('id: "staff"');
    expect(a).toBeGreaterThan(-1);
    expect(a).toBeLessThan(s);
    expect(s).toBeLessThan(st);
    expect(st).toBeLessThan(bar.indexOf('id: "qualifications"'));
  });

  it("shares width equally, but never less than the label needs, and keeps labels on one line", () => {
    expect(bar).toMatch(/itemClass = "flex-1 min-w-fit [^"]*min-h-\[56px\]/);
    expect(bar).toMatch(/labelClass = "[^"]*truncate whitespace-nowrap/);
  });
});

describe("AssistantDrawer", () => {
  it("is a modal dialog named by the chat title", () => {
    expect(drawer).toContain('role="dialog"');
    expect(drawer).toContain('aria-modal="true"');
    expect(drawer).toContain('aria-label={t("chat.title")}');
    expect(drawer).toContain('data-testid="assistant-drawer"');
  });

  it("has a labelled close button", () => {
    expect(drawer).toContain('aria-label={t("chat.close")}');
    expect(drawer).toContain('title={t("chat.close")}');
    expect(drawer).toContain('data-testid="assistant-drawer-close"');
    expect(drawer).toContain("h-11 w-11");
  });

  it("sits above the tab bar, toasts and sheets and leaves the top of the screen visible", () => {
    expect(drawer).toContain("fixed inset-0 z-[60]");
    expect(drawer).toContain("h-[85dvh]");
    expect(drawer).toContain("max-h-[calc(100dvh-56px)]");
    expect(drawer).toContain("rounded-t-2xl");
    expect(drawer).toContain("bg-black/40");
    expect(drawer).toContain("animate-in slide-in-from-bottom duration-200 motion-reduce:animate-none");
    // what the finger moves settles at once for reduced motion
    expect(drawer).toContain('window.matchMedia("(prefers-reduced-motion: reduce)").matches');
  });

  it("closes on Escape and on a backdrop tap", () => {
    expect(drawer).toMatch(/e\.key === "Escape"/);
    expect(drawer).toContain('document.addEventListener("keydown"');
    expect(drawer).toMatch(/bg-black\/40" onClick=\{onClose\}/);
  });

  it("lazy-loads the column ChatPanel without its own heading", () => {
    expect(drawer).toContain("lazy(loadChatPanel)");
    expect(drawer).toContain('import { loadChatPanel } from "../../chat/loadChatPanel"');
    expect(read("../../../chat/loadChatPanel.tsx")).toContain('import("./ChatPanel")');
    expect(drawer).toContain("<Suspense fallback={null}>");
    expect(drawer).toContain('<ChatPanel variant="column" framed={false} showTitle={false} opened={open} />');
    expect(panel).toContain("showTitle = true");
  });

  it("is hidden (not unmounted) when closed", () => {
    expect(drawer).toContain('${shown ? "flex" : "hidden"}');
    expect(drawer).toContain("const shown = open || pulled;"); // also while its strip is pulled up
    expect(drawer).toContain("aria-hidden={open ? undefined : true}");
  });
});

describe("MobileShell assistant wiring", () => {
  it("warms the assistant up after start-up: mounts the closed drawer when the browser is idle, unless data saving is on", () => {
    expect(shell).toMatch(/connection\?\.saveData === true;\s*if \(saveData\) return;\s*const warm = \(\) => setAssistantMounted\(true\);/);
    expect(shell).toContain("window.requestIdleCallback(warm, { timeout: 3000 })");
    expect(shell).toContain("window.setTimeout(warm, 1500)");
  });

  it("starts unmounted, mounts on the first open too, and keeps the drawer mounted", () => {
    expect(shell).toContain("const [assistantMounted, setAssistantMounted] = useState(false)");
    expect(shell).toMatch(
      /\{assistantMounted && \(\s*<AssistantDrawer\s[^<]*open=\{assistantOpen\}\s*onClose=\{handleCloseAssistant\}[^<]*\/>\s*\)\}/
    );
    expect(shell).toMatch(/handleOpenAssistant = useCallback\(\(\) => \{\s*setAssistantMounted\(true\);\s*setAssistantOpen\(true\);/);
    // closing only hides it
    expect(shell).not.toContain("setAssistantMounted(false)");
  });

  it("passes the trigger props to the strip and returns focus to it on close", () => {
    const strip = shell.slice(shell.indexOf("<AssistantPeek"), shell.indexOf("<MobileTabBar"));
    expect(strip).toContain("onOpen={handleOpenAssistant}");
    expect(strip).toContain("open={assistantOpen}");
    expect(strip).toContain("ref={assistantTriggerRef}");
    expect(shell).toContain("assistantTriggerRef.current?.focus()");
  });
});

describe("assistant locale keys", () => {
  it("chat.peekLabel exists in both languages, and the chat's keys are the same", () => {
    expect(loadLocale("en").chat.peekLabel).toBe("Ask the assistant");
    expect(loadLocale("he").chat.peekLabel).toBe("כתבו לעוזר");
    expect(Object.keys(loadLocale("en").chat).sort()).toEqual(Object.keys(loadLocale("he").chat).sort());
  });
});
