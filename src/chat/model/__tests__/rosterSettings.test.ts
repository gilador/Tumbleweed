import { allowedLevels, countForHours, FEEL_DIRECTION, layoutOf, readBare, resolveHours, resolveShifts, spanOf, summaryOf, unsupportedNumbers, type ShiftsInput } from "../rosterSettings";
import { roster24, roster7d } from "../__fixtures__/session-helpers";
import { computeLevels } from "../../../service/shiftLevels";

const NINE_TO_FIVE = { start: "09:00", end: "17:00" };

describe("set_hours: a bare time is read against the current hours", () => {
  it("takes the reading nearest the current end", () => {
    expect(readBare("10:00", "17:00", "end")).toBe("22:00"); // 5 h from 17 vs 7 h
    expect(readBare("04:00", "17:00", "end")).toBe("16:00");
    expect(readBare("06:00", "17:00", "end")).toBe("18:00");
  });
  it("takes the reading nearest the current start", () => {
    expect(readBare("07:00", "09:00", "start")).toBe("07:00");
    expect(readBare("07:30", "20:00", "start")).toBe("19:30");
  });
  it("reads 12 as noon or midnight", () => {
    expect(readBare("12:00", "17:00", "end")).toBe("12:00");
    expect(readBare("12:00", "22:00", "end")).toBe("00:00");
  });
  it("breaks a six-hour tie to the morning for a start and the evening for an end", () => {
    expect(readBare("03:00", "09:00", "start")).toBe("03:00");
    expect(readBare("03:00", "09:00", "end")).toBe("15:00");
  });
  it("feeds resolveHours: 'from 8 in the morning until 4'", () => {
    expect(resolveHours(NINE_TO_FIVE, { op: "set_hours", start: "08:00", end: { bare: "04:00" } })).toEqual({ ok: true, start: "08:00", end: "16:00", span: 480, overnight: false });
  });
});

describe("set_hours: clock times, earlier and later", () => {
  it("sets a clock time", () => {
    expect(resolveHours(NINE_TO_FIVE, { op: "set_hours", end: "22:00" })).toMatchObject({ ok: true, start: "09:00", end: "22:00", span: 780 });
  });
  it("moves an end by an amount", () => {
    expect(resolveHours(NINE_TO_FIVE, { op: "set_hours", end: { later: "02:00" } })).toMatchObject({ ok: true, end: "19:00", span: 600 });
    expect(resolveHours(NINE_TO_FIVE, { op: "set_hours", start: { earlier: "01:00" } })).toMatchObject({ ok: true, start: "08:00", span: 540 });
    expect(resolveHours(NINE_TO_FIVE, { op: "set_hours", end: { earlier: "00:30" } })).toMatchObject({ ok: true, end: "16:30", span: 450 });
  });
  it("lets the end run past midnight, and says so", () => {
    expect(resolveHours(NINE_TO_FIVE, { op: "set_hours", end: "02:00" })).toMatchObject({ ok: true, end: "02:00", span: 1020, overnight: true });
    expect(resolveHours(NINE_TO_FIVE, { op: "set_hours", end: { later: "08:00" } })).toMatchObject({ ok: true, end: "01:00", span: 960, overnight: true });
    // closing at midnight sharp does not run past it
    expect(resolveHours(NINE_TO_FIVE, { op: "set_hours", end: "00:00" })).toMatchObject({ ok: true, overnight: false, span: 900 });
  });
  it("keeps a 24-hour day when both ends are said", () => {
    expect(resolveHours(NINE_TO_FIVE, { op: "set_hours", start: "00:00", end: "00:00" })).toMatchObject({ ok: true, span: 1440 });
  });
});

describe("set_hours: impossible goals", () => {
  it("refuses a close at or before the opening", () => {
    expect(resolveHours(NINE_TO_FIVE, { op: "set_hours", end: { earlier: "08:00" } })).toEqual({ ok: false, reason: "no_hours" });
    expect(resolveHours(NINE_TO_FIVE, { op: "set_hours", start: { later: "09:00" } })).toEqual({ ok: false, reason: "no_hours" });
    expect(resolveHours(NINE_TO_FIVE, { op: "set_hours", end: "09:00" })).toEqual({ ok: false, reason: "no_hours" });
  });
  it("refuses a start after the closing time", () => {
    expect(resolveHours(NINE_TO_FIVE, { op: "set_hours", start: "18:00" })).toEqual({ ok: false, reason: "starts_after_end" });
  });
  it("refuses more than a day", () => {
    expect(resolveHours(NINE_TO_FIVE, { op: "set_hours", end: { later: "17:00" } })).toEqual({ ok: false, reason: "over_a_day" });
  });
  it("refuses a time off the quarter hour, a no-op, and an unresolved longer / shorter", () => {
    expect(resolveHours(NINE_TO_FIVE, { op: "set_hours", end: "17:10" })).toEqual({ ok: false, reason: "quarter_hours" });
    expect(resolveHours(NINE_TO_FIVE, { op: "set_hours", end: "17:00" })).toEqual({ ok: false, reason: "same" });
    expect(resolveHours(NINE_TO_FIVE, { op: "set_hours", longer: "02:00" })).toEqual({ ok: false, reason: "which_end" });
  });
});

describe("the counts the app allows", () => {
  it("are the feasible clean divisions of the day (computeLevels)", () => {
    // 8 hours, 2 posts, 4 staff
    expect(allowedLevels("09:00", "17:00", 2, 4).map((l) => l.shifts)).toEqual([1, 2, 4, 8, 16]);
    // too few staff for more than one... 2 posts, 2 staff: n posts need staff * ceil(n/2) >= 2n
    expect(allowedLevels("09:00", "17:00", 2, 2).map((l) => l.shifts)).toEqual([1]);
  });
  it("only offer counts the slider (whole hours) also offers", () => {
    // 07:30-17:00 is 9.5 h to the cutter and 10 h to the slider
    expect(allowedLevels("07:30", "17:00", 1, 10).map((l) => l.shifts)).toEqual([1, 2]);
  });
  it("keep the current count when the new hours allow it, else the middle one", () => {
    const levels = allowedLevels("09:00", "17:00", 2, 4);
    expect(countForHours(levels, 4)).toBe(4);
    expect(countForHours(levels, 3)).toBe(4);
    expect(countForHours([], 3)).toBeNull();
  });
  it("read the roster's shifts per day on both kinds of roster", () => {
    expect(layoutOf(roster24().rosters[0])).toEqual({ start: "06:00", end: "06:00", shifts: 3 });
    expect(layoutOf(roster7d().rosters[0])).toEqual({ start: "06:00", end: "06:00", shifts: 3 });
    expect(spanOf("06:00", "06:00")).toBe(1440);
  });
  it("summarise a level in staff terms", () => {
    expect(summaryOf(4, 480, 2, 4, 1)).toEqual({ shifts: 4, length: 120, rest: 120, perPerson: 2, noShift: 0 });
    expect(summaryOf(1, 480, 2, 4, 1)).toEqual({ shifts: 1, length: 480, rest: null, perPerson: 1, noShift: 2 });
    expect(summaryOf(1, 480, 2, 4, 7).noShift).toBe(0);
  });
});

/** 8 hours, 2 posts, 4 staff: allowed 1, 2, 4, 8, 16; now 2 shifts of 4 h. */
const input = (current = 2, staff = 4): ShiftsInput => ({ levels: allowedLevels("09:00", "17:00", 2, staff), current, posts: 2, staff, days: 1 });

describe("set_shifts: a number picks the nearest allowed count", () => {
  it("an exact count", () => {
    expect(resolveShifts(input(), { op: "set_shifts", count: 4 })).toEqual({ kind: "set", shifts: 4, exact: true });
  });
  it("a count that is not allowed: the nearest, marked not exact", () => {
    expect(resolveShifts(input(), { op: "set_shifts", count: 6 })).toEqual({ kind: "set", shifts: 4, exact: false });
    // a tie goes to the smaller change; when that is the roster as it is, there is nothing to confirm
    expect(resolveShifts(input(1), { op: "set_shifts", count: 3 })).toEqual({ kind: "set", shifts: 2, exact: false });
    expect(resolveShifts(input(4), { op: "set_shifts", count: 3 })).toEqual({ kind: "impossible", reason: "numbers", closest: 4 });
  });
  it("a length", () => {
    expect(resolveShifts(input(), { op: "set_shifts", length: "02:00" })).toEqual({ kind: "set", shifts: 4, exact: true });
    expect(resolveShifts(input(8), { op: "set_shifts", length: "03:00" })).toEqual({ kind: "set", shifts: 4, exact: false });
  });
  it("bounds: the least change that meets them", () => {
    expect(resolveShifts(input(), { op: "set_shifts", max_length: "02:00" })).toEqual({ kind: "set", shifts: 4, exact: true });
    expect(resolveShifts(input(8), { op: "set_shifts", min_length: "03:00" })).toEqual({ kind: "set", shifts: 2, exact: true });
    expect(resolveShifts(input(8), { op: "set_shifts", min_break: "03:00" })).toEqual({ kind: "set", shifts: 2, exact: true });
    expect(resolveShifts(input(), { op: "set_shifts", max_length: "02:00", min_break: "02:00" })).toEqual({ kind: "set", shifts: 4, exact: true });
  });
  it("bounds the roster already meets change nothing", () => {
    expect(resolveShifts(input(), { op: "set_shifts", max_length: "05:00" })).toEqual({ kind: "same" });
  });
  it("max shifts each reads shifts per person", () => {
    // 4 shifts x 2 posts / 4 staff = 2 each; 8 shifts = 4 each
    expect(resolveShifts(input(8), { op: "set_shifts", max_shifts_each: 2 })).toEqual({ kind: "set", shifts: 4, exact: true });
  });
  it("numbers that cannot be met together: impossible, with the closest count", () => {
    expect(resolveShifts(input(), { op: "set_shifts", max_length: "02:00", min_break: "03:00" })).toMatchObject({ kind: "impossible", reason: "numbers" });
    expect(resolveShifts(input(), { op: "set_shifts", max_length: "00:15" })).toEqual({ kind: "impossible", reason: "numbers", closest: 16 });
  });
  it("a length with a break picks the nearest length, and says what it leaves unmet", () => {
    // 08:00-18:00, 3 posts, 8 staff, now 4 shifts of 2 h 30: "a 4-8 shift"
    const day = (current: number, posts: number, staff: number): ShiftsInput => ({
      levels: allowedLevels("08:00", "18:00", posts, staff),
      current,
      posts,
      staff,
      days: 1,
      all: computeLevels(10, posts, staff),
      span: 600,
    });
    const fourEight = { op: "set_shifts" as const, length: "04:00", min_break: "08:00" };
    // not one shift of 10 h: two of 5 h are 1 h off the length (and 3 h short on the break)
    expect(resolveShifts(day(4, 3, 8), fourEight)).toEqual({ kind: "set", shifts: 2, exact: false, target: "uneven", unmet: ["min_break"] });
    // already there: nothing to confirm, the answer says what cannot be met
    expect(resolveShifts(day(2, 3, 8), fourEight)).toEqual({ kind: "impossible", reason: "numbers", closest: 2, target: "uneven", unmet: ["min_break"] });
    // 2 posts, 2 staff: only one shift a day is covered; the nearer layouts need staff
    expect(resolveShifts(day(1, 2, 2), fourEight)).toEqual({ kind: "impossible", reason: "numbers", closest: 1, target: "uneven", staff: { shifts: 2, more: 2 } });
    expect(resolveShifts(day(1, 2, 2), { op: "set_shifts", count: 4 })).toEqual({ kind: "impossible", reason: "numbers", closest: 1, target: "staff", staff: { shifts: 4, more: 2 } });
    // longer than the day
    expect(resolveShifts(day(4, 3, 8), { op: "set_shifts", length: "12:00" })).toEqual({ kind: "set", shifts: 1, exact: false, target: "over_day" });
  });
  it("a length the break pulls away from: a trade-off, both misses weighed", () => {
    const withAll: ShiftsInput = { ...input(), all: computeLevels(8, 2, 4), span: 480 };
    // 1 h shifts give 1 h off; 2 h shifts give the 2 h off asked: equal misses, the bound decides
    expect(resolveShifts(withAll, { op: "set_shifts", length: "01:00", min_break: "02:00" })).toEqual({ kind: "set", shifts: 4, exact: false, target: "trade_off" });
  });
  it("names the numbers the app has no setting for", () => {
    expect(unsupportedNumbers({ op: "set_shifts", max_hours_each: "06:00", max_length: "02:00" })).toEqual(["max_hours_each"]);
  });
});

describe("set_shifts: a direction is one step, max the furthest", () => {
  it("one step", () => {
    expect(resolveShifts(input(), { op: "set_shifts", goal: "more" })).toEqual({ kind: "set", shifts: 4, exact: true });
    expect(resolveShifts(input(), { op: "set_shifts", goal: "fewer" })).toEqual({ kind: "set", shifts: 1, exact: true });
  });
  it("by a number", () => {
    expect(resolveShifts(input(), { op: "set_shifts", goal: "more", by: 2 })).toEqual({ kind: "set", shifts: 4, exact: true });
    expect(resolveShifts(input(), { op: "set_shifts", goal: "more", by: 1 })).toEqual({ kind: "set", shifts: 4, exact: false });
  });
  it("as many as possible", () => {
    expect(resolveShifts(input(), { op: "set_shifts", goal: "more", max: true })).toEqual({ kind: "set", shifts: 16, exact: true });
  });
  it("as few as possible stops where everyone still gets a shift", () => {
    // 4 staff, 2 posts: 1 shift a day leaves two without a shift, so the fewest is 2 (already there)
    expect(resolveShifts(input(4), { op: "set_shifts", goal: "fewer", max: true })).toEqual({ kind: "set", shifts: 2, exact: true });
    expect(resolveShifts(input(2), { op: "set_shifts", goal: "fewer", max: true })).toEqual({ kind: "set", shifts: 1, exact: true });
  });
  it("already at the end of the range", () => {
    expect(resolveShifts(input(16), { op: "set_shifts", goal: "more" })).toEqual({ kind: "impossible", reason: "at_most", closest: null });
    expect(resolveShifts(input(1), { op: "set_shifts", goal: "fewer" })).toEqual({ kind: "impossible", reason: "at_fewest", closest: null });
  });
  it("no allowed count at all", () => {
    expect(resolveShifts({ ...input(), levels: [] }, { op: "set_shifts", goal: "more" })).toEqual({ kind: "impossible", reason: "none", closest: null });
  });
});

describe("set_shifts: a feeling goes through the table in code", () => {
  it("the working default: easier is more, shorter shifts; harder fewer, longer; looser / tighter ask", () => {
    expect(FEEL_DIRECTION).toEqual({ easier: "more", harder: "fewer", looser: "ask", tighter: "ask" });
  });
  it("easier and harder take one step", () => {
    expect(resolveShifts(input(), { op: "set_shifts", feel: "easier" })).toEqual({ kind: "set", shifts: 4, exact: true });
    expect(resolveShifts(input(), { op: "set_shifts", feel: "harder" })).toEqual({ kind: "set", shifts: 1, exact: true });
    expect(resolveShifts(input(), { op: "set_shifts", feel: "easier", max: true })).toEqual({ kind: "set", shifts: 16, exact: true });
  });
  it("looser and tighter ask, with both outcomes", () => {
    expect(resolveShifts(input(), { op: "set_shifts", feel: "looser" })).toEqual({ kind: "ask", more: 4, fewer: 1 });
    expect(resolveShifts(input(16), { op: "set_shifts", feel: "tighter" })).toEqual({ kind: "ask", more: null, fewer: 8 });
  });
});
