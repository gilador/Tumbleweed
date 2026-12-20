import type { DriveFileSync, FileSyncState } from "../../lib/driveSyncContext";
import type { SyncRecords } from "./engine";
import { ALL_KEY } from "./engine";

/**
 * One sync file's state for the UI: not connected (idle); a conflict waiting for the user; the last
 * pass failed (error); a pass running (syncing); else synced when the file's checksum now equals the
 * one recorded at its last sync, pending when it differs or was never synced.
 */
export function fileSyncState(input: {
  key: string;
  connected: boolean;
  conflictKeys: string[];
  cloudStatus: string;
  records: SyncRecords;
  localChecksums: Record<string, string> | null;
}): FileSyncState {
  const { key, connected, conflictKeys, cloudStatus, records, localChecksums } = input;
  if (!connected) return "idle";
  if (conflictKeys.includes(key) || conflictKeys.includes(ALL_KEY)) return "conflict";
  if (cloudStatus === "error" || cloudStatus === "permission-error" || cloudStatus === "token-expired") return "error";
  if (cloudStatus === "syncing") return "syncing";
  const record = records[key];
  const local = localChecksums?.[key];
  if (!local) return "idle";
  if (!record) return "pending";
  return record.local === local ? "synced" : "pending";
}

export type DerivedSync = "out-of-sync" | "half" | "full" | "drive-error";

/**
 * The sync icon's state. Left half: the state now is what was last saved locally (`savedLocally`,
 * null while not known yet). Right half (cloud): the open roster's Drive file and the staff list's
 * file are both synced. A Drive error wins.
 */
export function deriveSync(input: {
  savedLocally: boolean | null;
  isAuthenticated: boolean;
  cloudSyncStatus: string;
  fileSync: DriveFileSync;
}): DerivedSync {
  const { savedLocally, isAuthenticated, cloudSyncStatus, fileSync } = input;
  if (cloudSyncStatus === "error" || cloudSyncStatus === "permission-error" || cloudSyncStatus === "token-expired") {
    return "drive-error";
  }
  if (isAuthenticated && (fileSync.activeRoster === "error" || fileSync.team === "error")) return "drive-error";
  if (!savedLocally) return "out-of-sync";
  // Not signed in: nothing is in the cloud.
  if (!isAuthenticated) return "half";
  return fileSync.activeRoster === "synced" && fileSync.team === "synced" ? "full" : "half";
}
