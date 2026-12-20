// Stopping a running calculation from the find-schedule button (desktop and phone) and what the hook
// does with a user stop. Source-text checks (Jest runs in node); the run's plumbing itself is tested
// in service/__tests__/solveStop.test.ts.
import { readFileSync } from "fs";
import { resolve } from "path";

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");

const HOOK = read("../../hooks/useShiftOptimization.ts");
const PROGRESS = read("../FindScheduleProgress.tsx");
const MANAGER = read("../ShiftManager.tsx");
const FAB = read("../mobile/FloatingActionButton.tsx");
const TAB = read("../mobile/AssignmentsTab.tsx");
const SHELL = read("../mobile/MobileShell.tsx");
const he = JSON.parse(read("../../locales/he.json"));
const en = JSON.parse(read("../../locales/en.json"));

// The run's own behaviour on a stop (restore, toast, no failure, early stop, unmount): service/__tests__/findScheduleRun.test.ts.
describe("useShiftOptimization: the user's stop", () => {
  const body = HOOK.slice(HOOK.indexOf("const handleOptimize"));

  it("stopOptimize aborts the run in progress once and marks it stopping", () => {
    expect(HOOK).toMatch(/const stopOptimize = useCallback\(\(\) => \{\s*const run = runStop\.current;\s*if \(!run \|\| run\.signal\.aborted\) return;\s*setIsStopping\(true\);\s*run\.abort\(\);\s*\}, \[\]\);/);
    expect(HOOK).toMatch(/return \{[^}]*stopOptimize,\s*isStopping,\s*\}/);
  });

  it("each run has its own stop, in place before anything is awaited, passed to the run", () => {
    const stopAt = body.indexOf("const stop = new AbortController();\n    runStop.current = stop;");
    expect(stopAt).toBeGreaterThan(0);
    expect(body.slice(0, stopAt)).not.toContain("await ");
    expect(body).toMatch(/await runFindSchedule\(\{[\s\S]*?\bstop,\n/);
    // the components no longer wait before calling the run (the run waits, after its stop exists)
    expect(MANAGER).not.toContain("await waitForPaint();");
    expect(TAB).not.toContain("await waitForPaint();");
  });

  it("the end of every run clears its stop and the stopping state", () => {
    expect(body).toMatch(/finally \{\s*setOptimizeProgress\(null\);\s*setOptimizingRosterId\(null\);\s*if \(runStop\.current === stop\) runStop\.current = null;\s*setIsStopping\(false\);\s*\}/);
  });

  it("leaving the screen (unmount) stops the run in progress", () => {
    expect(HOOK).toMatch(/useEffect\(\s*\(\) => \(\) => \{\s*runStop\.current\?\.abort\(\);\s*\},\s*\[\]\s*\);/);
  });
});

describe("the legacy wand", () => {
  it("does nothing while a run is in progress (it has no stop affordance)", () => {
    const wand = MANAGER.slice(MANAGER.indexOf("function optimizeButton("));
    expect(wand).toMatch(/onClick=\{\(\) => \{\s*if \(!isOptimizing\) void handleOptimizeClick\(\);\s*\}\}/);
  });
});

describe("the stop affordance (shared)", () => {
  it("is a thin divider and a stop icon, dimmed while stopping, hidden from assistive technology", () => {
    expect(PROGRESS).toContain('import { IconPlayerStopFilled } from "@tabler/icons-react";');
    expect(PROGRESS).toContain('data-testid="find-schedule-stop"');
    expect(PROGRESS).toContain('<span className="h-4 w-px bg-white/40" />');
    expect(PROGRESS).toContain("<IconPlayerStopFilled size={14} />");
    expect(PROGRESS).toContain('${stopping ? "opacity-50" : ""}');
  });

  it("the label says Stopping… in the same reserved box", () => {
    expect(PROGRESS).toContain('{stopping ? t("stoppingSchedule") : progress ? t("optimizingDayShort"');
    expect(PROGRESS).toContain('{stopping && <span aria-hidden className="invisible col-start-1 row-start-1">{t("stoppingSchedule")}</span>}');
  });
});

describe("desktop button", () => {
  it("is the stop target while it runs, with the stop mark at its end", () => {
    // (only on the solved roster's tab: findScheduleRunView)
    expect(MANAGER).toMatch(/if \(isOptimizing\) \{\s*\/\/[^\n]*\n\s*if \(runView\.here && !isStopping\) stopOptimize\(\);\s*return;\s*\}/);
    expect(MANAGER).toContain("{runHere && <StopMark stopping={isStopping} />}");
    expect(MANAGER).toContain('aria-label={runHere ? t(isStopping ? "stoppingSchedule" : "stopFindingSchedule") : otherRun ? t(CALCULATING_OTHER_ROSTER_KEY) : undefined}');
    expect(MANAGER).toContain('aria-busy={runHere ? "true" : undefined}');
    expect(MANAGER).toContain("stopping={runHere && isStopping}");
  });
});

describe("phone pill", () => {
  it("a tap while it runs stops it (once); the stop mark shows only when it can stop", () => {
    expect(FAB).toMatch(/if \(loading\) \{\s*if \(canStop && !isStopping\) onStop!\(\);\s*return;\s*\}/);
    expect(FAB).toContain("{canStop && <StopMark stopping={isStopping} />}");
    expect(FAB).toContain('const busyText = canStop ? t(isStopping ? "stoppingSchedule" : "stopFindingSchedule") : undefined;');
    expect(FAB).toContain("aria-label={busyText ??");
    expect(FAB).toContain('aria-busy={loading ? "true" : undefined}');
  });

  it("is wired from the hook through the shell and the tab", () => {
    expect(SHELL).toContain("onStopOptimize={stopOptimize}");
    expect(SHELL).toContain("isStoppingOptimize={isStopping}");
    expect(TAB).toContain("onStop={onStopOptimize}");
    expect(TAB).toContain("stopping={isStoppingOptimize}");
  });
});

describe("locale keys", () => {
  it("has the stop texts in both languages", () => {
    expect(he.stopFindingSchedule).toBe("עצירת החישוב");
    expect(en.stopFindingSchedule).toBe("Stop the calculation");
    expect(he.stoppingSchedule).toBe("עוצר…");
    expect(en.stoppingSchedule).toBe("Stopping…");
    expect(he.scheduleSearchStopped).toBe("החישוב נעצר. הסידור נשאר כפי שהיה.");
    expect(en.scheduleSearchStopped).toBe("Calculation stopped. The roster is as it was.");
    expect(he.scheduleSearchRosterChanged).toBe("הסידור השתנה תוך כדי החישוב, ולכן החישוב נעצר.");
    expect(en.scheduleSearchRosterChanged).toBe("The roster changed during the calculation, so it was stopped.");
    for (const key of ["stopFindingSchedule", "stoppingSchedule", "scheduleSearchStopped", "scheduleSearchRosterChanged"]) {
      expect(he[key]).not.toContain("—");
    }
    expect(Object.keys(he).sort()).toEqual(Object.keys(en).sort());
  });
});
