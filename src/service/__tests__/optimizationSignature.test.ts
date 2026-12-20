import { readFileSync } from "fs";
import { resolve } from "path";
import { buildOptimizationSignature, signatureInputsPart, type OptimizationSignatureInput } from "../optimizationSignature";
import { optimizationSignatureOf } from "../../chat/layoutWarning";
import type { ShiftState } from "../../stores/shiftStore";

const base: OptimizationSignatureInput = {
  userShiftData: [],
  posts: [{ id: "p0", value: "Gate" }],
  hours: [{ id: "h0", value: "08:00" }, { id: "h1", value: "12:00" }],
  startTime: "08:00",
  endTime: "16:00",
  selectedShiftCount: 2,
  assignments: [["ann", "bob"]],
  customCellDisplayNames: {},
};

describe("the optimisation signature covers the assignments", () => {
  const solved = buildOptimizationSignature(base);

  it("is unchanged while nothing changes", () => {
    expect(buildOptimizationSignature({ ...base, assignments: [["ann", "bob"]] })).toBe(solved);
  });

  it("changes when a person is reassigned or removed by hand", () => {
    expect(buildOptimizationSignature({ ...base, assignments: [["bob", "bob"]] })).not.toBe(solved);
    expect(buildOptimizationSignature({ ...base, assignments: [[null, "bob"]] })).not.toBe(solved);
  });

  it("changes when a cell is cleared through its display name", () => {
    expect(buildOptimizationSignature({ ...base, customCellDisplayNames: { "0-0": "" } })).not.toBe(solved);
  });

  it("matches again once the solver's result is back", () => {
    const edited = buildOptimizationSignature({ ...base, assignments: [[null, "bob"]] });
    expect(edited).not.toBe(solved);
    expect(buildOptimizationSignature({ ...base, assignments: [["ann", "bob"]] })).toBe(solved);
  });

  it("a hand edit keeps the inputs part; an input change does not", () => {
    const edited = buildOptimizationSignature({ ...base, assignments: [[null, "bob"]] });
    expect(signatureInputsPart(edited)).toBe(signatureInputsPart(solved));
    const moreShifts = buildOptimizationSignature({ ...base, selectedShiftCount: 3 });
    expect(signatureInputsPart(moreShifts)).not.toBe(signatureInputsPart(solved));
    expect(signatureInputsPart(null)).toBeNull();
    expect(signatureInputsPart("not json")).toBeNull();
  });

  it("the chat's mirror (layoutWarning) builds the same string", () => {
    const state = {
      rosters: [
        {
          id: "r1",
          name: "",
          posts: base.posts,
          hours: base.hours,
          assignments: base.assignments,
          manuallyEditedSlots: {},
          customCellDisplayNames: {},
          scheduleMode: "24h",
          startTime: base.startTime,
          endTime: base.endTime,
          startDate: null,
          cachedWeeklyState: null,
        },
      ],
      activeRosterId: "r1",
      userShiftData: [],
      hasInitialized: true,
      selectedShiftCount: 2,
      syncStatus: "idle",
    } as unknown as ShiftState;
    expect(optimizationSignatureOf(state)).toBe(solved);
  });
});

describe("useShiftOptimization saves and checks the same shape (source)", () => {
  const src = readFileSync(resolve(__dirname, "../../hooks/useShiftOptimization.ts"), "utf8");

  // The check itself is service/optimizeStatus (deriveOptimizeStatus), fed by the hook.
  const status = readFileSync(resolve(__dirname, "../optimizeStatus.ts"), "utf8");

  it("checks against the active roster's assignments and name overrides", () => {
    const check = status.slice(status.indexOf("const currentSignature = buildOptimizationSignature("));
    expect(check).toMatch(/assignments: roster\.assignments,\s*customCellDisplayNames: roster\.customCellDisplayNames \?\? \{\},/);
    expect(src).toMatch(/assignments: activeRoster\.assignments,\s*customCellDisplayNames: activeRoster\.customCellDisplayNames,/);
  });

  it("saves the signature from the solved roster, so a solve ends in the optimal state", () => {
    // behaviour: service/__tests__/findScheduleRun.test.ts ("a reload of the solved roster reads as optimal")
    const run = readFileSync(resolve(__dirname, "../findScheduleRun.ts"), "utf8");
    // built from the solved roster, then saved as that roster's own (global, or parked when another tab is open)
    expect(run).toMatch(/const signature = buildOptimizationSignature\(\{[\s\S]*?assignments: solved\.assignments,\s*customCellDisplayNames: solved\.customCellDisplayNames \?\? \{\},\s*rosterId,[\s\S]*?withSignature\(next, rosterId, signature\)/);
  });

  it("re-runs the check when a name override changes", () => {
    expect(src).toContain("activeRoster.customCellDisplayNames,\n      recoilState.userShiftData,");
  });
});
