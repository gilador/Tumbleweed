/**
 * The "live link" sheet as plain data: what the Google Sheet behind a roster's live link shows.
 * Pure (no I/O), so the layout is unit-tested without Google. `sheetRequests.ts` turns the model
 * into one Sheets `batchUpdate`.
 */
import type { RosterState, UserShiftData } from "@/models";
import { getDaySlice, getDisplayTime, getShiftEndTime } from "@/service/weeklyScheduleUtils";
import { getTodayISO } from "@/service/dayLabelUtils";
import * as en from "@/locales/en.json";
import * as he from "@/locales/he.json";

export interface Cell {
  text: string;
  bold?: boolean;
  align?: "start" | "center";
  fill?: "header" | "day" | "meta" | "none";
  size?: number;
}

/** A zero-based, end-exclusive cell range (the same convention as a Sheets GridRange). */
export interface CellRange {
  startRow: number;
  endRow: number;
  startCol: number;
  endCol: number;
}

export interface LiveSheetModel {
  title: string;
  rows: Cell[][];
  merges: CellRange[];
  /** The post × shift table, including its header row(s); it gets borders. */
  table: CellRange;
  frozenRows: number;
  frozenColumns: number;
  rtl: boolean;
  /** Pixel width per column; the same length as every row. */
  columnWidths: number[];
}

export interface LiveSheetInput {
  roster: RosterState;
  userShiftData: UserShiftData[];
  /** "he-IL" | "en-US" (anything starting with "he" is Hebrew). */
  locale: string;
  /** The moment of this publish. */
  now: Date;
  /** The previous publish (ISO string), or null on the first publish. */
  previousPublishedAt: string | null;
  /** Injected for tests; defaults to `formatPublishTime(date, locale)`. */
  formatDateTime?: (date: Date) => string;
}

/** Rows above the table: title, last update, previous update, one empty spacer. */
export const META_ROWS = 4;
const POST_COLUMN_WIDTH = 150;
const SHIFT_COLUMN_WIDTH = 100;

const HEBREW_DAY_NAMES = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

function strings(locale: string) {
  return locale.startsWith("he") ? he : en;
}

function fill(template: string, value: string): string {
  return template.replace("{{time}}", value);
}

/** "19.12.2026 14:05": day.month.year and 24h time, in the device time zone. */
export function formatPublishTime(date: Date, locale: string): string {
  const parts = new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("day")}.${get("month")}.${get("year")} ${get("hour")}:${get("minute")}`;
}

/** "שבת 19.12" / "Sat 19.12" for day `dayIndex` of a week starting on `startDate`. */
export function liveSheetDayLabel(startDate: string, dayIndex: number, locale: string): string {
  const date = new Date(startDate + "T00:00:00");
  date.setDate(date.getDate() + dayIndex);
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const name = locale.startsWith("he")
    ? HEBREW_DAY_NAMES[date.getDay()]
    : new Intl.DateTimeFormat(locale, { weekday: "short" }).format(date);
  return `${name} ${dd}.${mm}`;
}

/** The name shown in a cell: a custom cell name wins, then the assigned person's name, else "". */
export function resolveCellName(
  roster: RosterState,
  userShiftData: UserShiftData[],
  postIndex: number,
  hourIndex: number
): string {
  const custom = roster.customCellDisplayNames?.[`${postIndex}-${hourIndex}`];
  if (custom) return custom;
  const userId = roster.assignments?.[postIndex]?.[hourIndex];
  if (!userId) return "";
  return userShiftData.find((u) => u.user.id === userId)?.user.name || "";
}

/** "08:00–13:00" (en dash); just the start when there is no end. */
function shiftRange(roster: RosterState, hourIndex: number): string {
  const { hours, endTime, scheduleMode } = roster;
  const raw = hours[hourIndex]?.value || "";
  const start = scheduleMode === "7d" ? getDisplayTime(raw) : raw;
  const end = getShiftEndTime(hours, hourIndex, endTime);
  return end ? `${start}–${end}` : start;
}

export function liveSheetTitle(roster: RosterState, locale: string): string {
  return roster.name?.trim() || strings(locale).schedule;
}

export function buildLiveSheetModel(input: LiveSheetInput): LiveSheetModel {
  const { roster, userShiftData, locale, now, previousPublishedAt } = input;
  const s = strings(locale);
  const format = input.formatDateTime ?? ((d: Date) => formatPublishTime(d, locale));
  const isWeekly = roster.scheduleMode === "7d";
  const { posts, hours } = roster;

  const shiftCount = hours.length;
  // At least two columns so the title rows have something to span.
  const width = Math.max(2, 1 + shiftCount);
  const blank = (): Cell => ({ text: "" });
  const row = (first: Cell): Cell[] => [first, ...Array.from({ length: width - 1 }, blank)];

  const title = liveSheetTitle(roster, locale);
  const rows: Cell[][] = [
    row({ text: title, bold: true, size: 14, align: "start", fill: "none" }),
    row({ text: fill(s.liveSheetLastUpdated, format(now)), align: "start", fill: "meta" }),
    row({
      text: previousPublishedAt
        ? fill(s.liveSheetPreviousUpdate, format(new Date(previousPublishedAt)))
        : s.liveSheetPreviousNone,
      align: "start",
      fill: "meta",
    }),
    row(blank()),
  ];
  const merges: CellRange[] = [0, 1, 2].map((r) => ({
    startRow: r,
    endRow: r + 1,
    startCol: 0,
    endCol: width,
  }));

  const corner: Cell = { text: s.post, bold: true, align: "center", fill: "header" };
  const tableStart = rows.length;

  if (isWeekly) {
    const startDate = roster.startDate || getTodayISO();
    const dayRow: Cell[] = [corner];
    const shiftRow: Cell[] = [{ text: "", fill: "header" }];
    for (let day = 0; day < 7; day++) {
      const slice = getDaySlice(shiftCount, day);
      const perDay = slice.end - slice.start;
      if (perDay <= 0) continue;
      const startCol = dayRow.length;
      dayRow.push({ text: liveSheetDayLabel(startDate, day, locale), bold: true, align: "center", fill: "day" });
      for (let i = 1; i < perDay; i++) dayRow.push({ text: "", fill: "day" });
      for (let h = slice.start; h < slice.end; h++) {
        shiftRow.push({ text: shiftRange(roster, h), bold: true, align: "center", fill: "header" });
      }
      if (perDay > 1) {
        merges.push({ startRow: tableStart, endRow: tableStart + 1, startCol, endCol: startCol + perDay });
      }
    }
    while (dayRow.length < width) dayRow.push({ text: "", fill: "day" });
    while (shiftRow.length < width) shiftRow.push({ text: "", fill: "header" });
    rows.push(dayRow, shiftRow);
    // The "post" corner spans both header rows.
    merges.push({ startRow: tableStart, endRow: tableStart + 2, startCol: 0, endCol: 1 });
  } else {
    const headerRow: Cell[] = [corner];
    for (let h = 0; h < shiftCount; h++) {
      headerRow.push({ text: shiftRange(roster, h), bold: true, align: "center", fill: "header" });
    }
    while (headerRow.length < width) headerRow.push({ text: "", fill: "header" });
    rows.push(headerRow);
  }

  const headerEnd = rows.length;
  posts.forEach((post, p) => {
    const r: Cell[] = [{ text: post.value, bold: true, align: "start", fill: "none" }];
    for (let h = 0; h < shiftCount; h++) {
      r.push({ text: resolveCellName(roster, userShiftData, p, h), align: "center", fill: "none" });
    }
    while (r.length < width) r.push(blank());
    rows.push(r);
  });

  return {
    title,
    rows,
    merges,
    table: { startRow: tableStart, endRow: rows.length, startCol: 0, endCol: width },
    // Freeze the title, the times and the table header. The first column is NOT frozen: the
    // title rows are merged across the full width, and Sheets refuses merges that cross a
    // frozen column boundary.
    frozenRows: headerEnd,
    frozenColumns: 0,
    rtl: locale.startsWith("he"),
    columnWidths: [POST_COLUMN_WIDTH, ...Array.from({ length: width - 1 }, () => SHIFT_COLUMN_WIDTH)],
  };
}

/** A small, stable string hash (djb2, base 36). Not cryptographic; it only detects change. */
function hashString(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

/**
 * What a publish would put in the sheet, reduced to a short hash: name, mode, start date, end time,
 * posts, shifts and every cell's resolved name. Publish time and language are left out, so
 * "unpublished changes" means the roster itself changed.
 */
export function computeLiveSignature(roster: RosterState, userShiftData: UserShiftData[]): string {
  const payload = {
    name: roster.name,
    mode: roster.scheduleMode,
    startDate: roster.scheduleMode === "7d" ? roster.startDate : null,
    endTime: roster.endTime,
    posts: roster.posts.map((p) => p.value),
    hours: roster.hours.map((h) => h.value),
    cells: roster.posts.map((_, p) => roster.hours.map((_, h) => resolveCellName(roster, userShiftData, p, h))),
  };
  return hashString(JSON.stringify(payload));
}
