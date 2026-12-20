import { createEmptyRoster } from "../../../models";
import { encodeFlatHour } from "../../../service/weeklyScheduleUtils";
import type { ShiftState } from "../../../stores/shiftStore";
import { SUNDAY_NOON, seedState24, seedState7d } from "../../__fixtures__/state";
import { fixtureFromStore, openFitsClose } from "../fixtureFromStore";
import { roster24, roster7d } from "../__fixtures__/session-helpers";

// the fixtures the reference planner was run on to make reply-*.json and session-*.json
// eslint-disable-next-line @typescript-eslint/no-var-requires
const PLANNED_7D = require("../__fixtures__/reply-fixture-7d.json");
// eslint-disable-next-line @typescript-eslint/no-var-requires
const PLANNED_24H = require("../__fixtures__/reply-fixture-24h.json");

beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

describe("fixtureFromStore: 7-day roster", () => {
  it("is exactly the fixture the recorded planner responses were made on", () => {
    expect(fixtureFromStore(roster7d(), SUNDAY_NOON).fixture).toEqual(PLANNED_7D);
  });

  it("carries mode, dates, the weekend setting and the app's shift labels", () => {
    const { fixture } = fixtureFromStore(seedState7d(), new Date("2026-12-08T09:30:00"));
    expect(fixture.mode).toBe("7d");
    expect(fixture.start_date).toBe("2026-12-06");
    expect(fixture.today).toBe("2026-12-08");
    expect(fixture.weekend).toEqual(["friday", "saturday"]);
    expect(fixture.weekdays).toEqual(["sunday", "monday", "tuesday", "wednesday", "thursday"]);
    expect(fixture.shifts).toEqual([
      { label: "morning", start: "06:00" },
      { label: "afternoon", start: "14:00" },
      { label: "night", start: "22:00" },
    ]);
    expect(fixture.people.map((p) => p.id)).toEqual(["u_noa", "u_daniel", "u_jonathan", "u_emmanuel", "u_eve", "u_dawn"]);
    expect(fixture.posts).toEqual([
      { id: "post_gate", name: "gate" },
      { id: "post_tower", name: "tower" },
      { id: "post_kitchen", name: "kitchen" },
    ]);
    expect(fixture.waiting_card).toBeUndefined();
  });

  it("lists every held cell and every closed availability cell, with weekday names", () => {
    const { fixture } = fixtureFromStore(roster7d(), SUNDAY_NOON);
    expect(fixture.assignments).toEqual([
      { post: "post_gate", day: "monday", shift: "06:00", person: "u_daniel" },
      { post: "post_tower", day: "monday", shift: "06:00", person: "u_noa" },
    ]);
    expect(fixture.unavailable).toHaveLength(9);
    expect(new Set(fixture.unavailable.map((u) => `${u.person} ${u.day}`))).toEqual(new Set(["u_eve friday"]));
  });

  it("names days from the start date (a roster starting on a Wednesday)", () => {
    const { fixture, maps } = fixtureFromStore(seedState7d({ startDate: "2026-12-09" }), SUNDAY_NOON);
    expect(maps.days).toEqual(["wednesday", "thursday", "friday", "saturday", "sunday", "monday", "tuesday"]);
    expect(fixture.start_date).toBe("2026-12-09");
  });

  it("maps every hour to a cell and back", () => {
    const state = roster7d();
    const { maps } = fixtureFromStore(state, SUNDAY_NOON);
    const roster = state.rosters[0];
    for (const hour of roster.hours) {
      const cell = maps.cellOf(hour.id)!;
      expect(maps.hourOf(cell.day, cell.shift)).toBe(hour.id);
    }
    expect(maps.hourOf("monday", "06:00")).toBe("d1-h0");
    expect(maps.hourOf("Friday", "22:00")).toBe("d5-h2");
    expect(maps.hourOf("monday", "07:00")).toBeNull();
    expect(maps.hourOf(null, "06:00")).toBeNull();
    expect(maps.usable).toBe(true);
  });

  it("sorts an operating day that runs past midnight, keeping the app's day for the 00:00 shift", () => {
    const state = seedState7d();
    const roster = state.rosters[0];
    const times = ["06:00", "12:00", "18:00", "00:00"];
    roster.hours = Array.from({ length: 7 }, (_, d) => times.map((t, i) => ({ id: `d${d}-h${i}`, value: encodeFlatHour(d, t) }))).flat();
    roster.assignments = roster.posts.map(() => roster.hours.map(() => null));
    roster.assignments[0][3] = "u_noa"; // gate, Sunday 00:00 (the app's Sunday night)
    const { fixture, maps } = fixtureFromStore({ ...state, userShiftData: state.userShiftData.map((u) => ({ ...u, constraints: [] })) }, SUNDAY_NOON);
    expect(fixture.shifts.map((s) => s.start)).toEqual(["00:00", "06:00", "12:00", "18:00"]);
    expect(fixture.shifts[0].label).toBe("night");
    expect(fixture.assignments).toEqual([{ post: "post_gate", day: "sunday", shift: "00:00", person: "u_noa" }]);
    expect(maps.hourOf("sunday", "00:00")).toBe("d0-h3");
  });
});

describe("fixtureFromStore: 24-hour roster", () => {
  it("is exactly the fixture the recorded 24-hour responses were made on", () => {
    expect(fixtureFromStore(roster24(), SUNDAY_NOON).fixture).toEqual(PLANNED_24H);
  });

  it("has no days and no start date; cells map back to hour ids", () => {
    const state = seedState24();
    const { fixture, maps } = fixtureFromStore(state, SUNDAY_NOON);
    expect(fixture.mode).toBe("24h");
    expect(fixture.start_date).toBeNull();
    expect(maps.days).toEqual([null]);
    for (const hour of state.rosters[0].hours) {
      const cell = maps.cellOf(hour.id)!;
      expect(cell.day).toBeNull();
      expect(maps.hourOf(null, cell.shift)).toBe(hour.id);
      // a weekday means nothing on a 24-hour roster: it is ignored
      expect(maps.hourOf("monday", cell.shift)).toBe(hour.id);
    }
  });

  it("lists assignments and closed cells with day null", () => {
    const state = seedState24();
    const roster = state.rosters[0];
    roster.assignments[1][0] = "u_daniel";
    state.userShiftData[0].constraints[2][1] = { ...state.userShiftData[0].constraints[2][1], availability: false };
    const { fixture } = fixtureFromStore(state, SUNDAY_NOON);
    expect(fixture.assignments).toEqual([{ post: "post_tower", day: null, shift: roster.hours[0].value, person: "u_daniel" }]);
    expect(fixture.unavailable).toEqual([{ person: "u_noa", post: "post_kitchen", day: null, shift: roster.hours[1].value }]);
  });
});

describe("fixtureFromStore: empty rosters", () => {
  const empty = (): ShiftState => {
    const s = seedState7d();
    const roster = createEmptyRoster("blank", "roster-blank");
    return { ...s, rosters: [roster], activeRosterId: roster.id, userShiftData: [] };
  };

  it("a roster without hours, people or posts is not usable, but still a valid fixture", () => {
    const { fixture, maps } = fixtureFromStore(empty(), SUNDAY_NOON);
    expect(maps.usable).toBe(false);
    expect(fixture.mode).toBe("24h");
    expect(fixture.shifts.length).toBeGreaterThan(0);
    expect(fixture.shifts.map((s) => s.start)).toEqual([...fixture.shifts.map((s) => s.start)].sort());
    expect(fixture.people).toEqual([]);
    expect(fixture.posts).toEqual([]);
  });

  it("a roster with no people is not usable", () => {
    expect(fixtureFromStore({ ...seedState7d(), userShiftData: [] }, SUNDAY_NOON).maps.usable).toBe(false);
  });
});

describe("fixtureFromStore: the operating day (open)", () => {
  /** A 24-hour roster whose hours the app lists in this order, closing at `endTime`. */
  const withHours = (times: string[], endTime: string): ShiftState => {
    const state = seedState24();
    const roster = state.rosters[0];
    roster.startTime = times[0];
    roster.endTime = endTime;
    roster.hours = times.map((t, i) => ({ id: `h${i}`, value: t }));
    roster.assignments = roster.posts.map(() => roster.hours.map(() => null));
    return { ...state, userShiftData: state.userShiftData.map((u) => ({ ...u, constraints: [] })) };
  };

  it("an overnight roster (18:00, 22:00, 02:00, ends 06:00) opens at 18:00; shifts stay in clock order", () => {
    const { fixture } = fixtureFromStore(withHours(["18:00", "22:00", "02:00"], "06:00"), SUNDAY_NOON);
    expect(fixture.shifts.map((s) => s.start)).toEqual(["02:00", "18:00", "22:00"]);
    expect(fixture.open).toBe("18:00");
    expect(fixture.close).toBe("06:00");
  });

  it("a normal day opens at its first start", () => {
    const { fixture } = fixtureFromStore(withHours(["08:00", "10:30", "13:00", "15:30"], "18:00"), SUNDAY_NOON);
    expect(fixture.open).toBe("08:00");
    expect(fixture.close).toBe("18:00");
    expect(fixtureFromStore(seedState7d(), SUNDAY_NOON).fixture.open).toBe("06:00");
  });

  it("a roster whose end time is its first start (a whole day) still opens there", () => {
    const { fixture } = fixtureFromStore(seedState24(), SUNDAY_NOON);
    expect(fixture.open).toBe("06:00");
    expect(fixture.close).toBe("06:00");
  });

  it("a roster with no end time opens at its first start, with no close", () => {
    const { fixture } = fixtureFromStore(withHours(["20:00", "00:00", "04:00"], ""), SUNDAY_NOON);
    expect(fixture.close).toBeUndefined();
    expect(fixture.open).toBe("20:00");
  });

  it("leaves open out when the closing time does not fit the hours, so the fixture stays valid", () => {
    // hours edited apart from the closing time: 14:00 comes after the 12:00 close
    const { fixture } = fixtureFromStore(withHours(["08:00", "14:00"], "12:00"), SUNDAY_NOON);
    expect(fixture.close).toBe("12:00");
    expect(fixture.open).toBeUndefined();
  });

  it("openFitsClose follows the planner's rule", () => {
    expect(openFitsClose(["08:00", "14:00"], "08:00", "18:00")).toBe(true);
    expect(openFitsClose(["08:00", "14:00"], "08:00", "08:00")).toBe(true);
    expect(openFitsClose(["08:00", "14:00"], "08:00", undefined)).toBe(true);
    expect(openFitsClose(["08:00", "14:00"], "08:00", "14:00")).toBe(false);
    expect(openFitsClose(["08:00", "14:00"], "08:00", "10:00")).toBe(false);
    expect(openFitsClose(["02:00", "18:00", "22:00"], "18:00", "06:00")).toBe(true);
    expect(openFitsClose(["02:00", "18:00", "22:00"], "18:00", "20:00")).toBe(false);
  });
});
