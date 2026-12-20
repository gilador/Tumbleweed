import { SUNDAY_NOON, seedState24, seedState7d } from "../__fixtures__/state";
import { fingerprint, gridOf, viewOf } from "../storeView";
import type { ShiftState } from "../../stores/shiftStore";

function setAvail(state: ShiftState, userId: string, where: (p: number, h: number, hourValue: string) => boolean, available: boolean): ShiftState {
  const roster = state.rosters[0];
  return {
    ...state,
    userShiftData: state.userShiftData.map((u) =>
      u.user.id !== userId
        ? u
        : { ...u, constraints: u.constraints.map((row, p) => row.map((c, h) => (where(p, h, roster.hours[h].value) ? { ...c, availability: available } : c))) },
    ),
  };
}

describe("storeView", () => {
  beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it("labels the seed's shifts morning, afternoon, night", () => {
    const { gaz } = viewOf(seedState7d(), SUNDAY_NOON);
    expect(gaz.slots.map((s) => [s.start, s.label])).toEqual([["06:00", "morning"], ["14:00", "afternoon"], ["22:00", "night"]]);
    expect(gaz.hasDates).toBe(true);
  });

  it("today is Sunday inside the roster week and null outside it", () => {
    expect(viewOf(seedState7d(), SUNDAY_NOON).today).toBe(0);
    expect(viewOf(seedState7d(), new Date("2026-12-20T12:00:00")).today).toBeNull();
    expect(viewOf(seedState24(), SUNDAY_NOON).today).toBeNull();
  });

  it("reads a whole post row marked unavailable back as a post rule", () => {
    const s = setAvail(seedState7d(), "u_noa", (p) => p === 2, false);
    const c = viewOf(s, SUNDAY_NOON).gaz.constraints;
    expect(c).toEqual([{ id: "grid:u_noa:post_deny:post_kitchen", personId: "u_noa", kind: "post_deny", postIds: ["post_kitchen"] }]);
  });

  it("reads a whole day marked unavailable on every post back as a time rule", () => {
    const s = setAvail(seedState7d(), "u_daniel", (_p, _h, v) => v.startsWith("5·"), false);
    const c = viewOf(s, SUNDAY_NOON).gaz.constraints;
    expect(c).toEqual([{ id: "grid:u_daniel:unavailable:day5", personId: "u_daniel", kind: "unavailable", postIds: [], day: 5 }]);
  });

  it("reads one shift unavailable on every post and day back as a shift rule", () => {
    const s = setAvail(seedState7d(), "u_eve", (_p, _h, v) => v.endsWith("·22:00"), false);
    const c = viewOf(s, SUNDAY_NOON).gaz.constraints;
    expect(c).toEqual([{ id: "grid:u_eve:unavailable:slot@22:00", personId: "u_eve", kind: "unavailable", postIds: [], slotId: "slot@22:00" }]);
  });

  it("treats an empty or ragged grid as fully available", () => {
    const state = seedState7d();
    const empty = { ...state, userShiftData: state.userShiftData.map((u) => ({ ...u, constraints: [] })) };
    const roster = empty.rosters[0];
    const grid = gridOf(empty.userShiftData[0], roster);
    expect(grid).toHaveLength(roster.posts.length);
    expect(grid.every((row) => row.length === roster.hours.length && row.every((c) => c.availability))).toBe(true);
    expect(viewOf(empty, SUNDAY_NOON).gaz.constraints).toEqual([]);
    const ragged = { ...state, userShiftData: state.userShiftData.map((u) => ({ ...u, constraints: [u.constraints[0].slice(0, 2)] })) };
    expect(viewOf(ragged, SUNDAY_NOON).gaz.constraints).toEqual([]);
  });

  it("builds assignments through the seed's assign option", () => {
    const { gaz } = viewOf(seedState7d({ assign: [["Noa", "post_gate", 1, "14:00"]] }), SUNDAY_NOON);
    expect(gaz.assignments).toMatchObject([{ personId: "u_noa", postId: "post_gate", day: 1, slotId: "slot@14:00" }]);
  });

  it("fingerprint ignores syncStatus and changes on any cell edit", () => {
    const s = seedState7d();
    expect(fingerprint({ ...s, syncStatus: "syncing" })).toBe(fingerprint(s));
    expect(fingerprint(setAvail(s, "u_noa", (p, h) => p === 0 && h === 0, false))).not.toBe(fingerprint(s));
    expect(fingerprint(seedState7d({ assign: [["Noa", "gate", 0, "06:00"]] }))).not.toBe(fingerprint(s));
    expect(fingerprint({ ...s, activeRosterId: "other" })).not.toBe(fingerprint(s));
  });
});
