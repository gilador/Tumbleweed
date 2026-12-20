// A find-schedule button shows ONE derived state; colour, label, check and aria all read it in the same
// render, and the colour does not animate, so a roster switch changes colour and text in the same frame.
import { readFileSync } from "fs";
import { resolve } from "path";
import { findScheduleButtonState, findScheduleLabelKey, isGreenFindScheduleState, type FindScheduleButtonState } from "../findScheduleButtonState";

const read = (p: string) => readFileSync(resolve(__dirname, p), "utf-8");
const none = { here: false, elsewhere: false };
const here = { here: true, elsewhere: false };
const elsewhere = { here: false, elsewhere: true };

describe("findScheduleButtonState", () => {
  it.each<[string, { here: boolean; elsewhere: boolean }, boolean, boolean, FindScheduleButtonState]>([
    ["ready", none, false, false, "ready"],
    ["disabled (nothing to solve, edit mode, ...)", none, true, false, "disabled"],
    ["optimal", none, true, true, "optimal"],
    ["running here wins over everything", here, true, true, "running"],
    ["running here, from ready", here, false, false, "running"],
    ["another roster's run wins over optimal", elsewhere, true, true, "other-roster-running"],
    ["another roster's run, from ready", elsewhere, false, false, "other-roster-running"],
  ])("%s", (_name, run, disabled, optimal, expected) => {
    expect(findScheduleButtonState(run, disabled, optimal)).toBe(expected);
  });

  it("colour and label of each state", () => {
    expect(["running", "ready"].every((s) => isGreenFindScheduleState(s as FindScheduleButtonState))).toBe(true);
    expect(["optimal", "disabled", "other-roster-running"].some((s) => isGreenFindScheduleState(s as FindScheduleButtonState))).toBe(false);
    expect(findScheduleLabelKey("optimal")).toBe("scheduleOptimal");
    for (const s of ["ready", "disabled", "running", "other-roster-running"] as const) expect(findScheduleLabelKey(s)).toBe("findSchedule");
  });
});

describe("the buttons read only the derived state for their look (source)", () => {
  const desktop = read("../ShiftManager.tsx");
  const btn = desktop.slice(desktop.indexOf("function findScheduleButton("), desktop.indexOf("function findScheduleFooter("));
  const fab = read("../mobile/FloatingActionButton.tsx");

  it("desktop / short-layout: class, label, check and aria from `state`; no colour transition", () => {
    expect(btn).toContain("const state = findScheduleButtonState(runView, isOptimizeDisabled, isAlreadyOptimized);");
    expect(btn).toContain(': state === "ready"');
    expect(btn).toContain('state === "optimal" ? (');
    expect(btn).toContain("t(findScheduleLabelKey(state))");
    expect(btn).toContain("isGreenFindScheduleState(state)");
    // nothing on the button reads the hook's flags directly any more
    expect(btn.slice(btn.indexOf("<button"))).not.toMatch(/isAlreadyOptimized|isOptimizeDisabled|isOptimizing/);
    expect(btn).not.toMatch(/transition-(colors|all)\b/);
  });

  it("phone pill: one `state` prop; no colour transition; no effect-set state for its look", () => {
    expect(fab).toContain("state: FindScheduleButtonState;");
    expect(fab).not.toMatch(/transition-(colors|all)\b/);
    expect(fab).not.toContain("useEffect");
    expect(fab).not.toMatch(/\b(disabled|loading|optimal|label)\??: /);
  });

  it("the hook's status is not effect-set state", () => {
    const hook = read("../../hooks/useShiftOptimization.ts");
    expect(hook).not.toMatch(/useState\([^)]*\)[^\n]*\n?[^\n]*(isAlreadyOptimized|isOptimizeDisabled)/);
    expect(hook).toContain("const optimizeStatus = useMemo(");
  });
});
