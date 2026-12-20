import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRecoilValue } from "recoil";
import { shiftState, isPersistenceHeld } from "../stores/shiftStore";
import { persistedPart } from "../stores/persistenceHold";
import { checksumOfJson } from "../lib/localStorageUtils";
import { getLastLocalSave, subscribeLocalSave } from "../lib/localSaveEvents";
import { sameFields, syncFileChecksums, syncFileTexts } from "../service/driveSync/fileTexts";
import type { SyncFileKey } from "../service/driveSync/files";

export interface SyncChecksums {
  /** Each Drive sync file's checksum for the state now (null until first worked out). */
  files: Record<SyncFileKey, string> | null;
  /** Short digest of `files` (shown in the sync tooltip). */
  current: string | null;
  /** Short digest of the last local save's files. */
  saved: string | null;
  /** The state now is what was last saved locally (null: not known yet). */
  savedLocally: boolean | null;
}

/** While a find-schedule run holds saving, check again this often. */
const HOLD_RECHECK_MS = 500;

function sameSums(a: Record<string, string>, b: Record<string, string>): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}

async function digest(sums: Record<string, string>): Promise<string> {
  return checksumOfJson(
    Object.keys(sums)
      .sort()
      .map((k) => `${k}:${sums[k]}`)
      .join("\n")
  );
}

/**
 * Per-file checksums of the state now and of the last local save (sync icon, Drive sync status).
 * Nothing is hashed when no saved field changed (a sync status or failure flag change); otherwise
 * the work runs in its own task after the commit, a newer state's result wins over an older one
 * still running, and only the files whose content objects changed are serialised and hashed again
 * (service/driveSync/fileTexts.ts caches by identity, shared by every caller and by the Drive push).
 */
export function useSyncChecksums(): SyncChecksums {
  const state = useRecoilValue(shiftState);
  const saved = useSyncExternalStore(subscribeLocalSave, getLastLocalSave);
  const [result, setResult] = useState<SyncChecksums>({ files: null, current: null, saved: null, savedLocally: null });
  const seenFields = useRef<object | null>(null);
  const seenSaved = useRef<unknown>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(0);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [holdTick, setHoldTick] = useState(0);

  useEffect(() => {
    if (!state.hasInitialized) return;
    const fields = persistedPart(state);
    if (sameFields(seenFields.current, fields) && seenSaved.current === saved) return;
    // While a find-schedule run holds saving, nothing is serialised or hashed (each of its writes
    // would be): checked again once the hold is released.
    if (isPersistenceHeld()) {
      if (holdTimer.current === null) {
        // Polled quietly: the component re-renders only once the hold is released.
        const poll = () => {
          holdTimer.current = setTimeout(() => {
            if (isPersistenceHeld()) return poll();
            holdTimer.current = null;
            setHoldTick((n) => n + 1);
          }, HOLD_RECHECK_MS);
        };
        poll();
      }
      return;
    }
    seenFields.current = fields;
    seenSaved.current = saved;
    const run = ++latest.current;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      timer.current = null;
      if (isPersistenceHeld()) {
        // A run started meanwhile: worked out once it is released.
        seenFields.current = null;
        setHoldTick((n) => n + 1);
        return;
      }
      try {
        const files = await syncFileChecksums(syncFileTexts(fields), checksumOfJson);
        const savedFiles = saved ? await syncFileChecksums(syncFileTexts(saved), checksumOfJson) : null;
        const [current, savedDigest] = await Promise.all([digest(files), savedFiles ? digest(savedFiles) : null]);
        if (latest.current !== run) return;
        setResult({
          files,
          current,
          saved: savedDigest,
          savedLocally: savedFiles ? sameSums(files, savedFiles) : null,
        });
      } catch (err) {
        console.error("[useSyncChecksums] checksum failed:", err);
      }
    }, 0);
  }, [state, saved, holdTick]);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
      if (holdTimer.current !== null) clearTimeout(holdTimer.current);
      latest.current++;
    },
    []
  );

  return result;
}
