import { readFileSync } from "fs";
import { resolve } from "path";
import { persisted, teamState } from "../driveSync/__fixtures__/state";
import { splitState, TEAM_FORMAT, ROSTER_FORMAT } from "../driveSync/files";
import { syncFileTexts } from "../driveSync/fileTexts";
import { hydrateSavedShiftState } from "../hydrateShiftState";
import { parseStoredShiftState, serializeShiftStateForStorage } from "../../lib/localStorageUtils";
import { persistedPart } from "../../stores/persistenceHold";
import { isLegacyFormat, migrateLegacyState } from "../../stores/shiftStore";
import {
  CURRENT_SCHEMA_VERSION,
  NewerSavedDataError,
  isNewerSavedData,
  migrateSavedState,
  migrations,
  needsRealMigration,
  savedSchemaBlocksOverwrite,
  schemaVersionStatus,
} from "../stateMigrations";

const en = JSON.parse(readFileSync(resolve(__dirname, "../../locales/en.json"), "utf8"));
const he = JSON.parse(readFileSync(resolve(__dirname, "../../locales/he.json"), "utf8"));

describe("migrateSavedState", () => {
  it("treats a current shape with no schemaVersion as version 1 and does not migrate it", () => {
    const data = persisted(teamState());
    expect(needsRealMigration(data)).toBe(false);
    expect(isNewerSavedData(data)).toBe(false);
    expect(migrateSavedState(data)).toBe(data);
    expect(data.schemaVersion).toBeUndefined();
    expect(migrations).toEqual({});
    expect(CURRENT_SCHEMA_VERSION).toBe(1);
  });

  it("legacy → v1 is the existing step and does not stamp schemaVersion", () => {
    const legacy = {
      posts: [{ id: "p", value: "P" }],
      hours: [{ id: "h", value: "08:00" }],
      userShiftData: [],
      hasInitialized: true,
      assignments: [[null]],
      manuallyEditedSlots: {},
      customCellDisplayNames: {},
      startTime: "08:00",
      endTime: "18:00",
      restTime: 8,
      scheduleMode: "24h" as const,
      startDate: null,
      cachedWeeklyState: null,
    };
    expect(isLegacyFormat(legacy)).toBe(true);
    expect(needsRealMigration(legacy)).toBe(true);
    const migrated = migrateSavedState(legacy);
    expect(migrated).toEqual(migrateLegacyState(legacy));
    expect(migrated!.schemaVersion).toBeUndefined();
    expect(migrated!.rosters).toHaveLength(1);
  });

  it("refuses a newer schema", () => {
    const data = { ...persisted(teamState()), schemaVersion: 2 };
    expect(isNewerSavedData(data)).toBe(true);
    expect(needsRealMigration(data)).toBe(false);
    expect(() => migrateSavedState(data)).toThrow(NewerSavedDataError);
  });

  it("parses a numeric string and never treats a bad schemaVersion as version 1", () => {
    const base = persisted(teamState());
    expect(schemaVersionStatus(undefined, false)).toBe("ok");
    expect(schemaVersionStatus("1", true)).toBe("ok");
    expect(schemaVersionStatus("2", true)).toBe("newer");
    expect(schemaVersionStatus(2, true)).toBe("newer");
    expect(migrateSavedState({ ...base, schemaVersion: "1" })).toEqual({ ...base, schemaVersion: "1" });
    expect(isNewerSavedData({ ...base, schemaVersion: "2" })).toBe(true);
    expect(() => migrateSavedState({ ...base, schemaVersion: "2" })).toThrow(NewerSavedDataError);
    for (const schemaVersion of [0, -1, 1.5, null, "nope", { v: 2 }, true]) {
      const data = { ...base, schemaVersion };
      expect(savedSchemaBlocksOverwrite(data)).toBe(true);
      expect(isNewerSavedData(data)).toBe(false);
      expect(() => migrateSavedState(data)).toThrow(NewerSavedDataError);
    }
  });
});

describe("unknown fields survive local load and save", () => {
  it("state, roster, and staff fields round-trip through compact storage, migrate, and hydrate", () => {
    const original = persisted(teamState()) as ReturnType<typeof persisted> & {
      futureTop: { a: number };
    };
    original.futureTop = { a: 1 };
    original.rosters = original.rosters.map((r, i) => (i === 0 ? { ...r, futureRoster: "keep" } : r));
    original.userShiftData = original.userShiftData.map((u, i) => (i === 0 ? { ...u, futureStaff: "s" } : u));

    const expanded = parseStoredShiftState<typeof original>(serializeShiftStateForStorage(original));
    expect(needsRealMigration(expanded)).toBe(false);
    const migrated = migrateSavedState(expanded);
    expect(migrated).not.toBeNull();
    const hydrated = hydrateSavedShiftState(migrated!, []);
    const inMemory = { ...migrated!, ...hydrated, syncStatus: "synced" as const };
    const saved = persistedPart(inMemory);
    expect(saved.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect((saved as { futureTop?: unknown }).futureTop).toEqual({ a: 1 });
    expect((saved.rosters[0] as { futureRoster?: string }).futureRoster).toBe("keep");
    expect((saved.userShiftData[0] as { futureStaff?: string }).futureStaff).toBe("s");
    expect(saved.rosters.map((r) => r.assignments)).toEqual(original.rosters.map((r) => r.assignments));

    const again = parseStoredShiftState<typeof saved>(serializeShiftStateForStorage(saved));
    expect((again as { futureTop?: unknown }).futureTop).toEqual({ a: 1 });
    expect((again.rosters[0] as { futureRoster?: string }).futureRoster).toBe("keep");
    expect((again.userShiftData[0] as { futureStaff?: string }).futureStaff).toBe("s");
    expect(again.schemaVersion).toBe(1);
  });
});

describe("schemaVersion on save", () => {
  it("stamps the current version into the team file without bumping the format or downgrading a newer one", () => {
    const stamped = persistedPart(teamState());
    expect(stamped.schemaVersion).toBe(1);
    const team = JSON.parse(syncFileTexts(stamped).team);
    expect(team.schemaVersion).toBe(1);
    expect(team.format).toBe(TEAM_FORMAT);
    expect(splitState(stamped).rosters[Object.keys(splitState(stamped).rosters)[0]].format).toBe(ROSTER_FORMAT);
    const newer = persistedPart({ ...teamState(), schemaVersion: 2 });
    expect(newer.schemaVersion).toBe(2);
  });
});

describe("newer-data screen copy", () => {
  it("has the blocking sentence and Refresh in English and Hebrew", () => {
    expect(en.newerDataBlocked).toBe("This data was saved by a newer version of Tumbleweed");
    expect(en.newerDataRefresh).toBe("Refresh");
    expect(he.newerDataBlocked).toBe("הנתונים האלה נשמרו בגרסה חדשה יותר של Tumbleweed");
    expect(he.newerDataRefresh).toBe("רענון");
    const screen = readFileSync(resolve(__dirname, "../../components/NewerDataScreen.tsx"), "utf8");
    expect(screen).toContain('t("newerDataBlocked")');
    expect(screen).toContain('t("newerDataRefresh")');
    expect(screen).toContain("location.reload()");
    const app = readFileSync(resolve(__dirname, "../../App.tsx"), "utf8");
    expect(app).toContain("<NewerDataScreen />");
  });

  it("a malformed schemaVersion uses its own sentence; a higher version keeps the newer-version sentence", () => {
    expect(en.savedDataUnreadable).toBe("This saved data can't be read by this version.");
    expect(he.savedDataUnreadable).toBe("לא ניתן לקרוא את הנתונים השמורים האלה בגרסה הזאת.");
    expect(en.savedDataUnreadable).not.toContain("newer version");
    expect(he.savedDataUnreadable).not.toBe(he.newerDataBlocked);
    const screen = readFileSync(resolve(__dirname, "../../components/NewerDataScreen.tsx"), "utf8");
    expect(screen).toContain('loadState === "malformed" ? t("savedDataUnreadable") : t("newerDataBlocked")');

    const base = persisted(teamState());
    const reasonOf = (schemaVersion: unknown): "newer" | "malformed" => {
      try {
        migrateSavedState({ ...base, schemaVersion });
      } catch (error) {
        expect(error).toBeInstanceOf(NewerSavedDataError);
        return (error as NewerSavedDataError).reason;
      }
      throw new Error(`schemaVersion ${String(schemaVersion)} was hydrated`);
    };
    for (const schemaVersion of [2, "2"]) {
      expect(reasonOf(schemaVersion)).toBe("newer");
      expect(savedSchemaBlocksOverwrite({ ...base, schemaVersion })).toBe(true);
    }
    for (const schemaVersion of [0, -1, null, 1.5, "nope"]) {
      expect(reasonOf(schemaVersion)).toBe("malformed");
      expect(savedSchemaBlocksOverwrite({ ...base, schemaVersion })).toBe(true);
    }
  });
});
