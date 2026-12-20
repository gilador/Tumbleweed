import { SUNDAY_NOON, seedState24, seedState7d } from "../__fixtures__/state";
import { applyChanges } from "../applyCard";
import { buildCard, type BuildResult } from "../buildCard";
import { willRecutShifts } from "../layoutWarning";
import { viewOf } from "../storeView";
import type { Card } from "../types";
import { resolveCommand, type PlannedOp } from "../../harness/command";
import { englishPack } from "../../harness/lang/en";
import { computeLevels } from "../../service/shiftLevels";
import { generateDynamicHours } from "../../service/shiftManagerUtils";
import type { ShiftState } from "../../stores/shiftStore";

type Built = BuildResult & { card: Card };

function buildOps(ops: PlannedOp[], text: string, state: ShiftState): Built {
  let n = 0;
  return buildCard({ ops, text, state, view: viewOf(state, SUNDAY_NOON), newId: () => `id${++n}` }) as Built;
}

function build(text: string, state: ShiftState = seedState7d()): Built {
  const view = viewOf(state, SUNDAY_NOON);
  const res = resolveCommand(text, view.gaz, englishPack, { today: view.today ?? undefined });
  return buildOps(res.ops, text, state);
}

const texts = (b: Built) => b.card.rows.map((r) => r.text);
const changesOf = (b: Built) => b.card.rows.flatMap((r) => r.changes);
const apply = (state: ShiftState, b: Built) => applyChanges(state, changesOf(b));

/** A 24-hour seed with `people` people whose hours already match the level the app selects for them. */
function settled24(people: number): ShiftState {
  const state = seedState24({ people });
  const roster = state.rosters[0];
  const levels = computeLevels(24, roster.posts.length, people);
  const feasible = levels.filter((l) => l.feasible);
  const shifts = (feasible.find((l) => l.shifts === 3) ?? feasible[Math.floor(feasible.length / 2)]).shifts;
  roster.hours = generateDynamicHours("06:00", "06:00", roster.posts.length, people, shifts);
  roster.assignments = roster.posts.map(() => roster.hours.map(() => null));
  return state; // selectedShiftCount stays 3, the seed's choice
}

describe("buildCard: people and posts", () => {
  beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it("add person: one row, a worker id, the parser's casing", () => {
    const b = build("add Zevulun");
    expect(texts(b)).toEqual(["Add person: Zevulun"]);
    expect(b.card.rows[0].changes).toEqual([{ kind: "add_person", userId: "worker-id1", name: "Zevulun" }]);
  });

  it("remove person lists cells in every roster and the saved weekly layout", () => {
    const state = seedState7d({ assign: [["Noa", "gate", 0, "06:00"], ["Daniel", "tower", 0, "06:00"]] });
    const other = seedState24().rosters[0];
    other.name = "Night";
    other.assignments[1][0] = "u_noa";
    other.cachedWeeklyState = { hours: state.rosters[0].hours, assignments: [["u_noa"]], userShiftData: [state.userShiftData[0]], startDate: "2026-12-06" };
    const multi: ShiftState = { ...state, rosters: [...state.rosters, other] };
    const b = build("remove Noa", multi);
    expect(texts(b)).toEqual([
      "Noa off gate, Sunday morning",
      "Night: Noa off tower, morning",
      "Also removed from Night's saved weekly layout",
      "Remove Noa from the roster",
    ]);
    expect(b.card.rows.every((r) => r.tone === "destructive")).toBe(true);
    expect(b.card.rows[3].changes).toEqual([{ kind: "remove_person", userId: "u_noa" }]);
    const next = apply(multi, b);
    expect(next.userShiftData.some((u) => u.user.id === "u_noa")).toBe(false);
    expect(next.rosters[0].assignments.flat()).not.toContain("u_noa");
    expect(next.rosters[1].assignments.flat()).not.toContain("u_noa");
    expect(next.rosters[1].cachedWeeklyState?.assignments.flat()).not.toContain("u_noa");
  });

  it("add X to a known post gives one card: add person, then assign", () => {
    expect(texts(build("add Zevulun to gate sunday morning"))).toEqual(["Add person: Zevulun", "Zevulun → gate, Sunday morning"]);
  });

  it("applying the add-then-assign card puts the new person in the cell", () => {
    const state = seedState7d();
    const b = build("add Zevulun to gate sunday morning", state);
    const next = apply(state, b);
    const id = (b.card.rows[0].changes[0] as { userId: string }).userId;
    const roster = next.rosters[0];
    const h = roster.hours.findIndex((x) => x.value === "0·06:00");
    expect(roster.assignments[0][h]).toBe(id);
    expect(next.userShiftData.find((u) => u.user.id === id)?.user.name).toBe("Zevulun");
  });

  it("add post: one row that promises no position", () => {
    const state = seedState7d();
    const b = build("add a post called roof", state);
    expect(texts(b)).toEqual(["Add post: roof"]);
    expect(apply(state, b).rosters[0].posts.map((p) => p.value)).toContain("roof");
  });

  it("remove post lists the assignments it drops", () => {
    const state = seedState7d({ assign: [["Noa", "gate", 0, "06:00"], ["Daniel", "tower", 0, "06:00"]] });
    const b = build("remove the gate", state);
    expect(texts(b)).toEqual(["Noa off gate, Sunday morning", "Remove post: gate"]);
    expect(b.card.rows.every((r) => r.tone === "destructive")).toBe(true);
    const next = apply(state, b);
    expect(next.rosters[0].posts.map((p) => p.value)).toEqual(["tower", "kitchen"]);
    expect(next.rosters[0].assignments.flat().filter(Boolean)).toEqual(["u_daniel"]);
  });

  it("warns when one more person re-cuts a 24-hour roster", () => {
    // 5 people cannot staff 3 posts in 3 shifts (two crews of 3: needs 6); the app settles on another level
    const state = settled24(5);
    const settledShifts = state.rosters[0].hours.length;
    expect(computeLevels(24, 3, 6).some((l) => l.shifts === 3 && l.feasible)).toBe(true);
    expect(settledShifts).not.toBe(3);
    expect(willRecutShifts(state, [{ kind: "add_person", userId: "worker-x", name: "X" }])).toBe(true);
    expect(willRecutShifts(state, [])).toBe(false);
    const b = build("add Zevulun", state);
    expect(b.card.rows[b.card.rows.length - 1]).toMatchObject({
      tone: "warning",
      text: "This changes the shift layout: all assignments will be cleared, and availability marks may no longer line up with the new shifts.",
      changes: [],
    });
    expect(build("add Zevulun", settled24(6)).card.rows).toHaveLength(1);
  });

  it("no warning in 7-day mode", () => {
    const week = seedState7d();
    const people = (n: number) => Array.from({ length: n }, (_, i) => ({ kind: "add_person" as const, userId: `worker-${i}`, name: `P${i}` }));
    const posts = (n: number) => Array.from({ length: n }, (_, i) => ({ kind: "add_post" as const, rosterId: week.activeRosterId, postId: `post-${i}`, name: `p${i}` }));
    const removed = ["u_noa", "u_daniel", "u_eve"].map((userId) => ({ kind: "remove_person" as const, userId }));
    expect(willRecutShifts(week, people(1))).toBe(false);
    expect(willRecutShifts(week, [...removed, ...posts(5)])).toBe(false);
    expect(texts(build("add Zevulun"))).toEqual(["Add person: Zevulun"]);
  });

  it.each(["add a shift called late night from 23:00 to 03:00", "tower needs 2 people at night"])("%s is not supported", (text) => {
    expect(build(text)).toMatchObject({ type: "refused", code: "unsupported", text: "Named shifts and staffing counts aren't supported yet." });
  });
});
