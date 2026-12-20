// Source-shape guard for "long press a staff row to edit it".

import { readFileSync } from "fs";
import { resolve } from "path";

const staffTab = readFileSync(resolve(__dirname, "../StaffTab.tsx"), "utf-8");
const readLocale = (l: string) =>
  JSON.parse(
    readFileSync(resolve(__dirname, `../../../locales/${l}.json`), "utf-8")
  ) as Record<string, unknown>;
const en = readLocale("en");
const he = readLocale("he");

describe("StaffTab — long-press edit", () => {
  it("renders a delete button in the edit row with accessible name", () => {
    expect(staffTab).toMatch(/data-testid="edit-staff-delete"/);
    expect(staffTab).toMatch(/aria-label=\{t\("delete"\)\}/);
  });

  it("gives save and cancel buttons accessible names and type=button", () => {
    expect(staffTab).toMatch(/aria-label=\{t\("saveName"\)\}/);
    expect(staffTab).toMatch(/aria-label=\{t\("cancel"\)\}/);
    expect(staffTab.match(/type="button"/g)!.length).toBeGreaterThanOrEqual(3);
  });

  it("selects the old name on focus and lets the input shrink", () => {
    expect(staffTab).toMatch(/onFocus=\{\(e\) => e\.currentTarget\.select\(\)\}/);
    expect(staffTab).toMatch(/className="min-w-0 flex-1/);
  });

  it("shows the hint only with staff present and outside multi-select", () => {
    expect(staffTab).toMatch(/data-testid="staff-edit-hint"/);
    expect(staffTab).toMatch(
      /userShiftData\.length > 0 && !inStaffMulti && \(\s*<p data-testid="staff-edit-hint"/
    );
    expect(staffTab).toMatch(/t\("staffLongPressHint"\)/);
  });

  it("defines the used locale keys in both languages", () => {
    for (const key of ["staffLongPressHint", "saveName", "delete", "cancel"]) {
      expect(typeof en[key]).toBe("string");
      expect(typeof he[key]).toBe("string");
    }
  });
});
