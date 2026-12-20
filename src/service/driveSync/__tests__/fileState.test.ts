import { readFileSync } from "fs";
import { resolve } from "path";
import { deriveSync, fileSyncState } from "../fileState";

const base = {
  key: "roster:a",
  connected: true,
  conflictKeys: [] as string[],
  cloudStatus: "synced",
  records: { "roster:a": { local: "L", remote: "R" } },
  localChecksums: { "roster:a": "L" } as Record<string, string> | null,
};

describe("fileSyncState", () => {
  it.each([
    ["synced when the checksum equals the last sync's", {}, "synced"],
    ["pending when it differs", { localChecksums: { "roster:a": "L2" } }, "pending"],
    ["pending when never synced", { records: {} }, "pending"],
    ["idle when not connected", { connected: false }, "idle"],
    ["idle before the checksum is known", { localChecksums: null }, "idle"],
    ["conflict for this file", { conflictKeys: ["roster:a"] }, "conflict"],
    ["conflict for everything (first sync)", { conflictKeys: ["all"] }, "conflict"],
    ["another file's conflict does not count", { conflictKeys: ["roster:b"] }, "synced"],
    ["syncing while a pass runs", { cloudStatus: "syncing" }, "syncing"],
    ["error after a failed pass", { cloudStatus: "permission-error" }, "error"],
  ] as const)("%s", (_d, over, expected) => {
    expect(fileSyncState({ ...base, ...(over as object) })).toBe(expected);
  });
});

describe("deriveSync (the icon)", () => {
  const both = (activeRoster: any, team: any) => ({ activeRoster, team });
  it("green only when saved locally and both the open roster's and the staff list's files are synced", () => {
    expect(deriveSync({ savedLocally: true, isAuthenticated: true, cloudSyncStatus: "synced", fileSync: both("synced", "synced") })).toBe("full");
    expect(deriveSync({ savedLocally: true, isAuthenticated: true, cloudSyncStatus: "synced", fileSync: both("pending", "synced") })).toBe("half");
    expect(deriveSync({ savedLocally: true, isAuthenticated: true, cloudSyncStatus: "synced", fileSync: both("synced", "conflict") })).toBe("half");
  });
  it("not saved locally (or not known yet) is out of sync; not signed in is half", () => {
    expect(deriveSync({ savedLocally: false, isAuthenticated: true, cloudSyncStatus: "synced", fileSync: both("synced", "synced") })).toBe("out-of-sync");
    expect(deriveSync({ savedLocally: null, isAuthenticated: true, cloudSyncStatus: "synced", fileSync: both("synced", "synced") })).toBe("out-of-sync");
    expect(deriveSync({ savedLocally: true, isAuthenticated: false, cloudSyncStatus: "idle", fileSync: both("idle", "idle") })).toBe("half");
  });
  it("Drive errors still win (permission, expired token, failed pass)", () => {
    for (const s of ["error", "permission-error", "token-expired"]) {
      expect(deriveSync({ savedLocally: true, isAuthenticated: true, cloudSyncStatus: s, fileSync: both("synced", "synced") })).toBe("drive-error");
    }
  });
});

describe("conflict dialog texts and locales", () => {
  const en = JSON.parse(readFileSync(resolve(__dirname, "../../../locales/en.json"), "utf-8"));
  const he = JSON.parse(readFileSync(resolve(__dirname, "../../../locales/he.json"), "utf-8"));
  const keys = [
    "driveConflictAllTitle",
    "driveConflictStaffTitle",
    "driveConflictRosterTitle",
    "driveConflictUnnamedRoster",
    "driveConflictBothDesc",
    "driveConflictDeletedRemotelyDesc",
    "driveConflictDeletedLocallyDesc",
    "driveConflictFirstSyncDesc",
    "syncThisRoster",
    "syncStaffList",
    "syncStateSynced",
    "syncStatePending",
    "syncStateSyncing",
    "syncStateConflict",
    "syncStateError",
  ];
  it("both locales have the new keys, identical key sets, no em dashes in them", () => {
    for (const k of keys) {
      expect(en[k]).toBeTruthy();
      expect(he[k]).toBeTruthy();
      expect(en[k]).not.toContain("—");
      expect(he[k]).not.toContain("—");
    }
    expect(Object.keys(he).sort()).toEqual(Object.keys(en).sort());
    expect(en.driveConflictRosterTitle).toContain("{{name}}");
    expect(he.driveConflictRosterTitle).toContain("{{name}}");
  });

  it("the dialog names what is in conflict and why", () => {
    const dialog =
      readFileSync(resolve(__dirname, "../../../components/DriveConflictDialog.tsx"), "utf-8") +
      readFileSync(resolve(__dirname, "../../../components/driveConflictTexts.ts"), "utf-8");
    for (const k of keys.slice(0, 8)) expect(dialog).toContain(`"${k}"`);
    expect(dialog).toContain("t(titleKey, { name })");
  });

  it("the sync hook removes the same visibility listener it adds", () => {
    const hook = readFileSync(resolve(__dirname, "../../../hooks/useDrivePersistence.ts"), "utf-8");
    expect(hook).toContain('document.addEventListener("visibilitychange", handleVisibility);');
    expect(hook).toContain('document.removeEventListener("visibilitychange", handleVisibility);');
  });
});
