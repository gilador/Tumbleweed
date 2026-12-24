import { useEffect, useRef, useCallback, useState, useMemo, useSyncExternalStore } from "react";
import { useRecoilState } from "recoil";
import { shiftState, isPersistenceHeld, type PersistedShiftData, type ShiftState } from "../stores/shiftStore";
import { persistedPart } from "../stores/persistenceHold";
import {
  hasGoogleDriveAccess,
  saveToDrive,
  loadFromDrive,
  DRIVE_FILE_PREFERENCES,
} from "../lib/googleDrive";
import {
  DRIVE_ROSTER_CHECKSUM_KEY,
  DRIVE_PREFS_CHECKSUM_KEY,
  LAST_CLOUD_SAVE_KEY,
  computeChecksum,
  checksumOfJson,
  type DrivePreferences,
} from "../lib/localStorageUtils";
import { listSyncFolder, downloadSyncFile, uploadSyncFile, trashSyncFile, getSyncFile } from "../lib/driveSyncFiles";
import { openSyncRecords, readLastSyncRecords } from "../lib/driveSyncRecords";
import type { DriveFileSync } from "../lib/driveSyncContext";
import { getLocalLoadState, localDataSyncable, setLocalLoadState, subscribeLocalLoadState } from "../lib/localLoadState";
import { markNonUserWrite } from "../lib/persistentStorage";
import {
  runSyncRounds,
  type ConflictChoice,
  type DriveConflict,
  type DriveSyncIO,
  type SyncProblem,
  type SyncRecords,
} from "../service/driveSync/engine";
import { TEAM_KEY, rosterKey } from "../service/driveSync/files";
import { fileSyncState } from "../service/driveSync/fileState";
import { hydrateSavedShiftState } from "../service/hydrateShiftState";
import { migrateSavedState, NewerSavedDataError } from "../service/stateMigrations";
import { useAuth } from "../lib/auth";
import { useSyncChecksums } from "./useSyncChecksums";
import i18n from "../lib/i18n";

export type { DriveConflict } from "../service/driveSync/engine";

/** Quiet time after a change (once its checksums are known) before it is uploaded. */
const SHIFT_DEBOUNCE_MS = 2000;
/** While a find-schedule run holds saving, try again this often. */
const HOLD_RETRY_MS = 1000;

const LOCAL_CHECKSUM_KEY = "tumbleweed-local-checksum";

const driveIO: DriveSyncIO = {
  list: listSyncFolder,
  download: downloadSyncFile,
  upload: uploadSyncFile,
  trash: trashSyncFile,
  getFile: getSyncFile,
};

type CloudStatus = "idle" | "syncing" | "synced" | "error" | "permission-error" | "token-expired";

function getLocalPreferences(): DrivePreferences {
  return {
    theme: localStorage.getItem("tumbleweed-theme") || "system",
    lang: localStorage.getItem("tumbleweed-lang") || "en",
    settings: (() => {
      try {
        const raw = localStorage.getItem("tumbleweed-settings");
        return raw ? JSON.parse(raw) : { shareDebugInfo: false };
      } catch {
        return { shareDebugInfo: false };
      }
    })(),
  };
}

function applyPreferences(prefs: DrivePreferences) {
  localStorage.setItem("tumbleweed-theme", prefs.theme);
  localStorage.setItem("tumbleweed-lang", prefs.lang);
  localStorage.setItem("tumbleweed-settings", JSON.stringify(prefs.settings));

  const resolved = prefs.theme === "system"
    ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
    : prefs.theme;
  document.documentElement.classList.toggle("dark", resolved === "dark");

  if (i18n.language !== prefs.lang) {
    i18n.changeLanguage(prefs.lang);
  }
}

function classifyDriveError(err: unknown): "permission-error" | "token-expired" | "error" {
  if (err instanceof Error) {
    if (err.message === "DRIVE_PERMISSION_ERROR") return "permission-error";
    if (err.message === "DRIVE_TOKEN_EXPIRED") return "token-expired";
  }
  return "error";
}

/** The records this local store has for the folder (the last one synced while the folder is not known yet). */
function recordsNow(folderId: string | null, localDataId: string | undefined): SyncRecords {
  if (!localDataId) return {};
  return folderId ? openSyncRecords(folderId, localDataId).get() : readLastSyncRecords(localDataId);
}

/** Whether anything synced differs between two states (the open roster and transient fields do not count). */
function syncedPartChanged(a: ShiftState, b: ShiftState): boolean {
  if (a === b) return false;
  const pa = persistedPart(a) as unknown as Record<string, unknown>;
  const pb = persistedPart(b) as unknown as Record<string, unknown>;
  const keys = new Set([...Object.keys(pa), ...Object.keys(pb)]);
  keys.delete("activeRosterId");
  for (const k of keys) if (pa[k] !== pb[k]) return true;
  return a.activeRosterId !== b.activeRosterId;
}

/**
 * Drive sync, one file per roster plus the shared team file (service/driveSync). A pass (list the
 * folder, plan, upload / download / ask per file) runs on first connection, on focus or visibility,
 * on the manual trigger and 2s after a change that altered some file's checksum (a tab switch alters
 * none). Downloads go through the same hydration as a local load and are never put over local edits
 * of the same file: that is a conflict, asked once per file.
 */
export function useDrivePersistence() {
  const [state, setState] = useRecoilState(shiftState);
  const stateRef = useRef(state);
  stateRef.current = state;
  const { isAuthenticated } = useAuth();
  const lastSavedPrefsRef = useRef<string>("");
  const loadState = useSyncExternalStore(subscribeLocalLoadState, getLocalLoadState);
  const [conflicts, setConflicts] = useState<DriveConflict[]>([]);
  const [problems, setProblems] = useState<SyncProblem[]>([]);
  const conflictsRef = useRef<DriveConflict[]>([]);
  conflictsRef.current = conflicts;
  const resolutionsRef = useRef<Record<string, ConflictChoice>>({});
  const [syncReady, setSyncReady] = useState(false);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudStatus>("idle");
  const [recordsTick, setRecordsTick] = useState(0);
  const folderIdRef = useRef<string | null>(null);
  const passRunningRef = useRef(false);
  const passQueuedRef = useRef(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const declinedUploadRef = useRef(false);

  const connected = isAuthenticated && hasGoogleDriveAccess();

  // --- Preferences (always auto-sync, no prompt; unchanged from the single-file sync) ---
  const syncPreferences = useCallback(async () => {
    const catchNonFatal = (err: unknown) => {
      if (err instanceof Error && (err.message === "DRIVE_TOKEN_EXPIRED" || err.message === "DRIVE_PERMISSION_ERROR")) {
        throw err;
      }
      return null;
    };
    const prefsResult = await loadFromDrive(DRIVE_FILE_PREFERENCES).catch(catchNonFatal);
    const storedPrefsChecksum = localStorage.getItem(DRIVE_PREFS_CHECKSUM_KEY);
    if (prefsResult?.data) {
      const driveChecksum = await computeChecksum(prefsResult.data);
      if (!storedPrefsChecksum || driveChecksum !== storedPrefsChecksum) {
        localStorage.setItem(DRIVE_PREFS_CHECKSUM_KEY, driveChecksum);
        applyPreferences(prefsResult.data as DrivePreferences);
      }
    } else {
      const prefs = getLocalPreferences();
      await saveToDrive(DRIVE_FILE_PREFERENCES, prefs);
      localStorage.setItem(DRIVE_PREFS_CHECKSUM_KEY, await computeChecksum(prefs));
      localStorage.setItem(LAST_CLOUD_SAVE_KEY, new Date().toISOString());
    }
  }, []);

  /**
   * Puts a pass's result in place over `base`, unless something synced changed since or a
   * find-schedule run holds writing (then nothing is applied: the next pass plans again). Returns the
   * state put in place and its saved part.
   */
  const applyNext = useCallback(
    (base: ShiftState, incoming: PersistedShiftData): { state: ShiftState; saved: PersistedShiftData } | null => {
      let next = incoming;
      try {
        // No schema backup here: backups are the untouched local record only (localStorageUtils).
        const migrated = migrateSavedState(incoming);
        if (!migrated) return null;
        next = migrated;
      } catch (error) {
        if (error instanceof NewerSavedDataError) {
          if (error.reason === "malformed") setLocalLoadState("malformed");
          else setLocalLoadState("newer");
          throw error;
        }
        throw error;
      }
      let applied: { state: ShiftState; saved: PersistedShiftData } | null = null;
      setState((prev) => {
        if (syncedPartChanged(prev, base) || isPersistenceHeld()) return prev;
        // The same path as a local load (hooks/useShiftManagerInitialization).
        const hydrated = hydrateSavedShiftState(next, []);
        // An empty team list is absent from saved data, so the old one must be replaced, not merged.
        const kept: ShiftState = { ...prev };
        delete kept.qualifications;
        delete kept.savedRanges;
        const nextState: ShiftState = { ...kept, ...next, ...hydrated, hasInitialized: true };
        // A pull is not the user's edit (lib/persistentStorage).
        markNonUserWrite(nextState);
        applied = { state: nextState, saved: persistedPart(nextState) };
        return nextState;
      });
      return applied;
    },
    [setState]
  );

  // --- One sync (single flight: a request while one runs queues one more) ---
  // `withPreferences`: also check preferences.json (not on the debounced upload of a change, as before).
  const runPass = useCallback(async (withPreferences = true, manual = false): Promise<void> => {
    if (!isAuthenticated || !hasGoogleDriveAccess()) return;
    // The user said "not now" to uploading into another account: only the sync button asks again.
    if (declinedUploadRef.current && !manual) return;
    declinedUploadRef.current = false;
    if (passRunningRef.current) {
      passQueuedRef.current = true;
      return;
    }
    const start = stateRef.current;
    // Only real local data is synced: never the placeholder before the load, nor a fallback shown
    // after a failed load (lib/localLoadState), nor a state without its local store id.
    if (!start.hasInitialized || !localDataSyncable(getLocalLoadState()) || !start.localDataId) return;
    if (isPersistenceHeld()) {
      // A find-schedule run is writing: nothing half-done is uploaded or overwritten.
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = setTimeout(() => void runPass(), HOLD_RETRY_MS);
      return;
    }
    passRunningRef.current = true;
    setCloudSyncStatus("syncing");
    try {
      const resolutions = resolutionsRef.current;
      resolutionsRef.current = {};
      const localDataId = start.localDataId;
      // Each round plans from the state the previous round put in place (service/driveSync/engine).
      let base = start;
      const rounds = await runSyncRounds({
        io: driveIO,
        sha256: checksumOfJson,
        openRecords: (folderId) => openSyncRecords(folderId, localDataId),
        local: persistedPart(base),
        resolutions,
        legacy: {
          driveChecksum: localStorage.getItem(DRIVE_ROSTER_CHECKSUM_KEY),
          localChecksum: localStorage.getItem(LOCAL_CHECKSUM_KEY),
        },
        shouldPause: isPersistenceHeld,
        apply: (next) => {
          const applied = applyNext(base, next);
          if (!applied) return null;
          base = applied.state;
          return applied.saved;
        },
      });
      folderIdRef.current = rounds.folderId;
      if (rounds.pushed.length > 0 || rounds.pulled) localStorage.setItem(LAST_CLOUD_SAVE_KEY, new Date().toISOString());
      setConflicts(rounds.conflicts);
      setProblems(rounds.problems);
      setRecordsTick((n) => n + 1);
      if (rounds.stale) passQueuedRef.current = true; // changed meanwhile: plan again from the new state
      if (rounds.paused) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = setTimeout(() => void runPass(), HOLD_RETRY_MS);
      }

      if (withPreferences) await syncPreferences();
      setCloudSyncStatus("synced");
    } catch (err) {
      setCloudSyncStatus(classifyDriveError(err));
    } finally {
      passRunningRef.current = false;
      if (passQueuedRef.current) {
        passQueuedRef.current = false;
        // (not at once: a user editing right now would otherwise make passes back to back)
        setTimeout(() => void runPass(), HOLD_RETRY_MS);
      }
    }
  }, [isAuthenticated, applyNext, syncPreferences]);

  // --- Sign-out: the next sign-in, maybe with another account, starts with its own initial sync ---
  useEffect(() => {
    if (isAuthenticated) return;
    clearTimeout(retryTimerRef.current);
    folderIdRef.current = null;
    resolutionsRef.current = {};
    declinedUploadRef.current = false;
    setConflicts([]);
    setProblems([]);
    setCloudSyncStatus("idle");
    setSyncReady(false);
  }, [isAuthenticated]);

  // --- Initial sync ---
  useEffect(() => {
    if (!isAuthenticated || !hasGoogleDriveAccess() || syncReady) return;
    if (!state.hasInitialized) return; // wait for the saved roster to load
    if (!localDataSyncable(loadState)) return; // never on a fallback shown after a failed load
    let cancelled = false;
    (async () => {
      await runPass();
      if (cancelled) return;
      lastSavedPrefsRef.current = JSON.stringify(getLocalPreferences());
      setSyncReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, syncReady, state.hasInitialized, loadState, runPass]);

  // --- Check on tab focus / visibility, and once reconnected (one handler, removed exactly as added) ---
  // Added also while the session is expired (runPass checks the access): Reconnect re-runs no effect.
  useEffect(() => {
    if (!syncReady || !isAuthenticated) return;
    const handleFocus = () => {
      if (conflictsRef.current.length > 0) return;
      void runPass();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") handleFocus();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleFocus);
    window.addEventListener("storage-token-renewed", handleFocus);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("storage-token-renewed", handleFocus);
    };
  }, [syncReady, isAuthenticated, runPass]);

  // --- Manual sync trigger ---
  const triggerSync = useCallback(async () => {
    if (!isAuthenticated || !hasGoogleDriveAccess()) return;
    await runPass(true, true);
    // Push preferences too (as before).
    try {
      const prefs = getLocalPreferences();
      const serialized = JSON.stringify(prefs);
      if (serialized !== lastSavedPrefsRef.current) {
        await saveToDrive(DRIVE_FILE_PREFERENCES, prefs);
        localStorage.setItem(DRIVE_PREFS_CHECKSUM_KEY, await computeChecksum(prefs));
        lastSavedPrefsRef.current = serialized;
      }
    } catch (err) {
      setCloudSyncStatus(classifyDriveError(err));
    }
  }, [isAuthenticated, runPass]);

  // --- After a change: a pass 2s later if some file's checksum differs from its last sync ---
  // (checksums: useSyncChecksums, worked out off the commit path and only for changed files; the pass
  // reuses the same cached texts and hashes.)
  const localChecksums = useSyncChecksums().files;
  useEffect(() => {
    if (!localChecksums || !syncReady || !connected || conflicts.length > 0) return;
    // A newer team schema skips roster sync; do not schedule another pass for those roster edits.
    if (problems.some((p) => p.key === TEAM_KEY && (p.kind === "newer-version" || p.kind === "malformed"))) return;
    const records = recordsNow(folderIdRef.current, state.localDataId);
    // A file the last pass could not use (reported) does not start passes by itself (no retry loop).
    const skipped = new Set(problems.map((p) => p.key));
    const changed =
      Object.keys(localChecksums).some((k) => !skipped.has(k) && records[k]?.local !== localChecksums[k]) ||
      Object.keys(records).some((k) => !skipped.has(k) && !(k in localChecksums));
    if (!changed) return;
    // A find-schedule run holding saving is waited for by the pass itself (it retries).
    const pushTimer = setTimeout(() => void runPass(false), SHIFT_DEBOUNCE_MS);
    return () => clearTimeout(pushTimer);
  }, [localChecksums, syncReady, connected, conflicts.length, runPass, recordsTick, state.localDataId, problems]);

  // --- One-way push: preferences (immediate) ---
  const pushPreferences = useCallback(() => {
    if (!syncReady || !isAuthenticated || !hasGoogleDriveAccess() || conflicts.length > 0) return;

    const prefs = getLocalPreferences();
    const serialized = JSON.stringify(prefs);
    if (serialized === lastSavedPrefsRef.current) return;

    lastSavedPrefsRef.current = serialized;
    setCloudSyncStatus("syncing");
    saveToDrive(DRIVE_FILE_PREFERENCES, prefs)
      .then(async () => {
        const checksum = await computeChecksum(prefs);
        localStorage.setItem(DRIVE_PREFS_CHECKSUM_KEY, checksum);
        localStorage.setItem(LAST_CLOUD_SAVE_KEY, new Date().toISOString());
        setCloudSyncStatus("synced");
      })
      .catch((err) => {
        setCloudSyncStatus(classifyDriveError(err));
      });
  }, [syncReady, isAuthenticated, conflicts.length]);

  useEffect(() => {
    if (!syncReady || !isAuthenticated) return;

    const handler = () => pushPreferences();
    window.addEventListener("preferences-changed", handler);
    return () => window.removeEventListener("preferences-changed", handler);
  }, [pushPreferences, syncReady, isAuthenticated]);

  // --- Conflict resolution: one answer per file; the pass runs once every open question is answered ---
  const resolveConflict = useCallback(
    (conflict: DriveConflict, choice: "drive" | "local") => {
      const remaining = conflictsRef.current.filter((c) => c.key !== conflict.key);
      conflictsRef.current = remaining;
      setConflicts(remaining);
      if (conflict.reason === "other-account" && choice === "drive") {
        // "Not now": nothing goes to this account; no automatic pass asks again (the sync button does).
        declinedUploadRef.current = true;
        return;
      }
      resolutionsRef.current = { ...resolutionsRef.current, [conflict.key]: choice };
      if (remaining.length === 0) void runPass();
    },
    [runPass]
  );

  const isSyncing = connected && !syncReady;

  // --- Per-file state for the UI: the open roster's file and the team file ---
  const fileSync: DriveFileSync = useMemo(() => {
    const records = recordsNow(folderIdRef.current, state.localDataId);
    const common = {
      connected,
      conflictKeys: conflicts.map((c) => c.key),
      cloudStatus: cloudSyncStatus,
      records,
      localChecksums,
    };
    return {
      activeRoster: fileSyncState({ ...common, key: rosterKey(state.activeRosterId) }),
      team: fileSyncState({ ...common, key: TEAM_KEY }),
      problems,
    };
    // recordsTick: records live in localStorage; re-read after each pass.
  }, [connected, conflicts, cloudSyncStatus, localChecksums, state.activeRosterId, state.localDataId, recordsTick, problems]);

  // The overall status (existing consumers): idle reads as synced when both shown files are.
  const effectiveCloudStatus: CloudStatus =
    cloudSyncStatus === "idle" && fileSync.activeRoster === "synced" && fileSync.team === "synced"
      ? "synced"
      : cloudSyncStatus;

  return {
    conflicts,
    resolveConflict,
    hasDriveAccess: hasGoogleDriveAccess(),
    isSyncing,
    cloudSyncStatus: effectiveCloudStatus,
    fileSync,
    triggerSync,
  };
}
