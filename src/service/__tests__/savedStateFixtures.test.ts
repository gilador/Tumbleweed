import { readdirSync, readFileSync } from "fs";
import { resolve } from "path";
import { hydrateSavedShiftState } from "../hydrateShiftState";
import { migrateSavedState } from "../stateMigrations";
import { readSavedRanges } from "../savedRanges";
import { parseStoredShiftState, serializeShiftStateForStorage } from "../../lib/localStorageUtils";
import type { PersistedShiftData } from "../../stores/shiftStore";

const dir = resolve(__dirname, "../__fixtures__/saved-state");

describe("saved-state fixtures", () => {
  const files = readdirSync(dir).filter((name) => name.endsWith(".json"));

  it.each(files)("%s loads through migrations and hydrate", (name) => {
    const saved = JSON.parse(readFileSync(resolve(dir, name), "utf8")) as PersistedShiftData;
    const migrated = migrateSavedState(saved);
    expect(migrated).not.toBeNull();
    const hydrated = hydrateSavedShiftState(migrated!, []);
    expect(hydrated.rosters).toEqual(saved.rosters);
    expect(hydrated.userShiftData.map((u) => u.user)).toEqual(saved.userShiftData.map((u) => u.user));
    expect(hydrated.userShiftData.map((u) => u.constraints)).toEqual(saved.userShiftData.map((u) => u.constraints));
    expect(hydrated.userShiftData.map((u) => u.constraintsByRoster)).toEqual(
      saved.userShiftData.map((u) => u.constraintsByRoster)
    );
    expect(hydrated.rosters.map((r) => r.assignments)).toEqual(saved.rosters.map((r) => r.assignments));
    if (name === "v1.json") {
      expect(saved.rosters.map((r) => r.scheduleMode).sort()).toEqual(["24h", "7d"]);
      expect(saved.rosters.some((r) => Object.values(r.manuallyEditedSlots).some((e) => e.currentUserId === null))).toBe(true);
    }
    if (name === "v1-qualifications.json") {
      // the comparisons above cover people's ids and posts' requirements; the team's list stays on the saved data
      expect(migrated!.qualifications).toHaveLength(3);
      expect(hydrated.userShiftData.map((u) => u.user.qualificationIds?.length ?? 0)).toEqual([2, 1, 0]);
      expect(hydrated.rosters.map((r) => r.posts.map((p) => p.requirements?.length ?? 0))).toEqual([[2, 0], [1]]);
      expect(hydrated.rosters[0].cachedWeeklyState!.userShiftData[0].user.qualificationIds).toHaveLength(2);
    }
    // data from before saved ranges has no such field: none
    if (name !== "v1-saved-ranges.json") {
      expect("savedRanges" in migrated!).toBe(false);
      expect(readSavedRanges(migrated!.savedRanges)).toEqual([]);
    }
  });

  it("saved ranges survive a load, a save and a load again", () => {
    const load = (text: string): PersistedShiftData => {
      const migrated = migrateSavedState(parseStoredShiftState(text))!;
      return { ...migrated, ...hydrateSavedShiftState(migrated, []) };
    };
    const text = readFileSync(resolve(dir, "v1-saved-ranges.json"), "utf8");
    const saved = JSON.parse(text) as PersistedShiftData;
    const loaded = load(text);
    expect(loaded.savedRanges).toEqual(saved.savedRanges);
    const again = load(serializeShiftStateForStorage(loaded));
    expect(again.savedRanges).toEqual(saved.savedRanges);
    expect(readSavedRanges(again.savedRanges).map((r) => r.name)).toEqual(["Lunch service", "Brunch"]);
  });
});
