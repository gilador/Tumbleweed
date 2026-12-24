import { encodeFlatHour, getCurrentHourIndex } from "../weeklyScheduleUtils";

const daily = (...times: string[]) => times.map((value) => ({ id: value, value }));
const weekly = (...times: string[]) =>
  Array.from({ length: 7 }, (_, day) => daily(...times.map((time) => encodeFlatHour(day, time)))).flat();
const at = (iso: string) => new Date(iso);
const SUNDAY = "2026-05-03";

describe("getCurrentHourIndex, one day", () => {
  const hours = daily("08:00", "12:00");
  const index = (time: string) => getCurrentHourIndex(hours, "16:00", SUNDAY, at(`2026-06-20T${time}:00`));

  it("finds the shift by the clock alone, start included and end not", () => {
    expect(index("08:00")).toBe(0);
    expect(index("11:59")).toBe(0);
    expect(index("12:00")).toBe(1);
  });

  it("is -1 outside the roster's hours and without shifts", () => {
    expect(index("07:59")).toBe(-1);
    expect(index("16:00")).toBe(-1);
    expect(getCurrentHourIndex([], "16:00", SUNDAY, at("2026-05-03T09:00:00"))).toBe(-1);
  });

  it("finds a shift that runs past midnight, before and after it", () => {
    const night = daily("14:00", "22:00");
    expect(getCurrentHourIndex(night, "06:00", SUNDAY, at("2026-05-03T23:00:00"))).toBe(1);
    expect(getCurrentHourIndex(night, "06:00", SUNDAY, at("2026-05-04T05:00:00"))).toBe(1);
    expect(getCurrentHourIndex(night, "06:00", SUNDAY, at("2026-05-04T07:00:00"))).toBe(-1);
  });
});

describe("getCurrentHourIndex, a week", () => {
  it("finds the shift of today only", () => {
    const hours = weekly("08:00", "12:00");
    expect(getCurrentHourIndex(hours, "16:00", SUNDAY, at("2026-05-03T09:00:00"))).toBe(0);
    expect(getCurrentHourIndex(hours, "16:00", SUNDAY, at("2026-05-05T13:00:00"))).toBe(5);
    expect(getCurrentHourIndex(hours, "16:00", SUNDAY, at("2026-05-05T17:00:00"))).toBe(-1);
  });

  it("is -1 before the week starts and after it ends", () => {
    const hours = weekly("08:00");
    expect(getCurrentHourIndex(hours, "16:00", SUNDAY, at("2026-05-02T09:00:00"))).toBe(-1);
    expect(getCurrentHourIndex(hours, "16:00", SUNDAY, at("2026-05-10T09:00:00"))).toBe(-1);
  });

  it("after midnight it is still the evening before's roster day", () => {
    const hours = weekly("22:00", "02:00");
    expect(getCurrentHourIndex(hours, "06:00", SUNDAY, at("2026-05-04T23:00:00"))).toBe(2);
    expect(getCurrentHourIndex(hours, "06:00", SUNDAY, at("2026-05-05T03:00:00"))).toBe(3);
  });

  it("around the clock: every minute of the week has its shift", () => {
    const hours = weekly("06:00", "18:00");
    expect(getCurrentHourIndex(hours, "06:00", SUNDAY, at("2026-05-04T05:59:00"))).toBe(1);
    expect(getCurrentHourIndex(hours, "06:00", SUNDAY, at("2026-05-04T06:00:00"))).toBe(2);
  });
});
