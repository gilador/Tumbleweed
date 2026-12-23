import { readFileSync } from "fs";
import { resolve } from "path";

// Short viewport (a phone held sideways): the compact arrangement without the chat column; the chat, opened
// from the header, takes the staff column's place.
//
// Jest runs with testEnvironment "node" and the project does not render React in unit tests, so these
// checks read the sources as text and guard the structural wiring. The rendered layout is checked
// visually (866x400, 844x390, 932x430, 768x375).

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");

const HOOK_SRC = read("../../../hooks/useIsShort.ts");
const APP_SRC = read("../../../App.tsx");
const SHIFT_MANAGER_SRC = read("../../ShiftManager.tsx");
const VARIANT_LAYOUT_SRC = read("../VariantLayout.tsx");
const WORKER_LIST_SRC = read("../../WorkerList.tsx");
const SCHEDULE_HEADER_SRC = read("../../ScheduleSectionHeader.tsx");
const STAFF_HEADER_SRC = read("../../StaffSectionHeader.tsx");
const BULK_BAR_SRC = read("../../BulkSelectionBar.tsx");
const HEATMAP_COMPACT_SRC = read("../../AvailabilityHeatmapCompact.tsx");

/** The JSX element that carries `data-testid="chat-sheet"`, up to the slot inside it. */
function chatSheetSource(): string {
  const at = SHIFT_MANAGER_SRC.indexOf('data-testid="chat-sheet"');
  expect(at).toBeGreaterThan(-1);
  const start = SHIFT_MANAGER_SRC.lastIndexOf("<div", at);
  const end = SHIFT_MANAGER_SRC.indexOf("ref={chatSlotRef}", at);
  expect(end).toBeGreaterThan(at);
  return SHIFT_MANAGER_SRC.slice(start, end + "ref={chatSlotRef}".length);
}

describe("useIsShort", () => {
  it("matches viewports at most 500px tall", () => {
    expect(HOOK_SRC).toMatch(/SHORT_BREAKPOINT = 500/);
    expect(HOOK_SRC).toMatch(/\(max-height: \$\{SHORT_BREAKPOINT\}px\)/);
    expect(HOOK_SRC).toMatch(/window\.matchMedia\(MEDIA_QUERY\)/);
    expect(HOOK_SRC).toMatch(/addEventListener\("change"/);
  });
});

describe("App chrome on a short viewport", () => {
  it("uses the hook and keeps the phone UI first", () => {
    expect(APP_SRC).toMatch(/const isShort = useIsShort\(\)/);
    expect(APP_SRC.indexOf("if (isMobile)")).toBeGreaterThan(-1);
  });

  it("is full width unless the legacy layout is stored and the viewport is not short", () => {
    expect(APP_SRC).toMatch(/const fullWidth = storedVariant !== "current" \|\| isShort/);
  });

  it("hides the footer and tightens the spacer and padding", () => {
    expect(APP_SRC).toMatch(/\{!isShort && footer\}/);
    expect(APP_SRC).toMatch(/isShort \? "h-2"/);
    expect(APP_SRC).toMatch(/isShort \? "px-3 min-h-0"/);
  });
});

describe("ShiftManager on a short viewport", () => {
  it("forces the compact arrangement over the legacy layout without writing the stored variant", () => {
    expect(SHIFT_MANAGER_SRC).toMatch(/const isCurrent = !isShort && storedLayoutVariant === "current"/);
    expect(SHIFT_MANAGER_SRC).not.toMatch(/setLayoutVariant/);
    expect(SHIFT_MANAGER_SRC).toMatch(/compact=\{isShort\}/);
  });

  it("shows the chat button only on a short viewport, on one line", () => {
    expect(SHIFT_MANAGER_SRC).toMatch(/isShort && \(\s*<button[\s\S]*?data-testid="chat-sheet-toggle"/);
    const toggle = SHIFT_MANAGER_SRC.slice(SHIFT_MANAGER_SRC.indexOf('data-testid="chat-sheet-toggle"'));
    expect(toggle.slice(0, toggle.indexOf("</button>"))).toMatch(/className="[^"]*\bh-8\b[^"]*\bwhitespace-nowrap\b/);
    expect(SHIFT_MANAGER_SRC).not.toMatch(/LayoutVariantSwitch/);
    // the button shows the feature's name: "Assignment assistant"
    const en = JSON.parse(read("../../../locales/en.json")).chat;
    const he = JSON.parse(read("../../../locales/he.json")).chat;
    expect([en.title, en.open, en.close]).toEqual([
      "Assignment assistant",
      "Open the assignment assistant",
      "Close the assignment assistant",
    ]);
    expect([he.title, he.open, he.close]).toEqual(["עוזר השיבוץ", "פתיחת עוזר השיבוץ", "סגירת עוזר השיבוץ"]);
    expect(SHIFT_MANAGER_SRC).toMatch(/aria-controls="short-chat-panel"/);
    expect(SHIFT_MANAGER_SRC).toMatch(/aria-expanded=\{chatSheetOpen\}/);
    expect(SHIFT_MANAGER_SRC).not.toMatch(/aria-haspopup="dialog"/);
  });

  it("renders the chat as a region in the page flow that stays mounted when closed", () => {
    const panel = chatSheetSource();
    expect(panel).toMatch(/id="short-chat-panel"/);
    expect(panel).toMatch(/role="region"/);
    expect(panel).toMatch(/aria-label=\{t\("chat\.title"\)\}/);
    // closed hides it with a class; it is not conditionally rendered on chatSheetOpen
    expect(panel).toMatch(/chatSheetOpen \? "flex" : "hidden"/);
    expect(panel).toMatch(/w-\[320px\] flex-none/);
    expect(panel).toMatch(/rounded-lg border bg-card p-3/);
    expect(panel).toMatch(/aria-label=\{t\("chat\.close"\)\}/);
    // no overlay: not fixed, not a dialog, no tap-outside layer
    expect(panel).not.toMatch(/\bfixed\b/);
    expect(SHIFT_MANAGER_SRC).not.toMatch(/role="dialog"/);
    expect(SHIFT_MANAGER_SRC).not.toMatch(/chat-sheet-backdrop/);
    expect(SHIFT_MANAGER_SRC).toMatch(/chatOpen=\{chatSheetOpen\}/);
  });

  it("closes the chat on Escape", () => {
    expect(SHIFT_MANAGER_SRC).toMatch(/e\.key === "Escape"\) setChatSheetOpen\(false\)/);
  });

  it("moves focus to the command input on open and back to the header button on close", () => {
    expect(SHIFT_MANAGER_SRC).toMatch(/querySelector<HTMLElement>\("textarea, input"\)\?\.focus\(\)/);
    expect(SHIFT_MANAGER_SRC).toMatch(/chatSheetToggleRef\.current\?\.focus\(\)/);
  });

  it("closes the sheet when short mode ends", () => {
    expect(SHIFT_MANAGER_SRC).toMatch(/if \(!isShort\) setChatSheetOpen\(false\)/);
  });

  it("keeps one persistent chat panel, unframed inside the framed chat region", () => {
    expect(SHIFT_MANAGER_SRC.match(/<ChatPanel variant="column"/g)).toHaveLength(1);
    expect(SHIFT_MANAGER_SRC).toMatch(/framed=\{!isShort\}/);
  });

  it("floats one 40px find-schedule pill at the bottom-end corner in short mode and drops the bottom strip", () => {
    expect(SHIFT_MANAGER_SRC).not.toContain("controlsEndSlot");
    // short: at the page level; legacy keeps the wand
    expect(SHIFT_MANAGER_SRC).toContain("{isShort && findScheduleButton({ floating: true })}");
    expect(SHIFT_MANAGER_SRC).not.toMatch(/floating=\{/);
    expect(SHIFT_MANAGER_SRC).not.toMatch(/\binset\b ?\?/);
    expect(SHIFT_MANAGER_SRC).toContain('"fixed bottom-6 right-6 z-10"');
    // the wand and the labelled button; the three layouts are exclusive, so a page renders one
    expect(SHIFT_MANAGER_SRC.match(/id="optimize-button"/g)).toHaveLength(2);
    // logical end-*, never a physical right-* (right in English, left in Hebrew)
    const cornerClasses = SHIFT_MANAGER_SRC.match(/\$\{floating \? "(fixed bottom-4 end-4 [^"]*)" : `h-8 rounded-control\$\{raised \? " shadow-lg" : ""\}`\}/)!;
    expect(cornerClasses[1]).toBe("fixed bottom-4 end-4 z-10 h-10 rounded-full shadow-lg");
    expect(cornerClasses[1]).not.toMatch(/right-/);
    // the 72px bottom clearance (vertical) still clears the pill (16px inset + 40px); its width is irrelevant to it
    // the availability box (heatmap) and the roster clear the wand only in short mode
    expect(SHIFT_MANAGER_SRC).not.toContain("floatingClearance={isShort || !isCurrent}");
    expect(SHIFT_MANAGER_SRC.match(/floatingClearance=\{isShort\}/g)).toHaveLength(2);
    expect(HEATMAP_COMPACT_SRC).toContain('floatingClearance ? " pb-[72px]"');
    // no bottom optimise strip in the staff region (desktop: add-button row; short: the corner wand)
    expect(SHIFT_MANAGER_SRC).not.toMatch(/justify-end pt-4">\{optimizeButton\(false\)\}/);
    expect(SHIFT_MANAGER_SRC).toContain("hideScrollChevrons={isShort || !isCurrent}");
    expect(SHIFT_MANAGER_SRC).toMatch(/compactRows=\{isShort\}/);
    expect(SHIFT_MANAGER_SRC).toContain('<div className="flex-1 min-h-0 flex flex-col">{workerList}</div>');
  });

  it("C: one-line staff header without a count, and the settings panel never resizes the roster region", () => {
    expect(SHIFT_MANAGER_SRC).toContain("compact={isShort || !isCurrent}");
    expect(SHIFT_MANAGER_SRC).not.toContain("showCount");
    expect(STAFF_HEADER_SRC).not.toContain("showCount");
    // the title is followed directly by the legacy layout's add pill, then by the tools at the row's end
    expect(STAFF_HEADER_SRC).toMatch(
      /\{t\("staff"\)\}<\/h2>\}\s*\{onAdd && \(\s*<button[\s\S]*?<\/button>\s*\)\}\s*(\{\/\*[^*]*\*\/\}\s*)?\{sortMode && onSortChange && \(\s*<div className=\{`ms-auto /
    );
    expect(SHIFT_MANAGER_SRC).not.toContain("rosterFill");
    // the roster's minimum height is constant: the settings panel is an overlay
    expect(VARIANT_LAYOUT_SRC).not.toContain("rosterFill");
    expect(VARIANT_LAYOUT_SRC).toContain('className="flex min-h-[17rem] flex-1 flex-col"');
  });

  it("closes the availability view through the staff bar's cancel path (all non-legacy layouts)", () => {
    expect(SHIFT_MANAGER_SRC).toMatch(/onClose=\{isCurrent \? undefined : clearStaffSelection\}/);
    expect(SHIFT_MANAGER_SRC).not.toMatch(/onClose=\{isShort \? clearStaffSelection : undefined\}/);
    expect(SHIFT_MANAGER_SRC).toMatch(/cancelMultiSelectAction\("staff"\)/);
  });

  it("merges the roster header into the table toolbar", () => {
    expect(SHIFT_MANAGER_SRC).toMatch(/toolbarLead=\{isShort \? compactScheduleHeader : undefined\}/);
  });
});

describe("compact layout pieces", () => {
  it("VariantLayout: staff 200px, chat replaces staff, availability replaces the roster", () => {
    const at = VARIANT_LAYOUT_SRC.indexOf("if (compact)");
    expect(at).toBeGreaterThan(-1);
    const block = VARIANT_LAYOUT_SRC.slice(at, VARIANT_LAYOUT_SRC.indexOf('data-layout="c"', at));
    expect(block).toMatch(/w-\[200px\] flex-none\$\{chatOpen \? " hidden" : ""\}/);
    expect(block).toMatch(/\{chatPanel\}/);
    expect(block).toMatch(/hasSelection \? "hidden" : "flex min-h-0 flex-1 flex-col"/);
    expect(block).not.toMatch(/max-h-\[45%\]/);
    expect(block).not.toMatch(/chatSlotRef/);
    expect(block).not.toMatch(/AvailabilityPlaceholder/);
  });

  it("WorkerList hides its floating chevrons when asked", () => {
    expect(WORKER_LIST_SRC).toMatch(/canScrollUp && !hideScrollChevrons/);
    expect(WORKER_LIST_SRC).toMatch(/canScrollDown && !hideScrollChevrons/);
  });

  it("WorkerList compact rows: 40px, px-2, gap-2, 24px avatar", () => {
    // applied from the list root so the row markup (guarded by other tests) stays literal
    expect(WORKER_LIST_SRC).toMatch(/compactRows \? ` \$\{COMPACT_ROWS\}`/);
    for (const cls of [
      "[&_[data-testid=staff-member]]:min-h-[40px]",
      "[&_[data-testid=staff-member]]:px-2",
      "[&_[data-testid=staff-member]]:gap-2",
      "[&_[data-staff-avatar]]:w-6",
      "[&_[data-staff-avatar]>div]:w-6",
    ]) {
      expect(WORKER_LIST_SRC).toContain(`"${cls}"`);
    }
    expect(WORKER_LIST_SRC).toMatch(/className="relative w-8 h-8 flex-shrink-0" data-staff-avatar/);
  });

  it("compact staff selection bar: icon-only cancel keeps its aria-label", () => {
    expect(STAFF_HEADER_SRC).toMatch(/compact=\{compact\}/);
    expect(BULK_BAR_SRC).toMatch(/compact \? \(/);
    const compactBranch = BULK_BAR_SRC.slice(BULK_BAR_SRC.indexOf("compact ? ("), BULK_BAR_SRC.indexOf(") : ("));
    expect(compactBranch).toMatch(/aria-label=\{t\("cancelSelection"\)\}/);
    expect(compactBranch).toContain('data-testid="bulk-text-line"');
    expect(compactBranch).toContain('t("nSelected"');
    expect(compactBranch).toContain('t("selectAllShort")');
    expect(compactBranch).toContain('{t("delete")}');
    expect(compactBranch).not.toMatch(/basis-full/);
    expect(compactBranch).not.toContain("countPillClass");
    expect(compactBranch).not.toContain("title={selectAllLabel}");
  });

  it("compact bar hides All when everything is selected and styles delete as red text", () => {
    const compactBranch = BULK_BAR_SRC.slice(BULK_BAR_SRC.indexOf("compact ? ("), BULK_BAR_SRC.indexOf(") : ("));
    expect(compactBranch).toContain("!displayAllChecked &&");
    expect(compactBranch).toContain("text-red-600 dark:text-red-400");
  });

  it("posts bar uses the quiet text line in the current layouts only", () => {
    const AVAILABILITY_SRC = read("../../AvailabilityTableView.tsx");
    expect(AVAILABILITY_SRC).toContain("compact={quietSelectionBar}");
    expect(SHIFT_MANAGER_SRC).toContain("quietSelectionBar={!isCurrent}");
  });

  it("staff selection line is a footer of the staff box so rows never move", () => {
    const list = SHIFT_MANAGER_SRC.indexOf('<div className="flex-1 min-h-0 flex flex-col">{workerList}</div>');
    const footer = SHIFT_MANAGER_SRC.indexOf('data-testid="staff-selection-footer"');
    expect(list).toBeGreaterThan(-1);
    expect(footer).toBeGreaterThan(list);
    const footerSrc = SHIFT_MANAGER_SRC.slice(footer, SHIFT_MANAGER_SRC.indexOf("</div>", footer));
    expect(footerSrc).toMatch(/<BulkSelectionBar[\s\S]*kind="staff"[\s\S]*\bcompact\b[\s\S]*\bfooter\b/);
    expect(SHIFT_MANAGER_SRC).toContain("empty:hidden border-t border-border pt-2 mt-2");
    expect(SHIFT_MANAGER_SRC).toContain("hideSelectionBar={!isCurrent}");
    expect(STAFF_HEADER_SRC).toMatch(/hideSelectionBar\?: boolean/);
    expect(STAFF_HEADER_SRC).toMatch(/!hideSelectionBar && \(/);
  });

  it("footer form: opacity-only animation and a 400ms click guard", () => {
    expect(BULK_BAR_SRC).toMatch(/footer\?: boolean/);
    expect(BULK_BAR_SRC).toContain("animate-fade-in");
    expect(BULK_BAR_SRC).toContain("animate-fade-out");
    expect(BULK_BAR_SRC).toContain("motion-reduce:animate-none");
    expect(BULK_BAR_SRC).toMatch(/FOOTER_CLICK_GUARD_MS = 400/);
    expect(BULK_BAR_SRC).toContain("clearTimeout(timer)");
    expect(BULK_BAR_SRC).toContain("pointer-events-none");
    const tw = read("../../../../tailwind.config.js");
    expect(tw).toMatch(/"fade-in": \{/);
    expect(tw).toMatch(/"fade-out": \{/);
    expect(tw).toMatch(/"fade-out": "fade-out 0\.15s ease-in forwards"/);
  });

  it("selectAllShort exists in both locales", () => {
    const en = JSON.parse(read("../../../locales/en.json"));
    const he = JSON.parse(read("../../../locales/he.json"));
    expect(en.selectAllShort).toBe("All");
    expect(he.selectAllShort).toBe("הכל");
  });

  it("availability close button is 32px with an existing close label", () => {
    expect(HEATMAP_COMPACT_SRC).toMatch(/data-testid="availability-close"/);
    expect(HEATMAP_COMPACT_SRC).toMatch(/aria-label=\{t\("close"\)\}/);
    expect(HEATMAP_COMPACT_SRC).toMatch(/w-8 h-8/);
  });

  it("roster title is screen-reader only when compact", () => {
    expect(SCHEDULE_HEADER_SRC).toMatch(/compact \? "sr-only" : "text-base font-bold m-0"/);
  });

  it("section headers drop their stats text when compact", () => {
    expect(SCHEDULE_HEADER_SRC).toMatch(/\{!compact && \(\s*<ScheduleStats/);
    expect(STAFF_HEADER_SRC).toMatch(/\{!compact && \(/);
  });
});

describe("desktop: slim bar in the assistant column, assistant at the row's end", () => {
  const desktop = VARIANT_LAYOUT_SRC.slice(VARIANT_LAYOUT_SRC.indexOf('data-layout="c"'));

  it("has no header prototype left", () => {
    for (const src of [SHIFT_MANAGER_SRC, VARIANT_LAYOUT_SRC]) {
      expect(src).not.toContain("headerVariant");
      expect(src).not.toContain("header-variant");
      expect(src).not.toContain("headerRail");
      expect(src).not.toContain("rail=");
    }
    expect(JSON.parse(read("../../../locales/en.json"))).not.toHaveProperty("headerVariant");
    expect(JSON.parse(read("../../../locales/he.json"))).not.toHaveProperty("headerVariant");
  });

  it("renders the full-width header only in short mode and the slim bar in the assistant column on desktop", () => {
    expect(SHIFT_MANAGER_SRC).toContain("{isShort ? header : null}");
    expect(SHIFT_MANAGER_SRC).toContain("assistantHeader={isShort ? undefined : header}");
    expect(SHIFT_MANAGER_SRC).toContain('data-testid={assistantColumnHeader ? "assistant-column-header" : undefined}');
    // desktop's bar follows the document direction; short and legacy stay LTR
    expect(SHIFT_MANAGER_SRC).toContain('dir={assistantColumnHeader ? undefined : "ltr"}');
    expect(SHIFT_MANAGER_SRC).toContain("const assistantColumnHeader = !isCurrent && !isShort;");
    // the user menu opens below the profile button, aligned to its end
    expect(SHIFT_MANAGER_SRC).toContain('className="absolute end-0 mt-2 w-48 bg-popover');
  });

  it("no longer floats a wand over the roster/staff column", () => {
    expect(VARIANT_LAYOUT_SRC).not.toMatch(/floating/);
    expect(desktop).toMatch(
      /<div className="relative flex min-h-0 min-w-0 flex-1" style=\{look\.mainStyle\}>\s*<div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">/
    );
  });

  it("orders the row: roster/staff column, then the handle, then the chat slot", () => {
    const roster = desktop.indexOf('data-testid="roster-region"');
    const handle = desktop.indexOf("<AssistantResizeHandle");
    const slot = desktop.indexOf("ref={chatSlotRef}");
    expect(roster).toBeGreaterThan(-1);
    expect(handle).toBeGreaterThan(roster);
    expect(slot).toBeGreaterThan(handle);
  });
});
