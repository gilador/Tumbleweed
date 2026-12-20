/** The staff row's user-chosen height (desktop arrangement C): bounds, math and storage. */

export const STAFF_ROW_MIN_HEIGHT = 180;
/** The roster keeps at least 320px, plus the 16px drag line between it and the staff row. */
export const ROSTER_MIN_KEEP = 336;
export const STAFF_ROW_HEIGHT_KEY = "ui.staffRowHeight";

const DEFAULT_FRACTION = 0.34;
const DEFAULT_MIN = 260;
const DEFAULT_MAX = 360;

/** The tallest the staff row may be: what leaves the roster 320px and the drag line, at least 180px. */
export function maxStaffRowHeight(columnHeight: number): number {
  return Math.max(STAFF_ROW_MIN_HEIGHT, columnHeight - ROSTER_MIN_KEEP);
}

/** The height when the user has chosen none: 34% of the column, between 260px and 360px, kept inside [min, max]. */
export function defaultStaffRowHeight(columnHeight: number): number {
  const share = Math.min(Math.max(columnHeight * DEFAULT_FRACTION, DEFAULT_MIN), DEFAULT_MAX);
  return clampStaffRowHeight(share, columnHeight);
}

export function clampStaffRowHeight(px: number, columnHeight: number): number {
  return Math.min(Math.max(px, STAFF_ROW_MIN_HEIGHT), maxStaffRowHeight(columnHeight));
}

/** The stored height in px, or null when missing or invalid. */
export function readStaffRowHeight(): number | null {
  try {
    const raw = localStorage.getItem(STAFF_ROW_HEIGHT_KEY);
    if (raw === null || raw.trim() === "") return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

/** Stores the height (rounded to whole px); null removes it. Storage errors are ignored. */
export function writeStaffRowHeight(px: number | null): void {
  try {
    if (px === null) localStorage.removeItem(STAFF_ROW_HEIGHT_KEY);
    else localStorage.setItem(STAFF_ROW_HEIGHT_KEY, String(Math.round(px)));
  } catch {
    /* private mode: the height just is not remembered */
  }
}
