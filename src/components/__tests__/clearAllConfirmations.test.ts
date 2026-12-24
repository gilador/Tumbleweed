import { readFileSync } from "fs";
import { resolve } from "path";
import { hasCustomAvailability } from "../availabilityHeatmapHelpers";
import { removeStaffFromState } from "../../service/removeStaff";
import type { ShiftState } from "../../stores/shiftStore";
import type { Constraint } from "../../models";

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");
const header = read("../StaffSectionHeader.tsx");
const shiftManager = read("../ShiftManager.tsx");
const layout = read("../layout/VariantLayout.tsx");
const userHandlers = read("../../hooks/useUserHandlers.ts");
const editing = read("../useAvailabilityEditing.ts");
const heatmap = read("../AvailabilityHeatmap.tsx");
const compact = read("../AvailabilityHeatmapCompact.tsx");
const mobileAvailability = read("../mobile/StaffAvailability.tsx");
const confirmDialog = read("../BulkAvailabilityConfirmDialog.tsx");
const rosterSwitcher = read("../RosterSwitcher.tsx");
const deleteRosterDialog = read("../DeleteRosterDialog.tsx");
const en = JSON.parse(read("../../locales/en.json"));
const he = JSON.parse(read("../../locales/he.json"));

describe("staff box Clear (current layouts)", () => {
  it("is the last item of the \"more\" menu, after the sort choices; only with staff and only when wired", () => {
    const add = header.indexOf('t("addUserShort")');
    const clear = header.indexOf('data-testid="staff-clear"');
    const menu = header.indexOf("function StaffMoreMenu(");
    const sort = header.indexOf("<SortChoices", menu);
    expect(add).toBeGreaterThan(-1);
    // the pill is wired only in the legacy layout, the menu only in the current ones
    expect(header).toContain("{onAdd && (");
    expect(header.indexOf("<StaffMoreMenu")).toBeGreaterThan(add);
    expect(sort).toBeGreaterThan(menu);
    expect(clear).toBeGreaterThan(sort);
    expect(header).toContain("onClearAll={staffCount > 0 ? onClearAll : undefined}");
    expect(header.slice(sort, clear)).toContain("{onClearAll && (");
    const button = header.slice(header.lastIndexOf("<button", clear), header.indexOf("</button>", clear));
    expect(button).toMatch(/onClick=\{\(\) => \{\s*close\(true\);\s*onClearAll\(\);\s*\}\}/);
    // a menu item in the danger colour: the trash icon and words that say it removes everyone
    expect(button).toContain('role="menuitem"');
    expect(button).toContain("<IconTrash size={14} />");
    expect(button).toContain('{t("staffRemoveAll")}');
    expect(button).toContain("text-destructive");
  });

  it("the tools are one group at the row's end, and that row never wraps", () => {
    const group = header.indexOf('<div className={`ms-auto flex items-center ');
    expect(group).toBeGreaterThan(header.indexOf('t("addUserShort")'));
    expect(group).toBeLessThan(header.indexOf('data-testid="staff-manage-qualifications"'));
    expect(group).toBeLessThan(header.indexOf("<StaffMoreMenu"));
    expect(header).toContain('${hideSelectionBar ? "" : "flex-wrap "}');
  });

  it("only the current layouts get the Clear (the legacy layout passes nothing)", () => {
    expect(shiftManager).toContain("onClearAll={isCurrent ? undefined : () => setIsClearStaffDialogOpen(true)}");
  });

  it("the click only opens a dialog; its confirm runs the bulk delete with every staff id", () => {
    const i = shiftManager.indexOf('t("clearAllStaffTitle")');
    expect(i).toBeGreaterThan(-1);
    const dialog = shiftManager.slice(shiftManager.lastIndexOf("<Dialog open={isClearStaffDialogOpen}", i), shiftManager.indexOf("</Dialog>", i));
    expect(dialog).toContain('t("clearAllStaffDescription", { count: recoilState.userShiftData?.length || 0 })');
    expect(dialog).toContain('variant="outline"');
    expect(dialog).toContain('{t("cancel")}');
    expect(dialog).toContain('variant="destructive"');
    expect(dialog).toContain('data-testid="staff-clear-confirm"');
    expect(dialog).toContain("onClick={() => clearAllStaff()}");
    expect(dialog).toContain('{t("clearAllStaffConfirm")}');

    const fn = shiftManager.slice(shiftManager.indexOf("const clearAllStaff = () => {"), shiftManager.indexOf("};", shiftManager.indexOf("const clearAllStaff = () => {")));
    expect(fn).toContain("staffBulkDelete((recoilState.userShiftData || []).map((u) => u.user.id));");
    expect(fn).toContain("setSelectedStaffId(null);");
    expect(fn).toContain("setIsClearStaffDialogOpen(false);");
    expect(shiftManager).toMatch(/const staffBulkDelete = \(ids: string\[\]\) => \{\s*removeUsers\(ids\);\s*exitMulti\(\);/);
  });

  it("the phone's Staff tab trash also only opens a dialog; its confirm runs onClearAll", () => {
    const staffTab = read("../mobile/StaffTab.tsx");
    const mobileShell = read("../mobile/MobileShell.tsx");
    const clear = staffTab.indexOf('data-testid="staff-clear"');
    expect(clear).toBeGreaterThan(-1);
    const button = staffTab.slice(staffTab.lastIndexOf("<button", clear), staffTab.indexOf("</button>", clear));
    expect(button).toContain("onClick={() => setIsClearDialogOpen(true)}");
    expect(button).not.toContain("onClearAll");
    const confirm = staffTab.indexOf('data-testid="staff-clear-confirm"');
    const dialog = staffTab.slice(staffTab.lastIndexOf("<Dialog open={isClearDialogOpen}", confirm), staffTab.indexOf("</Dialog>", confirm));
    expect(dialog).toContain('t("clearAllStaffTitle")');
    expect(dialog).toContain('variant="destructive"');
    expect(dialog).toMatch(/onClearAll\?\.\(\);/);
    expect(mobileShell).toMatch(/onClearAll=\{\(\) => \{[\s\S]*?removeUsers\(\(recoilState\.userShiftData \|\| \[\]\)\.map\(\(u\) => u\.user\.id\)\);\s*exitMulti\(\);/);
  });

  it("removeUsers empties the removed people's cells and drops their single selection", () => {
    expect(userHandlers).toContain("setRecoilState((prev) => removeStaffFromState(prev, userIds));");
    expect(userHandlers).toContain("if (selectedUserId !== null && userIds.includes(selectedUserId)) setSelectedUserId(null);");
  });

  it("the staff box is 288px at every desktop width (its header fits on one line with a two-digit count)", () => {
    expect(layout).toContain('<div className="min-h-0 w-[288px] flex-none" style={look.staffChildStyle}>{staff}</div>');
    expect(layout).not.toContain("w-[232px]");
  });

  it("locales have the dialog strings", () => {
    expect(en.clearAllStaffTitle).toBe("Remove all staff?");
    expect(en.clearAllStaffDescription).toBe(
      "This removes every staff member ({{count}}), together with their availability and their assignments. It can't be undone."
    );
    expect(en.clearAllStaffConfirm).toBe("Remove all");
    expect(he.clearAllStaffTitle).toBe("להסיר את כל אנשי הצוות?");
    expect(he.clearAllStaffDescription).toBe("הפעולה תסיר את כל אנשי הצוות ({{count}}), כולל הזמינות והשיבוצים שלהם. אי אפשר לבטל אותה.");
    expect(he.clearAllStaffConfirm).toBe("הסרת כולם");
    expect(en.staffRemoveAll).toBe("Remove all staff");
    expect(he.staffRemoveAll).toBe("הסרת כל אנשי הצוות");
    expect(typeof en.clear).toBe("string");
    expect(typeof he.clear).toBe("string");
  });
});

describe("removeStaffFromState", () => {
  const roster = (id: string, assignments: (string | null)[][]) => ({
    id,
    name: "",
    posts: [],
    hours: [],
    assignments,
    manuallyEditedSlots: {
      "0-0": { originalUserId: "a", currentUserId: "b" },
      "0-1": { originalUserId: null, currentUserId: "a" },
      "1-0": { originalUserId: "c", currentUserId: "a" },
    },
    customCellDisplayNames: {},
    scheduleMode: "24h" as const,
    startTime: "08:00",
    endTime: "18:00",
    startDate: null,
    cachedWeeklyState: {
      hours: [],
      assignments: [["a", "c"]],
      userShiftData: [{ user: { id: "a", name: "A" }, constraints: [], totalAssignments: 0 }],
      startDate: "2026-01-01",
    },
  });
  const user = (id: string) => ({ user: { id, name: id }, constraints: [], totalAssignments: 0 });
  const state = {
    rosters: [roster("r1", [["a", "b"], ["c", null]]), roster("r2", [["b", "a"]])],
    activeRosterId: "r1",
    userShiftData: [user("a"), user("b"), user("c")],
    hasInitialized: true,
    selectedShiftCount: null,
    syncStatus: "idle",
  } as unknown as ShiftState;

  it("removes the people and empties their cells in every roster", () => {
    const next = removeStaffFromState(state, ["a", "b"]);
    expect(next.userShiftData.map((u) => u.user.id)).toEqual(["c"]);
    expect(next.rosters[0].assignments).toEqual([[null, null], ["c", null]]);
    expect(next.rosters[1].assignments).toEqual([[null, null]]);
    expect(next.rosters[0].cachedWeeklyState?.assignments).toEqual([[null, "c"]]);
    expect(next.rosters[0].cachedWeeklyState?.userShiftData).toEqual([]);
    expect(next.rosters[0].manuallyEditedSlots).toEqual({ "1-0": { originalUserId: "c", currentUserId: null } });
  });

  it("removing everyone leaves no assignment at all", () => {
    const next = removeStaffFromState(state, ["a", "b", "c"]);
    expect(next.userShiftData).toEqual([]);
    for (const r of next.rosters) expect(r.assignments.flat().every((id) => id === null)).toBe(true);
  });
});

describe("availability quick actions ask before wiping a custom pattern", () => {
  const cell = (availability: boolean): Constraint => ({ availability, postID: "p", hourID: "h" });

  it("hasCustomAvailability: mixed = true, uniform = false, missing cells count as available", () => {
    expect(hasCustomAvailability([[[cell(true), cell(false)]]], 1, 2)).toBe(true);
    expect(hasCustomAvailability([[[cell(true), cell(true)]]], 1, 2)).toBe(false);
    expect(hasCustomAvailability([[[cell(false), cell(false)]]], 1, 2)).toBe(false);
    expect(hasCustomAvailability([[[cell(false)]], [[cell(true)]]], 1, 1)).toBe(true);
    expect(hasCustomAvailability([[[cell(false)]]], 1, 2)).toBe(true);
    expect(hasCustomAvailability([], 1, 2)).toBe(false);
  });

  it("the shared editing hook routes the four actions through a pending confirmation", () => {
    expect(editing).toContain("if (hasCustomAvailability(grids, posts.length, hours.length)) setPendingBulk(action);");
    expect(editing).toMatch(/const confirmBulk = \(\) => \{\s*if \(pendingBulk\) runBulk\(pendingBulk\);/);
  });

  it("both desktop renders call requestBulk and render the confirm dialog", () => {
    for (const src of [heatmap, compact]) {
      for (const a of ["available", "unavailable", "weekdays", "weekends"]) {
        expect(src).toContain(`requestBulk("${a}")`);
      }
      expect(src).not.toMatch(/handleSetAllAvailable\(|handleSetWeekdaysOnly|handleSetWeekendsOnly/);
      expect(src).toContain("<BulkAvailabilityConfirmDialog");
      expect(src).toContain("onConfirm={confirmBulk}");
    }
  });

  it("the phone's availability screen asks the same way", () => {
    for (const a of ["available", "unavailable", "weekdays", "weekends"]) {
      expect(mobileAvailability).toContain(`onClick={() => requestBulk("${a}")}`);
    }
    expect(mobileAvailability).toContain("hasCustomAvailability([userData.constraints], posts.length, hours.length)");
    expect(mobileAvailability).toContain("<BulkAvailabilityConfirmDialog");
  });

  it("the dialog: title, description with the action and count, cancel + destructive confirm", () => {
    expect(confirmDialog).toContain('t("bulkAvailabilityTitle")');
    expect(confirmDialog).toContain('t("bulkAvailabilityDescription", {');
    expect(confirmDialog).toContain('{t("cancel")}');
    expect(confirmDialog).toContain('variant="destructive"');
    expect(confirmDialog).toContain('data-testid="bulk-availability-confirm"');
    expect(confirmDialog).toContain('t("bulkAvailabilityConfirm")');
  });
});

describe("deleting a roster asks first", () => {
  it("the trash button only opens the dialog; its confirm deletes", () => {
    const trash = rosterSwitcher.indexOf("<IconTrash size={12}");
    const handler = rosterSwitcher.slice(rosterSwitcher.lastIndexOf("onClick={(e) => {", trash), trash);
    expect(handler).toContain("setPendingRemoveRosterId(roster.id);");
    expect(handler).not.toContain("removeRoster(");
    expect(rosterSwitcher).toMatch(/<DeleteRosterDialog\s+roster=\{pendingRemoveRoster\}[\s\S]*?onDelete=\{removeRoster\}/);
    expect(deleteRosterDialog).toContain('data-testid="roster-delete-confirm"');
    expect(deleteRosterDialog).toContain('t("deleteRosterTitle", { name: roster?.name || t("roster") })');
    expect(deleteRosterDialog).toContain('{t("deleteRosterDescription")}');
    expect(deleteRosterDialog).toContain('t("deleteRosterConfirm")');
  });
});

describe("locales", () => {
  it("both files have the new keys and identical key sets", () => {
    for (const l of [en, he]) {
      for (const k of [
        "clearAllStaffTitle",
        "clearAllStaffDescription",
        "clearAllStaffConfirm",
        "bulkAvailabilityTitle",
        "bulkAvailabilityDescription",
        "bulkAvailabilityConfirm",
        "deleteRosterTitle",
        "deleteRosterDescription",
        "deleteRosterLiveLinkNote",
        "deleteRosterLiveLinkFailed",
        "deleteRosterAnyway",
        "deleteRosterConfirm",
      ]) {
        expect(typeof l[k]).toBe("string");
      }
    }
    expect(Object.keys(he).sort()).toEqual(Object.keys(en).sort());
  });
});
