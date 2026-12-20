// The phone's shift times card keeps the activity range to two rows: daily/weekly with the week's
// starting date after it, and start/end with their labels beside the fields (not above them).
import { readFileSync } from "fs";
import { resolve } from "path";

const locale = (l: string) => JSON.parse(readFileSync(resolve(__dirname, `../../../locales/${l}.json`), "utf8"));
const CARD = readFileSync(resolve(__dirname, "../ShiftTimesCard.tsx"), "utf8");
const RANGE = CARD.slice(
  CARD.indexOf('aria-labelledby="shift-times-range-title"'),
  CARD.indexOf('aria-labelledby="shift-times-intensity-title"')
);

describe("ShiftTimesCard activity range (compact)", () => {
  it("puts the starting date on the daily/weekly row, only for a weekly roster", () => {
    const toggle = RANGE.indexOf('aria-label={t("scheduleMode")}');
    const date = RANGE.indexOf('type="date"');
    const times = RANGE.indexOf("<TimeInput");
    expect(toggle).toBeGreaterThan(-1);
    expect(date).toBeGreaterThan(toggle);
    expect(times).toBeGreaterThan(date);
    expect(RANGE).toMatch(/\{scheduleMode === "7d" && \(\s*<label[^>]*>\s*<span className="flex-none">\{t\("startingFrom"\)\}<\/span>/);
    // the short visible label is backed by the full name for screen readers
    expect(RANGE).toMatch(/type="date"[\s\S]{0,160}aria-label=\{t\("startingDate"\)\}/);
    expect(RANGE).toContain("min-h-[44px]");
  });

  it("labels start and end beside their fields, with no label line above", () => {
    expect(RANGE).not.toContain("block mb-1");
    expect(RANGE).toMatch(/<span className="flex-none">\{t\("start"\)\}<\/span>/);
    expect(RANGE).toMatch(/<span className="flex-none">\{t\("end"\)\}<\/span>/);
    expect(RANGE.match(/<TimeInput/g)).toHaveLength(2);
  });

  it("has the short date label in both languages", () => {
    expect(locale("he").startingFrom).toBe("החל מ");
    expect(locale("en").startingFrom).toBe("From");
  });
});
