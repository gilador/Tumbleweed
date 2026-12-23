// The phone's solve action is the same light-green labelled pill as the desktop button, floating in the
// corner the round wand used to occupy (upright: FloatingActionButton; sideways: ShiftManager's SHORT layout).
// Source-text checks (Jest runs in node); the look is checked visually.
import { readFileSync } from "fs";
import { resolve } from "path";

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");

const FAB = read("../FloatingActionButton.tsx");
const TAB = read("../AssignmentsTab.tsx");
const SHELL = read("../MobileShell.tsx");
const MANAGER = read("../../ShiftManager.tsx");

describe("FloatingActionButton (upright phone pill)", () => {
  it("is a labelled green pill in the old corner, with no wand", () => {
    expect(FAB).not.toContain("IconWand");
    expect(FAB).not.toContain("wand-icon");
    expect(FAB).toContain('type="button"');
    expect(FAB).toContain('data-testid="find-schedule-button"');
    // its label comes from the one state it shows (findScheduleButtonState)
    expect(FAB).toContain("state: FindScheduleButtonState;");
    expect(FAB).toContain("const label = t(findScheduleLabelKey(state));");
    expect(FAB).toContain("title={busyText ?? title}");
    for (const cls of [
      "fixed bottom-[calc(120px+env(safe-area-inset-bottom,0px))] end-4 z-10 shadow-lg",
      "inline-flex items-center justify-center gap-2 h-12 px-5 rounded-full text-sm font-semibold whitespace-nowrap overflow-hidden",
    ]) {
      expect(FAB).toContain(cls);
    }
  });

  it("ready and loading: the fixed green #2a9350 with white text; disabled: grey without opacity; spinner before the label", () => {
    expect(FAB).toContain('"bg-[#2a9350] text-[#ffffff] hover:brightness-95 active:scale-[0.98]"');
    expect(FAB).toContain('"bg-muted text-muted-foreground cursor-default"');
    expect(FAB).not.toContain("opacity-60");
    expect(FAB).not.toContain("bg-green-300");
    expect(FAB).toContain('`bg-[#2a9350] text-[#ffffff] ${canStop && !isStopping ? "cursor-pointer active:scale-[0.98]" : "cursor-progress"}`');
    expect(FAB).toMatch(/aria-disabled=\{\(disabled && !loading\) \|\| isStopping \? "true" : undefined\}/);
    expect(FAB).toMatch(/aria-busy=\{loading \? "true" : undefined\}/);
    expect(FAB).toMatch(/\{loading && <IconLoader2 size=\{16\} className="animate-spin" \/>\}\s*\{optimal \? \(/);
  });

  it("optimal: a check before the label, a re-triggerable tap pulse, and no toast", () => {
    expect(FAB).toContain('<IconCheck size={16} aria-hidden className="text-emerald-600 dark:text-emerald-400" />');
    expect(FAB).toContain("key={pulse}");
    expect(FAB).toContain("animate-nudge motion-reduce:animate-none");
    expect(FAB).toContain("if (optimal) setPulse((n) => n + 1);");
    expect(FAB).not.toContain("onDisabledClick");
    expect(TAB).not.toContain('showInfo(t("alreadyOptimised"))');
    expect(FAB).toContain('const optimal = state === "optimal";');
  });
});

describe("label and optimal state reach the phone", () => {
  it("AssignmentsTab gives the pill one state; colour, label and check all follow it", () => {
    expect(TAB).toContain("state={findScheduleButtonState(runView, isOptimizeDisabled, isAlreadyOptimized)}");
    expect(TAB).not.toMatch(/\slabel=\{isAlreadyOptimized/);
    expect(TAB).toContain("isAlreadyOptimized: boolean;");
    expect(FAB).toContain('const loading = state === "running";');
    expect(FAB).toContain("const disabled = !isGreenFindScheduleState(state);");
  });

  it("MobileShell no longer applies a stored button colour", () => {
    expect(SHELL).not.toContain("findScheduleColor");
    expect(SHELL).not.toContain("FindScheduleColor");
  });

  it("MobileShell passes isAlreadyOptimized from useShiftOptimization", () => {
    expect(SHELL).toMatch(/isOptimizeDisabled,\s*isAlreadyOptimized,\s*optimizeButtonTitle,\s*handleOptimize,\s*stopOptimize,\s*isStopping,\s*\} = useShiftOptimization\(/);
    expect(SHELL).toContain("isAlreadyOptimized={isAlreadyOptimized}");
  });

  it("the tab keeps enough bottom padding for the 48px pill (120px + 48px)", () => {
    expect(TAB).toContain("pb-24"); // 96px of padding; the pill's top edge is 168px from the bottom of the screen, tab bar and assistant strip included
  });
});

describe("sideways phone (SHORT) and legacy", () => {
  it("SHORT floats the shared labelled button; legacy still has the wand", () => {
    expect(MANAGER).toContain("{isShort && findScheduleButton({ floating: true })}");
    expect(MANAGER).toContain("{optimizeButton(true)}");
  });
});
