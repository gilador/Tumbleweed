/**
 * Ask the browser to keep this site's storage once, after the first local save the user made.
 * A load and a Drive pull also save: they mark the state they put in place (`markNonUserWrite`)
 * and are not that edit. The answer is kept in localStorage so a later edit or a reload does not
 * ask again. A missing API records nothing. A rejection is ignored. Nothing is shown either way.
 */
export const STORAGE_PERSIST_KEY = "tumbleweed-storage-persist";

const nonUserWrites = new WeakSet<object>();
let asked = false;

/** This state was put in place by a load or a Drive pull, not by the user. Same object the atom commits. */
export function markNonUserWrite<T extends object>(state: T): T {
  nonUserWrites.add(state);
  return state;
}

export function isNonUserWrite(state: object): boolean {
  return nonUserWrites.has(state);
}

function readAnswer(): "true" | "false" | null {
  try {
    const value = globalThis.localStorage?.getItem(STORAGE_PERSIST_KEY);
    return value === "true" || value === "false" ? value : null;
  } catch {
    return null;
  }
}

function writeAnswer(granted: boolean): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_PERSIST_KEY, granted ? "true" : "false");
  } catch {
    // The roster save already finished. The record is best effort.
  }
}

function storagePersist(): (() => Promise<boolean>) | null {
  if (typeof navigator === "undefined") return null;
  const storage = navigator.storage;
  if (!storage || typeof storage.persist !== "function") return null;
  return () => storage.persist();
}

/** After a successful save of a user edit. Never throws. */
export function noteUserEditSaved(): void {
  try {
    if (asked) return;
    if (readAnswer() !== null) {
      asked = true;
      return;
    }
    const persist = storagePersist();
    if (!persist) return;
    asked = true;
    void Promise.resolve()
      .then(() => persist())
      .then(
        (granted) => writeAnswer(granted),
        () => undefined
      );
  } catch {
    // A missing or throwing API must not break the save.
  }
}

/** Tests only: forget the in-memory "already asked" (a reload). The localStorage record stays. */
export function __resetPersistentStorageForTests(): void {
  asked = false;
}
