import { readFileSync } from "fs";
import { resolve } from "path";

// Regression guard for the chevron quick-scroll arrow positioning fix.
//
// Limitation: Jest is configured with testEnvironment: "node" (see
// packages/core/jest.config.cjs) and the project does not render React in
// unit tests. Real layout cannot be measured here. This test reads the
// component source files as text and asserts that the chevron class strings
// contain the canonical Tailwind centering idioms required by the task's
// acceptance criteria. Visual / E2E coverage of actual on-screen positioning
// is the appropriate complement; this test guards against accidental drift
// of the class strings back to the buggy edge-anchored layout.

const CORE_SRC = resolve(__dirname, "../../");
const WORKER_LIST = readFileSync(
  resolve(CORE_SRC, "components/WorkerList.tsx"),
  "utf8"
);
const AVAILABILITY_TABLE_VIEW = readFileSync(
  resolve(CORE_SRC, "components/AvailabilityTableView.tsx"),
  "utf8"
);

function chevronClassString(source: string, testId: string): string {
  // Find the <button data-testid="..."> element and extract its className.
  // Attributes appear on their own lines after the testid (aria-label, onClick,
  // className). We slice forward a generous window and pull the first
  // className="..." we find — this is the className of this button because
  // the next button starts with its own data-testid line further down.
  const testIdIdx = source.indexOf(`data-testid="${testId}"`);
  expect(testIdIdx).toBeGreaterThan(-1);
  const window = source.slice(testIdIdx, testIdIdx + 1500);
  const classMatch = window.match(/className="([^"]+)"/);
  expect(classMatch).not.toBeNull();
  return classMatch![1];
}

describe("WorkerList staff-scroll chevrons — horizontal centering above/below cards", () => {
  it("up chevron is horizontally centered (left-1/2 -translate-x-1/2) and not start-anchored", () => {
    const cls = chevronClassString(WORKER_LIST, "staff-scroll-up");
    expect(cls).toContain("left-1/2");
    expect(cls).toContain("-translate-x-1/2");
    expect(cls).toContain("-top-8");
    expect(cls).not.toMatch(/(?<!-)\btop-2\b/);
    expect(cls).not.toMatch(/\bstart-0\b/);
    // hit area / z-index / padding unchanged per AC
    expect(cls).toContain("z-10");
    expect(cls).toContain("p-1");
    // chip background styling
    expect(cls).toContain("bg-secondary");
    expect(cls).toContain("rounded-control");
    expect(cls).toContain("shadow-sm");
    expect(cls).toContain("hover:bg-secondary/80");
    expect(cls).toContain("text-secondary-foreground");
    expect(cls).not.toMatch(/\btext-muted-foreground\b/);
    // 1px gray hairline so the chip reads as a button against bg-secondary panels
    expect(cls).toContain("border");
    expect(cls).toContain("border-input");
  });

  it("down chevron is horizontally centered (left-1/2 -translate-x-1/2) and not start-anchored", () => {
    const cls = chevronClassString(WORKER_LIST, "staff-scroll-down");
    expect(cls).toContain("left-1/2");
    expect(cls).toContain("-translate-x-1/2");
    expect(cls).toContain("-bottom-8");
    expect(cls).not.toMatch(/(?<!-)\bbottom-2\b/);
    expect(cls).not.toMatch(/\bstart-0\b/);
    expect(cls).toContain("z-10");
    expect(cls).toContain("p-1");
    // chip background styling
    expect(cls).toContain("bg-secondary");
    expect(cls).toContain("rounded-control");
    expect(cls).toContain("shadow-sm");
    expect(cls).toContain("hover:bg-secondary/80");
    expect(cls).toContain("text-secondary-foreground");
    expect(cls).not.toMatch(/\btext-muted-foreground\b/);
    // 1px gray hairline so the chip reads as a button against bg-secondary panels
    expect(cls).toContain("border");
    expect(cls).toContain("border-input");
  });

  it("scroll viewport no longer carries the obsolete ps-9 inline-start gutter", () => {
    // The ps-9 gutter only existed because chevrons sat on the inline-start
    // edge. With chevrons centered above/below the cards, the gutter must
    // shrink so inline padding is symmetric.
    const viewportIdx = WORKER_LIST.indexOf(
      `data-testid="staff-section-content"`
    );
    expect(viewportIdx).toBeGreaterThan(-1);
    const window = WORKER_LIST.slice(viewportIdx, viewportIdx + 500);
    const classMatch = window.match(/className="([^"]+)"/);
    expect(classMatch).not.toBeNull();
    const cls = classMatch![1];
    expect(cls).not.toMatch(/\b(ps|pe|pl|pr)-/);
  });

  it("list wrapper is the chevrons' anchor and does not clip them with overflow-hidden", () => {
    const wrapper = WORKER_LIST.match(
      /<div className=\{`(flex flex-col h-full rounded-lg[^`$]*)/
    );
    expect(wrapper).not.toBeNull();
    expect(wrapper![1]).toMatch(/\brelative\b/);
    expect(wrapper![1]).not.toMatch(/\boverflow-hidden\b/);
  });
});

describe("AvailabilityTableView schedule-scroll chevrons — vertical centering on start/end edges", () => {
  it("start chevron is vertically centered on the inline-start edge", () => {
    const cls = chevronClassString(
      AVAILABILITY_TABLE_VIEW,
      "schedule-scroll-start"
    );
    expect(cls).toMatch(/\btop-1\/2\b/);
    expect(cls).toContain("-translate-y-1/2");
    // logical inline anchor (start-*) so RTL flips correctly. Changed on purpose from -start-8:
    // the arrow now sits just inside the cards strip, so no clipping ancestor can hide it.
    expect(cls).toMatch(/(?<!-)\bstart-1\b/);
    expect(cls).not.toMatch(/(?<!-)\bstart-0\b/);
    expect(cls).not.toMatch(/\btop-2\b/);
    expect(cls).toContain("z-10");
    expect(cls).toContain("p-1");
    // chip background styling
    expect(cls).toContain("bg-secondary");
    expect(cls).toContain("rounded-control");
    expect(cls).toContain("shadow-sm");
    expect(cls).toContain("hover:bg-secondary/80");
    expect(cls).toContain("text-secondary-foreground");
    expect(cls).not.toMatch(/\btext-muted-foreground\b/);
    // 1px gray hairline so the chip reads as a button against bg-secondary panels
    expect(cls).toContain("border");
    expect(cls).toContain("border-input");
  });

  it("end chevron is vertically centered on the inline-end edge", () => {
    const cls = chevronClassString(
      AVAILABILITY_TABLE_VIEW,
      "schedule-scroll-end"
    );
    expect(cls).toMatch(/\btop-1\/2\b/);
    expect(cls).toContain("-translate-y-1/2");
    // inside the strip's end edge (was -end-8, outside it; see the start chevron)
    expect(cls).toMatch(/(?<!-)\bend-1\b/);
    expect(cls).not.toMatch(/(?<!-)\bend-0\b/);
    expect(cls).not.toMatch(/\btop-2\b/);
    expect(cls).toContain("z-10");
    expect(cls).toContain("p-1");
    // chip background styling
    expect(cls).toContain("bg-secondary");
    expect(cls).toContain("rounded-control");
    expect(cls).toContain("shadow-sm");
    expect(cls).toContain("hover:bg-secondary/80");
    expect(cls).toContain("text-secondary-foreground");
    expect(cls).not.toMatch(/\btext-muted-foreground\b/);
    // 1px gray hairline so the chip reads as a button against bg-secondary panels
    expect(cls).toContain("border");
    expect(cls).toContain("border-input");
  });

  it("schedule chevrons are anchored to the box that holds the card strip, so top-1/2 is the strip's middle", () => {
    const stripIdx = AVAILABILITY_TABLE_VIEW.indexOf('className="schedule-scroll ');
    expect(stripIdx).toBeGreaterThan(-1);
    const anchor = AVAILABILITY_TABLE_VIEW.slice(0, stripIdx).match(
      /<div className="([^"]*)">\s*<div[^<]*$/
    );
    expect(anchor).not.toBeNull();
    expect(anchor![1]).toMatch(/\brelative\b/);
    expect(anchor![1]).not.toMatch(/\boverflow-hidden\b/);
  });

  it("schedule-section-content has even inline padding and does not clip the chevrons", () => {
    const idx = AVAILABILITY_TABLE_VIEW.indexOf(
      `data-testid="schedule-section-content"`
    );
    expect(idx).toBeGreaterThan(-1);
    const window = AVAILABILITY_TABLE_VIEW.slice(idx, idx + 500);
    const classMatch = window.match(/className=\{`([^\n]*)`\}/);
    expect(classMatch).not.toBeNull();
    const cls = classMatch![1];
    expect(cls).toMatch(/\bpx-1\b/);
    expect(cls).not.toMatch(/\b(ps|pe|pl|pr)-/);
    expect(cls).not.toMatch(/\boverflow-hidden\b/);
  });

  it("removes overflow-hidden from the three clippers between the chevron and the visible rounded border", () => {
    // (a) AvailabilityTableView root (line 296 area) — find by `w-full h-full flex flex-col`
    const rootMatch = AVAILABILITY_TABLE_VIEW.match(
      /<div className=\{`w-full h-full flex flex-col([^`]*)`/
    );
    expect(rootMatch).not.toBeNull();
    expect(rootMatch![1]).not.toMatch(/\boverflow-hidden\b/);

    // (b) AvailabilityTableView inner flex-1 wrapper (line 297 area)
    const innerMatch = AVAILABILITY_TABLE_VIEW.match(
      /<div className="flex-1[^"]*flex flex-col[^"]*"/
    );
    expect(innerMatch).not.toBeNull();
    expect(innerMatch![0]).not.toMatch(/\boverflow-hidden\b/);

    // (c) ShiftManager outer rounded-border wrapper (line 425 area)
    const SHIFT_MANAGER = readFileSync(
      resolve(CORE_SRC, "components/ShiftManager.tsx"),
      "utf8"
    );
    const outerMatch = SHIFT_MANAGER.match(
      /<div className="[^"]*border-primary-rounded-lg[^"]*"/
    );
    expect(outerMatch).not.toBeNull();
    expect(outerMatch![0]).not.toMatch(/\boverflow-hidden\b/);
  });
});

describe("WorkerList panel in ShiftManager", () => {
  it("fills the panel, can shrink so the list scrolls, and does not clip the chevrons outside the list", () => {
    const SHIFT_MANAGER = readFileSync(
      resolve(CORE_SRC, "components/ShiftManager.tsx"),
      "utf8"
    );
    const panel = SHIFT_MANAGER.match(
      /leftPanel=\{\s*<div className="([^"]*)">\s*\{workerList\}/
    );
    expect(panel).not.toBeNull();
    const cls = panel![1];
    expect(cls).toMatch(/\bh-full\b/);
    expect(cls).toMatch(/\bmin-h-0\b/);
    expect(cls).not.toMatch(/\boverflow-hidden\b/);
  });
});

// Round 2 follow-up: with `overflow-hidden` removed from Card / CardContent /
// `#assignments-table` / `#staff_section` / SplitScreen (so the chevrons can
// float over rounded borders), nothing stopped flex children from taking
// their content's `min-content` width. With many hour slots the schedule
// strip's intrinsic min-content pushed `CardContent` (and `#assignments-table`
// / `#staff_section`) wider than the parent Card, which in turn pushed the
// staff-controls-row's `flex-1 min-w-0` BulkSelectionBar wrapper off-screen
// (only the count pill stayed inside the viewport on the screenshot).
// The fix adds `min-w-0` to the three flex wrappers so they can shrink to
// the available space and the layout stays bounded.
describe("ShiftManager flex wrappers carry min-w-0 to prevent layout blowout", () => {
  const SHIFT_MANAGER = readFileSync(
    resolve(CORE_SRC, "components/ShiftManager.tsx"),
    "utf8"
  );

  it("CardContent has min-w-0 alongside flex-col flex-1 min-h-0", () => {
    const m = SHIFT_MANAGER.match(
      /<CardContent className="([^"]*)"/
    );
    expect(m).not.toBeNull();
    const cls = m![1];
    expect(cls).toMatch(/\bmin-w-0\b/);
    expect(cls).toMatch(/\bflex-1\b/);
    expect(cls).toMatch(/\bmin-h-0\b/);
  });

  it("#assignments-table wrapper has min-w-0", () => {
    // The block starts with a className then `id="assignments-table"` a few
    // lines later.
    const idx = SHIFT_MANAGER.indexOf('id="assignments-table"');
    expect(idx).toBeGreaterThan(-1);
    const preceding = SHIFT_MANAGER.slice(Math.max(0, idx - 400), idx);
    const m = preceding.match(/className="([^"]*)"\s*[^]*$/);
    expect(m).not.toBeNull();
    const cls = m![1];
    expect(cls).toMatch(/\bmin-w-0\b/);
  });

  it("#staff_section wrapper has min-w-0", () => {
    const idx = SHIFT_MANAGER.indexOf('id="staff_section"');
    expect(idx).toBeGreaterThan(-1);
    const following = SHIFT_MANAGER.slice(idx, idx + 600);
    const m = following.match(/className="([^"]*)"/);
    expect(m).not.toBeNull();
    const cls = m![1];
    expect(cls).toMatch(/\bmin-w-0\b/);
  });
});

describe("schedule rows use bg-background", () => {
  it("PostCard rows use bg-background", () => {
    const POST_CARD = readFileSync(
      resolve(CORE_SRC, "components/schedule/PostCard.tsx"),
      "utf8"
    );
    expect(POST_CARD).toContain("bg-background");
    expect(POST_CARD).not.toContain("bg-muted");
    expect(POST_CARD).toMatch(/className=\{`row [^`]*\bbg-background\b/);
  });

  it("TimeViewPostRow row className layers post-checked > default bg-background", () => {
    const ROW = readFileSync(
      resolve(CORE_SRC, "components/schedule/TimeViewPostRow.tsx"),
      "utf8"
    );
    expect(ROW).toContain("post-checked bg-primary-soft");
    expect(ROW).toContain("bg-background");
    expect(ROW).not.toMatch(/"bg-muted"/);
  });
});
