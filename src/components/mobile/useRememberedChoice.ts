import { useCallback, useState } from "react";

/** Reads a stored choice, falling back when nothing valid is stored or storage is unavailable. */
export function readChoice<T extends string>(storageKey: string, allowed: readonly T[], fallback: T): T {
  try {
    const stored = localStorage.getItem(storageKey);
    return stored !== null && (allowed as readonly string[]).includes(stored) ? (stored as T) : fallback;
  } catch {
    return fallback;
  }
}

/** A one-of-several choice (a view switch) that is remembered on this device between visits. */
export function useRememberedChoice<T extends string>(
  storageKey: string,
  allowed: readonly T[],
  fallback: T,
): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(() => readChoice(storageKey, allowed, fallback));
  const choose = useCallback(
    (next: T) => {
      setValue(next);
      try {
        localStorage.setItem(storageKey, next);
      } catch {
        // storage unavailable: keep the choice for this visit only
      }
    },
    [storageKey],
  );
  return [value, choose];
}
