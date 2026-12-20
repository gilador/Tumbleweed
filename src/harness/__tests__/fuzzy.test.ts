import { fuzzyMatch, levenshtein, ratio, FUZZY_RATIO_MIN } from "../fuzzy";

describe("levenshtein / ratio", () => {
  it("computes edit distance", () => {
    expect(levenshtein("dawn", "dawm")).toBe(1);
    expect(levenshtein("gate", "guard")).toBe(3);
    expect(levenshtein("", "abc")).toBe(3);
  });
  it("matches Python difflib.SequenceMatcher.ratio()", () => {
    // values computed with CPython difflib
    expect(ratio("emanuel", "emmanuel")).toBeCloseTo(0.9333, 4);
    expect(ratio("daneil", "daniel")).toBeCloseTo(0.8333, 4);
    expect(ratio("kitchn", "kitchen")).toBeCloseTo(0.9231, 4);
    expect(ratio("evening", "eve")).toBeCloseTo(0.6, 4);
    expect(ratio("watchtower", "tower")).toBeCloseTo(0.6667, 4);
  });
});

describe("length-aware fuzzy (spec)", () => {
  it("3 characters or fewer: exact only", () => {
    expect(fuzzyMatch("eve", "eva").ok).toBe(false);
    expect(fuzzyMatch("noa", "noa").ok).toBe(true);
    expect(fuzzyMatch("no", "noa").ok).toBe(false);
  });
  it("a candidate of 3 characters or fewer is never reached by fuzzing a longer word", () => {
    expect(fuzzyMatch("evee", "eve").ok).toBe(false);
    expect(fuzzyMatch("evening", "eve").ok).toBe(false);
  });
  it("4-5 characters: at most 1 edit", () => {
    expect(fuzzyMatch("dawm", "dawn").ok).toBe(true);
    expect(fuzzyMatch("jnue", "june").ok).toBe(false); // 2 edits (transposition)
    expect(fuzzyMatch("tower", "towr").ok).toBe(true);
    expect(fuzzyMatch("gates", "gate").ok).toBe(true);
  });
  it(`longer: ratio >= ${FUZZY_RATIO_MIN}`, () => {
    expect(fuzzyMatch("emanuel", "emmanuel").ok).toBe(true);
    expect(fuzzyMatch("daneil", "daniel").ok).toBe(true);
    expect(fuzzyMatch("watchtower", "tower").ok).toBe(false);
    expect(fuzzyMatch("jonathon", "jonathan").score).toBeGreaterThan(0.8);
  });
});
