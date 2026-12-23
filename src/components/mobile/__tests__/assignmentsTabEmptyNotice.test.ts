// Regression guard: the mobile AssignmentsTab shows an inline setup checklist instead of a separate empty screen.

import { readFileSync } from "fs";
import { resolve } from "path";

const src = readFileSync(resolve(__dirname, "../AssignmentsTab.tsx"), "utf-8");
const loadLocale = (n: string) =>
  JSON.parse(readFileSync(resolve(__dirname, `../../../locales/${n}.json`), "utf-8"));

describe("AssignmentsTab setup checklist", () => {
  it("has no separate empty-state early return and one FAB / one summary", () => {
    expect(src).not.toContain('t("tapOptimizeToGenerate")');
    expect(src).not.toContain("// Empty state");
    expect((src.match(/<FloatingActionButton/g) ?? []).length).toBe(1);
    expect((src.match(/<AssignmentsSummary/g) ?? []).length).toBe(1);
  });

  it("the dashed notice is gone", () => {
    expect(src).not.toContain("assignments-empty-notice");
    expect(src).not.toContain("border-dashed");
    expect(src).not.toContain("canAutoAssign");
    expect(src).not.toContain("noAssignmentsYet");
  });

  it("renders the checklist under !setupDone && !hasAnyAssignments", () => {
    const i = src.indexOf("{!setupDone && !hasAnyAssignments && (");
    expect(i).toBeGreaterThan(-1);
    const block = src.slice(i, src.indexOf("</section>", i));
    expect(block).toContain('data-testid="setup-checklist"');
    expect(block).toContain('aria-labelledby="setup-title"');
    expect(block).toContain("rounded-lg bg-muted");
    expect(block).toContain('t("setupTitle")');
    expect(block).toContain('t("setupProgress"');
    expect(block).toContain("data-testid={`setup-step-${step.id}`}");
    expect(block).toContain("aria-current");
    expect(block).toContain('t("setupStepDone")');
    expect(block).toContain('t("emptyAssignmentsHint")');
  });

  it("steps are list items (not buttons); one setup-next button and one setup-skip", () => {
    const i = src.indexOf('data-testid="setup-checklist"');
    const block = src.slice(i, src.indexOf("</section>", i));
    expect(block).toMatch(/<li[^>]*\n?[^>]*data-testid=\{`setup-step-\$\{step\.id\}`\}/);
    expect(block).not.toMatch(/<button[^>]*setup-step-/);
    expect((block.match(/<button/g) ?? []).length).toBe(2);
    expect((block.match(/data-testid="setup-next"/g) ?? []).length).toBe(1);
    expect((block.match(/data-testid="setup-skip"/g) ?? []).length).toBe(1);
    expect(block).toContain("rounded-control");
  });

  it("defines the four steps and the button's targets", () => {
    for (const id of ["posts", "staff", "qualifications", "assign"]) {
      expect(src).toContain(`id: "${id}"`);
    }
    expect(src).toContain('onGoToTab?.("settings")');
    expect(src).toContain('onGoToTab?.("staff")');
    expect(src).toContain('onGoToTab?.("qualifications")');
    expect(src).toContain('t("setupAddPosts")');
    expect(src).toContain('t("setupAddStaff")');
    // last step: no card button (the floating button carries the action)
    expect(src).not.toContain("handleOptimizeClick");
    expect(src).not.toContain('label: t("findSchedule")');
    expect(src).toContain("{next && (");
    expect(src).toMatch(/: null;/);
    // the pill's label follows its one state (findScheduleButtonState)
    expect(src).toContain("state={findScheduleButtonState(runView, isOptimizeDisabled, isAlreadyOptimized)}");
    expect(src).not.toContain("IconWand");
    expect(src).toContain('onGoToTab?: (tab: "settings" | "staff" | "qualifications") => void');
  });

  it("the assign step is offered only when the roster can be covered", () => {
    expect(src).toContain("const canCover = canCoverRoster(");
    // covered: enough people, and enough qualified ones for the same (lightest) arrangement
    expect(src).toContain("const qualificationGap = gapFor(days);");
    expect(src).toContain("const staffDone = userShiftData.length > 0 && (posts.length === 0 || (canCover && !qualificationGap));");
    expect(src).toContain("const needsMoreStaff = postsDone && userShiftData.length > 0 && !staffDone;");
    expect(src).toMatch(/\{qualificationGap\s+\? qualificationGap\.text\s+: missingStaff > 0 \?/);
    const i = src.indexOf('data-testid="setup-need-staff"');
    expect(i).toBeGreaterThan(-1);
    const block = src.slice(i - 40, i + 400);
    expect(block).toContain("text-red-600 dark:text-red-400");
    expect(block).toContain('t("needMoreStaff", { count: missingStaff })');
    expect(block).toContain('t("noFeasibleSchedule")');
    // the count follows the solver's rule (a weekly roster needs two crews: no two days in a row)
    expect(src).toContain("const days = rosterDays(activeRoster.scheduleMode);");
    expect(src).toContain("const missingStaff = staffShortfall(posts.length, userShiftData.length, days);");
    expect(src).toMatch(/canCoverRoster\([\s\S]*?userShiftData\.length,\s+days\s+\)/);
    // the warning sits right after the setup-next button
    expect(src.indexOf('data-testid="setup-next"')).toBeLessThan(i);
  });

  it("locales have the new keys, drop the old ones, and match", () => {
    const he = loadLocale("he");
    const en = loadLocale("en");
    for (const l of [he, en]) {
      for (const k of ["setupTitle", "setupAddPosts", "setupAddStaff", "setupStepDone", "setupProgress", "setupAssignShort", "setupOptional", "setupSkip", "setupStepSkipped", "setupAddQualifications", "setupQualificationsHint", "emptyAssignmentsHint", "findSchedule", "tabNeedsSetup"]) {
        expect(typeof l[k]).toBe("string");
      }
      for (const k of [
        "tapOptimizeToGenerate",
        "noAssignmentsYet",
        "emptyAssignmentsNeedSetup",
        "emptyAssignmentsNeedStaff",
        "emptyAssignmentsNeedPosts",
        "highlightColor",
        "resetColor",
      ]) {
        expect(l).not.toHaveProperty(k);
      }
    }
    expect(Object.keys(he).sort()).toEqual(Object.keys(en).sort());
  });
});
