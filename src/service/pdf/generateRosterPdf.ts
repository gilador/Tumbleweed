import jsPDF from "jspdf";
import type { RosterState, UserShiftData } from "@/models";
import { getDaySlice, getDisplayTime, getShiftEndTime } from "@/service/weeklyScheduleUtils";
import { getDayLabel, getTodayISO } from "@/service/dayLabelUtils";
import * as en from "@/locales/en.json";
import * as he from "@/locales/he.json";
import { registerFonts } from "./registerFonts";
import { toVisualOrder, VISUAL_TEXT_OPTIONS, withFontSafeMarks } from "./rtlText";
import {
  A4_LANDSCAPE,
  PT_TO_MM,
  centringOffset,
  layoutRosterMatrix,
  truncateToWidth,
  type MatrixGroup,
  type MatrixInput,
  type MatrixLayout,
  type MatrixPage,
  type MeasureText,
} from "./rosterPdfLayout";

interface RosterPdfOptions {
  roster: RosterState;
  userShiftData: UserShiftData[];
  locale: string;
  rosterLabel?: string;
}

const FONT = "NotoSans";
const FOOTER_TEXT = "Powered by Tumbleweed";

const COLOR_TEXT = 20;
const COLOR_MUTED = 110;
const COLOR_HEADER_FILL = 236;
const COLOR_ZEBRA_FILL = 247;
const COLOR_HAIRLINE = 200;
const COLOR_RULE = 90;
const HAIRLINE_MM = 0.1;
const RULE_MM = 0.35;

function resolveUserName(
  roster: RosterState,
  userShiftData: UserShiftData[],
  postIndex: number,
  hourIndex: number
): string {
  const slotKey = `${postIndex}-${hourIndex}`;
  if (roster.customCellDisplayNames?.[slotKey]) return roster.customCellDisplayNames[slotKey];
  const userId = roster.assignments?.[postIndex]?.[hourIndex];
  if (!userId) return "";
  return userShiftData.find((u) => u.user.id === userId)?.user.name || "";
}

function getDateRangeLabel(startDate: string, separator = "-"): string {
  const start = new Date(startDate + "T00:00:00");
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  const fmt = (d: Date) => {
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    return `${dd}.${mm}`;
  };
  return `${fmt(start)}${separator}${fmt(end)}`;
}

export function getRosterPdfFilename(roster: RosterState): string {
  const name = roster.name || "roster";
  if (roster.scheduleMode === "7d" && roster.startDate) {
    const range = getDateRangeLabel(roster.startDate);
    return `${name} — ${range}.pdf`;
  }
  return `${name}.pdf`;
}

function labelsFor(locale: string): { schedule: string; post: string } {
  const strings = locale.startsWith("he") ? he : en;
  return { schedule: strings.schedule, post: strings.post };
}

/** "סידור 19.12–25.12" / "Schedule 19.12–25.12"; a named roster keeps its own name. */
export function getRosterPdfTitle(
  roster: RosterState,
  locale: string,
  rosterLabel?: string
): string {
  const base = roster.name || rosterLabel || labelsFor(locale).schedule;
  if (roster.scheduleMode === "7d" && roster.startDate) {
    return `${base} ${getDateRangeLabel(roster.startDate, "–")}`;
  }
  return base;
}

/** The roster as a post × shift matrix, shifts grouped by day (weekly) or one group per shift (daily). */
export function buildRosterMatrix(
  roster: RosterState,
  userShiftData: UserShiftData[],
  locale: string
): MatrixInput {
  const { posts, hours, endTime, scheduleMode, startDate } = roster;
  const isWeekly = scheduleMode === "7d";
  const shiftAt = (h: number) => ({
    start: isWeekly ? getDisplayTime(hours[h]?.value || "") : hours[h]?.value || "",
    // a day's last shift ends at the roster's end time, not at the next day's first start
    end: getShiftEndTime(hours, h, endTime),
  });

  let groups: MatrixGroup[];
  if (isWeekly) {
    groups = Array.from({ length: 7 }, (_, day) => {
      const slice = getDaySlice(hours.length, day);
      const shifts = [];
      for (let h = slice.start; h < slice.end; h++) shifts.push(shiftAt(h));
      return { label: getDayLabel(startDate || getTodayISO(), day, locale), shifts };
    });
  } else {
    groups = hours.map((_, h) => ({ shifts: [shiftAt(h)] }));
  }

  return {
    postHeader: labelsFor(locale).post,
    posts: posts.map((p) => p.value),
    groups,
    cells: posts.map((_, p) => hours.map((_, h) => resolveUserName(roster, userShiftData, p, h))),
  };
}

/** Text width measured with the embedded font, in mm per 1 pt of font size. */
function makeMeasure(doc: jsPDF): MeasureText {
  const cache = new Map<string, number>();
  const k = doc.internal.scaleFactor;
  return (text, bold) => {
    const key = `${bold ? 1 : 0}${text}`;
    let width = cache.get(key);
    if (width === undefined) {
      doc.setFont(FONT, bold ? "bold" : "normal");
      width = doc.getStringUnitWidth(text) / k;
      cache.set(key, width);
    }
    return width;
  };
}

type Align = "start" | "center";

interface Painter {
  cellText(
    text: string,
    x: number,
    width: number,
    yCenter: number,
    size: number,
    opts?: { bold?: boolean; align?: Align; color?: number }
  ): void;
}

function makePainter(doc: jsPDF, rtl: boolean, measure: MeasureText, padX: number): Painter {
  return {
    cellText(text, x, width, yCenter, size, { bold = false, align = "center", color = COLOR_TEXT } = {}) {
      if (!text) return;
      const fitted = truncateToWidth(withFontSafeMarks(text), width - 2 * padX, size, bold, measure);
      doc.setFont(FONT, bold ? "bold" : "normal");
      doc.setFontSize(size);
      doc.setTextColor(color);
      const visual = toVisualOrder(fitted, rtl);
      if (align === "center") {
        doc.text(visual, x + width / 2, yCenter, { align: "center", baseline: "middle", ...VISUAL_TEXT_OPTIONS });
      } else if (rtl) {
        doc.text(visual, x + width - padX, yCenter, { align: "right", baseline: "middle", ...VISUAL_TEXT_OPTIONS });
      } else {
        doc.text(visual, x + padX, yCenter, { align: "left", baseline: "middle", ...VISUAL_TEXT_OPTIONS });
      }
    },
  };
}

function drawMatrixPage(
  doc: jsPDF,
  matrix: MatrixInput,
  layout: MatrixLayout,
  page: MatrixPage,
  painter: Painter,
  rtl: boolean,
  top: number,
  tableLeft: number
): void {
  const tableRight = tableLeft + layout.tableWidth;
  // logical offset from the reading-start edge → x of that boundary on the page (mirrored for RTL)
  const edge = (offset: number) => (rtl ? tableRight - offset : tableLeft + offset);
  const xOf = (offset: number, w: number) => (rtl ? tableRight - offset - w : tableLeft + offset);

  const groupRowH = layout.groupHeaderHeight;
  const shiftRowH = layout.shiftHeaderHeight;
  const headerH = groupRowH + shiftRowH;
  const rowH = layout.rowHeight;
  const rowCount = page.rowEnd - page.rowStart;
  const bodyTop = top + headerH;
  const bottom = bodyTop + rowCount * rowH;

  // column geometry in logical order
  const colOffsets: number[] = [];
  let offset = page.postColumnWidth;
  for (const w of page.columnWidths) {
    colOffsets.push(offset);
    offset += w;
  }
  const columnPos = new Map(page.columns.map((c, i) => [c, i]));
  const groupColumns = page.groups.map((g) => {
    let first = 0;
    for (let i = 0; i < g; i++) first += matrix.groups[i].shifts.length;
    return Array.from({ length: matrix.groups[g].shifts.length }, (_, k) => first + k);
  });

  // fills: header band, zebra rows
  doc.setFillColor(COLOR_HEADER_FILL, COLOR_HEADER_FILL, COLOR_HEADER_FILL);
  doc.rect(tableLeft, top, layout.tableWidth, headerH, "F");
  doc.setFillColor(COLOR_ZEBRA_FILL, COLOR_ZEBRA_FILL, COLOR_ZEBRA_FILL);
  for (let r = 1; r < rowCount; r += 2) doc.rect(tableLeft, bodyTop + r * rowH, layout.tableWidth, rowH, "F");

  // hairlines: row separators, shift separators, the line between day and shift header rows
  doc.setDrawColor(COLOR_HAIRLINE);
  doc.setLineWidth(HAIRLINE_MM);
  for (let r = 1; r < rowCount; r++) doc.line(tableLeft, bodyTop + r * rowH, tableRight, bodyTop + r * rowH);
  page.columns.forEach((_, i) => {
    if (i === 0) return;
    const x = edge(colOffsets[i]);
    doc.line(x, top + groupRowH, x, bottom);
  });
  const postEdge = edge(page.postColumnWidth);
  if (groupRowH > 0) {
    // under the day headings, across the shift columns only (the post header spans both rows)
    doc.line(rtl ? tableLeft : postEdge, top + groupRowH, rtl ? postEdge : tableRight, top + groupRowH);
  }

  // stronger rules: frame, under the header, after the post column, between days
  doc.setDrawColor(COLOR_RULE);
  doc.setLineWidth(RULE_MM);
  doc.rect(tableLeft, top, layout.tableWidth, bottom - top, "S");
  doc.line(tableLeft, bodyTop, tableRight, bodyTop);
  doc.line(postEdge, top, postEdge, bottom);
  if (groupRowH > 0) {
    groupColumns.forEach((cols, gi) => {
      if (gi === 0 || cols.length === 0) return;
      const i = columnPos.get(cols[0]) ?? 0;
      const x = edge(colOffsets[i]);
      doc.line(x, top, x, bottom);
    });
  }

  // header text
  const s = layout.fontSize;
  const postX = xOf(0, page.postColumnWidth);
  painter.cellText(matrix.postHeader, postX, page.postColumnWidth, top + headerH / 2, s, { bold: true, align: "start" });
  if (groupRowH > 0) {
    page.groups.forEach((g, gi) => {
      const cols = groupColumns[gi];
      if (cols.length === 0) return;
      const i = columnPos.get(cols[0]) ?? 0;
      const width = cols.reduce((sum, c) => sum + page.columnWidths[columnPos.get(c) ?? 0], 0);
      painter.cellText(matrix.groups[g].label ?? "", xOf(colOffsets[i], width), width, top + groupRowH / 2, s, { bold: true });
    });
  }
  const shifts = matrix.groups.flatMap((g) => g.shifts);
  const lineH = layout.shiftFontSize * PT_TO_MM * 1.18;
  page.columns.forEach((c, i) => {
    const x = xOf(colOffsets[i], page.columnWidths[i]);
    const w = page.columnWidths[i];
    const mid = top + groupRowH + shiftRowH / 2;
    const opts = { color: COLOR_MUTED };
    if (layout.headerMode === "single") {
      painter.cellText(`${shifts[c].start}–${shifts[c].end}`, x, w, mid, layout.shiftFontSize, opts);
    } else {
      painter.cellText(shifts[c].start, x, w, mid - lineH / 2, layout.shiftFontSize, opts);
      painter.cellText(shifts[c].end, x, w, mid + lineH / 2, layout.shiftFontSize, opts);
    }
  });

  // body
  for (let r = page.rowStart; r < page.rowEnd; r++) {
    const yMid = bodyTop + (r - page.rowStart) * rowH + rowH / 2;
    painter.cellText(matrix.posts[r], postX, page.postColumnWidth, yMid, s, { bold: true, align: "start" });
    page.columns.forEach((c, i) => {
      painter.cellText(matrix.cells[r]?.[c] ?? "", xOf(colOffsets[i], page.columnWidths[i]), page.columnWidths[i], yMid, s);
    });
  }
}

export async function generateRosterPdf(options: RosterPdfOptions): Promise<Blob> {
  const { roster, userShiftData, locale, rosterLabel } = options;
  const rtl = locale.startsWith("he");

  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  await registerFonts(doc);

  const pageWidth = doc.internal.pageSize.width;
  const pageHeight = doc.internal.pageSize.height;
  const margin = A4_LANDSCAPE.margin;
  const measure = makeMeasure(doc);
  const matrix = buildRosterMatrix(roster, userShiftData, locale);
  const pageBox = { ...A4_LANDSCAPE, width: pageWidth, height: pageHeight };
  const layout = layoutRosterMatrix(matrix, measure, pageBox);
  const painter = makePainter(doc, rtl, measure, layout.padX);
  const title = getRosterPdfTitle(roster, locale, rosterLabel);
  // a one-page roster sits centred between the top margin and the footer; title moves with it
  const offset = centringOffset(layout, pageBox);
  const left = margin + offset.x;

  layout.pages.forEach((page, index) => {
    if (index > 0) doc.addPage();
    const blockTop = margin + offset.y;
    const titleY = blockTop + A4_LANDSCAPE.titleHeight / 2 - 1;
    painter.cellText(title, left, layout.tableWidth, titleY, 13, { bold: true, align: "start" });
    drawMatrixPage(doc, matrix, layout, page, painter, rtl, blockTop + A4_LANDSCAPE.titleHeight, left);
  });

  // footer, small, at the bottom of the last page
  painter.cellText(FOOTER_TEXT, margin, pageWidth - 2 * margin, pageHeight - margin - 1, 6.5, { color: 150 });

  return doc.output("blob");
}
