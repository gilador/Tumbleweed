import { readFileSync } from "fs";
import { resolve } from "path";
import {
  ASSISTANT_MAX_FLOOR,
  ASSISTANT_MAX_FRACTION,
  ASSISTANT_MIN_WIDTH,
  ASSISTANT_WIDTH_KEY,
  clampAssistantWidth,
  defaultAssistantWidth,
  maxAssistantWidth,
  readAssistantWidth,
  writeAssistantWidth,
} from "../assistantWidth";

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");

describe("assistant width math", () => {
  it("has the agreed constants", () => {
    expect(ASSISTANT_MIN_WIDTH).toBe(300);
    expect(ASSISTANT_MAX_FRACTION).toBe(0.44);
    expect(ASSISTANT_MAX_FLOOR).toBe(420);
    expect(ASSISTANT_WIDTH_KEY).toBe("ui.assistantWidth");
  });

  it("max is 44% of the row, at least 420", () => {
    expect(maxAssistantWidth(2000)).toBeCloseTo(880);
    expect(maxAssistantWidth(1000)).toBe(440);
    expect(maxAssistantWidth(800)).toBe(420);
  });

  it("the default is halfway between the minimum and the maximum", () => {
    expect(defaultAssistantWidth(2000)).toBeCloseTo(590); // (300 + 880) / 2
    expect(defaultAssistantWidth(1000)).toBe(370); // (300 + 440) / 2
    expect(defaultAssistantWidth(800)).toBe(360); // (300 + 420) / 2
  });

  it("clamps to [300, max]", () => {
    expect(clampAssistantWidth(100, 2000)).toBe(300);
    expect(clampAssistantWidth(500, 2000)).toBe(500);
    expect(clampAssistantWidth(5000, 2000)).toBeCloseTo(880);
    expect(clampAssistantWidth(5000, 600)).toBe(420);
  });
});

describe("assistant width storage", () => {
  let store: Map<string, string>;

  beforeEach(() => {
    store = new Map();
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
  });

  afterAll(() => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  });

  it("is null when nothing is stored", () => {
    expect(readAssistantWidth()).toBeNull();
  });

  it("round-trips an integer width", () => {
    writeAssistantWidth(512.4);
    expect(store.get("ui.assistantWidth")).toBe("512");
    expect(readAssistantWidth()).toBe(512);
  });

  it("null removes the stored value", () => {
    writeAssistantWidth(400);
    writeAssistantWidth(null);
    expect(readAssistantWidth()).toBeNull();
  });

  it.each(["abc", "NaN", "0", "-5", "", " "])("invalid stored %p reads as null", (value) => {
    store.set(ASSISTANT_WIDTH_KEY, value);
    expect(readAssistantWidth()).toBeNull();
  });

  it("swallows storage errors", () => {
    const boom = () => {
      throw new Error("blocked");
    };
    (globalThis as { localStorage?: unknown }).localStorage = { getItem: boom, setItem: boom, removeItem: boom };
    expect(readAssistantWidth()).toBeNull();
    expect(() => writeAssistantWidth(400)).not.toThrow();
    expect(() => writeAssistantWidth(null)).not.toThrow();
  });
});

describe("VariantLayout assistant column and handle (source)", () => {
  const layout = read("../VariantLayout.tsx");
  const handle = read("../AssistantResizeHandle.tsx");
  const c = layout.slice(layout.indexOf("data-layout=\"c\""));
  const compact = layout.slice(layout.indexOf("if (compact)"), layout.indexOf("data-layout=\"c\""));

  it("the C branch renders the handle", () => {
    expect(c).toContain("<AssistantResizeHandle");
    expect(handle).toContain('role="separator"');
    expect(handle).toContain('t("chat.resize")');
    expect(handle).toContain('data-testid="assistant-resize"');
    expect(handle).toContain("w-4 flex-none");
    expect(handle).toContain("cursor-col-resize");
  });

  it("the handle has no double-click reset, stores on every resize, and keeps the grab offset", () => {
    expect(handle).not.toContain("onDoubleClick");
    expect(handle).not.toContain("onReset");
    expect(handle).not.toContain("persist");
    expect(layout).not.toContain("onReset");
    expect(layout).not.toMatch(/\bpersist\b/);
    expect(handle).toContain("onLostPointerCapture");
    expect(handle).toContain("onPointerCancel");
    expect(layout).toMatch(/onResize=\{\(px\) => \{\s*setAssistantWidth\(px\);\s*writeAssistantWidth\(px\);\s*\}\}/);
    const down = handle.slice(handle.indexOf("const onPointerDown"), handle.indexOf("const onPointerMove"));
    expect(down).toContain("nextElementSibling");
    expect(handle).not.toContain("previousElementSibling");
    expect(handle).toContain("raw - offsetRef.current");
  });

  it("the handle measures the column from the row's END edge, and the start-pointing arrow widens it", () => {
    expect(handle).toContain("el?.nextElementSibling");
    expect(handle).toContain("raw: rtl ? e.clientX - rect.left : rect.right - e.clientX");
    expect(handle).toContain('const widen = rtl ? "ArrowRight" : "ArrowLeft";');
    expect(handle).toContain('const narrow = rtl ? "ArrowLeft" : "ArrowRight";');
    expect(handle).toMatch(/e\.key === "Home"\) next = ASSISTANT_MIN_WIDTH/);
    expect(handle).toMatch(/e\.key === "End"\) next = maxAssistantWidth\(rowWidth\)/);
  });

  it("orders the row: roster/staff column, then the handle, then the assistant column", () => {
    const column = c.indexOf('data-testid="roster-region"');
    const handleAt = c.indexOf("<AssistantResizeHandle");
    const slot = c.indexOf("ref={chatSlotRef}");
    expect(column).toBeGreaterThan(-1);
    expect(handleAt).toBeGreaterThan(column);
    expect(slot).toBeGreaterThan(handleAt);
  });

  it("the assistant column uses the clamp style, not the fixed classes", () => {
    expect(layout).not.toContain("w-[44%] min-w-[420px]");
    expect(c).toContain("clamp(300px, ${assistantWidth}px, max(44%, 420px))");
    // default (nothing stored): the middle of the allowed range
    expect(c).toContain('"calc((300px + max(44%, 420px)) / 2)"');
    expect(c).not.toContain('? "max(44%, 420px)"');
    // the width sits on the column right after the handle; the chat slot is the flex-1 div inside it
    // (after the header), and the column is the row's last child
    expect(c).toMatch(
      /<AssistantResizeHandle[\s\S]*?\/>\s*\)\}\s*\{\/\*[\s\S]*?\*\/\}\s*<div\s+className=\{`\$\{look\.panesHidden \? "hidden" : "flex"\} min-h-0 flex-none flex-col`\}\s*style=\{\{\s*width:[\s\S]*?\}\}\s*ref=\{assistantRef\}[^>]*?>\s*\{assistantHeader\}\s*<div className="min-h-0 flex-1" ref=\{chatSlotRef\} \/>\s*<\/div>\s*<\/div>\s*\);\s*\}\s*$/
    );
  });

  it("the C row has no gap (the handle is the spacing)", () => {
    expect(layout).toMatch(/flex min-h-0 min-w-0 flex-1\$\{dragging/);
  });

  it("the compact branch is unchanged", () => {
    expect(compact).toContain('<div className="flex min-h-0 min-w-0 flex-1 gap-3" data-layout="a" data-compact="true">');
    expect(compact).toContain("w-[200px] flex-none");
  });
});

describe("chat.resize locale key", () => {
  it("exists in both locales", () => {
    expect(JSON.parse(read("../../../locales/en.json")).chat.resize).toBe("Resize the assignment assistant");
    expect(JSON.parse(read("../../../locales/he.json")).chat.resize).toBe("שינוי רוחב עוזר השיבוץ");
  });
});
