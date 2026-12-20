export function getDayLabel(
  startDate: string,
  dayIndex: number,
  locale: string
): string {
  const date = new Date(startDate + "T00:00:00");
  date.setDate(date.getDate() + dayIndex);
  const dayName = new Intl.DateTimeFormat(locale, { weekday: "short" }).format(date);
  const dateStr = new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "2-digit",
  }).format(date);
  return `${dayName} ${dateStr}`;
}

/** Hebrew day letters, Sunday first (א׳ = Sunday … ש׳ = Saturday). */
const HEBREW_DAY_LETTERS = ["א", "ב", "ג", "ד", "ה", "ו", "ש"];

/** The ISO date (YYYY-MM-DD) of day `dayIndex` of a roster starting on `startDate`. */
export function getDayISO(startDate: string, dayIndex: number): string {
  const date = new Date(startDate + "T00:00:00");
  date.setDate(date.getDate() + dayIndex);
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${mm}-${dd}`;
}

/**
 * A short day label that still names the day and the date: Hebrew "ו׳ 18.12" (day letter with a
 * geresh, day.month), English "Fri 18/12" (day/month). For the week grid's column headers and the
 * day strip, where seven of them have to fit across.
 */
export function getCompactDayLabel(startDate: string, dayIndex: number, locale: string): string {
  const date = new Date(startDate + "T00:00:00");
  date.setDate(date.getDate() + dayIndex);
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  if (locale.startsWith("he")) {
    return `${HEBREW_DAY_LETTERS[date.getDay()]}׳ ${dd}.${mm}`;
  }
  const dayName = new Intl.DateTimeFormat(locale, { weekday: "short" }).format(date);
  return `${dayName} ${dd}/${mm}`;
}

/** The long, unambiguous form for tooltips and screen readers ("יום שישי, 18.12" / "Friday, 18/12"). */
export function getLongDayLabel(startDate: string, dayIndex: number, locale: string): string {
  const date = new Date(startDate + "T00:00:00");
  date.setDate(date.getDate() + dayIndex);
  return new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "numeric" }).format(date);
}

export function getDayLabels(
  startDate: string,
  locale: string
): string[] {
  return Array.from({ length: 7 }, (_, i) => getDayLabel(startDate, i, locale));
}

export function getTodayISO(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getDayOfWeek(startDate: string, dayIndex: number): number {
  const date = new Date(startDate + "T00:00:00");
  date.setDate(date.getDate() + dayIndex);
  return date.getDay(); // 0=Sunday, 6=Saturday
}

export function getWeekdayIndices(startDate: string): number[] {
  // Israeli weekdays: Sunday (0) through Thursday (4)
  return Array.from({ length: 7 }, (_, i) => i).filter((i) => {
    const dow = getDayOfWeek(startDate, i);
    return dow >= 0 && dow <= 4; // Sun-Thu
  });
}

export function getWeekendIndices(startDate: string): number[] {
  // Israeli weekend: Friday (5) and Saturday (6)
  return Array.from({ length: 7 }, (_, i) => i).filter((i) => {
    const dow = getDayOfWeek(startDate, i);
    return dow === 5 || dow === 6; // Fri-Sat
  });
}
