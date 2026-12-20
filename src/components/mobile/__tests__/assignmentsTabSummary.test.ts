// Regression guard for the mobile AssignmentsTab summary line and badge colors.

import { readFileSync } from "fs";
import { resolve } from "path";

const src = readFileSync(resolve(__dirname, "../AssignmentsTab.tsx"), "utf-8");
const loadLocale = (n: string) =>
  JSON.parse(readFileSync(resolve(__dirname, `../../../locales/${n}.json`), "utf-8"));

describe("AssignmentsTab summary", () => {
  it("renders the summary exactly once", () => {
    const m =
      src.match(
        /<AssignmentsSummary postCount=\{posts\.length\} staffCount=\{userShiftData\.length\} \/>/g
      ) ?? [];
    expect(m.length).toBe(1);
  });

  it("uses translated labels and a test id", () => {
    expect(src).toContain('t("posts")');
    expect(src).toContain('t("staff")');
    expect(src).toContain('data-testid="assignments-summary"');
  });

  it("badge follows the theme instead of bg-gray-100", () => {
    expect(src).not.toContain("bg-gray-100");
    expect(src).toContain("bg-muted text-muted-foreground");
  });

  it("locales have posts and staff keys", () => {
    for (const n of ["he", "en"]) {
      const l = loadLocale(n);
      expect(l).toHaveProperty("posts");
      expect(l).toHaveProperty("staff");
    }
  });
});
