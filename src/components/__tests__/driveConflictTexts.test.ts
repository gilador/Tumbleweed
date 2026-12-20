// The Drive conflict dialog says concretely what each choice keeps and replaces.
import { readFileSync } from "fs";
import { resolve } from "path";
import { conflictDetailLines, conflictNames, conflictTexts } from "../driveConflictTexts";
import type { DriveConflict } from "../../service/driveSync/engine";

const en = JSON.parse(readFileSync(resolve(__dirname, "../../locales/en.json"), "utf-8"));
const he = JSON.parse(readFileSync(resolve(__dirname, "../../locales/he.json"), "utf-8"));

/** i18next-like interpolation over the English file. */
const t = (key: string, options: Record<string, unknown> = {}) =>
  String(en[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_m, k) => String(options[k] ?? ""));

const NEW_KEYS = [
  "driveConflictFirstSyncDetailDesc",
  "driveConflictAllOnlyHere",
  "driveConflictAllOnlyOnDrive",
  "driveConflictAllDriveDiscards",
  "driveConflictAllLocalDiscards",
  "driveConflictStaffListItem",
  "driveConflictRemovedHereTitle",
  "driveConflictRemovedHereDesc",
  "driveConflictRemovedOnDriveTitle",
  "driveConflictRemovedOnDriveDesc",
  "driveConflictOtherAccountTitle",
  "driveConflictOtherAccountDesc",
  "driveConflictOtherAccountUpload",
  "driveConflictOtherAccountSkip",
  "syncProblemUnreadable",
  "syncProblemNewer",
  "syncProblemOldApp",
  "driveConflictOnlyHereTitle",
  "driveConflictOnlyHereDesc",
  "driveConflictOnlyHereAdd",
  "driveConflictOnlyHereRemove",
  "localLoadFailedTitle",
  "localLoadFailedKeptDesc",
  "localLoadFailedNotKeptDesc",
  "localLoadFailedOk",
];

describe("first-sync question details", () => {
  const conflict: DriveConflict = {
    key: "all",
    kind: "all",
    reason: "first-sync",
    details: { onlyHere: ["Bar"], onlyOnDrive: ["Patio", ""], differing: ["Kitchen"], staffDiffers: true, staffHere: 3, staffOnDrive: 5 },
  };

  it("names the rosters kept on either side and what each choice replaces", () => {
    expect(conflictDetailLines(conflict, t)).toEqual([
      "Only on this device (kept either way): Bar",
      "Only on Drive (kept either way): Patio, Untitled roster",
      "\"Use Drive data\" replaces this device's version of: Kitchen, the staff list (3 people here, 5 on Drive)",
      "\"Keep local data\" replaces Drive's version of: Kitchen, the staff list (3 people here, 5 on Drive)",
    ]);
    expect(conflictTexts(conflict).descKey).toBe("driveConflictFirstSyncDetailDesc");
  });

  it("nothing differs on both sides: no 'replaces' line", () => {
    const only = { ...conflict, details: { ...conflict.details!, differing: [], staffDiffers: false } };
    expect(conflictDetailLines(only, t).some((l) => l.includes("replaces"))).toBe(false);
  });
});

describe("other questions", () => {
  it("several rosters removed: named, with their own title and text", () => {
    const c: DriveConflict = { key: "removed-here", kind: "removed-here", reason: "removed-many", names: ["Kitchen", "Front desk"] };
    expect(conflictTexts(c)).toMatchObject({ titleKey: "driveConflictRemovedHereTitle", descKey: "driveConflictRemovedHereDesc" });
    expect(t(conflictTexts(c).descKey, { names: conflictNames(c, t) })).toContain("Kitchen, Front desk were synced before");
    const d: DriveConflict = { key: "removed-on-drive", kind: "removed-on-drive", reason: "removed-many", names: ["A", "B"] };
    expect(conflictTexts(d).titleKey).toBe("driveConflictRemovedOnDriveTitle");
  });

  it("rosters only on this device: add them to Drive, or remove them here", () => {
    const c: DriveConflict = { key: "only-here", kind: "only-here", reason: "only-here", names: ["Patio"] };
    expect(conflictTexts(c)).toEqual({
      titleKey: "driveConflictOnlyHereTitle",
      descKey: "driveConflictOnlyHereDesc",
      driveKey: "driveConflictOnlyHereRemove",
      localKey: "driveConflictOnlyHereAdd",
    });
    expect(t(conflictTexts(c).descKey, { names: conflictNames(c, t) })).toContain("Patio are not on Google Drive");
  });

  it("a new account: upload or not now", () => {
    const c: DriveConflict = { key: "all", kind: "all", reason: "other-account" };
    expect(conflictTexts(c)).toEqual({
      titleKey: "driveConflictOtherAccountTitle",
      descKey: "driveConflictOtherAccountDesc",
      driveKey: "driveConflictOtherAccountSkip",
      localKey: "driveConflictOtherAccountUpload",
    });
  });
});

describe("newer-format message", () => {
  it("locks the English and Hebrew sentences", () => {
    expect(en.syncProblemNewer).toBe("{{file}} was saved by a newer version of the app. Update the app to sync it.");
    expect(he.syncProblemNewer).toBe("{{file}} נשמר בגרסה חדשה יותר של האפליקציה. עדכנו את האפליקציה כדי לסנכרן אותו.");
  });
});

describe("locales", () => {
  it("both have the new keys, identical key sets, the same placeholders, no em dashes", () => {
    for (const k of NEW_KEYS) {
      expect([k, !!en[k], !!he[k]]).toEqual([k, true, true]);
      expect(en[k]).not.toContain("—");
      expect(he[k]).not.toContain("—");
      const ph = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort();
      expect(ph(he[k])).toEqual(ph(en[k]));
    }
    expect(Object.keys(he).sort()).toEqual(Object.keys(en).sort());
  });

  it("the new keys sit in the same place in both files", () => {
    const enKeys = Object.keys(en);
    const heKeys = Object.keys(he);
    for (const k of NEW_KEYS) expect(heKeys.indexOf(k)).toBe(enKeys.indexOf(k));
  });
});
