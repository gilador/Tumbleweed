// A find-schedule run shows on its own roster's button only; another roster's button is disabled
// ("Calculating another roster…") and cannot start or stop anything.
import { readFileSync } from "fs";
import { resolve } from "path";
import { findScheduleRunView, CALCULATING_OTHER_ROSTER_KEY } from "../findScheduleRunView";

const read = (p: string) => readFileSync(resolve(__dirname, p), "utf-8");
const en = JSON.parse(read("../../locales/en.json"));
const he = JSON.parse(read("../../locales/he.json"));

describe("findScheduleRunView", () => {
  it("no run: normal", () => {
    expect(findScheduleRunView(false, null, "ra")).toEqual({ here: false, elsewhere: false });
    expect(findScheduleRunView(false, "rb", "ra")).toEqual({ here: false, elsewhere: false });
  });
  it("the run's own roster: busy (progress, stop)", () => {
    expect(findScheduleRunView(true, "ra", "ra")).toEqual({ here: true, elsewhere: false });
    expect(findScheduleRunView(true, null, "ra")).toEqual({ here: true, elsewhere: false }); // just starting
  });
  it("another roster's tab: not busy, a run is elsewhere", () => {
    expect(findScheduleRunView(true, "rb", "ra")).toEqual({ here: false, elsewhere: true });
  });
});

describe("the buttons use it", () => {
  const desktop = read("../ShiftManager.tsx");
  const phone = read("../mobile/AssignmentsTab.tsx");
  const shell = read("../mobile/MobileShell.tsx");

  it("desktop and short-layout floating button (one function): progress, spinner and stop only here; disabled elsewhere", () => {
    const fn = desktop.slice(desktop.indexOf("function findScheduleButton("), desktop.indexOf("function findScheduleFooter("));
    expect(fn).toContain("const state = findScheduleButtonState(runView, isOptimizeDisabled, isAlreadyOptimized);");
    expect(fn).toContain('const runHere = state === "running";');
    expect(fn).toContain('const otherRun = state === "other-roster-running";');
    expect(fn).toContain("<ProgressFill progress={runHere ? optimizeProgress : null} />");
    expect(fn).toContain("{runHere && <StopMark stopping={isStopping} />}");
    expect(fn).toContain("otherRun ? t(CALCULATING_OTHER_ROSTER_KEY)");
    expect(fn).not.toMatch(/progress=\{isOptimizing/);
    expect(desktop).toContain("if (runView.here && !isStopping) stopOptimize();");
  });

  it("phone pill: busy only here; disabled and titled elsewhere", () => {
    // one state for the pill: busy ("running") here, disabled ("other-roster-running") elsewhere
    expect(phone).toContain("state={findScheduleButtonState(runView, isOptimizeDisabled, isAlreadyOptimized)}");
    expect(phone).toContain("title={runView.elsewhere ? t(CALCULATING_OTHER_ROSTER_KEY) : optimizeButtonTitle}");
    expect(phone).toContain("progress={runView.here ? optimizeProgress : null}");
    expect(shell).toContain("optimizingRosterId={optimizingRosterId}");
  });

  it("the title in both languages", () => {
    expect(en[CALCULATING_OTHER_ROSTER_KEY]).toBe("Calculating another roster…");
    expect(he[CALCULATING_OTHER_ROSTER_KEY]).toBe("מחשב סידור אחר…");
    expect(Object.keys(he).indexOf(CALCULATING_OTHER_ROSTER_KEY)).toBe(Object.keys(en).indexOf(CALCULATING_OTHER_ROSTER_KEY));
  });
});
