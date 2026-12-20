import { readdirSync, readFileSync } from "fs";
import { resolve } from "path";
import { hydrateSavedShiftState } from "../hydrateShiftState";
import { migrateSavedState } from "../stateMigrations";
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
  });
});
