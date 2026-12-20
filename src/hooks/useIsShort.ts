import { useState, useEffect } from "react";

/** A short viewport, e.g. a phone held sideways (800-932px wide, 375-430px tall). */
export const SHORT_BREAKPOINT = 500;
const MEDIA_QUERY = `(max-height: ${SHORT_BREAKPOINT}px)`;

export function useIsShort(): boolean {
  const [isShort, setIsShort] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia(MEDIA_QUERY).matches;
  });

  useEffect(() => {
    const mql = window.matchMedia(MEDIA_QUERY);
    const handler = (e: MediaQueryListEvent) => setIsShort(e.matches);
    mql.addEventListener("change", handler);
    return () => mql.removeEventListener("change", handler);
  }, []);

  return isShort;
}
