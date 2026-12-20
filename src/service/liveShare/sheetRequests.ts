/**
 * Turns a LiveSheetModel into the request list of ONE Sheets `spreadsheets.batchUpdate`.
 * Pure, so the request shape is unit-tested without Google.
 *
 * Order: unmerge everything, set the grid to exactly the model's size (+1 spare row, so the frozen
 * rows never cover the whole sheet) with the direction and freeze, rewrite every cell of that grid
 * (values and formats, so nothing from an older publish survives), merge, borders, column widths.
 */
import type { Cell, CellRange, LiveSheetModel } from "./liveSheetModel";

type Request = Record<string, unknown>;

const COLORS: Record<NonNullable<Cell["fill"]>, { red: number; green: number; blue: number } | null> = {
  header: { red: 0.93, green: 0.93, blue: 0.93 },
  day: { red: 0.86, green: 0.89, blue: 0.95 },
  meta: null,
  none: null,
};
const META_TEXT = { red: 0.4, green: 0.4, blue: 0.4 };
const BORDER = { style: "SOLID", color: { red: 0.75, green: 0.75, blue: 0.75 } };

/** Spare empty rows below the table. */
export const SPARE_ROWS = 1;

function gridRange(sheetId: number, r: CellRange) {
  return {
    sheetId,
    startRowIndex: r.startRow,
    endRowIndex: r.endRow,
    startColumnIndex: r.startCol,
    endColumnIndex: r.endCol,
  };
}

function cellData(cell: Cell | undefined, rtl: boolean) {
  if (!cell) return {};
  const format: Record<string, unknown> = {
    verticalAlignment: "MIDDLE",
    textFormat: {
      bold: !!cell.bold,
      ...(cell.size ? { fontSize: cell.size } : {}),
      ...(cell.fill === "meta" ? { foregroundColor: META_TEXT } : {}),
    },
  };
  // Sheets does not follow the sheet's direction on its own (unset alignment came out on the left in an
  // RTL sheet), so "start" is spelled out: right for Hebrew, left for English.
  format.horizontalAlignment = cell.align === "center" ? "CENTER" : rtl ? "RIGHT" : "LEFT";
  format.textDirection = rtl ? "RIGHT_TO_LEFT" : "LEFT_TO_RIGHT";
  const bg = cell.fill ? COLORS[cell.fill] : null;
  if (bg) format.backgroundColor = bg;
  return {
    // An empty cell gets no value; the field mask below then clears whatever was there.
    ...(cell.text ? { userEnteredValue: { stringValue: cell.text } } : {}),
    userEnteredFormat: format,
  };
}

export function buildSheetRequests(model: LiveSheetModel, sheetId: number): Request[] {
  const width = model.columnWidths.length;
  const rowCount = model.rows.length + SPARE_ROWS;

  const rows = Array.from({ length: rowCount }, (_, r) => ({
    values: Array.from({ length: width }, (_, c) => cellData(model.rows[r]?.[c], model.rtl)),
  }));

  const requests: Request[] = [
    { unmergeCells: { range: { sheetId } } },
    {
      updateSheetProperties: {
        properties: {
          sheetId,
          rightToLeft: model.rtl,
          gridProperties: {
            rowCount,
            columnCount: width,
            frozenRowCount: model.frozenRows,
            frozenColumnCount: model.frozenColumns,
          },
        },
        fields:
          "rightToLeft,gridProperties.rowCount,gridProperties.columnCount,gridProperties.frozenRowCount,gridProperties.frozenColumnCount",
      },
    },
    {
      updateCells: {
        start: { sheetId, rowIndex: 0, columnIndex: 0 },
        rows,
        fields: "userEnteredValue,userEnteredFormat",
      },
    },
    ...model.merges.map((m) => ({ mergeCells: { range: gridRange(sheetId, m), mergeType: "MERGE_ALL" } })),
  ];

  if (model.table.endRow > model.table.startRow) {
    requests.push({
      updateBorders: {
        range: gridRange(sheetId, model.table),
        top: BORDER,
        bottom: BORDER,
        left: BORDER,
        right: BORDER,
        innerHorizontal: BORDER,
        innerVertical: BORDER,
      },
    });
  }

  // Consecutive columns with the same width become one request.
  let start = 0;
  for (let c = 1; c <= width; c++) {
    if (c === width || model.columnWidths[c] !== model.columnWidths[start]) {
      requests.push({
        updateDimensionProperties: {
          range: { sheetId, dimension: "COLUMNS", startIndex: start, endIndex: c },
          properties: { pixelSize: model.columnWidths[start] },
          fields: "pixelSize",
        },
      });
      start = c;
    }
  }

  return requests;
}
