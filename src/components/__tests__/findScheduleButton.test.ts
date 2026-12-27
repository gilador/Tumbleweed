// Desktop (arrangement C): the solve action is a light-green "Find a schedule" button at the bottom-end
// corner of the roster's cards, floating over them (it reserves no height), instead of the floating
// wand. Legacy keeps the wand; short floats the same button.
//
// Jest runs with testEnvironment "node" and the project does not render React in unit tests, so these
// checks read the sources as text. The layout itself is checked visually.
import { readFileSync } from "fs";
import { resolve } from "path";

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");

const MANAGER = read("../ShiftManager.tsx");
const TABLE = read("../AvailabilityTableView.tsx");
const HOOK = read("../../hooks/useFittedRowHeight.ts");
const en = JSON.parse(read("../../locales/en.json"));
const he = JSON.parse(read("../../locales/he.json"));

/** The source of a function declared in ShiftManager, up to the next top-level function. */
function fnSource(name: string): string {
  const at = MANAGER.indexOf(`function ${name}(`);
  expect(at).toBeGreaterThan(-1);
  const next = MANAGER.indexOf("\n  function ", at + 1);
  return MANAGER.slice(at, next > -1 ? next : undefined);
}

describe("the find-a-schedule button (desktop)", () => {
  const btn = fnSource("findScheduleButton");

  it("is a labelled button with the solve id and its own test id, no wand", () => {
    expect(btn).toContain('type="button"');
    expect(btn).toContain('id="optimize-button"');
    expect(btn).toContain('data-testid="find-schedule-button"');
    // the label follows the one derived state (findScheduleButtonState.test.ts)
    expect(btn).toContain('state === "optimal" ? (');
    expect(btn).toContain("{t(findScheduleLabelKey(state))}");
    expect(btn).toContain("label={t(findScheduleLabelKey(state))}");
    expect(btn).not.toContain("IconWand");
  });

  it("shares the solve handler with the wand", () => {
    expect(btn).toContain("onClick={handleOptimizeClick}");
    // the wand has no stop affordance: while a run is in progress its click does nothing
    expect(fnSource("optimizeButton")).toMatch(/onClick=\{\(\) => \{\s*if \(!isOptimizing\) void handleOptimizeClick\(\);\s*\}\}/);
    const handler = fnSource("handleOptimizeClick");
    // while it runs, a press stops it (once)
    // (stopped only from the solved roster's tab: findScheduleRunView)
    expect(handler).toMatch(/if \(isOptimizing\) \{\s*\/\/[^\n]*\n\s*if \(runView\.here && !isStopping\) stopOptimize\(\);\s*return;\s*\}/);
    expect(handler).toMatch(/if \(isOptimizeDisabled\) \{\s*if \(isAlreadyOptimized\) setOptimalPulse\(\(n\) => n \+ 1\);\s*return;/);
    expect(handler).not.toContain("showInfo");
    expect(MANAGER).not.toContain('showInfo(t("alreadyOptimised"))');
    // the run waits for the paint itself, after its stop is in place (findScheduleStop.test.ts)
    expect(handler).toMatch(/setIsOptimizing\(true\);\s*try \{[\s\S]*?await handleOptimize\(\);\s*\} finally \{\s*setIsOptimizing\(false\);/);
  });

  it("is 32px, start-sized, without a border class (so the tonal rule never repaints it)", () => {
    for (const cls of ["inline-flex", "h-8", "px-4", "rounded-control", "text-sm", "font-semibold", "whitespace-nowrap"]) {
      expect(btn).toContain(cls);
    }
    expect(btn).not.toMatch(/\bborder\b(?!-)/);
    expect(btn).toContain("focus-visible:ring-2 focus-visible:ring-ring");
  });

  it("raised (over the cards): a shadow so it reads as floating; the short pill keeps its own", () => {
    expect(btn).toContain("{ floating = false, raised = false }: { floating?: boolean; raised?: boolean } = {}");
    expect(btn).toContain('`h-8 rounded-control${raised ? " shadow-lg" : ""}`');
    expect(btn).toContain('"fixed bottom-4 end-4 z-10 h-10 rounded-full shadow-lg"');
  });

  it("solid fills in every state, so rows under it never show through", () => {
    // bg-muted is an opaque hsl() colour in both themes
    const css = read("../../index.css");
    expect(css).toMatch(/--muted: [\d.]+ [\d.]+% [\d.]+%;/);
    expect(read("../../../tailwind.config.js")).toContain('DEFAULT: "hsl(var(--muted))"');
    expect(btn).not.toMatch(/bg-[a-z[#0-9\]-]+\/\d+/); // no translucent background
  });

  it("uses the fixed green #2a9350 with white text when ready, the same in both themes", () => {
    expect(btn).toContain('"bg-[#2a9350] text-[#ffffff] hover:brightness-95 active:scale-[0.98]"');
    expect(btn).not.toContain("bg-green-300");
    expect(btn).not.toMatch(/dark:bg-/);
  });

  it("already optimised: quiet, still clickable, aria-disabled", () => {
    expect(btn).toContain('"bg-muted text-muted-foreground cursor-default"');
    expect(btn).toContain('aria-disabled={!isGreenFindScheduleState(state) || (runHere && isStopping) ? "true" : undefined}');
    expect(btn).not.toMatch(/\sdisabled=\{/);
  });

  it("while solving: the fixed green, a spinner before the label, aria-busy", () => {
    // a stop target while it runs, a progress cursor once stopping
    expect(btn).toContain('`bg-[#2a9350] text-[#ffffff] ${isStopping ? "cursor-progress" : "cursor-pointer hover:brightness-95"}`');
    expect(btn).toMatch(/aria-busy=\{runHere \? "true" : undefined\}/);
    expect(btn).toMatch(/\{runHere && <IconLoader2 size=\{16\} className="animate-spin" \/>\}\s*\{state === "optimal" \? \(/);
  });

  it("already optimised: a check before the label and a re-triggerable tap pulse", () => {
    expect(btn).toContain('<IconCheck size={16} aria-hidden className="text-emerald-600 dark:text-emerald-400" />');
    expect(btn).toContain("key={optimalPulse}");
    expect(btn).toContain("animate-nudge motion-reduce:animate-none");
    const tw = read("../../../tailwind.config.js");
    expect(tw).toContain("nudge:");
    expect(tw).toContain('nudge: "nudge 0.3s ease-out"');
  });

  it("shows the solve hint above it", () => {
    expect(btn).toContain('<TooltipContent side="top">');
    expect(btn).toContain('{runHere ? t(isStopping ? "stoppingSchedule" : "stopFindingSchedule") : otherRun ? t(CALCULATING_OTHER_ROSTER_KEY) : optimizeButtonTitle}');
  });
});

describe("where each layout puts the solve action", () => {
  it("desktop daily view: floating over the cards' bottom-end corner (raised); no footer row", () => {
    expect(MANAGER).toContain(
      "cornerOverlay={!isCurrent && !isShort ? findScheduleFooter({ raised: true }) : undefined}"
    );
    expect(MANAGER).not.toMatch(/\bfooter=\{/);
    expect(fnSource("findScheduleFooter")).toContain("{findScheduleButton({ raised })}");
    expect(MANAGER).not.toMatch(/floating=\{/);
  });

  it("desktop weekly grid: keeps its own row under the grid, through the same holder", () => {
    expect(MANAGER).toContain('<div className="min-h-0 flex-[0_1_auto]">{weeklyGrid}</div>');
    expect(MANAGER).toContain(
      '<div data-testid="roster-footer" className="flex flex-none justify-end px-1 pt-2">{findScheduleFooter()}</div>'
    );
    expect(MANAGER.match(/findScheduleFooter\(/g)).toHaveLength(3); // declaration, weekly grid, daily overlay
  });

  it("desktop: the holder reaches 8px toward the end corner (logical margin, no clipping parent)", () => {
    const footer = fnSource("findScheduleFooter");
    expect(footer).toContain('<div data-testid="find-schedule-footer" className="flex items-center gap-2 -me-2">');
    expect(TABLE).not.toMatch(/data-testid="roster-corner-overlay"[\s\S]{0,40}className="[^"]*overflow/);
  });

  it("short floats the same button; legacy keeps its wand", () => {
    expect(MANAGER).toContain("{isShort && findScheduleButton({ floating: true })}");
    expect(MANAGER).toContain("{optimizeButton(true)}");
    expect(MANAGER.match(/optimizeButton\(/g)).toHaveLength(2); // the declaration + the legacy call
    expect(fnSource("optimizeButton")).toMatch(/function optimizeButton\(floating: boolean, compact = false\)/);
  });

  it("the toolbar row is unchanged: no solve button in it", () => {
    expect(TABLE).not.toContain("toolbarEnd");
    expect(TABLE).not.toContain("schedule-toolbar-end");
  });
});

describe("no colour picker remains", () => {
  it("the colour is fixed; no picker, state, storage or locale key", () => {
    expect(MANAGER).not.toContain('type="color"');
    expect(MANAGER).not.toContain("findScheduleColor");
    expect(MANAGER).not.toContain("find-schedule-bg");
    expect(MANAGER).not.toContain("tempColorPicker");
    expect(read("../mobile/FloatingActionButton.tsx")).not.toContain("find-schedule-bg");
    expect(read("../mobile/MobileShell.tsx")).not.toContain("findScheduleColor");
    expect(read("../mobile/MobileShell.tsx")).not.toContain("FindScheduleColor");
    expect(en).not.toHaveProperty("tempColorPicker");
    expect(he).not.toHaveProperty("tempColorPicker");
  });
});

describe("AvailabilityTableView corner overlay", () => {
  it("declares an optional corner overlay and no footer", () => {
    expect(TABLE).toMatch(/cornerOverlay\?: ReactNode;/);
    expect(TABLE).not.toMatch(/\bfooter\?: ReactNode;/);
    expect(TABLE).not.toContain('data-testid="roster-footer"');
    expect(TABLE).not.toContain('data-testid="roster-room"');
    expect(TABLE).not.toContain("hasFooter");
  });

  it("floats over the cards at the content area's bottom-end corner, always, letting clicks through its empty part", () => {
    expect(TABLE).toMatch(
      /\{cardsArea\}\s*\{cornerOverlay && \([\s\S]*?<div\s+data-testid="roster-corner-overlay"\s+className="pointer-events-none absolute inset-x-1 bottom-0 z-10 flex justify-end \[&>\*\]:pointer-events-auto"\s*>\s*\{cornerOverlay\}/
    );
    // its positioning parent is the content column (also there in the empty state)
    expect(TABLE).toContain('px-1 flex flex-col flex-1 min-h-0${cornerOverlay ? " relative" : ""}');
  });

  it("the cards fill the whole area: the cards wrapper is never content-sized", () => {
    // a full-height row: the round "add position" button, then the cards in the width that is left
    expect(TABLE).toContain('<div className="flex flex-row flex-1 min-h-0">');
    expect(TABLE).toContain('<div className="flex flex-col flex-1 min-w-0 min-h-0 relative">');
    expect(TABLE).not.toContain("paddingBottom");
    expect(TABLE).toContain(
      'className="schedule-scroll flex flex-row gap-3 pb-4 -mb-3 overflow-x-auto overflow-y-hidden flex-1 min-h-0'
    );
  });

  it("the overlay comes after the cards and the empty state", () => {
    const area = TABLE.indexOf("const cardsArea =");
    expect(area).toBeGreaterThan(-1);
    expect(TABLE.indexOf('data-testid="posts-empty"')).toBeGreaterThan(area);
    expect(TABLE.indexOf('data-testid="roster-corner-overlay"')).toBeGreaterThan(TABLE.indexOf("schedule-scroll-end"));
  });

  it("fits the rows to the scroller alone (nothing reserved under the cards)", () => {
    expect(TABLE).toContain(
      'const fittedRowHeight = useFittedRowHeight(scrollContainerRef, fitRows && groupBy === "time", posts.length);'
    );
  });
});

describe("useFittedRowHeight", () => {
  it("measures and observes only the scroller, with no room or footer", () => {
    expect(HOOK).toContain("roomHeight: container.getBoundingClientRect().height");
    expect(HOOK).toContain("observer.observe(container);");
    expect(HOOK).not.toMatch(/footer|roomRef|overlay/i);
  });

  it("keeps the 3-decimal floor", () => {
    expect(HOOK).toContain("flooredRowHeight(listHeight, rowCount)");
  });
});

describe("findSchedule locale key", () => {
  it("is the owner's wording in Hebrew and present in both locales", () => {
    expect(he.findSchedule).toBe("מצא סידור");
    expect(en.findSchedule).toBe("Find a schedule");
    expect(he.scheduleOptimal).toBe("הסידור אופטימלי");
    expect(en.scheduleOptimal).toBe("Schedule is optimal");
    expect(en).not.toHaveProperty("alreadyOptimised");
    expect(he).not.toHaveProperty("alreadyOptimised");
    expect(Object.keys(en).sort()).toEqual(Object.keys(he).sort());
  });
});
