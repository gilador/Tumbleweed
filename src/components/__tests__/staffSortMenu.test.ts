import { readFileSync } from "fs";
import { resolve } from "path";

// Current layouts: the staff box header's sort menu, and the display-only sort in ShiftManager.
// Jest runs in node and these checks read the sources as text.

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");
const STAFF_HEADER_SRC = read("../StaffSectionHeader.tsx");
const SHIFT_MANAGER_SRC = read("../ShiftManager.tsx");
const en = JSON.parse(read("../../locales/en.json"));
const he = JSON.parse(read("../../locales/he.json"));

describe("StaffSectionHeader sort menu", () => {
  it("desktop: the choices come before the Clear item in the \"more\" menu, only when wired", () => {
    const clear = STAFF_HEADER_SRC.indexOf('data-testid="staff-clear"');
    const sort = STAFF_HEADER_SRC.indexOf("<SortChoices", STAFF_HEADER_SRC.indexOf("function StaffMoreMenu("));
    expect(sort).toBeGreaterThan(-1);
    expect(clear).toBeGreaterThan(sort);
    expect(STAFF_HEADER_SRC).toMatch(/\{sortMode && onSortChange && \([\s\S]*?<StaffMoreMenu\s+sortMode=\{sortMode\}\s+onSortChange=\{onSortChange\}/);
  });

  it("the button is a 26px labelled menu button", () => {
    expect(STAFF_HEADER_SRC).toMatch(/data-testid="staff-sort"/);
    expect(STAFF_HEADER_SRC).toMatch(/aria-label=\{t\("sortStaff"\)\}\s*title=\{t\("sortStaff"\)\}/);
    expect(STAFF_HEADER_SRC).toMatch(/aria-haspopup="menu"\s*aria-expanded=\{open\}/);
    expect(STAFF_HEADER_SRC).toMatch(/h-\[26px\] w-\[26px\] rounded-control/);
    expect(STAFF_HEADER_SRC).toMatch(/<IconSortDescending /);
  });

  it("the menu is opaque, at the button's start edge, with four radio items", () => {
    expect(STAFF_HEADER_SRC).toMatch(/role="menu"/);
    expect(STAFF_HEADER_SRC).toMatch(/data-testid="staff-sort-menu"/);
    expect(STAFF_HEADER_SRC).toMatch(
      /className=\{`absolute top-full \$\{menuAlign === "end" \? "end-0" : "start-0"\} mt-1 [^`]*bg-popover text-popover-foreground border rounded-lg shadow-lg z-50/
    );
    // desktop default: the start edge (the phone passes menuAlign="end")
    expect(STAFF_HEADER_SRC).toMatch(/menuAlign = "start",/);
    expect(STAFF_HEADER_SRC).toMatch(/role="menuitemradio"\s*aria-checked=\{mode === value\}/);
    expect(STAFF_HEADER_SRC).toMatch(/\{mode === value && <IconCheck /);
    for (const key of ["nameAsc", "nameDesc", "assignmentsDesc", "assignmentsAsc"]) {
      expect(STAFF_HEADER_SRC).toContain(`"staffSort.${key}"`);
    }
    expect(STAFF_HEADER_SRC).toMatch(/\{STAFF_SORT_MODES\.map\(\(mode\) =>/);
  });

  it("a choice applies, closes and refocuses the button; Escape and outside clicks close it", () => {
    expect(STAFF_HEADER_SRC).toMatch(/onChange\(mode\);\s*close\(true\);/);
    expect(STAFF_HEADER_SRC).toMatch(/if \(refocus\) buttonRef\.current\?\.focus\(\);/);
    expect(STAFF_HEADER_SRC).toMatch(
      /if \(e\.key !== "Escape" \|\| e\.defaultPrevented\) return;\s*e\.preventDefault\(\);\s*close\(true\);/
    );
    expect(STAFF_HEADER_SRC).toMatch(/!wrapRef\.current\.contains\(e\.target as Node\)\) setOpen\(false\)/);
    // kept inside the staff box / viewport
    expect(STAFF_HEADER_SRC).toMatch(/closest\("\[data-testid=staff-section\]"\)/);
  });
});

describe("ShiftManager staff sort (display only, current layouts)", () => {
  it("remembers the mode", () => {
    expect(SHIFT_MANAGER_SRC).toMatch(/useState<StaffSortMode>\(readStaffSort\)/);
    expect(SHIFT_MANAGER_SRC).toMatch(/setStaffSort\(mode\);\s*writeStaffSort\(mode\);/);
    expect(SHIFT_MANAGER_SRC).toMatch(/sortMode=\{isCurrent \? undefined : staffSort\}/);
    expect(SHIFT_MANAGER_SRC).toMatch(/onSortChange=\{isCurrent \? undefined : changeStaffSort\}/);
  });

  it("sorts the WorkerList users only when not legacy", () => {
    expect(SHIFT_MANAGER_SRC).toMatch(
      /const sortedStaff = isCurrent\s*\? storedStaff\s*: sortStaff\(storedStaff, \(userId\) => countAssignments\(assignments, userId\), staffSort\);/
    );
    // the staff search filters the sorted list (current layouts only)
    expect(SHIFT_MANAGER_SRC).toMatch(
      /const displayedStaff = isCurrent \? sortedStaff : filterStaffBySearch\(sortedStaff, staffSearch, \(u\) => u\.name\);/
    );
    expect(SHIFT_MANAGER_SRC).toMatch(/<WorkerList\s*users=\{displayedStaff\}/);
  });

  it("Shift ranges follow the displayed order", () => {
    expect(SHIFT_MANAGER_SRC).toMatch(/staffViewClickPure\(activeStaffIds, userId, displayedStaffIds,/);
    expect(SHIFT_MANAGER_SRC).toMatch(/const currentIndex = displayedStaffIds\.indexOf\(userId\);/);
    expect(SHIFT_MANAGER_SRC).toMatch(/const rangeIds = displayedStaffIds\.slice\(start, end \+ 1\);/);
    expect(SHIFT_MANAGER_SRC).toMatch(/lastCheckedUserRef\.current = displayedStaffIds\.indexOf\(userId\);/);
  });
});

describe("staff sort locale keys", () => {
  it("English", () => {
    expect(en.sortStaff).toBe("Sort staff");
    expect(en.staffSort).toEqual({
      nameAsc: "Name A–Z",
      nameDesc: "Name Z–A",
      assignmentsDesc: "Most assignments first",
      assignmentsAsc: "Fewest assignments first",
    });
  });

  it("Hebrew", () => {
    expect(he.sortStaff).toBe("מיון אנשי הצוות");
    expect(he.staffSort).toEqual({
      nameAsc: "שם: א–ת",
      nameDesc: "שם: ת–א",
      assignmentsDesc: "הכי הרבה שיבוצים קודם",
      assignmentsAsc: "הכי מעט שיבוצים קודם",
    });
  });
});
