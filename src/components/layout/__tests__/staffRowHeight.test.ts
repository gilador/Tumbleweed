import { readFileSync } from "fs";
import { resolve } from "path";
import {
  ROSTER_MIN_KEEP,
  STAFF_ROW_HEIGHT_KEY,
  STAFF_ROW_MIN_HEIGHT,
  clampStaffRowHeight,
  defaultStaffRowHeight,
  maxStaffRowHeight,
  readStaffRowHeight,
  writeStaffRowHeight,
} from "../staffRowHeight";

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");

describe("staff row height math", () => {
  it("has the agreed constants", () => {
    expect(STAFF_ROW_MIN_HEIGHT).toBe(180);
    expect(ROSTER_MIN_KEEP).toBe(336);
    expect(STAFF_ROW_HEIGHT_KEY).toBe("ui.staffRowHeight");
  });

  it("max leaves the roster 320px and the 16px line, never below 180", () => {
    expect(maxStaffRowHeight(1000)).toBe(664);
    expect(maxStaffRowHeight(516)).toBe(180);
    expect(maxStaffRowHeight(400)).toBe(180);
  });

  it("the default is 34% clamped to 260..360, then kept inside [min, max]", () => {
    expect(defaultStaffRowHeight(508)).toBe(180); // 34% = 172.7 -> 260, but max is 180
    expect(defaultStaffRowHeight(668)).toBe(260); // 34% = 227 -> 260, max 332
    expect(defaultStaffRowHeight(1000)).toBeCloseTo(340);
    expect(defaultStaffRowHeight(1200)).toBe(360);
  });

  it("clamps to [180, max]", () => {
    expect(clampStaffRowHeight(50, 1000)).toBe(180);
    expect(clampStaffRowHeight(400, 1000)).toBe(400);
    expect(clampStaffRowHeight(5000, 1000)).toBe(664);
    expect(clampStaffRowHeight(5000, 400)).toBe(180);
  });
});

describe("staff row height storage", () => {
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
    expect(readStaffRowHeight()).toBeNull();
  });

  it("round-trips an integer height", () => {
    writeStaffRowHeight(312.4);
    expect(store.get("ui.staffRowHeight")).toBe("312");
    expect(readStaffRowHeight()).toBe(312);
  });

  it("null removes the stored value", () => {
    writeStaffRowHeight(300);
    writeStaffRowHeight(null);
    expect(readStaffRowHeight()).toBeNull();
  });

  it.each(["abc", "NaN", "0", "-5", "", " "])("invalid stored %p reads as null", (value) => {
    store.set(STAFF_ROW_HEIGHT_KEY, value);
    expect(readStaffRowHeight()).toBeNull();
  });

  it("swallows storage errors", () => {
    const boom = () => {
      throw new Error("blocked");
    };
    (globalThis as { localStorage?: unknown }).localStorage = { getItem: boom, setItem: boom, removeItem: boom };
    expect(readStaffRowHeight()).toBeNull();
    expect(() => writeStaffRowHeight(300)).not.toThrow();
    expect(() => writeStaffRowHeight(null)).not.toThrow();
  });
});

describe("VariantLayout staff row and handle (source)", () => {
  const layout = read("../VariantLayout.tsx");
  const handle = read("../StaffRowResizeHandle.tsx");
  const c = layout.slice(layout.indexOf('data-layout="c"'));

  it("renders the handle between the roster region and the staff row", () => {
    const roster = c.indexOf('data-testid="roster-region"');
    const handleAt = c.indexOf("<StaffRowResizeHandle");
    const staffRow = c.indexOf('data-testid="staff-row"');
    expect(roster).toBeGreaterThan(-1);
    expect(handleAt).toBeGreaterThan(roster);
    expect(staffRow).toBeGreaterThan(handleAt);
    expect(handle).toContain('role="separator"');
    expect(handle).toContain('aria-orientation="horizontal"');
    expect(handle).toContain('t("resizeStaffArea")');
    expect(handle).toContain('data-testid="staff-row-resize"');
    expect(handle).toContain("h-4 flex-none");
    expect(handle).toContain("cursor-row-resize");
  });

  it("the staff row height is an inline clamp style", () => {
    expect(c).toContain('"clamp(180px, clamp(260px, 34%, 360px), calc(100% - 21rem))"');
    expect(c).toContain("`clamp(180px, ${staffRowHeight}px, calc(100% - 21rem))`");
    expect(c).not.toContain("h-[34%]");
  });

  it("the column has no gap (the handle is the spacing)", () => {
    expect(c).toContain('className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"');
    expect(c).not.toContain("flex-col gap-4 overflow-y-auto");
  });

  it("the handle has no double-click reset, stores on every resize, and keeps the grab offset", () => {
    expect(handle).not.toContain("onDoubleClick");
    expect(handle).not.toContain("onReset");
    expect(handle).toContain("onLostPointerCapture");
    expect(handle).toContain("onPointerCancel");
    expect(layout).toMatch(/onResize=\{\(px\) => \{\s*setStaffRowHeight\(px\);\s*writeStaffRowHeight\(px\);\s*\}\}/);
    const down = handle.slice(handle.indexOf("const onPointerDown"), handle.indexOf("const onPointerMove"));
    expect(down).toContain("staffRowOf(e.currentTarget)");
    expect(handle).toContain("target.nextElementSibling");
    expect(down).toContain("rect.bottom - e.clientY - rect.height");
    expect(handle).toContain("rect.bottom - e.clientY - offsetRef.current");
  });

  it("the root is select-none while either handle is dragged", () => {
    expect(layout).toContain('dragging || draggingRow ? " select-none" : ""');
  });
});

describe("resizeStaffArea locale key", () => {
  it("exists in both locales", () => {
    const en = JSON.parse(read("../../../locales/en.json"));
    const he = JSON.parse(read("../../../locales/he.json"));
    expect(en.resizeStaffArea).toBe("Resize the staff area");
    expect(he.resizeStaffArea).toBe("שינוי גובה אזור הצוות");
  });
});
