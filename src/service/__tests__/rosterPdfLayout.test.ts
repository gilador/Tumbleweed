import {
  A4_LANDSCAPE,
  MAX_FONT_PT,
  MIN_FONT_PT,
  centringOffset,
  chunkGroups,
  layoutRosterMatrix,
  matrixMetrics,
  matrixTableHeight,
  truncateToWidth,
  type MatrixInput,
  type MeasureText,
} from "@/service/pdf/rosterPdfLayout";

// Every character is 0.55 em wide (close to Noto/Open Sans for digits and Hebrew); bold 10% wider.
const PT_PER_MM = 72 / 25.4;
const measure: MeasureText = (text, bold) => ([...text].length * 0.55 * (bold ? 1.1 : 1)) / PT_PER_MM;
const AVAILABLE = A4_LANDSCAPE.width - 2 * A4_LANDSCAPE.margin;
const TABLE_HEIGHT =
  A4_LANDSCAPE.height - 2 * A4_LANDSCAPE.margin - A4_LANDSCAPE.titleHeight - A4_LANDSCAPE.footerHeight;

const DAYS = ["שבת 19.12", "יום א 20.12", "יום ב 21.12", "יום ג 22.12", "יום ד 23.12", "יום ה 24.12", "יום ו 25.12"];

function weekly(posts: number, shiftStarts: string[], name = (i: number) => `עובד ${i}`): MatrixInput {
  const shifts = shiftStarts.map((start, i) => ({ start, end: shiftStarts[(i + 1) % shiftStarts.length] }));
  const columns = 7 * shifts.length;
  return {
    postHeader: "עמדה",
    posts: Array.from({ length: posts }, (_, i) => `עמדה ${i + 1}`),
    groups: DAYS.map((label) => ({ label, shifts })),
    cells: Array.from({ length: posts }, (_, r) =>
      Array.from({ length: columns }, (_, c) => name(((r * columns + c) % 14) + 1))
    ),
  };
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

function expectWithinPage(layout: ReturnType<typeof layoutRosterMatrix>) {
  for (const page of layout.pages) {
    expect(page.postColumnWidth + sum(page.columnWidths)).toBeCloseTo(AVAILABLE, 6);
    const rows = page.rowEnd - page.rowStart;
    expect(layout.groupHeaderHeight + layout.shiftHeaderHeight + rows * layout.rowHeight).toBeLessThanOrEqual(
      TABLE_HEIGHT + 1e-6
    );
  }
  expect(layout.fontSize).toBeGreaterThanOrEqual(MIN_FONT_PT);
  expect(layout.fontSize).toBeLessThanOrEqual(MAX_FONT_PT);
}

describe("layoutRosterMatrix", () => {
  it("7 posts × 7 days × 2 shifts: one page, whole week side by side, no truncation", () => {
    const layout = layoutRosterMatrix(weekly(7, ["08:00", "13:00"]), measure);
    expect(layout.pages).toHaveLength(1);
    expect(layout.dayChunks).toBe(1);
    expect(layout.truncated).toBe(false);
    expect(layout.pages[0].columns).toHaveLength(14);
    expect(layout.pages[0].groups).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(layout.fontSize).toBeGreaterThanOrEqual(9);
    expectWithinPage(layout);
  });

  it("12 posts × 7 days × 3 shifts: still one page, no truncation", () => {
    const layout = layoutRosterMatrix(weekly(12, ["06:00", "14:00", "22:00"]), measure);
    expect(layout.pages).toHaveLength(1);
    expect(layout.truncated).toBe(false);
    expect(layout.pages[0].columns).toHaveLength(21);
    expect(layout.fontSize).toBeGreaterThanOrEqual(8);
    expectWithinPage(layout);
  });

  it("names that are too long for one page are cut before the week is split", () => {
    const layout = layoutRosterMatrix(
      weekly(12, ["06:00", "14:00", "22:00"], (i) => `ישראלה בן-אברהם ${i}`),
      measure
    );
    expect(layout.pages).toHaveLength(1);
    expect(layout.truncated).toBe(true);
    expect(layout.fontSize).toBe(MIN_FONT_PT);
    expectWithinPage(layout);
  });

  it("7 days × 6 shifts cannot fit one page at the floor size: the week splits 4 + 3 days", () => {
    const layout = layoutRosterMatrix(
      weekly(12, ["00:00", "04:00", "08:00", "12:00", "16:00", "20:00"]),
      measure
    );
    expect(layout.dayChunks).toBe(2);
    expect(layout.pages.map((p) => p.groups)).toEqual([
      [0, 1, 2, 3],
      [4, 5, 6],
    ]);
    expect(layout.pages[0].columns).toEqual(Array.from({ length: 24 }, (_, i) => i));
    expect(layout.pages[1].columns).toEqual(Array.from({ length: 18 }, (_, i) => 24 + i));
    expectWithinPage(layout);
  });

  it("too many posts for one page: rows flow on with the header repeated, never below the floor", () => {
    const layout = layoutRosterMatrix(weekly(60, ["08:00"]), measure);
    expect(layout.pages.length).toBeGreaterThan(1);
    expect(layout.dayChunks).toBe(1);
    expect(layout.pages[0].rowStart).toBe(0);
    for (let i = 1; i < layout.pages.length; i++) {
      expect(layout.pages[i].rowStart).toBe(layout.pages[i - 1].rowEnd);
    }
    expect(layout.pages[layout.pages.length - 1].rowEnd).toBe(60);
    expectWithinPage(layout);
  });

  it("prefers a one-line shift header unless stacking it buys a clearly larger font", () => {
    const daily: MatrixInput = {
      postHeader: "Post",
      posts: ["Bar", "Kitchen"],
      groups: [{ shifts: [{ start: "08:00", end: "13:00" }] }, { shifts: [{ start: "13:00", end: "18:00" }] }],
      cells: [
        ["Dana", "Noa"],
        ["Avi", ""],
      ],
    };
    const layout = layoutRosterMatrix(daily, measure);
    expect(layout.headerMode).toBe("single");
    expect(layout.fontSize).toBe(MAX_FONT_PT);
    expect(layout.groupHeaderHeight).toBe(0); // daily: no day row
    expect(layout.pages).toHaveLength(1);
    expectWithinPage(layout);
  });
});

describe("centringOffset", () => {
  it("one page with spare height: shifted down by half the spare, rows capped at 1.5×", () => {
    const layout = layoutRosterMatrix(weekly(7, ["08:00", "13:00"]), measure);
    const base = matrixMetrics(layout.fontSize, layout.headerMode, true).rowHeight;
    expect(layout.rowHeight).toBeCloseTo(base * 1.5, 6);
    const spare = TABLE_HEIGHT - matrixTableHeight(layout, layout.pages[0]);
    expect(spare).toBeGreaterThan(0);
    expect(centringOffset(layout)).toEqual({ x: 0, y: spare / 2 });
  });

  it("exactly full page: no offset", () => {
    const layout = layoutRosterMatrix(weekly(7, ["08:00", "13:00"]), measure);
    const full = { ...layout, rowHeight: (TABLE_HEIGHT - layout.groupHeaderHeight - layout.shiftHeaderHeight) / 7 };
    expect(centringOffset(full).y).toBeCloseTo(0, 9);
  });

  it("narrower table than the printable width is centred horizontally", () => {
    const layout = layoutRosterMatrix(weekly(7, ["08:00", "13:00"]), measure);
    expect(centringOffset({ ...layout, tableWidth: AVAILABLE - 40 }).x).toBeCloseTo(20, 9);
  });

  it("multi-page output stays top-aligned, short last page included", () => {
    const rowsOverflow = layoutRosterMatrix(weekly(60, ["08:00"]), measure);
    expect(rowsOverflow.pages.length).toBeGreaterThan(1);
    expect(centringOffset(rowsOverflow)).toEqual({ x: 0, y: 0 });
    const daySplit = layoutRosterMatrix(weekly(3, ["00:00", "04:00", "08:00", "12:00", "16:00", "20:00"]), measure);
    expect(daySplit.pages.length).toBe(2);
    expect(centringOffset(daySplit)).toEqual({ x: 0, y: 0 });
  });
});

describe("chunkGroups", () => {
  it("balances consecutive days", () => {
    expect(chunkGroups(7, 1)).toEqual([[0, 1, 2, 3, 4, 5, 6]]);
    expect(chunkGroups(7, 2)).toEqual([
      [0, 1, 2, 3],
      [4, 5, 6],
    ]);
    expect(chunkGroups(7, 3)).toEqual([[0, 1, 2], [3, 4], [5, 6]]);
  });
});

describe("truncateToWidth", () => {
  it("leaves text that fits and cuts the rest with an ellipsis", () => {
    const width = measure("עובד 12", false) * 8;
    expect(truncateToWidth("עובד 12", width, 8, false, measure)).toBe("עובד 12");
    const cut = truncateToWidth("ישראלה בן-אברהם", width, 8, false, measure);
    expect(cut.endsWith("…")).toBe(true);
    expect(measure(cut, false) * 8).toBeLessThanOrEqual(width);
  });
});
