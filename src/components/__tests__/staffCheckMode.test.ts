import { readFileSync } from "fs";
import { resolve } from "path";

// Current layouts (short + desktop): a plain staff-row click is a VIEW selection (no checkboxes, no
// selection line); CHECK MODE (checkboxes + the footer line) is entered only from the row menu's
// Select and ends whenever the staff set is emptied or left. The legacy layout behaves as before.
// Jest runs in `node` env, so these are source-text assertions; the transitions themselves are
// unit-tested in selectionStore.test.ts.

const read = (p: string) => readFileSync(resolve(__dirname, p), "utf8");

const STORE = read("../../stores/selectionStore.ts");
const SHIFT_MANAGER = read("../ShiftManager.tsx");
const CONTEXT_MENU = read("../schedule/ContextMenu.tsx");
const TABLE_VIEW = read("../AvailabilityTableView.tsx");
const WEEKLY_GRID = read("../WeeklyRosterGrid.tsx");

const hookBody = (name: string) => {
  const at = STORE.indexOf(`const ${name} = `);
  expect(at).toBeGreaterThan(-1);
  return STORE.slice(at, STORE.indexOf("\n  };", at));
};

describe("staff check mode: state", () => {
  it("is an ephemeral boolean atom defaulting to off", () => {
    expect(STORE).toMatch(
      /export const staffCheckModeState = atom<boolean>\(\{\s*key: "staffCheckModeState",\s*default: false,\s*\}\)/
    );
  });

  it("the menu's Select path checks only that person and turns check mode on", () => {
    const body = hookBody("enterStaffCheckMode");
    expect(body).toMatch(/setMulti\(enterMultiPure\(\[userId\], "staff"\)\)/);
    expect(body).toMatch(/setSelectedStaffId\(null\)/);
    expect(body).toMatch(/setStaffCheckMode\(true\)/);
    expect(STORE.match(/setStaffCheckMode\(true\)/g)).toHaveLength(1);
  });

  it("exiting multi-select (Cancel/X, deselect-all, bulk delete, availability close) turns it off", () => {
    expect(hookBody("exitMulti")).toMatch(/setMulti\(null\);\s*setStaffCheckMode\(false\)/);
  });

  it("removing the last check turns it off", () => {
    expect(hookBody("toggleInMulti")).toMatch(
      /if \(toggleInMultiPure\(multi, id\) === null\) setStaffCheckMode\(false\)/
    );
    expect(hookBody("handleStaffRowClick")).toMatch(/if \(next === null\) setStaffCheckMode\(false\)/);
  });

  it("switching to posts multi-select turns it off", () => {
    expect(hookBody("enterMulti")).toMatch(/if \(kind === "staff"\) setSelectedStaffId\(null\);\s*else setStaffCheckMode\(false\)/);
    expect(hookBody("handlePostRowClick")).toMatch(
      /enterMultiPure\(\[postId\], "posts"\)\);\s*setSelectedStaffId\(null\);\s*setStaffCheckMode\(false\)/
    );
  });
});

describe("staff check mode: menu Select", () => {
  it("ContextMenu routes the staff Select to onSelectStaff when given, else the old row-click rule", () => {
    expect(CONTEXT_MENU).toMatch(/onSelectStaff\?: \(targetId: string\) => void;/);
    expect(CONTEXT_MENU).toMatch(
      /if \(kind === "posts"\) handlePostRowClick\(targetId\);\s*else if \(handlers\.onSelectStaff\) handlers\.onSelectStaff\(targetId\);\s*else handleStaffRowClick\(targetId\);/
    );
  });

  it("only the current layouts' menu gets onSelectStaff (enters check mode, sets the Shift anchor)", () => {
    expect(SHIFT_MANAGER.match(/onSelectStaff: selectStaffForCheck/g)).toHaveLength(1);
    const legacyStart = SHIFT_MANAGER.lastIndexOf("<ContextMenuRoot");
    expect(SHIFT_MANAGER.indexOf("onSelectStaff: selectStaffForCheck")).toBeLessThan(legacyStart);
    expect(SHIFT_MANAGER).toMatch(
      /const selectStaffForCheck = \(userId: string\) => \{\s*enterStaffCheckMode\(userId\);\s*lastCheckedUserRef\.current = /
    );
  });

  it("the current layouts' menu Delete drops the person from the selection (the last one ends check mode)", () => {
    expect(SHIFT_MANAGER).toMatch(
      // the menu's Delete asks first; the confirm removes the person and drops them from the selection
      /removeSingleUser\(id\);[\s\S]{0,120}if \(isMultiChecked\(id, "staff"\)\) toggleInMulti\(id\);/
    );
  });
});

describe("staff check mode: gating in ShiftManager", () => {
  it("checkboxes show only in check mode in the current layouts; legacy whenever staff multi is on", () => {
    expect(SHIFT_MANAGER).toMatch(/const staffChecking = inMulti\("staff"\) && \(isCurrent \|\| staffCheckMode\);/);
    expect(SHIFT_MANAGER).toMatch(/<WorkerList[\s\S]{0,2000}inStaffMulti=\{staffChecking\}/);
    expect(SHIFT_MANAGER).not.toMatch(/inStaffMulti=\{inMulti\("staff"\)\}/);
  });

  it("the current layouts get the view selection; legacy keeps the row-click/check rules", () => {
    expect(SHIFT_MANAGER).toMatch(/onViewSelect=\{isCurrent \? undefined : selectStaffForView\}/);
    expect(SHIFT_MANAGER).toMatch(/checkedUserIds=\{isCurrent \? checkedUserIds : activeStaffIds\}/);
    expect(SHIFT_MANAGER).toMatch(
      /const next = staffViewClickPure\(activeStaffIds, userId, displayedStaffIds, staffViewAnchorRef\.current, mods\);/
    );
    // several → the staff set; one → the single selection; none → cleared (exitMulti also ends check mode)
    expect(SHIFT_MANAGER).toMatch(
      /if \(next\.ids\.length > 1\) \{\s*enterMulti\(next\.ids, "staff"\);\s*\} else \{\s*exitMulti\(\);\s*setSelectedStaffId\(next\.ids\[0\] \?\? null\);\s*\}/
    );
  });

  it("the footer selection line is never shown for a staff view selection", () => {
    const footer = SHIFT_MANAGER.indexOf('data-testid="staff-selection-footer"');
    expect(footer).toBeGreaterThan(-1);
    const footerSrc = SHIFT_MANAGER.slice(footer, SHIFT_MANAGER.indexOf("<BulkSelectionBar", footer) + 20);
    expect(footerSrc).toMatch(/\{\(staffCheckMode \|\| multiSelectKind !== "staff"\) && \(\s*<BulkSelectionBar/);
  });

  it("the availability view's close X clears the selection in every non-legacy layout", () => {
    expect(SHIFT_MANAGER).toMatch(/onClose=\{isCurrent \? undefined : clearStaffSelection\}/);
  });
});

describe("roster highlight follows every selected person (current layouts)", () => {
  it("ShiftManager passes the active staff to the daily and weekly rosters, not in legacy", () => {
    expect(SHIFT_MANAGER).toMatch(/<WeeklyRosterGrid[\s\S]{0,600}highlightedUserIds=\{isCurrent \? undefined : activeStaffIds\}/);
    expect(SHIFT_MANAGER).toMatch(/<AvailabilityTableView[\s\S]{0,1200}highlightedUserIds=\{isCurrent \? undefined : activeStaffIds\}/);
  });

  it("both default to [selectedUserId] so the legacy output is unchanged", () => {
    expect(WEEKLY_GRID).toMatch(/highlightedUserIds\?: string\[\];/);
    expect(WEEKLY_GRID).toMatch(/highlightedUserIds \?\? \(selectedUserId != null \? \[selectedUserId\] : \[\]\)/);
    // the cell view is now an object field (the week grid's memoized row-days, WeekRowDay)
    expect(WEEKLY_GRID).toMatch(/isSelectedUser: assignedUserId != null && highlightIds\.includes\(assignedUserId\)/);
    expect(TABLE_VIEW).toMatch(/highlightedUserIds\?: string\[\];/);
    expect(TABLE_VIEW).toMatch(/highlightedUserIds \?\? \(selectedUserId \? \[selectedUserId\] : \[\]\)/);
  });

  it("day cards already highlight every staff id in the selection set", () => {
    expect(TABLE_VIEW).toMatch(/multiSelectKind === "staff" && multiSelected \? multiSelected : EMPTY_SET/);
  });
});
