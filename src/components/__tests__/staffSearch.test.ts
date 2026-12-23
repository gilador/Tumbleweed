import { readFileSync } from "fs";
import { resolve } from "path";

// Staff search (desktop staff box and the phone's staff tab). Jest runs in node, so these checks
// read the sources as text; the matching itself is unit-tested in service/__tests__/staffSearch.test.ts.

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");
const header = read("../StaffSectionHeader.tsx");
const workerList = read("../WorkerList.tsx");
const shiftManager = read("../ShiftManager.tsx");
const selectionStore = read("../../stores/selectionStore.ts");
const staffTab = read("../mobile/StaffTab.tsx");
const en = JSON.parse(read("../../locales/en.json"));
const he = JSON.parse(read("../../locales/he.json"));

describe("staff search state", () => {
  it("is a session-only Recoil atom with an empty default", () => {
    expect(selectionStore).toMatch(
      /export const staffSearchState = atom<string>\(\{\s*key: "staffSearchState",\s*default: "",\s*\}\)/
    );
  });
});

describe("desktop staff header search", () => {
  it("has a search toggle before the \"more\" menu, after Qualifications where that button is shown, only with the sort choices", () => {
    expect(header).toMatch(/const searchEnabled = Boolean\(sortMode && onSortChange\)/);
    const qualifications = header.indexOf('data-testid="staff-manage-qualifications"');
    const toggle = header.indexOf('data-testid="staff-search-toggle"');
    expect(qualifications).toBeGreaterThan(header.indexOf("{sortMode && onSortChange && ("));
    expect(toggle).toBeGreaterThan(qualifications);
    // only that button depends on it, not the search
    expect(header.slice(header.indexOf("{qualificationsButton && ("), toggle)).toMatch(/<\/button>\s*\)\}\s*<button/);
    expect(header.indexOf("<StaffMoreMenu")).toBeGreaterThan(toggle);
    const button = header.slice(header.lastIndexOf("<button", toggle), header.indexOf("</button>", toggle));
    expect(button).toMatch(/aria-label=\{t\("searchStaff"\)\}\s*title=\{t\("searchStaff"\)\}/);
    expect(button).toMatch(/aria-expanded=\{searchOpen\}/);
    expect(button).toContain("className={`${quietTool(searchOpen)} w-7`}");
    expect(header).toMatch(/const QUIET_TOOL =\s*"[^"]*\bh-7 rounded-control\b/);
    expect(button).toMatch(/<IconSearch /);
  });

  it("opens a search row under the controls row with a focused input bound to the atom", () => {
    expect(header).toMatch(/useRecoilState\(staffSearchState\)/);
    expect(header).toMatch(/useState\(\(\) => search !== ""\)/);
    const row = header.indexOf('data-testid="staff-search-row"');
    expect(row).toBeGreaterThan(header.indexOf('data-testid="staff-controls-row"'));
    const input = header.slice(header.indexOf("<input", row), header.indexOf("/>", header.indexOf("<input", row)));
    expect(input).toMatch(/data-testid="staff-search-input"/);
    expect(input).toMatch(/role="searchbox"/);
    expect(input).toMatch(/placeholder=\{t\("searchStaffPlaceholder"\)\}/);
    expect(input).toMatch(/onChange=\{\(e\) => setSearch\(e\.target\.value\)\}/);
    expect(input).toMatch(/autoFocus/);
    expect(input).toMatch(/\bh-8\b/);
    expect(header).toMatch(/aria-label=\{t\("clearSearch"\)\}/);
  });

  it("Escape clears a query first, closes an empty row, and never reaches the page", () => {
    const fn = header.slice(header.indexOf("const onSearchKeyDown"), header.indexOf("};", header.indexOf("const onSearchKeyDown")));
    expect(fn).toMatch(/if \(e\.key !== "Escape"\) return;/);
    expect(fn).toMatch(/e\.stopPropagation\(\);/);
    expect(fn).toMatch(/if \(search !== ""\) setSearch\(""\);\s*else closeSearch\(\);/);
    expect(header).toMatch(/const closeSearch = \(\) => \{\s*setSearch\(""\);\s*setSearchOpen\(false\);/);
    expect(header).toMatch(/onClick=\{\(\) => \(searchOpen \? closeSearch\(\) : setSearchOpen\(true\)\)\}/);
  });

  it("shows no count, also while searching", () => {
    expect(header).not.toMatch(/matchCount/);
    expect(header).not.toMatch(/countText/);
    expect(header).not.toMatch(/\/\$\{staffCount\}/);
  });
});

describe("ShiftManager filters the displayed staff", () => {
  it("filters the sorted list and uses it for the rows and the ranges", () => {
    expect(shiftManager).toMatch(/const staffSearch = useRecoilValue\(staffSearchState\)/);
    const sorted = shiftManager.indexOf("const sortedStaff =");
    const filtered = shiftManager.search(/const displayedStaff = isCurrent \? sortedStaff : filterStaffBySearch\(sortedStaff, staffSearch,/);
    expect(sorted).toBeGreaterThan(-1);
    expect(filtered).toBeGreaterThan(sorted);
    expect(shiftManager).toMatch(/const displayedStaffIds = displayedStaff\.map\(\(u\) => u\.id\)/);
    expect(shiftManager).toMatch(/<WorkerList\s*users=\{displayedStaff\}/);
  });

  it("passes the no-match text (only when there are staff to search) and no match count", () => {
    expect(shiftManager).not.toMatch(/matchCount/);
    expect(shiftManager).toMatch(/noMatchText=\{!isCurrent && storedStaff\.length > 0 && staffSearch\.trim\(\) !== "" \? t\("searchStaffNone"\) : undefined\}/);
  });
});

describe("WorkerList no-match line", () => {
  it("replaces the empty state when a no-match text is given", () => {
    expect(workerList).toMatch(/noMatchText\?: string/);
    const noMatch = workerList.search(/users\.length === 0 && noMatchText \? \(\s*<p data-testid="staff-no-match"/);
    expect(noMatch).toBeGreaterThan(-1);
    expect(noMatch).toBeLessThan(workerList.indexOf('data-testid="staff-empty"'));
  });
});

describe("phone staff tab search", () => {
  it("has a 44px search input with 16px text, only with staff", () => {
    expect(staffTab).toMatch(/userShiftData\.length > 0 && \(\s*<div className="relative flex items-center">/);
    const input = staffTab.slice(
      staffTab.indexOf('data-testid="staff-search-input"') - 100,
      staffTab.indexOf("/>", staffTab.indexOf('data-testid="staff-search-input"'))
    );
    expect(input).toMatch(/placeholder=\{t\("searchStaffPlaceholder"\)\}/);
    expect(input).toMatch(/enterKeyHint="search"/);
    expect(input).toMatch(/\bh-11\b/);
    expect(input).toMatch(/\btext-base\b/);
    expect(staffTab).toMatch(/aria-label=\{t\("clearSearch"\)\}/);
  });

  it("filters the rows and shows a no-match line, with no count beside the title", () => {
    expect(staffTab).toMatch(/const visibleStaff = filterStaffBySearch\(sortedStaff, search, \(u\) => u\.user\.name\)/);
    expect(staffTab).toMatch(/\{visibleStaff\.map\(\(userData\) =>/);
    expect(staffTab).not.toContain("visibleStaff.length}/");
    expect(staffTab).toMatch(/visibleStaff\.length === 0 \? \(\s*<p data-testid="staff-no-match"/);
    expect(staffTab).toMatch(/t\("searchStaffNone"\)/);
  });
});

describe("staff search locale keys", () => {
  it("English", () => {
    expect(en.searchStaff).toBe("Search staff");
    expect(en.searchStaffPlaceholder).toBe("Search by name");
    expect(en.searchStaffNone).toBe("No staff found");
    expect(en.clearSearch).toBe("Clear search");
  });

  it("Hebrew", () => {
    expect(he.searchStaff).toBe("חיפוש איש צוות");
    expect(he.searchStaffPlaceholder).toBe("חיפוש לפי שם");
    expect(he.searchStaffNone).toBe("לא נמצאו אנשי צוות");
    expect(he.clearSearch).toBe("ניקוי החיפוש");
  });
});
