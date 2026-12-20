/**
 * Slot time helpers (spec: Slots). Times are "HH:MM", intervals half-open [start, end).
 * end <= start means the slot runs past midnight.
 *
 * Overnight rule: a slot belongs to the day it STARTS. A Friday-night shift (Fri 20:00 -> Sat 06:00)
 * is a Friday shift, so "can't work Friday" blocks it and "can't work Saturday" does not.
 */
import type { HarnessSlot } from "./types";

export function toMinutes(hhmm: string): number {
  const m = /^(\d{1,2})(?::(\d{2}))?$/.exec(hhmm.trim());
  if (!m) throw new Error(`bad time ${hhmm}`);
  const h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (h > 24 || min > 59) throw new Error(`bad time ${hhmm}`);
  return (h % 24) * 60 + min;
}

export function normalizeTime(raw: string): string | null {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(raw.trim());
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  const ap = m[3]?.toLowerCase();
  if (ap === "pm" && h < 12) h += 12;
  if (ap === "am" && h === 12) h = 0;
  if (h > 24 || min > 59) return null;
  return `${String(h % 24).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

export function isOvernight(slot: Pick<HarnessSlot, "start" | "end">): boolean {
  return toMinutes(slot.end) <= toMinutes(slot.start);
}

/** [start, end) in minutes from the start of the slot's own day; end may exceed 1440. */
function span(slot: Pick<HarnessSlot, "start" | "end">): [number, number] {
  const s = toMinutes(slot.start);
  let e = toMinutes(slot.end);
  if (e <= s) e += 1440;
  return [s, e];
}

/** Do two daily-recurring slots overlap (including across midnight)? */
export function slotsOverlap(a: Pick<HarnessSlot, "start" | "end">, b: Pick<HarnessSlot, "start" | "end">): boolean {
  const [as, ae] = span(a);
  const [bs, be] = span(b);
  for (const shift of [-1440, 0, 1440]) {
    if (as < be + shift && bs + shift < ae) return true;
  }
  return false;
}

/** Which slot a start time falls into (first match wins). */
export function slotContaining<T extends Pick<HarnessSlot, "start" | "end">>(slots: T[], hhmm: string): T | null {
  const t = toMinutes(hhmm);
  for (const s of slots) {
    const [ss, se] = span(s);
    if ((t >= ss && t < se) || (t + 1440 >= ss && t + 1440 < se)) return s;
  }
  return null;
}

/**
 * Day (0..6) a shift instance belongs to: the day it starts (overnight rule). `startDay` is the
 * calendar day the shift starts on; this is the identity, written out so the rule has one home.
 */
export function shiftDay(startDay: number): number {
  return ((startDay % 7) + 7) % 7;
}
