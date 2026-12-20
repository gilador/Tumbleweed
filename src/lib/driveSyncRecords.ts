/**
 * What this device last synced with Drive, per sync file (service/driveSync/planner.ts SyncRecord),
 * kept in localStorage for ONE Drive folder and ONE local store:
 *  - another folder (another Google account) reads as none: its first sync compares and asks;
 *  - another local store id (lib/localLoadState: the local data was lost and recreated) reads as
 *    none too, so records that outlived the data they describe never turn into deletions on Drive.
 * Records written by an earlier build without a local store id read as none.
 */
import type { SyncRecordStore, SyncRecords } from "../service/driveSync/engine";
import type { SyncRecord } from "../service/driveSync/planner";

export const DRIVE_SYNC_RECORDS_KEY = "tumbleweed-drive-sync-records";

interface StoredRecords {
  folderId: string;
  localDataId: string;
  files: SyncRecords;
}

export type RecordStorage = Pick<Storage, "getItem" | "setItem">;

function read(storage: RecordStorage): StoredRecords | null {
  try {
    const raw = storage.getItem(DRIVE_SYNC_RECORDS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredRecords;
    if (!parsed || typeof parsed.folderId !== "string" || typeof parsed.localDataId !== "string") return null;
    if (typeof parsed.files !== "object" || !parsed.files) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function openSyncRecords(folderId: string, localDataId: string, storage: RecordStorage = localStorage): SyncRecordStore {
  const matches = (s: StoredRecords | null): s is StoredRecords => !!s && s.folderId === folderId && s.localDataId === localDataId;
  const stored = read(storage);
  return {
    // This local store synced with another folder before (the user signed in with another account).
    elsewhere: !!stored && stored.localDataId === localDataId && stored.folderId !== folderId && Object.keys(stored.files).length > 0,
    get(): SyncRecords {
      const s = read(storage);
      return matches(s) ? { ...s.files } : {};
    },
    set(key: string, record: SyncRecord | null): void {
      const s = read(storage);
      const files: SyncRecords = matches(s) ? { ...s.files } : {};
      if (record) files[key] = record;
      else delete files[key];
      storage.setItem(DRIVE_SYNC_RECORDS_KEY, JSON.stringify({ folderId, localDataId, files }));
    },
  };
}

/** The records of the folder last synced by this local store (for the status shown before the next listing), or none. */
export function readLastSyncRecords(localDataId: string | undefined, storage: RecordStorage = localStorage): SyncRecords {
  const s = read(storage);
  return s && localDataId && s.localDataId === localDataId ? { ...s.files } : {};
}
