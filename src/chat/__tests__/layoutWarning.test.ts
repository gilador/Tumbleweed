/**
 * The re-cut prediction against the app's own rules: useShiftOptimization clears the optimisation
 * signature when (with assignments on the active roster) its inputs change, and useLevels then re-cuts
 * a 24-hour roster whose hour count differs from the selected level.
 */
import { SUNDAY_NOON, seedState24, seedState7d } from "../__fixtures__/state";
import { applyChanges } from "../applyCard";
import { buildCard, type BuildResult } from "../buildCard";
import { optimizationSignatureOf, willRecutShifts } from "../layoutWarning";
import { viewOf } from "../storeView";
import type { Card, StoreChange } from "../types";
import { resolveCommand } from "../../harness/command";
import { englishPack } from "../../harness/lang/en";
import { computeLevels } from "../../service/shiftLevels";
import { generateDynamicHours } from "../../service/shiftManagerUtils";
import type { ShiftState } from "../../stores/shiftStore";

type Built = BuildResult & { card: Card };

function build(text: string, state: ShiftState): Built {
  const view = viewOf(state, SUNDAY_NOON);
  const res = resolveCommand(text, view.gaz, englishPack, { today: view.today ?? undefined });
  let n = 0;
  return buildCard({ ops: res.ops, text, state, view, newId: () => `id${++n}` }) as Built;
}

const WARNING = "This changes the shift layout: all assignments will be cleared, and availability marks may no longer line up with the new shifts.";
const RECUT_REFUSAL = "That change re-cuts the shifts and clears all assignments. Send the assignment as a separate command afterwards.";

/** The level the app selects (hooks/useLevels.ts): the chosen count if feasible, else the middle feasible level. */
function selected(state: ShiftState): number {
  const feasible = computeLevels(24, state.rosters[0].posts.length, state.userShiftData.length).filter((l) => l.feasible);
  return (feasible.find((l) => l.shifts === state.selectedShiftCount) ?? feasible[Math.floor(feasible.length / 2)]).shifts;
}

/** The 24-hour seed with Noa on gate in the first shift, optimised (signature as the app saves it). */
function optimised24(opts: { assigned?: boolean } = {}): ShiftState {
  const state = seedState24();
  if (opts.assigned !== false) state.rosters[0].assignments[0][0] = "u_noa";
  return { ...state, optimizationSignature: optimizationSignatureOf(state) };
}

/** An optimised 24-hour roster whose hour count is not the level the app selects (it stays only while the signature holds). */
function optimisedOffLevel(opts: { assigned?: boolean } = {}): ShiftState {
  const state = seedState24();
  const roster = state.rosters[0];
  // four shifts (morning, noon, evening, night) where the app selects three
  roster.hours = generateDynamicHours("06:00", "06:00", roster.posts.length, state.userShiftData.length, 4);
  roster.assignments = roster.posts.map(() => roster.hours.map(() => null));
  state.userShiftData = state.userShiftData.map((u) => ({
    ...u,
    constraints: roster.posts.map((p) => roster.hours.map((h) => ({ postID: p.id, hourID: h.id, availability: true }))),
  }));
  if (opts.assigned !== false) {
    roster.assignments[0][0] = "u_noa";
    roster.assignments[1][1] = "u_daniel";
  }
  return { ...state, optimizationSignature: optimizationSignatureOf(state) };
}

const removePeople = (...ids: string[]): StoreChange[] => ids.map((userId) => ({ kind: "remove_person", userId }));
const addPosts = (state: ShiftState, ...names: string[]): StoreChange[] =>
  names.map((name) => ({ kind: "add_post", rosterId: state.activeRosterId, postId: `post-${name}`, name }));

describe("willRecutShifts mirrors the app's re-cut", () => {
  beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it("the seed is settled: its hours are the level the app selects", () => {
    expect(seedState24().rosters[0].hours).toHaveLength(selected(seedState24()));
    expect(selected(seedState24())).toBe(3);
    expect(computeLevels(24, 3, 6).find((l) => l.shifts === 4)?.feasible).toBe(true);
    expect(optimisedOffLevel().rosters[0].hours).toHaveLength(4);
  });

  it.each([
    ["people -2", () => removePeople("u_dawn", "u_eve")],
    ["posts +2", (s: ShiftState) => addPosts(s, "parking", "lobby")],
  ])("%s re-cuts the 24-hour seed with and without an optimisation signature", (_, changes) => {
    const plain = seedState24();
    plain.rosters[0].assignments[0][0] = "u_noa";
    expect(willRecutShifts(plain, changes(plain))).toBe(true);
    const opt = optimised24();
    expect(opt.optimizationSignature).toBeTruthy();
    expect(willRecutShifts(opt, changes(opt))).toBe(true);
  });

  it("an optimised roster with no assignments keeps its signature, so it does not re-cut", () => {
    const opt = optimised24({ assigned: false });
    expect(willRecutShifts(opt, removePeople("u_dawn", "u_eve"))).toBe(false);
  });

  it("a rule-only card on an optimised off-level roster: warning (the rule clears the signature)", () => {
    const b = build("Noa can't work nights", optimisedOffLevel());
    expect(b.type).toBe("card");
    expect(b.card.rows[b.card.rows.length - 1]).toMatchObject({ tone: "warning", text: WARNING, changes: [] });
  });

  it("the same rule with no assignments on the roster: no warning (the app keeps the signature)", () => {
    const b = build("Noa can't work nights", optimisedOffLevel({ assigned: false }));
    expect(b.card.rows.some((r) => r.tone === "warning")).toBe(false);
  });

  it("a rule on an optimised roster already at its level: no warning", () => {
    const b = build("Noa can't work nights", optimised24());
    expect(b.card.rows.some((r) => r.tone === "warning")).toBe(false);
  });

  it("an assignment on an optimised off-level roster leaves the signature: no warning, card shown", () => {
    const b = build("put Daniel on tower tonight", optimisedOffLevel());
    expect(b.type).toBe("card");
    expect(b.card.rows.some((r) => r.tone === "warning")).toBe(false);
  });

  it("7-day rosters never re-cut", () => {
    const week = seedState7d({ assign: [["Noa", "gate", 0, "06:00"]] });
    const opt = { ...week, optimizationSignature: optimizationSignatureOf(week) };
    expect(willRecutShifts(opt, removePeople("u_dawn", "u_eve", "u_noa"))).toBe(false);
    expect(willRecutShifts(week, addPosts(week, "a", "b", "c", "d"))).toBe(false);
  });
});

describe("a card that re-cuts the shifts", () => {
  beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it("with an assignment row is refused", () => {
    expect(build("Noa can't work nights and put Daniel on tower tonight", optimisedOffLevel())).toEqual({
      type: "refused",
      code: "unsupported",
      text: RECUT_REFUSAL,
    });
  });

  it("add Ben and put Ben on gate: refused where one more person re-cuts", () => {
    // 5 people cannot staff 3 posts in 3 shifts (two crews of 3), so the app settles on another level; with 6 it selects 3
    const state = seedState24({ people: 5 });
    const roster = state.rosters[0];
    roster.hours = generateDynamicHours("06:00", "06:00", roster.posts.length, 5, selected(state));
    roster.assignments = roster.posts.map(() => roster.hours.map(() => null));
    expect(roster.hours).not.toHaveLength(3);
    const shift = viewOf(state, SUNDAY_NOON).gaz.slots[0].label;
    expect(build(`add Ben and put Ben on gate ${shift}`, state)).toEqual({ type: "refused", code: "unsupported", text: RECUT_REFUSAL });
    expect(build("add Ben", state).card.rows.map((r) => r.text)).toEqual(["Add person: Ben", WARNING]);
  });

  it("with an unassign row is refused", () => {
    expect(build("Noa can't work nights and take Noa off gate", optimisedOffLevel())).toMatchObject({ type: "refused", code: "unsupported", text: RECUT_REFUSAL });
  });

  it("taking off the last assignment leaves no assignment, so the app keeps the signature: no re-cut, card shown", () => {
    const state = optimisedOffLevel();
    state.rosters[0].assignments[1][1] = null;
    const opt = { ...state, optimizationSignature: optimizationSignatureOf(state) };
    const b = build("Noa can't work nights and take Noa off gate", opt);
    expect(b.type).toBe("card");
    expect(b.card.rows.some((r) => r.tone === "warning")).toBe(false);
  });

  it("with only people, posts and rules is shown with the warning last", () => {
    const state = optimised24();
    const b = build("add post parking and add post lobby", state);
    expect(b.type).toBe("card");
    expect(b.card.rows.map((r) => r.text)).toEqual(["Add post: parking", "Add post: lobby", WARNING]);
    const after = applyChanges(state, b.card.rows.flatMap((r) => r.changes));
    expect(after.rosters[0].posts).toHaveLength(5);
  });
});

describe("a roster already out of step with its saved optimisation", () => {
  beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  const OUT_OF_DATE =
    "This roster's shifts are out of date, so any assignment would re-cut them and clear all assignments. Optimize the roster first, then send this again.";
  const applyText = (state: ShiftState, text: string) => {
    const b = build(text, state);
    expect(b.type).toBe("card");
    return applyChanges(state, b.card.rows.flatMap((r) => r.changes));
  };

  /** Optimised 24-hour roster, Noa taken off the gate (no assignment left, signature kept), then two people removed. */
  const outOfStep = () => applyText(applyText(optimised24(), "take Noa off the gate"), "remove Dawn and remove Eve");

  it("an assignment-only card is refused with advice that leads somewhere", () => {
    const state = outOfStep();
    expect(state.optimizationSignature).toBeTruthy();
    expect(state.optimizationSignature).not.toBe(optimizationSignatureOf(state));
    const shift = viewOf(state, SUNDAY_NOON).gaz.slots[0].label;
    expect(build(`put Daniel on tower ${shift}`, state)).toEqual({ type: "refused", code: "unsupported", text: OUT_OF_DATE });
  });

  it("a card that also changes availability keeps the original refusal", () => {
    const state = outOfStep();
    const shift = viewOf(state, SUNDAY_NOON).gaz.slots[0].label;
    expect(build(`Noa can't work nights and put Daniel on tower ${shift}`, state)).toEqual({ type: "refused", code: "unsupported", text: RECUT_REFUSAL });
  });
});
