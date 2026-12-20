// Opening, loading or pulling a roster must never re-cut its shifts (which clears every assignment of it).
import { readFileSync } from "fs";
import { resolve } from "path";
import { shouldAutoApplyLevel, levelAutoApplyDecision, rosterHasAssignments } from "../useLevels";
import type { ShiftLevel } from "../../service/shiftLevels";
import { switchRosterState } from "../../service/rosterTransitions";
import { applyEffect, judgeOpen, solveOpen, teamState } from "../../service/driveSync/__fixtures__/state";
import type { ShiftState } from "../../stores/shiftStore";

const level3: ShiftLevel = {
  shifts: 3,
  duration: 4,
  feasible: true,
  neededSlots: 3,
  availableSlots: 6,
  shiftsPerWorker: 2,
  workHours: 8,
  restBetween: 4,
};

const src = readFileSync(resolve(__dirname, "../useLevels.ts"), "utf-8");

/** What the effect's first check decides for the open roster (selected level: 3). */
function wouldRecut(s: ShiftState): boolean {
  const r = s.rosters.find((x) => x.id === s.activeRosterId)!;
  return shouldAutoApplyLevel(level3, r.posts.length, s.userShiftData.length, r.hours.length, s.optimizationSignature ?? null, r.scheduleMode);
}

/** The whole gate, as the effect runs it. */
function gate(s: ShiftState, userAskedRosterId: string | null): boolean {
  const r = s.rosters.find((x) => x.id === s.activeRosterId)!;
  return levelAutoApplyDecision({
    wouldApply: wouldRecut(s),
    hasAssignments: rosterHasAssignments(r.assignments),
    rosterId: s.activeRosterId,
    userAskedRosterId,
  });
}

describe("the bug as it was (one global signature, no gate)", () => {
  it("solve A (3 shifts), open B (4 shifts, assigned): the signature is cleared and B's shifts are re-cut", () => {
    let s = solveOpen(teamState()); // A: 3 shifts, solved; B: 4 shifts with hand assignments
    expect(wouldRecut(s)).toBe(false);
    // the old switch kept A's signature; the optimisation effect judged it against B and cleared it
    s = applyEffect({ ...switchRosterState(s, "rb"), optimizationSignature: s.optimizationSignature });
    expect(s.optimizationSignature).toBeNull();
    // ...and nothing protected B any more: its 4 shifts differ from the shared selected level (3)
    expect(wouldRecut(s)).toBe(true);
    // which is the effect's write: new hours and every assignment of the roster set to null
    expect(src).toContain("const clearedAssignments = (roster.posts || []).map(() => newHours.map(() => null));");
    expect(src).toMatch(/hours: newHours,\s+assignments: clearedAssignments,/);
  });

  it("even with per-roster signatures, an unsolved roster with other shift counts would pass the first check", () => {
    const s = switchRosterState(solveOpen(teamState()), "rb");
    expect(judgeOpen(s)).toBe("unsolved");
    expect(wouldRecut(s)).toBe(true);
  });
});

describe("levelAutoApplyDecision (the gate)", () => {
  it("opening another roster with assignments never re-cuts it, nor does its signature being cleared afterwards", () => {
    const s = switchRosterState(solveOpen(teamState()), "rb");
    expect(gate(s, null)).toBe(false);
    expect(gate(applyEffect({ ...s, optimizationSignature: null }), null)).toBe(false);
  });

  it("a level chosen for another roster does not allow it", () => {
    const s = switchRosterState(solveOpen(teamState()), "rb");
    expect(gate(s, "ra")).toBe(false);
  });

  it("an empty roster is still cut when opened (nothing to lose)", () => {
    const s = switchRosterState(teamState(), "rb");
    const empty = { ...s, rosters: s.rosters.map((r) => (r.id === "rb" ? { ...r, assignments: [[null, null, null, null]] } : r)) };
    expect(gate(empty, null)).toBe(true);
  });

  it("the user choosing a level for the open roster re-cuts it even when assigned", () => {
    const s = switchRosterState(solveOpen(teamState()), "rb");
    expect(gate(s, "rb")).toBe(true);
  });

  it("nothing to apply: never", () => {
    expect(levelAutoApplyDecision({ wouldApply: false, hasAssignments: false, rosterId: "ra", userAskedRosterId: "ra" })).toBe(false);
  });

  it("rosterHasAssignments", () => {
    expect(rosterHasAssignments(undefined)).toBe(false);
    expect(rosterHasAssignments([[null, null], []])).toBe(false);
    expect(rosterHasAssignments([[null, "u1"]])).toBe(true);
  });

  it("the effect uses the gate, keyed on the open roster, re-checks inside the update, and setLevel records the request", () => {
    expect(src).toContain("const apply = levelAutoApplyDecision({");
    expect(src).toContain("requestLevelCut(recoilStateValue.activeRosterId);");
    expect(src).toContain("recoilStateValue.activeRosterId, selectedLevel?.shifts, posts, staff, startTime, endTime, recoilStateValue.optimizationSignature]");
    expect(src).toMatch(/if \(activeRosterId !== rosterId \|\| \(rosterHasAssignments\(roster\.assignments\)/);
  });
});
