import { useCallback, useState } from "react";

/**
 * Remembers a collapsed/expanded flag in localStorage ("1" = collapsed, "0" = expanded).
 * With nothing stored (or storage unavailable) it falls back to `defaultCollapsed` (expanded by default).
 */
export function useCollapsed(storageKey: string, defaultCollapsed = false): [boolean, () => void] {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored === null) return defaultCollapsed;
      return stored === "1";
    } catch {
      return defaultCollapsed;
    }
  });

  const toggle = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(storageKey, next ? "1" : "0");
      } catch {
        // storage unavailable: keep in-memory state only
      }
      return next;
    });
  }, [storageKey]);

  return [collapsed, toggle];
}
