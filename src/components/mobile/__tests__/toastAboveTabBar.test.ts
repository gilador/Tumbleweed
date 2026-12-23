// Regression guard: on mobile the toast must sit above the bottom bar, not on it.
// Reads sources as text and asserts the container-anchored toast wiring.

import { readFileSync } from "fs";
import { resolve } from "path";

const shell = readFileSync(resolve(__dirname, "../MobileShell.tsx"), "utf-8");
const toast = readFileSync(resolve(__dirname, "../../Toast.tsx"), "utf-8");

describe("Toast above the mobile tab bar", () => {
  it("MobileShell renders ToastManager with anchor=container before the tab bar", () => {
    const toastIdx = shell.indexOf('<ToastManager toasts={toasts} onRemoveToast={removeToast} anchor="container"');
    expect(toastIdx).toBeGreaterThan(-1);
    expect(toastIdx).toBeLessThan(shell.indexOf("<AssistantPeek"));
    expect(toastIdx).toBeLessThan(shell.indexOf("<MobileTabBar"));
  });

  it("container mode leaves the end corner free for the round + button on the other tabs", () => {
    expect(toast).toContain('"absolute start-4 end-20 bottom-4"');
    expect(toast).not.toContain("absolute inset-x-4 bottom-4");
  });

  it("on the assignments tab the toast is lifted 8px above the find-schedule pill, full width", () => {
    // pill: 120px + h-12 (48px) = 168px; + 8px gap = 176px. Independent of the pill's width.
    expect(toast).toContain('"fixed start-4 end-4 bottom-[calc(176px+env(safe-area-inset-bottom,0px))]"');
    expect(toast).toContain("aboveFab");
    expect(shell).toContain('aboveFab={route.screen === "assignments"}');
  });

  it("the toast is a light pill that follows the theme tokens", () => {
    expect(toast).toContain("bg-background text-foreground border border-border rounded-full");
    // The highlighted name stays readable on the dark-theme toast.
    expect(toast).not.toContain("dark:text-green-700");
    expect(toast).toContain('className="font-bold"');
  });

  it("default (viewport) mode keeps the fixed bottom-centre classes", () => {
    expect(toast).toContain('"fixed bottom-4 left-1/2 -translate-x-1/2"');
    expect(toast).toContain('anchor = "viewport"');
  });
});
