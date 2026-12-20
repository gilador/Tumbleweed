import { UniqueString } from "@/models";

const DAY_SEPARATOR = "·";

export function parseFlatHour(value: string): { dayIndex: number; time: string } {
  const sepIndex = value.indexOf(DAY_SEPARATOR);
  if (sepIndex === -1) {
    // Plain time string (24h mode) — treat as day 0
    return { dayIndex: 0, time: value };
  }
  return {
    dayIndex: parseInt(value.substring(0, sepIndex), 10),
    time: value.substring(sepIndex + 1),
  };
}

export function encodeFlatHour(dayIndex: number, time: string): string {
  return `${dayIndex}${DAY_SEPARATOR}${time}`;
}

export function getHoursForDay(
  hours: UniqueString[],
  dayIndex: number
): UniqueString[] {
  return hours.filter(
    (h) => parseFlatHour(h.value).dayIndex === dayIndex
  );
}

export function getDaySlice(
  totalHours: number,
  dayIndex: number
): { start: number; end: number } {
  const perDay = totalHours / 7;
  return {
    start: dayIndex * perDay,
    end: (dayIndex + 1) * perDay,
  };
}

export function getShiftsPerDay(hours: UniqueString[]): number {
  if (hours.length === 0) return 0;
  // Check if this is a 7D schedule by looking for the day separator
  const isWeekly = hours[0].value.includes(DAY_SEPARATOR);
  if (!isWeekly) return hours.length;
  return hours.length / 7;
}

export function getDisplayTime(hourValue: string): string {
  return parseFlatHour(hourValue).time;
}

/**
 * The display end time ("HH:MM") of the shift at `hourIndex`: the next shift's start when the next
 * shift is on the same day, otherwise the roster's end time. In a weekly roster each day runs from
 * the roster's start to its end time, so the last shift of a day ends at `endTime`, never at the
 * next day's first start (that made a one-shift 08:00–18:00 day read "08:00 → 08:00").
 */
export function getShiftEndTime(
  hours: UniqueString[],
  hourIndex: number,
  endTime: string | undefined
): string {
  const current = hours[hourIndex]?.value;
  const next = hours[hourIndex + 1]?.value;
  if (current !== undefined && next !== undefined) {
    const sameDay =
      !isWeeklyHour(current) || parseFlatHour(current).dayIndex === parseFlatHour(next).dayIndex;
    if (sameDay) return getDisplayTime(next);
  }
  return endTime ? getDisplayTime(endTime) : "";
}

export function isWeeklyHour(hourValue: string): boolean {
  return hourValue.includes(DAY_SEPARATOR);
}
