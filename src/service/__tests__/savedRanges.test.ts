/** The team's saved activity ranges: adding, the rules, removing and restoring, and reading damaged data. */
import {
  addSavedRange,
  BUILT_IN_RANGES,
  findByHours,
  RANGE_NAME_MAX,
  readSavedRanges,
  removeSavedRange,
  restoreSavedRange,
  SAVED_RANGES_MAX,
  savedRangeError,
} from "../savedRanges";
import { persistedPart } from "../../stores/persistenceHold";
import { mergeFiles, splitState } from "../driveSync/files";
import { isPristineDefault } from "../driveSync/pristine";
import { buildDefaultShiftData } from "../defaultShiftState";
import { teamState } from "../driveSync/__fixtures__/state";
import type { SavedRange } from "../../models";
import type { PersistedShiftData } from "../../stores/shiftStore";

const LUNCH: SavedRange = { id: "r-1", name: "Lunch service", start: "11:00", end: "15:30" };
const BRUNCH: SavedRange = { id: "r-2", name: "Brunch", start: "10:00", end: "14:00" };
const LATE: SavedRange = { id: "r-3", name: "Late bar", start: "20:00", end: "02:00" };
const BUILT_INS = BUILT_IN_RANGES.map((r) => ({ name: r.key === "morning" ? "Morning" : r.key, start: r.start, end: r.end }));

const state = (...savedRanges: SavedRange[]): PersistedShiftData => {
  const base = persistedPart(teamState());
  return savedRanges.length > 0 ? { ...base, savedRanges } : base;
};
/** `count` ranges, each with its own name and hours. */
const many = (count: number): SavedRange[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `r-${i}`,
    name: `Range ${i}`,
    start: `${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}`,
    end: "23:45",
  }));

describe("adding", () => {
  it("goes to the end of the list, with the name trimmed and an id of its own", () => {
    const before = state(LUNCH);
    const { state: after, id } = addSavedRange(before, { name: "  Brunch ", start: "10:00", end: "14:00" }, BUILT_INS);
    expect(id).toMatch(/^r-[0-9a-z]{8}$/);
    expect(after.savedRanges).toEqual([LUNCH, { ...BRUNCH, id }]);
    expect(before.savedRanges).toEqual([LUNCH]);
    expect(after.rosters).toBe(before.rosters);
  });

  it("the 100th is saved, the 101st is not", () => {
    const { state: full, id } = addSavedRange(state(...many(SAVED_RANGES_MAX - 1)), LUNCH, BUILT_INS);
    expect(id).not.toBeNull();
    expect(full.savedRanges).toHaveLength(100);
    expect(savedRangeError(full, BRUNCH, BUILT_INS)).toEqual({ kind: "full" });
    const refused = addSavedRange(full, BRUNCH, BUILT_INS);
    expect(refused).toEqual({ state: full, id: null });
    expect(refused.state).toBe(full);
  });

  it.each([
    ["", { kind: "empty" }],
    ["   ", { kind: "empty" }],
    ["a".repeat(RANGE_NAME_MAX + 1), { kind: "tooLong" }],
    ["lunch SERVICE ", { kind: "duplicate" }],
    ["morning", { kind: "duplicate" }],
    ["a".repeat(RANGE_NAME_MAX), null],
    ["🍕".repeat(RANGE_NAME_MAX), null], // characters, not UTF-16 units
  ])("the name %p: %p", (name, error) => {
    const s = state(LUNCH);
    const range = { name, start: "10:00", end: "14:00" };
    expect(savedRangeError(s, range, BUILT_INS)).toEqual(error);
    if (error) expect(addSavedRange(s, range, BUILT_INS).state).toBe(s);
  });

  it("one name per hours: says which range has them, built-in or saved", () => {
    const s = state(LUNCH);
    expect(savedRangeError(s, { ...LUNCH, name: "Noon rush" }, BUILT_INS)).toEqual({ kind: "hoursNamed", name: "Lunch service" });
    expect(savedRangeError(s, { name: "Openers", start: "06:00", end: "14:00" }, BUILT_INS)).toEqual({ kind: "hoursNamed", name: "Morning" });
    // the same start alone is another range
    expect(savedRangeError(s, { name: "Openers", start: "06:00", end: "13:45" }, BUILT_INS)).toBeNull();
  });

  it("times that are not HH:MM are not saved", () => {
    const s = state();
    expect(addSavedRange(s, { name: "Brunch", start: "10", end: "14:00" }, BUILT_INS).state).toBe(s);
  });
});

describe("removing and restoring", () => {
  it("takes one out and puts it back at its place", () => {
    const s = state(LUNCH, BRUNCH, LATE);
    const { state: after, removed } = removeSavedRange(s, BRUNCH.id);
    expect(after.savedRanges).toEqual([LUNCH, LATE]);
    expect(restoreSavedRange(after, removed!.range, removed!.index).savedRanges).toEqual([LUNCH, BRUNCH, LATE]);
  });

  it("without the last one the field is absent, never []", () => {
    expect("savedRanges" in removeSavedRange(state(LUNCH), LUNCH.id).state).toBe(false);
  });

  it("an unknown id changes nothing", () => {
    const s = state(LUNCH);
    const out = removeSavedRange(s, "r-gone");
    expect(out.state).toBe(s);
    expect(out.removed).toBeNull();
  });

  it("is not restored when it is there already, or its name or hours were saved again", () => {
    for (const s of [state(LUNCH), state({ ...LUNCH, id: "r-9", start: "11:15" }), state({ ...LUNCH, id: "r-9", name: "Noon rush" })]) {
      expect(restoreSavedRange(s, LUNCH, 0)).toBe(s);
    }
  });

  it("goes to the end when the list has become shorter", () => {
    expect(restoreSavedRange(state(LUNCH), LATE, 7).savedRanges).toEqual([LUNCH, LATE]);
  });
});

describe("reading stored data", () => {
  it.each([undefined, null, "x", 7, {}, []])("%p is no ranges", (stored) => {
    expect(readSavedRanges(stored)).toEqual([]);
  });

  it("leaves out what it cannot use and keeps the rest in order", () => {
    const { name: _name, ...nameless } = LUNCH;
    const stored = [
      null,
      "Brunch",
      nameless,
      { ...LUNCH, name: "  " },
      { ...LUNCH, id: undefined },
      { ...LUNCH, start: "9:00" },
      { ...LUNCH, end: "24:00" },
      { ...LUNCH, end: undefined },
      LUNCH,
      { ...BRUNCH, id: LUNCH.id },
      { ...BRUNCH, name: "LUNCH service" },
      { ...BRUNCH, start: LUNCH.start, end: LUNCH.end },
      BRUNCH,
    ];
    expect(readSavedRanges(stored)).toEqual([LUNCH, BRUNCH]);
  });

  it("at most 100", () => {
    expect(readSavedRanges(many(130))).toEqual(many(100));
  });

  it("adding writes back only the usable entries", () => {
    const damaged = { ...state(), savedRanges: [null, LUNCH] as unknown as SavedRange[] };
    expect(addSavedRange(damaged, BRUNCH, BUILT_INS).state.savedRanges).toEqual([LUNCH, { ...BRUNCH, id: expect.any(String) }]);
  });

  it("finds by both times", () => {
    expect(findByHours([LUNCH, BRUNCH], { start: "10:00", end: "14:00" })).toBe(BRUNCH);
    expect(findByHours([LUNCH, BRUNCH], { start: "10:00", end: "15:30" })).toBeUndefined();
  });
});

describe("in the team's data", () => {
  it("lives in the team's Drive file and comes back from it", () => {
    const s = state(LUNCH, BRUNCH);
    const { team, rosters } = splitState(s);
    expect(team.savedRanges).toEqual([LUNCH, BRUNCH]);
    expect(JSON.stringify(rosters)).not.toContain("Brunch");
    expect(mergeFiles(team, rosters, s.activeRosterId).savedRanges).toEqual([LUNCH, BRUNCH]);
  });

  it("a default device with a saved range is no longer untouched", () => {
    const fresh: PersistedShiftData = {
      ...buildDefaultShiftData([{ id: "hour-1", value: "08:00" }]),
      hasInitialized: true,
      selectedShiftCount: null,
      optimizationSignature: null,
    };
    expect(isPristineDefault(fresh)).toBe(true);
    expect(isPristineDefault({ ...fresh, savedRanges: [LUNCH] })).toBe(false);
  });
});
