import { compactPersistedState, expandPersistedState } from "./persistedStateCodec";
import { rosterStoreGet, rosterStoreSet } from "./rosterStore";
import { setLocalLoadState } from "./localLoadState";
import {
  NewerSavedDataError,
  needsRealMigration,
  savedSchemaStatus,
  schemaBackupKey,
  schemaVersionOf,
} from "../service/stateMigrations";

export const LOCAL_STORAGE_KEY = "pakal-shmira-shiftState";

// Checksum of the last roster data we pushed to / loaded from Drive.
// On load, we compare this with the checksum of Drive's current content.
// Different checksum → another device changed it → prompt user.
export const DRIVE_ROSTER_CHECKSUM_KEY = "tumbleweed-drive-roster-checksum";
// For preferences we always auto-sync, but track to avoid redundant pushes.
export const DRIVE_PREFS_CHECKSUM_KEY = "tumbleweed-drive-prefs-checksum";
// Marks the version of preferences.json last seen: it is not downloaded again until Drive lists another one.
export const DRIVE_PREFS_VERSION_KEY = "tumbleweed-drive-prefs-version";

// Timestamps for sync status display
export const LAST_LOCAL_SAVE_KEY = "tumbleweed-last-local-save";
export const LAST_CLOUD_SAVE_KEY = "tumbleweed-last-cloud-save";

export interface DrivePreferences {
  theme: string;
  lang: string;
  /** The random analytics id, so it stays the same on the user's other devices (service/driveSync/preferences). */
  analyticsId?: string;
}

export function notifyPreferencesChanged(): void {
  window.dispatchEvent(new Event("preferences-changed"));
}

/**
 * Compute a simple checksum of a JSON-serializable value.
 * Uses SHA-256 via Web Crypto API (available in all modern browsers).
 * Falls back to a djb2 hash if crypto.subtle is unavailable.
 */
export async function computeChecksum(data: unknown): Promise<string> {
  return checksumOfJson(JSON.stringify(data));
}

/** computeChecksum of a value whose JSON text is already at hand: the same result for the same text. */
export async function checksumOfJson(str: string): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const buf = new TextEncoder().encode(str);
    const hash = await crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(hash))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // Fallback: djb2 hash
  let h = 5381;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
  }
  return h.toString(16);
}

/**
 * Serialize the roster state for localStorage (LOCAL_STORAGE_KEY). Availability matrices are
 * stored compactly (only the unavailable cells); see persistedStateCodec. Drive and checksums
 * keep using the verbose shape.
 */
export function serializeShiftStateForStorage(state: unknown): string {
  return JSON.stringify(compactPersistedState(state));
}

/** Parse a stored LOCAL_STORAGE_KEY string back to the verbose shape (old verbose saves too). */
export function parseStoredShiftState<T>(serialized: string): T {
  return expandPersistedState<T>(JSON.parse(serialized));
}

// --- Roster state storage (LOCAL_STORAGE_KEY): IndexedDB first, localStorage as fallback ---
//
// The roster state lives in IndexedDB (see rosterStore) as a record
//   { data: <compact JSON string, same string localStorage used to hold>, savedAt: <stamp> }
// under the key LOCAL_STORAGE_KEY. localStorage[LOCAL_STORAGE_KEY] is the legacy location: it is
// read once to migrate into IndexedDB and is otherwise left untouched as a backup, except when an
// IndexedDB write fails, in which case the save goes there and ROSTER_FALLBACK_AT_KEY records when.
// On load, an IndexedDB record wins unless that fallback stamp is newer than the record.

/** Set when a roster save fell back to localStorage: the stamp of that save. */
export const ROSTER_FALLBACK_AT_KEY = "tumbleweed-roster-local-fallback-at";

interface StoredRosterRecord {
  data: string;
  savedAt: number;
}

let lastStamp = 0;
/** Strictly increasing save stamp (Date.now based, never repeats or goes back within a tab). */
function nextStamp(): number {
  lastStamp = Math.max(Date.now(), lastStamp + 1);
  return lastStamp;
}

// All roster reads and writes run one after another, in call order, so an older save can never
// complete after a newer one, and a load always sees every save issued before it.
let rosterQueue: Promise<unknown> = Promise.resolve();
function enqueueRosterOp<R>(op: () => Promise<R>): Promise<R> {
  const result = rosterQueue.then(op, op);
  rosterQueue = result.catch(() => undefined);
  return result;
}

/** Resolves when roster reads and writes already issued have finished. */
export function whenRosterSavesSettled(): Promise<void> {
  const current = rosterQueue;
  return current.then(() => {
    if (rosterQueue !== current) return whenRosterSavesSettled();
  });
}

function isRosterRecord(v: unknown): v is StoredRosterRecord {
  return (
    typeof v === "object" &&
    v !== null &&
    typeof (v as StoredRosterRecord).data === "string" &&
    typeof (v as StoredRosterRecord).savedAt === "number"
  );
}

function versionOfStoredString(serialized: string): number | null {
  try {
    return schemaVersionOf(JSON.parse(serialized));
  } catch {
    return null;
  }
}

/** "newer" or "malformed" when this string must not be overwritten; null when it may. */
function overwriteReason(serialized: string): "newer" | "malformed" | null {
  try {
    const status = savedSchemaStatus(JSON.parse(serialized));
    if (status === "newer" || status === "malformed") return status;
  } catch {
    /* not JSON */
  }
  return null;
}

function refuseBlocked(serialized: string): void {
  const reason = overwriteReason(serialized);
  if (!reason) return;
  setLocalLoadState(reason);
  throw new NewerSavedDataError(reason);
}

/** IndexedDB's schema is higher than the fallback's: the fallback must not replace it. */
function schemaOutranks(idb: string, fallback: string): boolean {
  const stored = versionOfStoredString(idb);
  const older = versionOfStoredString(fallback);
  if (stored === null || older === null) return false;
  return stored > older;
}

/** One copy of the untouched record before a real migration step (`<key>-before-v<N>`). */
async function backupUntouchedIfMigrating(serialized: string, record: StoredRosterRecord | null): Promise<void> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    return;
  }
  if (!needsRealMigration(parsed)) return;
  const untouched = record && record.data === serialized ? record : { data: serialized, savedAt: 0 };
  const key = schemaBackupKey(LOCAL_STORAGE_KEY);
  try {
    await rosterStoreSet(key, untouched);
  } catch {
    // IndexedDB is down: the same kv fallback localStorage is using.
    try {
      localStorage.setItem(key, JSON.stringify(untouched));
    } catch {
      /* the original localStorage value is still there */
    }
  }
}

async function readRosterString(): Promise<string | null> {
  let record: unknown;
  try {
    record = await rosterStoreGet<StoredRosterRecord>(LOCAL_STORAGE_KEY);
  } catch {
    // IndexedDB unavailable: behave exactly as before (localStorage only), except a newer or
    // unusable schema is not returned (nothing may be hydrated or saved over it).
    const legacy = localStorage.getItem(LOCAL_STORAGE_KEY);
    const legacyReason = legacy !== null ? overwriteReason(legacy) : null;
    if (legacyReason) throw new NewerSavedDataError(legacyReason);
    if (legacy !== null) await backupUntouchedIfMigrating(legacy, null);
    return legacy;
  }

  const legacy = localStorage.getItem(LOCAL_STORAGE_KEY);
  const idb = isRosterRecord(record) ? record : null;
  const fallbackAt = Number(localStorage.getItem(ROSTER_FALLBACK_AT_KEY));
  // A newer localStorage fallback wins only when it is not an older schema than the IndexedDB record.
  const fallbackNewer =
    idb !== null &&
    legacy !== null &&
    Number.isFinite(fallbackAt) &&
    fallbackAt > idb.savedAt &&
    !schemaOutranks(idb.data, legacy);

  let chosen: string | null;
  let copyToIdb = false;
  if (idb && fallbackNewer && legacy !== null) {
    chosen = legacy;
    copyToIdb = true;
  } else if (idb) {
    chosen = idb.data;
  } else if (legacy !== null) {
    chosen = legacy;
    copyToIdb = true;
  } else {
    chosen = null;
  }

  // Before any copy: a newer or unusable schema is neither loaded nor written.
  const idbReason = idb ? overwriteReason(idb.data) : null;
  const legacyReason = legacy !== null ? overwriteReason(legacy) : null;
  const blocked = idbReason === "newer" || legacyReason === "newer" ? "newer" : idbReason ?? legacyReason;
  if (blocked) throw new NewerSavedDataError(blocked);

  if (chosen !== null) await backupUntouchedIfMigrating(chosen, idb);

  if (copyToIdb && chosen !== null) {
    await rosterStoreSet(LOCAL_STORAGE_KEY, { data: chosen, savedAt: nextStamp() }).catch(() => undefined);
  }
  return chosen;
}

/** IndexedDB write failed, or its re-read threw: localStorage only, and only when that copy is not blocked. */
async function writeLocalFallback(serialized: string, savedAt: number, idbError: unknown): Promise<void> {
  let existing: string | null = null;
  try {
    existing = localStorage.getItem(LOCAL_STORAGE_KEY);
  } catch {
    existing = null;
  }
  if (existing !== null) refuseBlocked(existing);
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, serialized);
    localStorage.setItem(ROSTER_FALLBACK_AT_KEY, String(savedAt));
  } catch (lsError) {
    console.error("Could not save roster to IndexedDB or localStorage:", idbError, lsError);
    throw lsError;
  }
}

async function writeRosterString(serialized: string): Promise<void> {
  // Re-read inside the queue: another tab (or a read that failed and has since recovered) may
  // have stored a newer schema since this tab last loaded. Never write over it.
  // A re-read that throws is not safe. Do not write IndexedDB then: it may hold a schema we
  // could not see. Empty storage (a read that succeeds with no record) still saves there.
  let record: StoredRosterRecord | null = null;
  let idbReadable = true;
  try {
    const got = await rosterStoreGet<StoredRosterRecord>(LOCAL_STORAGE_KEY);
    record = isRosterRecord(got) ? got : null;
  } catch {
    idbReadable = false;
  }
  if (idbReadable && record) refuseBlocked(record.data);
  if (idbReadable) {
    try {
      const legacy = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (legacy !== null) refuseBlocked(legacy);
    } catch (error) {
      if (error instanceof NewerSavedDataError) throw error;
      /* localStorage unreadable: nothing to compare */
    }
  }
  const savedAt = nextStamp();
  if (!idbReadable) {
    await writeLocalFallback(serialized, savedAt, new Error("IndexedDB re-read failed"));
    return;
  }
  try {
    await rosterStoreSet(LOCAL_STORAGE_KEY, { data: serialized, savedAt });
  } catch (idbError) {
    await writeLocalFallback(serialized, savedAt, idbError);
  }
}

/** Reads the stored roster state (verbose shape), or null when nothing is stored. */
export function readStoredShiftState<T>(): Promise<T | null> {
  return enqueueRosterOp(async () => {
    const serialized = await readRosterString();
    return serialized === null ? null : parseStoredShiftState<T>(serialized);
  });
}

/** Stores the roster state (compact form). Rejects only if both IndexedDB and localStorage fail. */
export function writeStoredShiftState(state: unknown): Promise<void> {
  // Serialize now so the snapshot written is the state at call time.
  const serialized = serializeShiftStateForStorage(state);
  return enqueueRosterOp(() => writeRosterString(serialized));
}

/** Prefix of the keys holding a copy of a saved roster that could not be read (never deleted by the app). */
export const UNREADABLE_BACKUP_PREFIX = "tumbleweed-unreadable-backup-";

/**
 * Copies the saved roster as it is (the raw IndexedDB record and the raw localStorage value, never
 * parsed) to a new key `tumbleweed-unreadable-backup-<time>`: in IndexedDB, else in localStorage.
 * Used after a load failed, before anything may be saved over it. "nothing-to-keep": both stores
 * were read and neither holds a roster. A store that could not be read may hold one that cannot be
 * copied: then "failed" (nothing may be saved), unless the other store's value was copied.
 */
export function backupUnreadableRoster(): Promise<"kept" | "nothing-to-keep" | "failed"> {
  // Once per page load: a load that fails twice (React's StrictMode runs the init effect twice in
  // development) still writes one copy.
  unreadableBackupOnce ??= copyUnreadableRoster();
  return unreadableBackupOnce;
}
let unreadableBackupOnce: Promise<"kept" | "nothing-to-keep" | "failed"> | null = null;

/** Tests only. */
export function __resetUnreadableBackupForTests(): void {
  unreadableBackupOnce = null;
}

function copyUnreadableRoster(): Promise<"kept" | "nothing-to-keep" | "failed"> {
  return enqueueRosterOp(async () => {
    let record: unknown;
    let readFailed = false;
    try {
      record = await rosterStoreGet<unknown>(LOCAL_STORAGE_KEY);
    } catch {
      record = undefined;
      readFailed = true;
    }
    let legacy: string | null = null;
    try {
      legacy = localStorage.getItem(LOCAL_STORAGE_KEY);
    } catch {
      legacy = null;
      readFailed = true;
    }
    if (record === undefined && legacy === null) return readFailed ? "failed" : "nothing-to-keep";
    const key = `${UNREADABLE_BACKUP_PREFIX}${new Date().toISOString()}`;
    const copy = { copiedAt: new Date().toISOString(), indexedDb: record ?? null, localStorage: legacy };
    try {
      await rosterStoreSet(key, copy);
      return "kept";
    } catch {
      try {
        localStorage.setItem(key, JSON.stringify(copy));
        return "kept";
      } catch {
        return "failed";
      }
    }
  });
}

export async function loadStateFromLocalStorage<T>(
  key: string
): Promise<T | null> {
  try {
    if (key === LOCAL_STORAGE_KEY) return await readStoredShiftState<T>();
    const serializedState = localStorage.getItem(key);
    if (serializedState === null) {
      return null;
    }
    // Expansion is driven by the compact-format marker; other data passes through unchanged.
    return parseStoredShiftState<T>(serializedState);
  } catch (error) {
    if (!(error instanceof NewerSavedDataError)) {
      console.error("Could not load state from localStorage:", error);
    }
    throw error;
  }
}

export async function saveStateToLocalStorage<T>(
  key: string,
  state: T
): Promise<void> {
  try {
    if (key === LOCAL_STORAGE_KEY) {
      await writeStoredShiftState(state);
      return;
    }
    localStorage.setItem(key, JSON.stringify(state));
  } catch (error) {
    if (!(error instanceof NewerSavedDataError)) {
      console.error("Could not save state to localStorage:", error);
    }
    throw error;
  }
}
