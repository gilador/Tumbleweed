// Regression guard for the mobile AssignmentsTab collapsible header chevrons.
// Reads the source as text and asserts the icon-based chevrons and a11y
// attributes are in place (no text triangles left behind).

import { readFileSync } from "fs";
import { resolve } from "path";

const assignmentsTab = readFileSync(
  resolve(__dirname, "../AssignmentsTab.tsx"),
  "utf-8"
);

describe("AssignmentsTab — collapsible header chevrons", () => {
  it("no longer uses text triangles for expand state", () => {
    expect(assignmentsTab).not.toContain("▾");
    expect(assignmentsTab).not.toContain("▸");
  });

  it("renders a down/right tabler chevron pair in both headers", () => {
    const matches = assignmentsTab.match(/IconChevronDown size=\{22\}/g) ?? [];
    expect(matches.length).toBe(2);
    expect(assignmentsTab.match(/IconChevronRight size=\{22\}/g)?.length ?? 0).toBe(2);
  });

  it("mirrors the collapsed chevron for RTL via icon-flip", () => {
    const matches = assignmentsTab.match(/icon-flip/g) ?? [];
    expect(matches.length).toBeGreaterThanOrEqual(2);
  });

  it("exposes aria-expanded on both section header buttons", () => {
    const matches = assignmentsTab.match(/aria-expanded=\{expanded\}/g) ?? [];
    expect(matches.length).toBe(2);
  });
});
