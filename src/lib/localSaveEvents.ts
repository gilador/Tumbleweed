/**
 * The data of the last successful local save of the roster state (stores/shiftStore.ts persist), so
 * the sync icon can tell "the state now is saved" by comparing per-file checksums that are cached by
 * object identity (service/driveSync/fileTexts.ts) instead of hashing the whole state on every change.
 */
import type { PersistedShiftData } from "../stores/shiftStore";

let lastSaved: PersistedShiftData | null = null;
const listeners = new Set<() => void>();

export function noteLocalSave(data: PersistedShiftData): void {
  lastSaved = data;
  for (const listener of listeners) listener();
}

export function getLastLocalSave(): PersistedShiftData | null {
  return lastSaved;
}

export function subscribeLocalSave(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
