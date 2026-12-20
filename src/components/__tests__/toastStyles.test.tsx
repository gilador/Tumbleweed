import { readFileSync } from "fs";
import { resolve } from "path";
import { renderToStaticMarkup } from "react-dom/server";
import { Toast, ToastManager, halvedRemaining } from "../Toast";

const read = (p: string) => readFileSync(resolve(__dirname, p), "utf-8");
const noop = () => {};

describe("toast", () => {
  it("renders the light pill error with a countdown ring, alert role and close label", () => {
    const html = renderToStaticMarkup(<Toast message="x" type="error" onClose={noop} />);
    expect(html).toContain('data-toast-style="a"');
    expect(html).toContain("bg-background text-foreground border border-border rounded-full");
    expect(html).toContain('role="alert"');
    expect(html).toContain('aria-live="assertive"');
    expect(html).toContain("toast-countdown-ring");
    expect(html).toContain('aria-label="closeToast"');
    expect(html).toContain("stroke-dashoffset 7000ms linear");
  });

  it("countdown ring stroke uses the foreground colour, not red", () => {
    const html = renderToStaticMarkup(<Toast message="x" type="error" onClose={noop} />);
    const ring = html.match(/<circle[^>]*toast-countdown-ring[^>]*>/)?.[0] ?? "";
    expect(ring).toContain('stroke="currentColor"');
    expect(ring).toContain("text-foreground");
    expect(ring).not.toContain("red");
  });

  it("countdown duration matches an explicit duration", () => {
    const html = renderToStaticMarkup(<Toast message="x" type="error" duration={4000} onClose={noop} />);
    expect(html).toContain("4000ms linear");
  });

  it("non-error toasts are status, with no countdown and no close button", () => {
    const html = renderToStaticMarkup(<Toast message="x" type="info" onClose={noop} />);
    expect(html).toContain('role="status"');
    expect(html).not.toContain("toast-countdown");
    expect(html).not.toContain("closeToast");
  });

  it("halvedRemaining halves the remaining time once, twice, and never goes negative", () => {
    expect(halvedRemaining(7000, 0)).toBe(3500);
    expect(halvedRemaining(3500, 0)).toBe(1750);
    // 1000 ms elapsed of 7000: remaining 6000 -> 3000 left
    expect(halvedRemaining(7000, 1000)).toBe(4000);
    // already expired: deadline stays at now
    expect(halvedRemaining(1000, 5000)).toBe(5000);
  });

  it("ToastManager stacks toasts in one wrapper and passes newerCount", () => {
    const toasts = [
      { id: "1", message: "a", type: "info" as const },
      { id: "2", message: "b", type: "info" as const },
    ];
    const html = renderToStaticMarkup(<ToastManager toasts={toasts} onRemoveToast={noop} />);
    expect(html.match(/data-testid="toast-stack"/g)).toHaveLength(1);
    expect(html).toContain("fixed bottom-4 left-1/2 -translate-x-1/2");
    expect(html).toContain("flex flex-col items-center gap-2 pointer-events-none");
    expect(html).toContain("pointer-events-auto");
    expect(renderToStaticMarkup(<ToastManager toasts={[]} onRemoveToast={noop} />)).toBe("");
    const src = read("../Toast.tsx");
    expect(src).toContain("newerCount={toasts.length - 1 - index}");
    expect(src).toContain("halvedRemaining(deadline, now)");
  });

  it("errors default to 7000 ms", () => {
    expect(read("../Toast.tsx")).toContain('type === "error" ? 7000 : 3000');
    expect(read("../../hooks/useToast.ts")).toContain("duration = 7000");
  });
});
