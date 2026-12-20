import { readFileSync } from "fs";
import { resolve } from "path";

// The phone's Staff tab header: sort and clear-all, matching the desktop staff box.
// Jest runs in node and these checks read the sources as text.

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");
const staffTab = read("../StaffTab.tsx");
const mobileShell = read("../MobileShell.tsx");
const header = read("../../StaffSectionHeader.tsx");

const headerRow = (() => {
  const start = staffTab.indexOf("{/* Header */}");
  return staffTab.slice(start, staffTab.indexOf("{/* Search by name", start));
})();

describe("StaffTab header actions", () => {
  it("title and count sit together at the start; the count keeps the search form", () => {
    expect(headerRow).toMatch(
      /<div className="flex items-center gap-2">\s*<h1 className="text-lg font-bold">\{t\("staff"\)\}<\/h1>\s*<span className="text-sm text-muted-foreground tabular-nums">/
    );
    expect(headerRow).toMatch(/`\$\{visibleStaff\.length\}\/\$\{userShiftData\.length\}`/);
    expect(headerRow).toMatch(/t\("membersCount", \{ count: userShiftData\.length \}\)/);
  });

  it("sort then trash, at the row's end, only with staff", () => {
    const gate = headerRow.indexOf("{userShiftData.length > 0 && (");
    const sort = headerRow.indexOf("<StaffSortMenu");
    const trash = headerRow.indexOf('data-testid="staff-clear"');
    expect(gate).toBeGreaterThan(headerRow.indexOf("</h1>"));
    expect(sort).toBeGreaterThan(gate);
    expect(trash).toBeGreaterThan(sort);
    expect(headerRow).toMatch(/\{onClearAll && \(\s*<button/);
  });

  it("44px icon buttons like the Assignments tab's, labelled", () => {
    const button = headerRow.slice(headerRow.lastIndexOf("<button", headerRow.indexOf('data-testid="staff-clear"')));
    expect(button).toMatch(/aria-label=\{t\("clear"\)\}\s*title=\{t\("clear"\)\}/);
    expect(button).toContain("p-2 rounded-control hover:bg-accent min-h-[44px] min-w-[44px] flex items-center justify-center");
    expect(button).toContain('<IconTrash size={18} className="text-muted-foreground" />');
    const menu = headerRow.slice(headerRow.indexOf("<StaffSortMenu"), headerRow.indexOf("/>", headerRow.indexOf("<StaffSortMenu")));
    expect(menu).toContain("value={staffSort}");
    expect(menu).toContain("onChange={changeStaffSort}");
    expect(menu).toMatch(/triggerClassName="p-2 rounded-control hover:bg-accent min-h-\[44px\] min-w-\[44px\] /);
    expect(menu).toContain("iconSize={18}");
    expect(menu).toContain('menuAlign="end"');
    expect(menu).toContain('itemClassName="min-h-[44px]"');
    // the shared menu: exported, labelled sortStaff, testid staff-sort
    expect(header).toMatch(/export function StaffSortMenu\(/);
    expect(header).toMatch(/data-testid="staff-sort"\s*aria-label=\{t\("sortStaff"\)\}/);
  });
});

describe("StaffTab sort", () => {
  it("remembers the same preference as desktop", () => {
    expect(staffTab).toMatch(/useState<StaffSortMode>\(readStaffSort\)/);
    expect(staffTab).toMatch(/setStaffSort\(mode\);\s*writeStaffSort\(mode\);/);
  });

  it("sorts with sortStaff + countAssignments, then filters by the search; rows render the result", () => {
    expect(staffTab).toMatch(
      /const sortedStaff = sortStaff\([\s\S]*?\(userId\) => countAssignments\(assignments, userId\),\s*staffSort\s*\)/
    );
    const sorted = staffTab.indexOf("const sortedStaff = sortStaff(");
    const filtered = staffTab.indexOf("const visibleStaff = filterStaffBySearch(sortedStaff,");
    expect(filtered).toBeGreaterThan(sorted);
    expect(staffTab).toMatch(/\{visibleStaff\.map\(\(userData\) =>/);
  });
});

describe("StaffTab clear-all confirmation", () => {
  const start = staffTab.indexOf("<Dialog open={isClearDialogOpen}");
  const dialog = staffTab.slice(start, staffTab.indexOf("</Dialog>", start));

  it("the phone's back button closes it", () => {
    expect(staffTab).toMatch(/useBackToClose\(isClearDialogOpen, \(\) => setIsClearDialogOpen\(false\)\)/);
  });

  it("has the strings, a cancel and a destructive confirm", () => {
    expect(start).toBeGreaterThan(-1);
    expect(dialog).toContain('{t("clearAllStaffTitle")}');
    expect(dialog).toContain('t("clearAllStaffDescription", { count: userShiftData.length })');
    expect(dialog).toMatch(/variant="outline" onClick=\{\(\) => setIsClearDialogOpen\(false\)\}/);
    expect(dialog).toContain('{t("cancel")}');
    expect(dialog).toMatch(/variant="destructive"\s*data-testid="staff-clear-confirm"/);
    expect(dialog).toContain('{t("clearAllStaffConfirm")}');
  });

  it("confirm clears, resets the search and closes", () => {
    expect(dialog).toMatch(/onClearAll\?\.\(\);\s*setSearch\(""\);[\s\S]*?setIsClearDialogOpen\(false\);/);
  });
});

describe("MobileShell wires the phone's clear-all", () => {
  it("passes onClearAll: removeUsers with every staff id, then leaves multi-select", () => {
    const tab = mobileShell.slice(mobileShell.indexOf("<StaffTab"), mobileShell.indexOf("/>", mobileShell.indexOf("onClearAll=")));
    expect(tab).toMatch(
      /onClearAll=\{\(\) => \{[\s\S]*?removeUsers\(\(recoilState\.userShiftData \|\| \[\]\)\.map\(\(u\) => u\.user\.id\)\);\s*exitMulti\(\);\s*\}\}/
    );
  });
});
