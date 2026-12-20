import type { LiveSheetModel } from "../liveSheetModel";
import { buildSheetRequests, SPARE_ROWS } from "../sheetRequests";

function model(overrides: Partial<LiveSheetModel> = {}): LiveSheetModel {
  return {
    title: "Kitchen",
    rows: [
      [{ text: "Kitchen", bold: true, size: 14 }, { text: "" }, { text: "" }],
      [{ text: "Last updated: x", fill: "meta" }, { text: "" }, { text: "" }],
      [{ text: "Previous update: none", fill: "meta" }, { text: "" }, { text: "" }],
      [{ text: "" }, { text: "" }, { text: "" }],
      [
        { text: "Post", bold: true, align: "center", fill: "header" },
        { text: "08:00–13:00", align: "center", fill: "header" },
        { text: "13:00–18:00", align: "center", fill: "header" },
      ],
      [{ text: "Grill", bold: true }, { text: "עובד 12", align: "center" }, { text: "", align: "center" }],
    ],
    merges: [{ startRow: 0, endRow: 1, startCol: 0, endCol: 3 }],
    table: { startRow: 4, endRow: 6, startCol: 0, endCol: 3 },
    frozenRows: 5,
    frozenColumns: 0,
    rtl: true,
    columnWidths: [150, 100, 100],
    ...overrides,
  };
}

const kinds = (reqs: Record<string, unknown>[]) => reqs.map((r) => Object.keys(r)[0]);

describe("buildSheetRequests", () => {
  const reqs = buildSheetRequests(model(), 42) as any[];

  it("unmerges first, then resizes, then writes, then merges", () => {
    expect(kinds(reqs).slice(0, 4)).toEqual(["unmergeCells", "updateSheetProperties", "updateCells", "mergeCells"]);
    expect(reqs[0].unmergeCells.range).toEqual({ sheetId: 42 });
  });

  it("sets the exact grid size, the freeze and the RTL flag", () => {
    const props = reqs[1].updateSheetProperties;
    expect(props.properties).toEqual({
      sheetId: 42,
      rightToLeft: true,
      gridProperties: { rowCount: 6 + SPARE_ROWS, columnCount: 3, frozenRowCount: 5, frozenColumnCount: 0 },
    });
    expect(props.fields).toContain("rightToLeft");
    expect(props.fields).toContain("gridProperties.frozenRowCount");
    const ltr = buildSheetRequests(model({ rtl: false }), 42) as any[];
    expect(ltr[1].updateSheetProperties.properties.rightToLeft).toBe(false);
  });

  it("rewrites the whole grid (values and formats) so stale cells are cleared", () => {
    const update = reqs[2].updateCells;
    expect(update.start).toEqual({ sheetId: 42, rowIndex: 0, columnIndex: 0 });
    expect(update.fields).toBe("userEnteredValue,userEnteredFormat");
    expect(update.rows).toHaveLength(6 + SPARE_ROWS);
    for (const row of update.rows) expect(row.values).toHaveLength(3);
    // empty cells carry no value, so the field mask clears the old one
    expect(update.rows[5].values[2].userEnteredValue).toBeUndefined();
    expect(update.rows[6].values[0]).toEqual({});
  });

  it("writes names as strings (a name with digits stays text) with formats", () => {
    const cells = reqs[2].updateCells.rows;
    expect(cells[5].values[1].userEnteredValue).toEqual({ stringValue: "עובד 12" });
    expect(cells[0].values[0].userEnteredFormat.textFormat).toEqual({ bold: true, fontSize: 14 });
    expect(cells[4].values[0].userEnteredFormat.horizontalAlignment).toBe("CENTER");
    expect(cells[4].values[0].userEnteredFormat.backgroundColor).toBeDefined();
    // start-aligned cells follow the language: right and right-to-left in Hebrew, left in English
    expect(cells[5].values[0].userEnteredFormat.horizontalAlignment).toBe("RIGHT");
    expect(cells[5].values[0].userEnteredFormat.textDirection).toBe("RIGHT_TO_LEFT");
    const ltrCells = (buildSheetRequests(model({ rtl: false }), 42) as any[])[2].updateCells.rows;
    expect(ltrCells[5].values[0].userEnteredFormat.horizontalAlignment).toBe("LEFT");
    expect(ltrCells[5].values[0].userEnteredFormat.textDirection).toBe("LEFT_TO_RIGHT");
  });

  it("merges, borders the table and sets column widths", () => {
    expect(reqs[3].mergeCells).toEqual({
      range: { sheetId: 42, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 3 },
      mergeType: "MERGE_ALL",
    });
    const borders = reqs.find((r) => r.updateBorders).updateBorders;
    expect(borders.range).toEqual({ sheetId: 42, startRowIndex: 4, endRowIndex: 6, startColumnIndex: 0, endColumnIndex: 3 });
    const widths = reqs.filter((r) => r.updateDimensionProperties).map((r) => r.updateDimensionProperties);
    expect(widths).toEqual([
      { range: { sheetId: 42, dimension: "COLUMNS", startIndex: 0, endIndex: 1 }, properties: { pixelSize: 150 }, fields: "pixelSize" },
      { range: { sheetId: 42, dimension: "COLUMNS", startIndex: 1, endIndex: 3 }, properties: { pixelSize: 100 }, fields: "pixelSize" },
    ]);
  });
});
