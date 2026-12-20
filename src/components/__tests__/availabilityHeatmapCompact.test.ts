import { readFileSync } from "fs";
import { resolve } from "path";

// Source-shape guards for the compact availability map used by arrangement C and its short-viewport
// shape. Jest in this package runs in the `node` env with no RTL, so, like the other
// AvailabilityHeatmap tests, these read the sources as text.

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");

const HEATMAP_SRC = read("../AvailabilityHeatmap.tsx");
const COMPACT_SRC = read("../AvailabilityHeatmapCompact.tsx");
const HOOK_SRC = read("../useAvailabilityEditing.ts");
const LAYOUT_SRC = read("../layout/VariantLayout.tsx");
const SHIFT_MANAGER_SRC = read("../ShiftManager.tsx");
const EN = JSON.parse(read("../../locales/en.json"));
const HE = JSON.parse(read("../../locales/he.json"));

describe("AvailabilityHeatmap compact prop", () => {
  it("is opt-in and off by default", () => {
    expect(HEATMAP_SRC).toMatch(/compact\?:\s*boolean/);
    expect(HEATMAP_SRC).toMatch(/compact\s*=\s*false/);
  });

  it("renders the compact view only when the prop is on", () => {
    expect(HEATMAP_SRC).toMatch(/if\s*\(compact\)\s*\{[\s\S]*?<AvailabilityHeatmapCompact/);
  });

  it("ShiftManager turns it on for every layout except the legacy `current`", () => {
    expect(SHIFT_MANAGER_SRC).toMatch(/compact=\{!isCurrent\}/);
  });
});

describe("AvailabilityHeatmap editing logic is shared, not duplicated", () => {
  it("both renders use the shared hook", () => {
    expect(HEATMAP_SRC).toMatch(/useAvailabilityEditing\(/);
    expect(COMPACT_SRC).toMatch(/useAvailabilityEditing\(/);
  });

  it("only the hook writes constraints", () => {
    expect(HOOK_SRC).toMatch(/const writeForEachActive\s*=/);
    expect(HEATMAP_SRC).not.toMatch(/writeForEachActive|padToHours|onConstraintsChange\(/);
    expect(COMPACT_SRC).not.toMatch(/writeForEachActive|padToHours|onConstraintsChange\(/);
  });
});

describe("AvailabilityHeatmapCompact layout", () => {
  it("uses fixed-range columns that never stretch (no 1fr), hugging the inline start", () => {
    expect(COMPACT_SRC).toMatch(/"minmax\(4\.5rem, max-content\)"/);
    expect(COMPACT_SRC).toMatch(/"minmax\(2\.75rem, 4\.5rem\)"/);
    expect(COMPACT_SRC).toMatch(/justifyContent:\s*"start"/);
    expect(COMPACT_SRC).not.toMatch(/1fr/);
  });

  it("cells are 32px tall buttons with a pressed state and a label", () => {
    expect(COMPACT_SRC).toMatch(/data-testid="availability-cell"/);
    expect(COMPACT_SRC).toMatch(/aria-pressed=\{isSingle \? allAvail : undefined\}/);
    expect(COMPACT_SRC).toMatch(/t\("available"\)/);
    expect(COMPACT_SRC).toMatch(/t\("unavailable"\)/);
    expect(COMPACT_SRC).toMatch(/className=\{`h-8 w-full/);
  });

  it("hour headers and post labels are the row/column toggle buttons", () => {
    expect(COMPACT_SRC).toMatch(/t\("toggleHourColumnAvailability"\)/);
    expect(COMPACT_SRC).toMatch(/t\("togglePostAvailability"\)/);
    expect(COMPACT_SRC).toMatch(/onClick=\{\(\) => toggleHourColumnAvailability\(flatIndex\)\}/);
    expect(COMPACT_SRC).toMatch(/onClick=\{\(\) => togglePostRowAvailability\(postIndex\)\}/);
  });

  it("shows the quick actions directly, with no heat-map / actions toggle", () => {
    for (const key of ["allAvailable", "allUnavailable", "weekdaysOnly", "weekendsOnly"]) {
      expect(COMPACT_SRC).toMatch(new RegExp(`t\\("${key}"\\)`));
    }
    expect(COMPACT_SRC).not.toMatch(/heatmapToggle|actionsToggle|setView/);
  });

  it("gives every new button a visible keyboard focus ring", () => {
    expect(COMPACT_SRC).toMatch(/focus-visible:ring-2/);
  });

  it("uses logical (RTL-safe) spacing only", () => {
    expect(COMPACT_SRC).not.toMatch(/\b(ml|mr|pl|pr)-\d|\b(left|right)-\d|text-(left|right)\b/);
  });

  it("puts the weekly day strip on its own row (not inside the grid columns)", () => {
    expect(COMPACT_SRC).not.toMatch(/gridColumn/);
    expect(COMPACT_SRC.indexOf("<DayTabStrip")).toBeLessThan(COMPACT_SRC.indexOf('data-testid="availability-grid"'));
  });
});

describe("VariantLayout availability region sizing", () => {
  it("C: the staff row is pinned (fixed share of the height, never pushed); the roster takes the rest and its cards scroll inside", () => {
    const c = LAYOUT_SRC.slice(LAYOUT_SRC.indexOf('data-layout="c"'));
    // the roster fills what the staff row leaves, with a minimum; it never grows with its content
    expect(c).toContain('className="flex min-h-[17rem] flex-1 flex-col"');
    expect(c).not.toMatch(/max-h-\[60%\]/);
    expect(c).not.toContain("flex flex-none flex-col");
    // only windows too short for both minimums scroll the column as a whole
    expect(c).toContain('className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"');
    expect(c).toContain('data-testid="roster-region"');
    // the staff row does not grow or shrink with the roster: its height is an inline, bounded style
    // (hidden instead of flex only while the roster is maximized; transient slide sizes on top)
    expect(c).toMatch(/className=\{`\$\{look\.panesHidden \? "hidden" : "flex"\} flex-none gap-4`\}\s+style=\{\{[\s\S]*?\}\}\s+aria-hidden=\{look\.panesHidden \? true : undefined\}\s+data-testid="staff-row"/);
    expect(c).not.toContain("h-[34%] max-h-[360px] min-h-[260px]");
    expect(LAYOUT_SRC).not.toMatch(/h-\[40%\]/);
    expect(LAYOUT_SRC).not.toMatch(/flex-\[2_1_0%\]/);
    expect(LAYOUT_SRC).not.toMatch(/min-h-\[200px\]/);
  });
});

describe("compact map strings", () => {
  it("adds the `available` cell label in both locales", () => {
    expect(EN.available).toBe("Available");
    expect(HE.available).toBe("זמין");
  });
});
