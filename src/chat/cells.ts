/**
 * Maps the parser's day / shift selectors onto the active roster's hour ids.
 * Pure: reads the store view, never writes.
 */
import { getDayOfWeek } from "../service/dayLabelUtils";
import { parseFlatHour } from "../service/weeklyScheduleUtils";
import { EN_DAYS } from "../harness/lang/en";
import type { StoreViewResult } from "./storeView";

export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/**
 * Weekday index (0 = Sunday) of an op's day: a weekday name ("friday") or a symbolic day
 * ("today", "tomorrow") resolved through `view.today`. Null when it cannot be told.
 */
export function weekdayOf(view: StoreViewResult, day: string): number | null {
  const key = day.toLowerCase();
  if (key in EN_DAYS) return EN_DAYS[key];
  if (view.today === null) return null;
  if (key === "today") return view.today;
  if (key === "tomorrow") return (view.today + 1) % 7;
  return null;
}

/** Weekday index of a roster hour, or null in a roster without dates. */
export function weekdayOfHour(view: StoreViewResult, hourId: string): number | null {
  const { roster } = view;
  if (!view.gaz.hasDates || !roster.startDate) return null;
  const hour = roster.hours.find((h) => h.id === hourId);
  return hour ? getDayOfWeek(roster.startDate, parseFlatHour(hour.value).dayIndex) : null;
}

/**
 * The roster hour ids for a shift and a weekday name, in roster order; all days when `day` is null,
 * all shifts when `slotId` is null. Empty for an unknown shift, a day that cannot be told, or a day
 * in a roster without dates.
 */
export function hourIdsFor(view: StoreViewResult, sel: { slotId?: string | null; day?: string | null }): string[] {
  const { roster, gaz } = view;
  let hours = roster.hours;
  if (sel.slotId) {
    const slot = gaz.slots.find((s) => s.id === sel.slotId);
    const ids = new Set(slot?.hourIds ?? []);
    hours = hours.filter((h) => ids.has(h.id));
  }
  if (sel.day) {
    if (!gaz.hasDates) return [];
    const weekday = weekdayOf(view, sel.day);
    if (weekday === null) return [];
    hours = hours.filter((h) => weekdayOfHour(view, h.id) === weekday);
  }
  return hours.map((h) => h.id);
}
