// The assignment assistant on the phone: a fourth bottom-bar item opens it as a drawer.

import { readFileSync } from "fs";
import { resolve } from "path";

const read = (p: string) => readFileSync(resolve(__dirname, p), "utf-8");
const bar = read("../MobileTabBar.tsx");
const drawer = read("../AssistantDrawer.tsx");
const shell = read("../MobileShell.tsx");
const panel = read("../../../chat/ChatPanel.tsx");
const loadLocale = (n: string) => JSON.parse(read(`../../../locales/${n}.json`));

describe("phone tab bar assistant item", () => {
  it("is an action that opens a dialog, labelled through i18n", () => {
    expect(bar).toContain('t("chat.tabLabel")');
    expect(bar).toContain('aria-label={t("chat.open")}');
    expect(bar).toContain('aria-haspopup="dialog"');
    expect(bar).toContain("aria-expanded={assistantOpen}");
    expect(bar).toContain('data-testid="tab-assistant"');
    expect(bar).toContain("IconAi");
    expect(bar).not.toContain("aria-current");
  });

  it("is rendered only when onOpenAssistant is passed, after the three tabs", () => {
    expect(bar).toContain("onOpenAssistant?: () => void");
    expect(bar).toContain("assistantOpen?: boolean");
    expect(bar).toMatch(/\{onOpenAssistant && \(\s*<button/);
    expect(bar.indexOf("tabs.map(")).toBeLessThan(bar.indexOf('data-testid="tab-assistant"'));
  });

  it("keeps the three tabs in order", () => {
    const a = bar.indexOf('id: "assignments"');
    const s = bar.indexOf('id: "settings"');
    const st = bar.indexOf('id: "staff"');
    expect(a).toBeGreaterThan(-1);
    expect(a).toBeLessThan(s);
    expect(s).toBeLessThan(st);
  });

  it("shares width equally and keeps labels on one line", () => {
    expect(bar).toMatch(/itemClass = "flex-1 min-w-0 [^"]*min-h-\[56px\]/);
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
    expect(drawer).toContain('<ChatPanel variant="column" framed={false} showTitle={false} />');
    expect(panel).toContain("showTitle = true");
  });

  it("is hidden (not unmounted) when closed", () => {
    expect(drawer).toContain('${open ? "flex" : "hidden"}');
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
    expect(shell).toContain("{assistantMounted && <AssistantDrawer open={assistantOpen} onClose={handleCloseAssistant} />}");
    expect(shell).toMatch(/handleOpenAssistant = useCallback\(\(\) => \{\s*setAssistantMounted\(true\);\s*setAssistantOpen\(true\);/);
    // closing only hides it
    expect(shell).not.toContain("setAssistantMounted(false)");
  });

  it("passes the trigger props to the bar and returns focus to it on close", () => {
    expect(shell).toContain("onOpenAssistant={handleOpenAssistant}");
    expect(shell).toContain("assistantOpen={assistantOpen}");
    expect(shell).toContain("ref={assistantTriggerRef}");
    expect(shell).toContain("assistantTriggerRef.current?.focus()");
  });
});

describe("assistant locale keys", () => {
  it("chat.tabLabel exists in both languages", () => {
    expect(loadLocale("en").chat.tabLabel).toBe("Assistant");
    expect(loadLocale("he").chat.tabLabel).toBe("עוזר");
  });
});
