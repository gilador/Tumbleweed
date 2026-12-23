/** The qualifications pane at the staff row's end (desktop arrangement C): sizes, room and storage. */

/** 252, not 256: a 1280px window with the assistant column at its default width then has room for it. */
export const QUALIFICATIONS_PANE_WIDTH = 252;
export const QUALIFICATIONS_STRIP_WIDTH = 36;
/** A small pane slides a shorter way than the maximized roster, so in less time. */
export const QUALIFICATIONS_SLIDE_MS = 180;
export const QUALIFICATIONS_PANE_KEY = "ui.qualificationsPane";

/** The staff box (`w-[288px]` in VariantLayout) and the gap between the row's boxes (`gap-4`). */
const STAFF_WIDTH = 288;
const GAP = 16;
/** The availability view keeps at least this much beside the open pane. */
export const AVAILABILITY_MIN_WIDTH = 220;

/** Whether the pane can be open in a staff row this wide. */
export function qualificationsPaneFits(rowWidth: number): boolean {
  return rowWidth >= STAFF_WIDTH + GAP + AVAILABILITY_MIN_WIDTH + GAP + QUALIFICATIONS_PANE_WIDTH;
}

/** The stored choice; open when there is none, or an unknown one. */
export function readQualificationsPaneOpen(): boolean {
  try {
    return localStorage.getItem(QUALIFICATIONS_PANE_KEY) !== "collapsed";
  } catch {
    return true;
  }
}

/** Stores the choice. Storage errors are ignored. */
export function writeQualificationsPaneOpen(open: boolean): void {
  try {
    localStorage.setItem(QUALIFICATIONS_PANE_KEY, open ? "open" : "collapsed");
  } catch {
    /* private mode: the choice just is not remembered */
  }
}
