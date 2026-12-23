// Source-text guards for the phone shell: the "more" button on staff rows, the tablet-width column,
// and the back button closing overlays (useBackToClose) instead of leaving the app.

import { readFileSync } from "fs";
import { resolve } from "path";

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");
const staffTab = read("../StaffTab.tsx");
const shell = read("../MobileShell.tsx");
const en = JSON.parse(read("../../../locales/en.json"));
const he = JSON.parse(read("../../../locales/he.json"));

describe("StaffTab: visible 'more' button", () => {
  const button = staffTab.slice(staffTab.indexOf('data-testid="staff-row-more"') - 200, staffTab.indexOf("<IconDotsVertical"));

  it("renders a 44px IconDotsVertical button with an accessible name on every row outside edit and multi-select", () => {
    expect(staffTab).toMatch(/\{!isEditing && !inStaffMulti && \(\s*<button\s+type="button"\s+data-testid="staff-row-more"/);
    expect(button).toMatch(/aria-label=\{t\("moreActions"\)\}/);
    expect(button).toMatch(/min-h-\[44px\] min-w-\[44px\]/);
    expect(staffTab).toMatch(/<IconDotsVertical size=\{18\} aria-hidden="true" \/>/);
  });

  it("opens the same actions as the long press, without triggering the row tap or the long press", () => {
    expect(button).toMatch(/onPointerDown=\{\(e\) => e\.stopPropagation\(\)\}/);
    expect(button).toMatch(/e\.stopPropagation\(\);\s*openRowActions\(userData\.user\.id\)/);
    // the long press goes through the same function
    expect(staffTab).toMatch(/if \(editingUserId !== null\) return;\s*openRowActions\(userId\)/);
  });

  it("has the label in both languages", () => {
    expect(en.moreActions).toBe("More actions");
    expect(he.moreActions).toBe("פעולות נוספות");
    expect(Object.keys(en).sort()).toEqual(Object.keys(he).sort());
  });
});

describe("MobileShell at tablet widths", () => {
  it("caps every tab's content to a centred max-w-2xl column", () => {
    expect(shell).toContain('export const MOBILE_COLUMN = "mx-auto w-full max-w-2xl"');
    for (const tab of ["<SettingsTab", "<StaffTab", "<AssignmentsTab"]) {
      const at = shell.indexOf(tab);
      expect(shell.slice(at - 60, at)).toContain("<div className={MOBILE_COLUMN}>");
    }
    const avail = shell.indexOf("<StaffAvailability");
    expect(shell.slice(avail - 80, avail)).toContain("<div className={`${MOBILE_COLUMN} h-full`}>");
    const qualifications = shell.indexOf("<QualificationsTab");
    expect(shell.slice(qualifications - 80, qualifications)).toContain("<div className={`${MOBILE_COLUMN} h-full`}>");
  });

  it("caps the bottom sheets the same way", () => {
    expect(read("../ReassignSheet.tsx")).toContain("relative mx-auto w-full max-w-2xl");
    expect(read("../AssistantDrawer.tsx")).toContain("relative mx-auto flex w-full max-w-2xl");
    expect(read("../BottomSheet.tsx")).toMatch(/relative mx-auto flex max-h-\[85%\] w-full max-w-2xl/);
  });
});

describe("back button closes overlays in the phone shell", () => {
  it.each([
    ["../MobileShell.tsx", 'useBackToClose(route.screen === "staff-availability", handleBack)'],
    ["../MobileShell.tsx", "useBackToClose(inStaffMulti, exitMulti)"],
    ["../QualificationsTab.tsx", "useBackToClose(!!pages.current, pages.backToList)"],
    ["../AssistantDrawer.tsx", "useBackToClose(open, onClose)"],
    ["../ReassignSheet.tsx", "useBackToClose(true, onClose)"],
    ["../BottomSheet.tsx", "useBackToClose(true, onClose)"],
    ["../AssignmentsTab.tsx", "useBackToClose(isClearDialogOpen, () => setIsClearDialogOpen(false))"],
    ["../MobileTopBar.tsx", "useBackToClose(showUserMenu, () => setShowUserMenu(false))"],
    ["../MobileTopBar.tsx", "useBackToClose(isSettingsOpen, () => setIsSettingsOpen(false))"],
    ["../MobileTopBar.tsx", "useBackToClose(showDebugDialog, () => setShowDebugDialog(false))"],
    ["../ShiftTimesCard.tsx", "useBackToClose(intensity.confirmState.open, intensity.cancelConfirm)"],
    ["../StaffAvailability.tsx", "useBackToClose(pendingBulk !== null, () => setPendingBulk(null))"],
    // shared with the desktop layout: only in the phone shell
    ["../../SharePopup.tsx", "useBackToClose(open, () => setOpen(false), inPhoneShell)"],
    ["../../BulkSelectionBar.tsx", "useBackToClose(isDeleteDialogOpen, () => setIsDeleteDialogOpen(false), inPhoneShell)"],
    ["../../RosterSwitcher.tsx", "useBackToClose(isOpen, () => setIsOpen(false), inPhoneShell)"],
  ])("%s: %s", (file, call) => {
    expect(read(file)).toContain(call);
  });

  it("switching tabs adds no history entries", () => {
    const handler = shell.slice(shell.indexOf("const handleTabChange"), shell.indexOf("const handleNavigateToAvailability"));
    expect(handler).not.toMatch(/history|useBackToClose/);
  });
});
