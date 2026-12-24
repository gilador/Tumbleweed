import { getShiftEndTime } from "../weeklyScheduleUtils";
import { getCompactDayLabel, getDayISO, getWeekdayIndices, getWeekendIndices } from "../dayLabelUtils";
import { UniqueString } from "../../models";

const weekly = (times: string[]): UniqueString[] =>
  Array.from({ length: 7 }, (_, day) => times.map((t, i) => ({ id: `d${day}-${i}`, value: `${day}·${t}` }))).flat();

describe("getShiftEndTime", () => {
  it("weekly, one 08:00–18:00 shift a day: the day's shift ends at the roster's end time, not the next day's start", () => {
    const hours = weekly(["08:00"]);
    for (let day = 0; day < 7; day++) {
      expect(getShiftEndTime(hours, day, "18:00")).toBe("18:00");
    }
  });

  it("weekly, two shifts a day: the first ends when the second starts, the second at the end time", () => {
    const hours = weekly(["08:00", "13:00"]);
    expect(getShiftEndTime(hours, 0, "18:00")).toBe("13:00");
    expect(getShiftEndTime(hours, 1, "18:00")).toBe("18:00");
    expect(getShiftEndTime(hours, 2, "18:00")).toBe("13:00");
    expect(getShiftEndTime(hours, 13, "18:00")).toBe("18:00");
  });

  it("weekly round-the-clock day: the last shift still ends at the end time (= the next day's start)", () => {
    const hours = weekly(["08:00", "16:00", "00:00"]);
    expect(getShiftEndTime(hours, 2, "08:00")).toBe("08:00");
  });

  it("a one-day roster: the next shift's start, then the end time", () => {
    const hours: UniqueString[] = [
      { id: "a", value: "08:00" },
      { id: "b", value: "12:00" },
    ];
    expect(getShiftEndTime(hours, 0, "16:00")).toBe("12:00");
    expect(getShiftEndTime(hours, 1, "16:00")).toBe("16:00");
  });

  it("no end time: empty", () => {
    expect(getShiftEndTime(weekly(["08:00"]), 0, undefined)).toBe("");
  });
});

describe("getCompactDayLabel", () => {
  // 2026-12-13 is a Sunday
  it("Hebrew: day letter with a geresh and day.month, every day distinct", () => {
    const labels = Array.from({ length: 7 }, (_, i) => getCompactDayLabel("2026-12-13", i, "he-IL"));
    expect(labels).toEqual(["א׳ 13.12", "ב׳ 14.12", "ג׳ 15.12", "ד׳ 16.12", "ה׳ 17.12", "ו׳ 18.12", "ש׳ 19.12"]);
  });

  it("English: short weekday and day/month", () => {
    expect(getCompactDayLabel("2026-12-13", 0, "en-US")).toBe("Sun 13/12");
    expect(getCompactDayLabel("2026-12-13", 5, "en-US")).toBe("Fri 18/12");
  });

  it("crosses a month end", () => {
    expect(getCompactDayLabel("2026-12-29", 3, "he-IL")).toBe("ו׳ 01.01");
  });
});

describe("getDayISO", () => {
  it("adds days across a year end", () => {
    expect(getDayISO("2026-12-29", 3)).toBe("2027-01-01");
  });
});

describe("getWeekdayIndices and getWeekendIndices", () => {
  it.each([
    ["Sunday", "2026-12-13", [0, 1, 2, 3, 4], [5, 6]],
    ["Wednesday", "2026-12-16", [0, 1, 4, 5, 6], [2, 3]],
    ["Saturday", "2026-12-19", [1, 2, 3, 4, 5], [0, 6]],
  ])("a week from %s: the weekend is its Friday and Saturday", (_, startDate, weekdays, weekend) => {
    expect(getWeekdayIndices(startDate)).toEqual(weekdays);
    expect(getWeekendIndices(startDate)).toEqual(weekend);
  });
});
