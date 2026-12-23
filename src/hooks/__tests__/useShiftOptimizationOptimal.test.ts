// The hook tells the UI when the schedule is already optimal. The status is derived during the render
// (service/optimizeStatus deriveOptimizeStatus, in a useMemo), never set by an effect a frame later, so
// a roster switch shows the new roster's status at once.
import { readFileSync } from "fs";
import { resolve } from "path";
import type { UserShiftData } from "../../models";
import { buildOptimizationSignature } from "../../service/optimizationSignature";
import { deriveOptimizeStatus, type OptimizeStatus, type OptimizeStatusInput } from "../../service/optimizeStatus";

const HOOK = readFileSync(resolve(__dirname, "../useShiftOptimization.ts"), "utf8");

const users = [
  { user: { id: "u1", name: "Ann" }, constraints: [] },
  { user: { id: "u2", name: "Bob" }, constraints: [] },
] as unknown as UserShiftData[];
const roster = {
  posts: [{ id: "p1", value: "Gate" }],
  hours: [
    { id: "h1", value: "08:00" },
    { id: "h2", value: "12:00" },
  ],
  startTime: "08:00",
  endTime: "16:00",
  assignments: [["u1", "u2"]] as (string | null)[][],
  customCellDisplayNames: {},
};
const solvedSignature = buildOptimizationSignature({ ...roster, userShiftData: users, selectedShiftCount: 2, rosterId: "r1" });

function input(over: Partial<OptimizeStatusInput> = {}): OptimizeStatusInput {
  return {
    isEditing: false,
    hasInitialized: true,
    syncStatus: "synced",
    optimizationSignature: solvedSignature,
    activeRosterId: "r1",
    userShiftData: users,
    selectedShiftCount: 2,
    shortfall: null,
    roster,
    ...over,
  };
}

describe("deriveOptimizeStatus", () => {
  it("the solver's result, unchanged: optimal (and so disabled)", () => {
    expect(deriveOptimizeStatus(input())).toEqual({ disabled: true, alreadyOptimized: true, titleKey: "alreadyOptimized", effect: null });
  });

  it("edit mode or out of sync: disabled, not optimal", () => {
    expect(deriveOptimizeStatus(input({ isEditing: true }))).toEqual({ disabled: true, alreadyOptimized: false, titleKey: "cannotOptimizeEditMode", effect: null });
    expect(deriveOptimizeStatus(input({ syncStatus: "out-of-sync" }))).toEqual({ disabled: true, alreadyOptimized: false, titleKey: "cannotOptimizeOutOfSync", effect: null });
  });

  it("no assignments: ready with staff (marked not optimised), disabled without", () => {
    const empty = { ...roster, assignments: [[null, null]] };
    expect(deriveOptimizeStatus(input({ roster: empty }))).toEqual({ disabled: false, alreadyOptimized: false, titleKey: "generateInitialAssignments", effect: "mark-not-optimised" });
    expect(deriveOptimizeStatus(input({ roster: empty, userShiftData: [] }))).toEqual({ disabled: true, alreadyOptimized: false, titleKey: "cannotOptimizeNoUsers", effect: null });
  });

  it("assignments without a saved signature: ready", () => {
    expect(deriveOptimizeStatus(input({ optimizationSignature: null }))).toEqual({ disabled: false, alreadyOptimized: false, titleKey: "optimizeWithNewConstraints", effect: null });
  });

  it("a hand change to the assignments alone ends the optimal state but keeps the saved signature", () => {
    const moved = { ...roster, assignments: [["u2", "u1"]] };
    expect(deriveOptimizeStatus(input({ roster: moved }))).toEqual({ disabled: false, alreadyOptimized: false, titleKey: "optimizeWithUpdatedConstraints", effect: null });
  });

  it("changed inputs: ready, and the saved signature is dropped (only once the saved roster has loaded)", () => {
    const later = { ...roster, endTime: "18:00" };
    expect(deriveOptimizeStatus(input({ roster: later }))).toEqual({ disabled: false, alreadyOptimized: false, titleKey: "optimizeWithUpdatedConstraints", effect: "clear-signature" });
    expect(deriveOptimizeStatus(input({ roster: later, hasInitialized: false })).effect).toBeNull();
  });
});

describe("deriveOptimizeStatus with a missing required qualification", () => {
  const shortfall = { kind: "qualification", qualificationId: "q-driver", missing: 2 } as const;
  const empty = { ...roster, assignments: [[null, null]] };
  const both = (over: Partial<OptimizeStatusInput>) => ({
    without: deriveOptimizeStatus(input(over)),
    missing: deriveOptimizeStatus(input({ ...over, shortfall })),
  });

  it.each<[string, Partial<OptimizeStatusInput>, OptimizeStatus["effect"]]>([
    ["no assignments yet", { roster: empty }, "mark-not-optimised"],
    ["no saved signature", { optimizationSignature: null }, null],
    ["assignments changed by hand", { roster: { ...roster, assignments: [["u2", "u1"]] } }, null],
    ["inputs changed", { roster: { ...roster, endTime: "18:00" } }, "clear-signature"],
    ["inputs changed, before the load", { roster: { ...roster, endTime: "18:00" }, hasInitialized: false }, null],
  ])("%s: ready becomes disabled, with the same state change", (_, over, effect) => {
    const { without, missing } = both(over);
    expect(without).toMatchObject({ disabled: false, effect });
    expect(without).not.toHaveProperty("shortfall");
    expect(missing).toEqual({ ...without, disabled: true, shortfall });
  });

  it.each<[string, Partial<OptimizeStatusInput>]>([
    ["edit mode", { isEditing: true }],
    ["out of sync", { syncStatus: "out-of-sync" }],
    ["optimal", {}],
    ["no staff", { roster: empty, userShiftData: [] }],
  ])("%s: already disabled, unchanged", (_, over) => {
    const { without, missing } = both(over);
    expect(without.disabled).toBe(true);
    expect(missing).toEqual(without);
  });
});

describe("useShiftOptimization reads the status during the render (source)", () => {
  it("derives it with useMemo and holds no state for it", () => {
    expect(HOOK).toContain("const optimizeStatus = useMemo(");
    expect(HOOK).toContain("deriveOptimizeStatus({");
    expect(HOOK).toContain("const isOptimizeDisabled = optimizeStatus.disabled;");
    expect(HOOK).toContain("const isAlreadyOptimized = optimizeStatus.alreadyOptimized;");
    expect(HOOK).toContain('const optimizeButtonTitle = optimizeStatus.shortfall ? missingText(optimizeStatus.shortfall, "line") : t(optimizeStatus.titleKey);');
    expect(HOOK).not.toMatch(/setIsAlreadyOptimized|setIsOptimizeDisabled|setOptimizeButtonTitle/);
  });

  it("its effect only applies the status's state change", () => {
    const effect = HOOK.slice(HOOK.indexOf("// The status's state change"), HOOK.indexOf("}, [optimizeStatus, setRecoilState]);"));
    expect(effect).toContain('optimizeStatus.effect === "mark-not-optimised"');
    expect(effect).toContain('optimizeStatus.effect === "clear-signature"');
  });

  it("returns it", () => {
    expect(HOOK).toMatch(/return \{\s*isOptimizeDisabled,\s*isAlreadyOptimized,/);
  });
});
