import { isDemo } from "./demoMode";

/**
 * How the roster state got into the app this session (hooks/useShiftManagerInitialization), so Drive
 * sync (hooks/useDrivePersistence) starts only on real local data:
 *  - "loaded": the saved state was read and put in place;
 *  - "fresh": nothing was saved, so the app's default roster was created;
 *  - "failed": reading the saved state failed and a fallback roster is shown (never synced: it is
 *    not the user's data, and syncing it could overwrite or trash their Drive copy);
 *  - "newer": the saved schema is newer than this build. Nothing is hydrated or saved;
 *  - "malformed": schemaVersion is not a version this build can read. Nothing is hydrated or saved;
 *  - "demo": the demo's seed is shown (lib/demoMode). Nothing is ever saved or synced;
 *  - "pending": not decided yet.
 *
 * `localDataId` (a field of the saved state, never synced) names this device's local store. Drive
 * sync records are kept per id: if the local store is lost and recreated, it gets a new id, the old
 * records no longer apply, and the next sync is a first sync (compared and asked, never applied as
 * deletions).
 */
export type LocalLoadState = "pending" | "loaded" | "fresh" | "failed" | "newer" | "malformed" | "demo";

let current: LocalLoadState = "pending";
const listeners = new Set<() => void>();

export function setLocalLoadState(state: LocalLoadState): void {
  current = state;
  for (const listener of listeners) listener();
}

export function getLocalLoadState(): LocalLoadState {
  return current;
}

export function subscribeLocalLoadState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * After a failed load: the unreadable saved record was copied to a backup key (or there was nothing
 * to copy). Until then nothing may be saved over it (`localSaveAllowed`).
 */
let unreadableBackup: "none" | "kept" | "nothing-to-keep" | "failed" = "none";

export function noteUnreadableBackup(result: "kept" | "nothing-to-keep" | "failed"): void {
  unreadableBackup = result;
  for (const listener of listeners) listener();
}

export function getUnreadableBackup(): typeof unreadableBackup {
  return unreadableBackup;
}

/**
 * Whether the roster may be saved locally now (stores/shiftStore persistenceEffect). After a failed
 * load, only once the unreadable record is safely copied: the fallback shown then is never written
 * over the user's saved data before a backup of it exists. Never in the demo, whatever the state.
 */
export function localSaveAllowed(): boolean {
  if (isDemo) return false;
  if (current === "newer" || current === "malformed") return false;
  return current !== "failed" || unreadableBackup === "kept" || unreadableBackup === "nothing-to-keep";
}

/** Tests only: back to the start of a session (earlier tests' subscribers dropped). */
export function __resetLocalLoadStateForTests(): void {
  current = "pending";
  unreadableBackup = "none";
  listeners.clear();
}

/**
 * Whether the local data may be synced with Drive: only data really read from this device's store
 * ("loaded") or the app's new default ("fresh"); never before the load decided, nor the fallback
 * shown after a failed load, nor anything in the demo.
 */
export function localDataSyncable(state: LocalLoadState): boolean {
  return !isDemo && (state === "loaded" || state === "fresh");
}

/** A new id for a local store. */
export function newLocalDataId(): string {
  const random =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `local-${random}`;
}
