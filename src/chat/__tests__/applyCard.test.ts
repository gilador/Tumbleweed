import { seedState24, seedState7d } from "../__fixtures__/state";
import { BlockedCardError, InvalidChangeError, StaleCardError, applyCard, applyChanges } from "../applyCard";
import { fingerprint, gridOf } from "../storeView";
import type { ShiftState } from "../../stores/shiftStore";
import type { Card, CardRow, StoreChange } from "../types";

const row = (changes: StoreChange[], extra: Partial<CardRow> = {}): CardRow => ({ id: "r", text: "x", tone: "normal", changes, ...extra });
const cardOf = (state: ShiftState, rows: CardRow[]): Card => ({ id: "c", fingerprint: fingerprint(state), sourceText: "", ops: [], rows });
const cardWith = (state: ShiftState, changes: StoreChange[]) => cardOf(state, [row(changes)]);

const active = (s: ShiftState) => s.rosters.find((r) => r.id === s.activeRosterId)!;
const hourId = (s: ShiftState, h: number) => active(s).hours[h].id;
const setCell = (s: ShiftState, post: string, h: number, userId: string | null): StoreChange => ({
  kind: "set_cell", rosterId: s.activeRosterId, postId: post, hourId: hourId(s, h), userId,
});
const user = (s: ShiftState, id: string) => s.userShiftData.find((u) => u.user.id === id)!;

/** 7d roster active, plus the 24h roster as a second roster; every user carries a grid for both. */
function twoRosters(): ShiftState {
  const week = seedState7d();
  const day = seedState24().rosters[0];
  return {
    ...week,
    rosters: [...week.rosters, day],
    userShiftData: week.userShiftData.map((u) => ({
      ...u,
      constraintsByRoster: {
        [week.rosters[0].id]: u.constraints,
        [day.id]: gridOf({ ...u, constraints: [] }, day),
      },
    })),
  };
}

function expectAligned(s: ShiftState) {
  const roster = active(s);
  expect(roster.assignments).toHaveLength(roster.posts.length);
  for (const u of s.userShiftData) {
    for (const grid of [u.constraints, u.constraintsByRoster?.[roster.id]]) {
      expect(grid).toHaveLength(roster.posts.length);
      grid!.forEach((r, i) => expect(r[0].postID).toBe(roster.posts[i].id));
    }
  }
}

describe.each([
  ["7d", seedState7d],
  ["24h", seedState24],
])("applyCard on the %s seed", (_name, seed) => {
  let state: ShiftState;
  beforeEach(() => {
    jest.spyOn(console, "log").mockImplementation(() => {});
    state = seed();
  });
  afterEach(() => jest.restoreAllMocks());

  it("set_cell assigns and records a manual edit", () => {
    const next = applyChanges(state, [setCell(state, "post_tower", 2, "u_noa")]);
    expect(active(next).assignments[1][2]).toBe("u_noa");
    expect(active(next).manuallyEditedSlots["1-2"]).toEqual({ originalUserId: null, currentUserId: "u_noa" });
    expect(active(state).assignments[1][2]).toBeNull();
  });

  it("set_cell back to the original drops the manual edit, and a re-edit keeps the original", () => {
    const a = applyChanges(state, [setCell(state, "post_gate", 0, "u_noa")]);
    const b = applyChanges(a, [setCell(state, "post_gate", 0, "u_eve")]);
    expect(active(b).manuallyEditedSlots["0-0"]).toEqual({ originalUserId: null, currentUserId: "u_eve" });
    const c = applyChanges(b, [setCell(state, "post_gate", 0, null)]);
    expect(active(c).manuallyEditedSlots["0-0"]).toBeUndefined();
  });

  it("set_cell clears a custom display name in that cell", () => {
    const s = { ...state, rosters: [{ ...active(state), customCellDisplayNames: { "0-1": "Guest", "2-2": "Other" } }] };
    const next = applyChanges(s, [setCell(s, "post_gate", 1, "u_noa")]);
    expect(active(next).customCellDisplayNames).toEqual({ "2-2": "Other" });
  });

  it("add_person puts a fully available person first, with a grid for every roster", () => {
    const next = applyChanges(state, [{ kind: "add_person", userId: "u_new", name: "Zed" }]);
    expect(next.userShiftData[0].user).toEqual({ id: "u_new", name: "Zed" });
    expect(next.userShiftData[0].totalAssignments).toBe(0);
    expect(next.userShiftData).toHaveLength(state.userShiftData.length + 1);
    const roster = active(state);
    const u = next.userShiftData[0];
    expect(u.constraints).toHaveLength(roster.posts.length);
    expect(u.constraints.every((r) => r.length === roster.hours.length && r.every((c) => c.availability))).toBe(true);
    expect(Object.keys(u.constraintsByRoster!)).toEqual([roster.id]);
  });

  it("remove_person removes the user only", () => {
    const withCell = applyChanges(state, [setCell(state, "post_gate", 0, "u_noa")]);
    const next = applyChanges(withCell, [{ kind: "remove_person", userId: "u_noa" }]);
    expect(next.userShiftData.map((u) => u.user.id)).not.toContain("u_noa");
    expect(next.userShiftData).toHaveLength(state.userShiftData.length - 1);
    expect(active(next).assignments).toEqual(active(withCell).assignments);
  });

  it("add_post appends the post, its assignment row and every availability row", () => {
    const next = applyChanges(state, [{ kind: "add_post", rosterId: state.activeRosterId, postId: "post_roof", name: "roof" }]);
    expect(active(next).posts.map((p) => p.id)).toEqual(["post_gate", "post_tower", "post_kitchen", "post_roof"]);
    expect(active(next).assignments[3]).toEqual(active(state).hours.map(() => null));
    expectAligned(next);
    expect(user(next, "u_noa").constraints[3].every((c) => c.postID === "post_roof" && c.availability)).toBe(true);
  });

  it("remove_post drops the post, its row and its availability rows", () => {
    const next = applyChanges(state, [{ kind: "remove_post", rosterId: state.activeRosterId, postId: "post_tower" }]);
    expect(active(next).posts.map((p) => p.id)).toEqual(["post_gate", "post_kitchen"]);
    expectAligned(next);
  });

  it("set_availability writes constraints and constraintsByRoster", () => {
    const next = applyChanges(state, [
      { kind: "set_availability", rosterId: state.activeRosterId, userId: "u_eve", postId: "post_tower", hourId: hourId(state, 1), available: false },
    ]);
    const u = user(next, "u_eve");
    expect(u.constraints[1][1].availability).toBe(false);
    expect(u.constraintsByRoster![state.activeRosterId][1][1].availability).toBe(false);
    expect(u.constraints[1][0].availability).toBe(true);
    expect(user(state, "u_eve").constraints[1][1].availability).toBe(true);
  });

  it("clear_cached_weekly nulls the user's cells and drops them from the cache", () => {
    const roster = active(state);
    const cached = {
      hours: roster.hours,
      startDate: "2026-12-06",
      assignments: [["u_noa", "u_eve"], [null, "u_noa"]],
      userShiftData: state.userShiftData.slice(0, 2),
    };
    const s = { ...state, rosters: [{ ...roster, cachedWeeklyState: cached }] };
    const next = applyChanges(s, [{ kind: "clear_cached_weekly", rosterId: roster.id, userId: "u_noa" }]);
    const c = active(next).cachedWeeklyState!;
    expect(c.assignments).toEqual([[null, "u_eve"], [null, null]]);
    expect(c.userShiftData.map((u) => u.user.id)).toEqual(["u_daniel"]);
    expect(active(s).cachedWeeklyState!.assignments[0][0]).toBe("u_noa");
  });

  it("clear_cached_weekly is a no-op without a cache", () => {
    expect(applyChanges(state, [{ kind: "clear_cached_weekly", rosterId: state.activeRosterId, userId: "u_noa" }])).toEqual(state);
  });
});

describe("applyCard", () => {
  let state: ShiftState;
  beforeEach(() => {
    jest.spyOn(console, "log").mockImplementation(() => {});
    state = seedState7d();
  });
  afterEach(() => jest.restoreAllMocks());

  it("applies every row of a fresh card", () => {
    const card = cardOf(state, [row([setCell(state, "post_gate", 0, "u_noa")]), row([setCell(state, "post_tower", 0, "u_eve")])]);
    const next = applyCard(state, card);
    expect(active(next).assignments[0][0]).toBe("u_noa");
    expect(active(next).assignments[1][0]).toBe("u_eve");
  });

  it("a person off from 22:00 and then 4-hour shifts: the night stays blocked, not the afternoon", () => {
    const day = seedState24();
    const rosterId = day.activeRosterId;
    const card = cardOf(day, [
      row(active(day).posts.map((post) => ({ kind: "set_availability", rosterId, userId: "u_eve", postId: post.id, hourId: hourId(day, 2), available: false }))),
      row([{ kind: "set_shift_layout", rosterId, startTime: "06:00", endTime: "06:00", shifts: 6 }]),
    ]);
    const next = applyCard(day, card);
    expect(active(next).hours.map((h) => h.value)).toEqual(["06:00", "10:00", "14:00", "18:00", "22:00", "02:00"]);
    for (const grid of [user(next, "u_eve").constraints, user(next, "u_eve").constraintsByRoster![rosterId]]) {
      expect(grid.map((r) => r.map((c) => c.availability))).toEqual(active(next).posts.map(() => [true, true, true, true, false, false]));
    }
  });

  it("rejects a stale card and leaves the state untouched", () => {
    const card = cardWith(state, [setCell(state, "post_gate", 0, "u_noa")]);
    const edited = applyChanges(state, [setCell(state, "post_tower", 0, "u_eve")]);
    const before = JSON.stringify(edited);
    expect(() => applyCard(edited, card)).toThrow(StaleCardError);
    expect(JSON.stringify(edited)).toBe(before);
  });

  it("rejects a card built before the active roster was switched", () => {
    const two = twoRosters();
    const card = cardWith(two, [setCell(two, "post_gate", 0, "u_noa")]);
    const switched = { ...two, activeRosterId: two.rosters[1].id };
    expect(() => applyCard(switched, card)).toThrow(StaleCardError);
  });

  it("writes nothing when one row is blocked", () => {
    const card = cardOf(state, [row([setCell(state, "post_gate", 0, "u_noa")]), row([], { blocked: "no such shift" })]);
    const before = JSON.stringify(state);
    expect(() => applyCard(state, card)).toThrow(BlockedCardError);
    expect(JSON.stringify(state)).toBe(before);
  });

  it("builds a full grid before writing availability for a user with an empty grid", () => {
    const s = { ...state, userShiftData: state.userShiftData.map((u) => (u.user.id === "u_eve" ? { ...u, constraints: [] } : u)) };
    const next = applyChanges(s, [
      { kind: "set_availability", rosterId: s.activeRosterId, userId: "u_eve", postId: "post_kitchen", hourId: hourId(s, 3), available: false },
    ]);
    const u = user(next, "u_eve");
    const roster = active(next);
    expect(u.constraints).toHaveLength(roster.posts.length);
    expect(u.constraints.every((r) => r.length === roster.hours.length)).toBe(true);
    const denied = u.constraints.flat().filter((c) => !c.availability);
    expect(denied).toEqual([{ postID: "post_kitchen", hourID: hourId(s, 3), availability: false }]);
  });

  // Both this writer and the addPost hook go through service/postRows.ts, which inserts the post
  // and its rows at the same index (the hook at 0, this writer last).
  it("keeps posts, assignment rows and availability rows aligned after add_post then remove_post", () => {
    const rid = state.activeRosterId;
    const added = applyChanges(state, [{ kind: "add_post", rosterId: rid, postId: "post_roof", name: "roof" }]);
    expect(active(added).posts[active(added).posts.length - 1].id).toBe("post_roof");
    expectAligned(added);
    const removed = applyChanges(added, [{ kind: "remove_post", rosterId: rid, postId: "post_tower" }]);
    expect(active(removed).posts.map((p) => p.id)).toEqual(["post_gate", "post_kitchen", "post_roof"]);
    expectAligned(removed);
  });

  it("keeps availability aligned for a roster that is not active", () => {
    const two = twoRosters();
    const dayId = two.rosters[1].id;
    const next = applyChanges(two, [{ kind: "add_post", rosterId: dayId, postId: "post_roof", name: "roof" }]);
    const u = user(next, "u_noa");
    expect(u.constraintsByRoster![dayId]).toHaveLength(4);
    expect(u.constraintsByRoster![dayId][3][0].postID).toBe("post_roof");
    expect(u.constraints).toEqual(user(two, "u_noa").constraints);
  });

  it("add_person gives a grid for every roster", () => {
    const two = twoRosters();
    const next = applyChanges(two, [{ kind: "add_person", userId: "u_new", name: "Zed" }]);
    expect(Object.keys(next.userShiftData[0].constraintsByRoster!).sort()).toEqual(two.rosters.map((r) => r.id).sort());
    expect(next.userShiftData[0].constraints).toEqual(next.userShiftData[0].constraintsByRoster![two.activeRosterId]);
  });

  it("is all-or-nothing: an invalid change in the last row leaves the input state unchanged", () => {
    const card = cardOf(state, [
      row([setCell(state, "post_gate", 0, "u_noa")]),
      row([{ kind: "set_cell", rosterId: state.activeRosterId, postId: "post_nope", hourId: hourId(state, 0), userId: "u_eve" }]),
    ]);
    const before = JSON.stringify(state);
    expect(() => applyCard(state, card)).toThrow(InvalidChangeError);
    expect(JSON.stringify(state)).toBe(before);
  });

  it.each<[string, StoreChange]>([
    ["roster", { kind: "add_post", rosterId: "nope", postId: "p", name: "p" }],
    ["hour", { kind: "set_cell", rosterId: "roster-week", postId: "post_gate", hourId: "nope", userId: null }],
    ["user in a cell", { kind: "set_cell", rosterId: "roster-week", postId: "post_gate", hourId: "h", userId: "ghost" }],
    ["user to remove", { kind: "remove_person", userId: "ghost" }],
    ["post to remove", { kind: "remove_post", rosterId: "roster-week", postId: "nope" }],
    ["user for availability", { kind: "set_availability", rosterId: "roster-week", userId: "ghost", postId: "post_gate", hourId: "h", available: false }],
  ])("rejects a change that names a missing %s", (_n, change) => {
    const fixed = change.kind === "set_cell" || change.kind === "set_availability" ? { ...change, hourId: change.hourId === "h" ? hourId(state, 0) : change.hourId } : change;
    expect(() => applyChanges(state, [fixed])).toThrow(InvalidChangeError);
  });
});
