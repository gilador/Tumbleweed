// Rosters solved at different shift counts keep their assignments across tab switches, a page reload
// and a Drive sync: each roster has its own shift count, and useLevels never re-cuts (which clears
// every assignment) a roster that has assignments unless the user picked a level for it.
import { shouldAutoApplyLevel, levelAutoApplyDecision, rosterHasAssignments, pickSelectedLevel } from "../useLevels";
import { computeLevels, computeOpHours, rosterDays } from "../../service/shiftLevels";
import { hydrateSavedShiftState } from "../../service/hydrateShiftState";
import { switchRosterState } from "../../service/rosterTransitions";
import { applyEffect, grid, judgeOpen, persisted, solveOpen, teamState, POSTS_A, HOURS_A, POSTS_B, HOURS_B } from "../../service/driveSync/__fixtures__/state";
import { Device, FakeDrive } from "../../service/driveSync/__fixtures__/fakeDrive";
import type { ShiftState } from "../../stores/shiftStore";

/** The fixture team with a fourth person, so Kitchen's 3 shifts are feasible. */
function fourStaff(): ShiftState {
  const s = teamState();
  const g = grid(POSTS_A, HOURS_A);
  return {
    ...s,
    userShiftData: [...s.userShiftData, { user: { id: "u4", name: "Dan" }, constraints: g, constraintsByRoster: { ra: g, rb: grid(POSTS_B, HOURS_B) }, totalAssignments: 0 }],
  };
}

const active = (s: ShiftState) => s.rosters.find((r) => r.id === s.activeRosterId)!;

/** useLevels' first check for the open roster (without the assignments gate). */
function wouldCut(s: ShiftState): boolean {
  const r = active(s);
  const staff = s.userShiftData.length;
  const levels = computeLevels(computeOpHours(r.startTime, r.endTime), r.posts.length, staff, { days: rosterDays(r.scheduleMode) });
  return shouldAutoApplyLevel(pickSelectedLevel(levels, s.selectedShiftCount), r.posts.length, staff, r.hours.length, s.optimizationSignature ?? null, r.scheduleMode || "24h");
}

/** What useLevels' effect does for the open roster: true = re-cut (all its assignments cleared). */
function cuts(s: ShiftState, userAskedRosterId: string | null = null): boolean {
  const r = active(s);
  return levelAutoApplyDecision({ wouldApply: wouldCut(s), hasAssignments: rosterHasAssignments(r.assignments), rosterId: s.activeRosterId, userAskedRosterId });
}

/** Opening a roster, then the optimisation effect. */
const open = (s: ShiftState, id: string) => applyEffect(switchRosterState(s, id));

/** Saved locally, then loaded as useShiftManagerInitialization does, then the optimisation effect. */
function reload(s: ShiftState): ShiftState {
  const saved = JSON.parse(JSON.stringify(persisted(s)));
  return applyEffect({ ...s, ...hydrateSavedShiftState(saved, []), hasInitialized: true });
}

/** Solve A at 3 shifts, open B (4 shifts), solve B, back to A. */
function bothSolved(): ShiftState {
  let s = solveOpen(fourStaff());
  s = open(s, "rb");
  expect(s.selectedShiftCount).toBe(4); // B's own count (its hours), not A's 3
  s = solveOpen(s);
  return open(s, "ra");
}

describe("the fixture's levels (what the cases below rely on)", () => {
  const feasible = (opHours: number, posts: number, staff: number) =>
    computeLevels(opHours, posts, staff, { days: 1 }).filter((l) => l.feasible).map((l) => l.shifts);
  it("Kitchen (12h, 2 posts) needs 4 people for 3 shifts; Front desk (16h, 1 post) allows 4 shifts with 3", () => {
    expect(feasible(12, 2, 3)).toEqual([1]);
    expect(feasible(12, 2, 4)).toContain(3);
    expect(feasible(16, 1, 3)).toContain(4);
  });
});

describe("(i) solved at different shift counts: reload on either roster", () => {
  it("back on A: still solved at 3; reload on A and on B: nothing re-cut, both still solved", () => {
    const s = bothSolved();
    expect(s.selectedShiftCount).toBe(3);
    expect(judgeOpen(s)).toBe("optimal");
    expect(cuts(s)).toBe(false);

    const onA = reload(s);
    expect(onA.selectedShiftCount).toBe(3);
    expect(judgeOpen(onA)).toBe("optimal");
    expect(cuts(onA)).toBe(false);
    expect(onA.rosters.map((r) => r.assignments)).toEqual(s.rosters.map((r) => r.assignments));
    expect(judgeOpen(open(onA, "rb"))).toBe("optimal");

    const onB = reload(open(s, "rb"));
    expect(onB.selectedShiftCount).toBe(4);
    expect(judgeOpen(onB)).toBe("optimal");
    expect(cuts(onB)).toBe(false);
    expect(judgeOpen(open(onB, "ra"))).toBe("optimal");
    expect(cuts(open(onB, "ra"))).toBe(false);
  });

  it("only one shared count (older data): reloading on B with A's count is corrected from B's own hours, nothing re-cut", () => {
    const s = open(bothSolved(), "rb");
    const saved = JSON.parse(JSON.stringify(persisted(s)));
    saved.selectedShiftCount = 3; // the count another roster saved under the single shared count
    const loaded = { ...s, ...hydrateSavedShiftState(saved, []), hasInitialized: true };
    expect(loaded.selectedShiftCount).toBe(4);
    expect(cuts(applyEffect(loaded))).toBe(false);
  });
});

describe("(ii) a freshly synced device", () => {
  it("receives each roster's own count and signature: both solved, nothing re-cut, also after a reload", async () => {
    const drive = new FakeDrive();
    await new Device(drive, bothSolved()).sync();
    const fresh = new Device(drive, { ...teamState(), rosters: [{ ...teamState().rosters[0], id: "default-roster", name: "", assignments: [[null, null, null], [null, null, null]] }], activeRosterId: "default-roster", userShiftData: [] } as ShiftState);
    await fresh.sync({ all: "drive", "only-here": "drive" });
    let s = applyEffect(fresh.state);
    s = open(s, "ra");
    expect(s.selectedShiftCount).toBe(3);
    expect(judgeOpen(s)).toBe("optimal");
    expect(cuts(s)).toBe(false);
    s = open(s, "rb");
    expect(s.selectedShiftCount).toBe(4);
    expect(judgeOpen(s)).toBe("optimal");
    expect(cuts(reload(s))).toBe(false);
    expect(judgeOpen(reload(s))).toBe("optimal");
  });
});

describe("(iii) a staff change pulled from Drive", () => {
  it("makes the open roster's level infeasible: its signature goes, but its assignments are never re-cut", async () => {
    const drive = new FakeDrive();
    const d1 = await new Device(drive, bothSolved()).sync();
    const d2 = await new Device(drive, bothSolved()).sync();
    d1.edit((s) => ({ ...s, userShiftData: s.userShiftData.filter((u) => u.user.id !== "u4") }));
    await d1.sync();
    await d2.sync();
    const s = applyEffect(d2.state);
    expect(s.userShiftData).toHaveLength(3);
    expect(s.optimizationSignature).toBeNull(); // inputs changed
    expect(wouldCut(s)).toBe(true); // 3 shifts no longer feasible with 3 people...
    expect(cuts(s)).toBe(false); // ...but the roster has assignments: kept
    expect(cuts(reload(s))).toBe(false);
  });
});

describe("(iv) the legitimate cuts still happen", () => {
  const empty = (s: ShiftState): ShiftState => ({ ...s, rosters: s.rosters.map((r) => (r.id === s.activeRosterId ? { ...r, assignments: r.assignments.map((row) => row.map(() => null)) } : r)) });

  it("first setup: a roster with no assignments is cut to the selected level", () => {
    const s = empty({ ...teamState(), selectedShiftCount: null });
    expect(cuts(s)).toBe(true);
  });

  it("a staff change that makes the level infeasible on a roster with NO assignments", () => {
    const s = empty(fourStaff());
    expect(cuts(s)).toBe(false);
    expect(cuts({ ...s, userShiftData: s.userShiftData.slice(0, 3) })).toBe(true);
  });

  it("the user's own choice of level re-cuts even an assigned roster", () => {
    const s = { ...bothSolved(), selectedShiftCount: 1, optimizationSignature: null };
    expect(cuts(s)).toBe(false);
    expect(cuts(s, "ra")).toBe(true);
    expect(cuts(s, "rb")).toBe(false);
  });
});
