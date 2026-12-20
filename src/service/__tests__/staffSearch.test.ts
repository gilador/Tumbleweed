import { filterStaffBySearch, matchesStaffSearch, normalizeStaffQuery } from "../staffSearch";

describe("normalizeStaffQuery", () => {
  it("trims and lower-cases", () => {
    expect(normalizeStaffQuery("  DaNa  ")).toBe("dana");
    expect(normalizeStaffQuery("   ")).toBe("");
  });
});

describe("matchesStaffSearch", () => {
  it("an empty query matches everything", () => {
    expect(matchesStaffSearch("Dana", "")).toBe(true);
    expect(matchesStaffSearch("Dana", "   ")).toBe(true);
  });

  it("matches a case-insensitive substring of the name", () => {
    expect(matchesStaffSearch("Dana Levi", "lev")).toBe(true);
    expect(matchesStaffSearch("Dana Levi", "DANA")).toBe(true);
    expect(matchesStaffSearch("Dana Levi", "  levi ")).toBe(true);
    expect(matchesStaffSearch("Dana Levi", "cohen")).toBe(false);
  });

  it("matches Hebrew names", () => {
    expect(matchesStaffSearch("נועה כהן", "כה")).toBe(true);
    expect(matchesStaffSearch("נועה כהן", " נועה ")).toBe(true);
    expect(matchesStaffSearch("נועה כהן", "לוי")).toBe(false);
  });
});

describe("filterStaffBySearch", () => {
  const people = [
    { id: "1", name: "Sam Taylor" },
    { id: "2", name: "Alex Kim" },
    { id: "3", name: "נועה כהן" },
    { id: "4", name: "samantha" },
  ];
  const name = (p: { name: string }) => p.name;

  it("returns the same array when the query is empty", () => {
    expect(filterStaffBySearch(people, "", name)).toBe(people);
    expect(filterStaffBySearch(people, "  ", name)).toBe(people);
  });

  it("keeps the order of the matches", () => {
    expect(filterStaffBySearch(people, "SAM", name).map((p) => p.id)).toEqual(["1", "4"]);
  });

  it("finds Hebrew names and returns nothing on no match", () => {
    expect(filterStaffBySearch(people, "כהן", name).map((p) => p.id)).toEqual(["3"]);
    expect(filterStaffBySearch(people, "zzz", name)).toEqual([]);
  });
});
