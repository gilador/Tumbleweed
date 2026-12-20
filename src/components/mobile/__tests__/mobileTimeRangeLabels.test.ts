// Regression guard for the phone's shift time labels: last shift of a day ends at the roster's end
// time, and every range goes through formatTimeRange (start read first in Hebrew and English).

import { readFileSync } from "fs";
import { resolve } from "path";
import { getShiftEndTime } from "../../../service/weeklyScheduleUtils";
import { formatTimeRange } from "../../../lib/formatTimeRange";

const read = (f: string) => readFileSync(resolve(__dirname, f), "utf-8");
const hrs = (values: string[]) => values.map((value, i) => ({ id: `h${i}`, value }));

describe("AssignmentsTab time labels", () => {
  const src = read("../AssignmentsTab.tsx");

  it("both label builders use getShiftEndTime and formatTimeRange", () => {
    expect(src.match(/getShiftEndTime\(hours, hourIndex, endTime\)/g)?.length).toBe(2);
    expect(src).not.toContain("hours[hourIndex + 1]");
  });

  it("weekly: last shift of each day ends at the roster end, not the next day's start", () => {
    const hours = hrs(["0·08:00", "0·13:00", "1·08:00", "1·13:00"]);
    expect(formatTimeRange("13:00", getShiftEndTime(hours, 1, "18:00"), "ltr")).toBe("13:00 → 18:00");
    expect(formatTimeRange("08:00", getShiftEndTime(hours, 0, "18:00"), "rtl")).toBe("08:00 ← 13:00");
  });

  it("daily 24h and past-midnight rosters", () => {
    expect(getShiftEndTime(hrs(["00:00", "12:00"]), 1, "00:00")).toBe("00:00");
    expect(getShiftEndTime(hrs(["20:00", "23:00"]), 1, "02:00")).toBe("02:00");
    expect(getShiftEndTime(hrs(["20:00", "23:00"]), 0, "02:00")).toBe("23:00");
  });
});

describe("StaffAvailability time labels", () => {
  const src = read("../StaffAvailability.tsx");

  it("uses getShiftEndTime with the roster end time", () => {
    expect(src).toContain("getShiftEndTime(hours, hourIndex, activeRoster.endTime)");
    expect(src).not.toContain("formatTimeRange(startTime, undefined, dir)");
  });
});

describe("ReassignSheet header", () => {
  const src = read("../ReassignSheet.tsx");

  it("does not force dir=ltr on the range (that flipped the reading order)", () => {
    expect(src).toMatch(/<p className="text-xs text-muted-foreground">\{timeRange\}<\/p>/);
    expect(src).not.toContain('dir="ltr">{timeRange}');
  });

  it("its caller passes a formatTimeRange-built label", () => {
    expect(read("../AssignmentsTab.tsx")).toContain("timeRange={buildTimeRangeLabel(reassignTarget.hourIndex)}");
  });
});
