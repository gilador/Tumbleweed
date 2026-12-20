// Each roster keeps its own "solved" signature: opening another roster neither clears nor borrows it.
import { switchRosterState, removeRosterState, rostersWithOwnSignatures } from "../rosterTransitions";
import { hydrateSavedShiftState } from "../hydrateShiftState";
import { mergeFiles, splitState } from "../driveSync/files";
import type { ShiftState } from "../../stores/shiftStore";
import { applyEffect, judgeOpen, persisted, solveOpen, teamState } from "../driveSync/__fixtures__/state";

/** Opening a roster, then the optimisation effect running on what is shown. */
const open = (s: ShiftState, id: string) => applyEffect(switchRosterState(s, id));

/** Saved locally and loaded again (the app's load path). */
function reload(s: ShiftState): ShiftState {
  const saved = JSON.parse(JSON.stringify(persisted(s)));
  return { ...s, ...hydrateSavedShiftState(saved, []), syncStatus: "idle" };
}

describe("per-roster solved signature", () => {
  it("solve A, open B, back to A: A is still optimal", () => {
    let s = solveOpen(teamState());
    expect(judgeOpen(s)).toBe("optimal");
    s = open(s, "rb");
    expect(judgeOpen(s)).toBe("unsolved"); // B never solved: nothing borrowed from A
    expect(s.rosters.find((r) => r.id === "ra")!.optimizationSignature).toBeTruthy(); // parked
    s = open(s, "ra");
    expect(judgeOpen(s)).toBe("optimal");
    expect(s.rosters.find((r) => r.id === "ra")!.optimizationSignature).toBeUndefined(); // the open roster carries none
  });

  it("solve both: switching back and forth keeps both optimal, also after a reload and a Drive round trip", () => {
    let s = solveOpen(teamState());
    s = solveOpen(open(s, "rb"));
    for (let i = 0; i < 3; i++) {
      s = open(s, "ra");
      expect(judgeOpen(s)).toBe("optimal");
      s = open(s, "rb");
      expect(judgeOpen(s)).toBe("optimal");
    }
    // persist + hydrate
    s = reload(s);
    expect(judgeOpen(s)).toBe("optimal");
    s = open(s, "ra");
    expect(judgeOpen(s)).toBe("optimal");
    // through the Drive files (another device opening it, with roster B open there)
    const files = splitState(persisted(s));
    let other: ShiftState = { ...teamState(), ...mergeFiles(files.team, files.rosters, "rb"), syncStatus: "idle" };
    other = reload(other);
    expect(other.activeRosterId).toBe("rb");
    expect(judgeOpen(other)).toBe("optimal");
    expect(judgeOpen(open(other, "ra"))).toBe("optimal");
  });

  it("editing A's availability clears only A's signature", () => {
    let s = solveOpen(teamState());
    s = solveOpen(open(s, "rb"));
    s = open(s, "ra");
    // Alice becomes unavailable somewhere in A (as useUserHandlers.updateUserConstraints writes it)
    s = {
      ...s,
      userShiftData: s.userShiftData.map((u) => {
        if (u.user.id !== "u1") return u;
        const g = u.constraints.map((row) => row.map((c) => ({ ...c, availability: false })));
        return { ...u, constraints: g, constraintsByRoster: { ...u.constraintsByRoster, ra: g } };
      }),
    };
    expect(judgeOpen(s)).toBe("inputs-changed");
    s = applyEffect(s);
    expect(s.optimizationSignature).toBeNull();
    s = open(s, "rb");
    expect(judgeOpen(s)).toBe("optimal");
    s = open(s, "ra");
    expect(judgeOpen(s)).toBe("unsolved");
  });

  it("a hand change to A's cells keeps A's signature (not optimal, still protected), B unaffected", () => {
    let s = solveOpen(teamState());
    s = { ...s, rosters: s.rosters.map((r) => (r.id === "ra" ? { ...r, assignments: [["u3", "u2", "u3"], ["u2", "u3", "u1"]] } : r)) };
    expect(judgeOpen(s)).toBe("hand-changed");
    s = open(open(s, "rb"), "ra");
    expect(judgeOpen(s)).toBe("hand-changed");
  });

  it("removing the open roster opens the next one with its own signature", () => {
    let s = solveOpen(teamState());
    s = solveOpen(open(s, "rb"));
    s = open(s, "ra");
    const sigB = s.rosters.find((r) => r.id === "rb")!.optimizationSignature;
    s = removeRosterState(s, "ra");
    expect(s.activeRosterId).toBe("rb");
    expect(s.optimizationSignature).toBe(sigB);
    expect(judgeOpen(s)).toBe("optimal");
    expect(s.rosters[0].optimizationSignature).toBeUndefined();
  });

  it("removing another roster leaves the open roster's signature alone", () => {
    const s = solveOpen(teamState());
    const next = removeRosterState(s, "rb");
    expect(next.optimizationSignature).toBe(s.optimizationSignature);
  });

  it("old saved data (only the global signature) belongs to the roster that was open", () => {
    const s = solveOpen(teamState());
    const old = JSON.parse(JSON.stringify(persisted(s)));
    for (const r of old.rosters) delete r.optimizationSignature;
    const loaded = { ...s, ...hydrateSavedShiftState(old, []) };
    expect(judgeOpen(loaded)).toBe("optimal");
    expect(judgeOpen(open(loaded, "rb"))).toBe("unsolved");
    expect(judgeOpen(open(open(loaded, "rb"), "ra"))).toBe("optimal");
  });

  it("hydration ignores a parked signature on the open roster when the global one is set", () => {
    const s = solveOpen(teamState());
    const saved = JSON.parse(JSON.stringify(persisted(s)));
    saved.rosters[0].optimizationSignature = "stale";
    const h = hydrateSavedShiftState(saved, []);
    expect(h.optimizationSignature).toBe(s.optimizationSignature);
    expect("optimizationSignature" in h.rosters[0]).toBe(false);
  });

  it("rostersWithOwnSignatures puts the global signature on the open roster", () => {
    let s = solveOpen(teamState());
    s = open(s, "rb");
    const own = rostersWithOwnSignatures(s);
    expect(own.find((r) => r.id === "rb")!.optimizationSignature).toBeNull();
    expect(own.find((r) => r.id === "ra")!.optimizationSignature).toBeTruthy();
  });

  it("before this change (one global signature, kept on a switch) the switch cleared A's", () => {
    // What the app did: switchRosterState left the global signature as it was.
    const oldSwitch = (s: ShiftState, id: string) => applyEffect({ ...switchRosterState(s, id), optimizationSignature: s.optimizationSignature });
    let s = solveOpen(teamState());
    s = oldSwitch(s, "rb");
    expect(s.optimizationSignature).toBeNull(); // judged against B: "inputs changed", cleared
    s = oldSwitch(s, "ra");
    expect(judgeOpen(s)).toBe("unsolved");
  });
});
