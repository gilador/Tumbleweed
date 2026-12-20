/**
 * Fit-to-page layout for the roster PDF: one matrix with a row per post and a column per shift,
 * shifts grouped under their day. Pure maths (no jsPDF), so it can be unit tested: text widths
 * come from a `measure` callback.
 *
 * Search: try every font size from MAX_FONT_PT down to MIN_FONT_PT, with the shift header on one
 * line ("08:00–13:00") or stacked on two ("08:00" over "13:00"), and the days split across 1..n
 * pages. The layout with the fewest pages wins; ties prefer no truncation, fewer day splits, then
 * the larger font. Names are cut with an ellipsis only at the floor size, and nothing is ever set
 * below the floor: rows that still do not fit flow on to further pages with the header repeated.
 */

export const PT_TO_MM = 25.4 / 72;
export const MAX_FONT_PT = 11;
export const MIN_FONT_PT = 6.5;
const FONT_STEP_PT = 0.5;
/** A one-line shift header is kept unless stacking it buys at least this much font size. */
const STACKED_HEADER_MIN_GAIN_PT = 1.5;
/** With truncation, a name column may shrink to about this many characters ("עובד…"). */
const TRUNCATED_CELL_SAMPLE = "00000";
/** With truncation, the post column is capped at this share of the table width. */
const TRUNCATED_POST_COLUMN_SHARE = 0.2;
/** Rows of a roster that fits with room to spare grow up to this factor for easier reading. */
const ROW_STRETCH_MAX = 1.5;

export interface MatrixShift {
  start: string;
  end: string;
}

export interface MatrixGroup {
  /** Day heading ("שבת 19.12"); omitted for a daily roster, which has no day row. */
  label?: string;
  shifts: MatrixShift[];
}

export interface MatrixInput {
  postHeader: string;
  posts: string[];
  groups: MatrixGroup[];
  /** cells[row][column]; columns are the groups' shifts flattened in order. "" = unassigned. */
  cells: string[][];
}

/** Width in mm of `text` set at 1 pt (widths scale linearly with the font size). */
export type MeasureText = (text: string, bold: boolean) => number;

export interface PageBox {
  width: number;
  height: number;
  margin: number;
  /** Space reserved above the table for the title. */
  titleHeight: number;
  /** Space reserved below the table for the footer. */
  footerHeight: number;
}

export const A4_LANDSCAPE: PageBox = {
  width: 297,
  height: 210,
  margin: 8,
  titleHeight: 9,
  footerHeight: 5,
};

export type ShiftHeaderMode = "single" | "stacked";

export interface MatrixMetrics {
  fontSize: number;
  shiftFontSize: number;
  padX: number;
  rowHeight: number;
  groupHeaderHeight: number;
  shiftHeaderHeight: number;
}

export interface MatrixPage {
  /** Group (day) indices on this page. */
  groups: number[];
  /** Flat column indices on this page, in logical (reading) order. */
  columns: number[];
  /** Body rows [rowStart, rowEnd). */
  rowStart: number;
  rowEnd: number;
  postColumnWidth: number;
  /** Widths in mm, aligned with `columns`. */
  columnWidths: number[];
}

export interface MatrixLayout extends MatrixMetrics {
  headerMode: ShiftHeaderMode;
  truncated: boolean;
  dayChunks: number;
  tableWidth: number;
  pages: MatrixPage[];
}

export function shiftHeaderLabel(shift: MatrixShift): string {
  return `${shift.start}–${shift.end}`;
}

export function matrixMetrics(fontSize: number, mode: ShiftHeaderMode, hasGroupRow: boolean): MatrixMetrics {
  const shiftFontSize = fontSize - 0.5;
  const padX = 0.12 * fontSize;
  const padY = 0.09 * fontSize;
  const line = (pt: number) => pt * PT_TO_MM * 1.18;
  const rowHeight = line(fontSize) + 2 * padY;
  return {
    fontSize,
    shiftFontSize,
    padX,
    rowHeight,
    groupHeaderHeight: hasGroupRow ? rowHeight : 0,
    shiftHeaderHeight: (mode === "single" ? 1 : 2) * line(shiftFontSize) + 2 * padY,
  };
}

/** Split n groups into p consecutive chunks whose sizes differ by at most one (7 → 4 + 3). */
export function chunkGroups(n: number, p: number): number[][] {
  const chunks: number[][] = [];
  let next = 0;
  for (let i = 0; i < p; i++) {
    const size = Math.floor(n / p) + (i < n % p ? 1 : 0);
    chunks.push(Array.from({ length: size }, (_, k) => next + k));
    next += size;
  }
  return chunks;
}

interface UnitWidths {
  postHeader: number;
  postMax: number;
  groupLabel: number[];
  shiftSingle: number[];
  shiftStacked: number[];
  columnContentMax: number[];
  truncatedCell: number;
  columnsOfGroup: number[][];
}

function measureUnits(input: MatrixInput, measure: MeasureText): UnitWidths {
  const columnsOfGroup: number[][] = [];
  const shifts: MatrixShift[] = [];
  for (const group of input.groups) {
    columnsOfGroup.push(group.shifts.map((_, i) => shifts.length + i));
    shifts.push(...group.shifts);
  }
  const columnContentMax = shifts.map((_, c) =>
    input.cells.reduce((max, row) => Math.max(max, row[c] ? measure(row[c], false) : 0), 0)
  );
  return {
    postHeader: measure(input.postHeader, true),
    postMax: input.posts.reduce((max, p) => Math.max(max, measure(p, true)), 0),
    groupLabel: input.groups.map((g) => (g.label ? measure(g.label, true) : 0)),
    shiftSingle: shifts.map((s) => measure(shiftHeaderLabel(s), false)),
    shiftStacked: shifts.map((s) => Math.max(measure(s.start, false), measure(s.end, false))),
    columnContentMax,
    truncatedCell: measure(TRUNCATED_CELL_SAMPLE, false),
    columnsOfGroup,
  };
}

interface ChunkWidths {
  postColumnWidth: number;
  columns: number[];
  columnWidths: number[];
}

/** Column widths that fill `available`, or null when the chunk cannot fit. */
function fitChunkWidths(
  units: UnitWidths,
  groups: number[],
  m: MatrixMetrics,
  mode: ShiftHeaderMode,
  truncate: boolean,
  available: number
): ChunkWidths | null {
  const s = m.fontSize;
  const pad = 2 * m.padX;
  const postHeader = units.postHeader * s + pad;
  const postNatural = Math.max(units.postMax * s + pad, postHeader);
  const postMin = truncate
    ? Math.max(postHeader, Math.min(postNatural, TRUNCATED_POST_COLUMN_SHARE * available))
    : postNatural;

  const columns: number[] = [];
  const natural: number[] = [];
  const minimum: number[] = [];
  for (const g of groups) {
    const cols = units.columnsOfGroup[g];
    const nat: number[] = [];
    const min: number[] = [];
    for (const c of cols) {
      const header = (mode === "single" ? units.shiftSingle[c] : units.shiftStacked[c]) * m.shiftFontSize;
      const content = units.columnContentMax[c] * s;
      const contentMin = truncate ? Math.min(content, units.truncatedCell * s) : content;
      nat.push(Math.max(header, content) + pad);
      min.push(Math.max(header, contentMin) + pad);
    }
    // the day heading spans its shifts: widen them evenly if it does not fit
    const label = units.groupLabel[g] * s + pad;
    if (cols.length > 0) {
      const deficit = label - min.reduce((a, b) => a + b, 0);
      if (deficit > 0) for (let i = 0; i < min.length; i++) min[i] += deficit / min.length;
      const natDeficit = label - nat.reduce((a, b) => a + b, 0);
      if (natDeficit > 0) for (let i = 0; i < nat.length; i++) nat[i] += natDeficit / nat.length;
    }
    for (let i = 0; i < cols.length; i++) nat[i] = Math.max(nat[i], min[i]);
    columns.push(...cols);
    natural.push(...nat);
    minimum.push(...min);
  }

  const used = postMin + minimum.reduce((a, b) => a + b, 0);
  if (used > available + 1e-6) return null;

  // hand out the spare width: first back to anything that was truncated, then evenly
  let spare = available - used;
  const widths = [...minimum];
  let postWidth = postMin;
  const deficits = [postNatural - postMin, ...natural.map((n, i) => n - minimum[i])];
  const totalDeficit = deficits.reduce((a, b) => a + b, 0);
  if (totalDeficit > 0) {
    const share = Math.min(1, spare / totalDeficit);
    postWidth += deficits[0] * share;
    for (let i = 0; i < widths.length; i++) widths[i] += deficits[i + 1] * share;
    spare -= totalDeficit * share;
  }
  if (widths.length > 0) for (let i = 0; i < widths.length; i++) widths[i] += spare / widths.length;
  else postWidth += spare;
  return { postColumnWidth: postWidth, columns, columnWidths: widths };
}

interface Candidate {
  totalPages: number;
  truncated: boolean;
  dayChunks: number;
  fontSize: number;
  mode: ShiftHeaderMode;
  metrics: MatrixMetrics;
  chunkWidths: ChunkWidths[];
  chunks: number[][];
  rowsPerPage: number;
}

/** True when `a` is the better layout. */
function better(a: Candidate, b: Candidate): boolean {
  if (a.totalPages !== b.totalPages) return a.totalPages < b.totalPages;
  if (a.truncated !== b.truncated) return !a.truncated;
  if (a.dayChunks !== b.dayChunks) return a.dayChunks < b.dayChunks;
  const score = (c: Candidate) => c.fontSize - (c.mode === "stacked" ? STACKED_HEADER_MIN_GAIN_PT : 0);
  if (score(a) !== score(b)) return score(a) > score(b);
  return a.mode === "single" && b.mode === "stacked";
}

export function fontSizeSteps(): number[] {
  const sizes: number[] = [];
  for (let s = MAX_FONT_PT; s >= MIN_FONT_PT - 1e-9; s -= FONT_STEP_PT) sizes.push(Math.round(s * 10) / 10);
  return sizes;
}

export function layoutRosterMatrix(
  input: MatrixInput,
  measure: MeasureText,
  page: PageBox = A4_LANDSCAPE
): MatrixLayout {
  const units = measureUnits(input, measure);
  const hasGroupRow = input.groups.some((g) => !!g.label);
  const available = page.width - 2 * page.margin;
  const tableHeight = page.height - 2 * page.margin - page.titleHeight - page.footerHeight;
  const rows = input.posts.length;
  const maxChunks = Math.max(1, input.groups.length);

  let best: Candidate | null = null;
  const consider = (s: number, mode: ShiftHeaderMode, truncate: boolean, p: number) => {
    const metrics = matrixMetrics(s, mode, hasGroupRow);
    const headerHeight = metrics.groupHeaderHeight + metrics.shiftHeaderHeight;
    const rowsPerPage = Math.floor((tableHeight - headerHeight) / metrics.rowHeight + 1e-9);
    if (rowsPerPage < 1) return;
    const chunks = chunkGroups(input.groups.length, p);
    const chunkWidths: ChunkWidths[] = [];
    for (const chunk of chunks) {
      const w = fitChunkWidths(units, chunk, metrics, mode, truncate, available);
      if (!w) return;
      chunkWidths.push(w);
    }
    const candidate: Candidate = {
      totalPages: chunks.length * Math.max(1, Math.ceil(rows / rowsPerPage)),
      truncated: truncate,
      dayChunks: chunks.length,
      fontSize: s,
      mode,
      metrics,
      chunkWidths,
      chunks,
      rowsPerPage,
    };
    if (!best || better(candidate, best)) best = candidate;
  };

  for (let p = 1; p <= maxChunks; p++) {
    for (const s of fontSizeSteps()) {
      consider(s, "single", false, p);
      consider(s, "stacked", false, p);
    }
    consider(MIN_FONT_PT, "single", true, p);
    consider(MIN_FONT_PT, "stacked", true, p);
  }

  // Nothing fits even one column per page at the floor: still produce a (cramped) layout.
  const chosen: Candidate =
    best ??
    (() => {
      const metrics = matrixMetrics(MIN_FONT_PT, "stacked", hasGroupRow);
      const chunks = chunkGroups(input.groups.length, maxChunks);
      return {
        totalPages: chunks.length,
        truncated: true,
        dayChunks: chunks.length,
        fontSize: MIN_FONT_PT,
        mode: "stacked" as const,
        metrics,
        chunks,
        rowsPerPage: Math.max(1, Math.floor((tableHeight - metrics.groupHeaderHeight - metrics.shiftHeaderHeight) / metrics.rowHeight)),
        chunkWidths: chunks.map((chunk) => {
          const columns = chunk.flatMap((g) => units.columnsOfGroup[g]);
          const post = available * TRUNCATED_POST_COLUMN_SHARE;
          return {
            postColumnWidth: post,
            columns,
            columnWidths: columns.map(() => (available - post) / Math.max(1, columns.length)),
          };
        }),
      };
    })();

  const pages: MatrixPage[] = [];
  chosen.chunks.forEach((chunk, i) => {
    const w = chosen.chunkWidths[i];
    for (let start = 0; start < Math.max(rows, 1); start += chosen.rowsPerPage) {
      pages.push({
        groups: chunk,
        columns: w.columns,
        rowStart: start,
        rowEnd: Math.min(rows, start + chosen.rowsPerPage),
        postColumnWidth: w.postColumnWidth,
        columnWidths: w.columnWidths,
      });
    }
  });

  // a short roster gets taller rows (up to ROW_STRETCH_MAX) instead of a band at the top of the page
  let rowHeight = chosen.metrics.rowHeight;
  if (rows > 0 && rows <= chosen.rowsPerPage) {
    const headerHeight = chosen.metrics.groupHeaderHeight + chosen.metrics.shiftHeaderHeight;
    const room = (tableHeight - headerHeight) / rows;
    rowHeight = Math.max(rowHeight, Math.min(rowHeight * ROW_STRETCH_MAX, room));
  }

  return {
    ...chosen.metrics,
    rowHeight,
    headerMode: chosen.mode,
    truncated: chosen.truncated,
    dayChunks: chosen.dayChunks,
    tableWidth: available,
    pages,
  };
}

/** Height in mm of a page's table: both header rows plus its body rows. */
export function matrixTableHeight(layout: MatrixLayout, page: MatrixPage): number {
  return layout.groupHeaderHeight + layout.shiftHeaderHeight + (page.rowEnd - page.rowStart) * layout.rowHeight;
}

/**
 * How far to shift the title + table block so a one-page roster sits in the middle of the
 * printable area (between the top margin and the footer). Multi-page output stays top-aligned
 * on every page, including a short last page. Returns mm offsets from the top-aligned position.
 */
export function centringOffset(layout: MatrixLayout, page: PageBox = A4_LANDSCAPE): { x: number; y: number } {
  if (layout.pages.length !== 1) return { x: 0, y: 0 };
  const available = page.width - 2 * page.margin;
  const tableRoom = page.height - 2 * page.margin - page.titleHeight - page.footerHeight;
  const spareHeight = tableRoom - matrixTableHeight(layout, layout.pages[0]);
  const spareWidth = available - layout.tableWidth;
  return { x: Math.max(0, spareWidth / 2), y: Math.max(0, spareHeight / 2) };
}

/**
 * Cut `text` so it measures at most `maxWidth` mm at `fontSize`, ending in an ellipsis.
 * Works on the logical string, before it is put into visual order.
 */
export function truncateToWidth(
  text: string,
  maxWidth: number,
  fontSize: number,
  bold: boolean,
  measure: MeasureText
): string {
  if (measure(text, bold) * fontSize <= maxWidth + 1e-6) return text;
  const chars = [...text];
  for (let len = chars.length - 1; len > 0; len--) {
    const candidate = chars.slice(0, len).join("").trimEnd() + "…";
    if (measure(candidate, bold) * fontSize <= maxWidth + 1e-6) return candidate;
  }
  return "…";
}
